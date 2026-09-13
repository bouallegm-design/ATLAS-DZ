import { GeoJSONParseError, GeoJSONValidationError } from '../../geo-engine/core/errors.js';
import { normalizeGeometryWinding } from '../../geo-engine/geometry/winding.js';
import { classifyPolygonRings } from '../../geo-engine/geometry/ring-topology.js';

const TYPES = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'PolyhedralSurface', 'TIN', 'GeometryCollection']);
const DEPTH = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2 };
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function coordinateDepth(value) {
  let depth = 0; let cursor = value;
  while (Array.isArray(cursor)) {
    depth += 1;
    if (!cursor.length) return depth;
    cursor = cursor[0];
  }
  return depth;
}

export class GeoJSONSource {
  constructor(options = {}) {
    this.mode = options.mode ?? 'strict';
    this.maxDepth = options.maxDepth ?? 32;
    this.maxPositions = options.maxPositions ?? 5_000_000;
    this.maxDimensions = options.maxDimensions ?? 16;
    this.maxWarnings = options.maxWarnings ?? 1000;
    this.normalizeWinding = options.normalizeWinding ?? false;
    this.repairRings = options.repairRings ?? false;
    this.repairPolygons = options.repairPolygons ?? false;
    this.reset();
  }

  reset() {
    this.positionCount = 0;
    this.warnings = [];
    this.warningCount = 0;
    this.aggregatedWarnings = new Map();
    this.reportedExtraDimensions = false;
    this.stats = {
      inputFeatures: 0, acceptedFeatures: 0, renderableFeatures: 0, nullGeometries: 0,
      rejectedFeatures: 0, repairedFeatures: 0, retypedGeometries: 0, positions: 0,
      repairedRings: 0, normalizedRings: 0, repairedPositions: 0, droppedPositions: 0, droppedRings: 0, duplicateRings: 0,
      promotedPolygons: 0, droppedPolygons: 0, droppedGeometries: 0, surfaceFaces: 0, tinTriangles: 0,
      warnings: 0, suppressedWarnings: 0,
    };
  }

  parse(text) {
    this.reset();
    let input;
    try { input = JSON.parse(text); } catch (error) {
      throw new GeoJSONParseError('JSON invalide', { cause: String(error) });
    }
    const data = this.validateRoot(input);
    this.stats.positions = this.positionCount;
    this.stats.warnings = this.warningCount;
    return { data, warnings: [...this.warnings], stats: { ...this.stats } };
  }

  validateRoot(input) {
    if (!isObject(input) || typeof input.type !== 'string') this.fail('$', 'INVALID_ROOT', 'La racine GeoJSON doit etre un objet type');
    if (input.type === 'FeatureCollection') return this.featureCollection(input);
    if (input.type === 'Feature') {
      this.stats.inputFeatures = 1;
      const feature = this.feature(input, '$');
      this.stats.acceptedFeatures = 1;
      if (feature.geometry) this.stats.renderableFeatures = 1;
      else this.stats.nullGeometries = 1;
      return feature;
    }
    let geometry = this.geometry(input, '$', 0);
    if (!geometry) this.fail('$', 'NO_VALID_GEOMETRY', 'Aucune geometrie valide ne peut etre conservee');
    geometry = this.normalize(geometry, '$');
    return geometry;
  }

  featureCollection(input) {
    if (!Array.isArray(input.features)) this.fail('$.features', 'INVALID_FEATURES', 'features doit etre un tableau');
    this.stats.inputFeatures = input.features.length;
    const features = [];
    let truncated = false;
    input.features.forEach((item, index) => {
      if (truncated) return;
      try {
        const feature = this.feature(item, `$.features[${index}]`);
        features.push(feature);
        if (feature.geometry) this.stats.renderableFeatures += 1;
        else this.stats.nullGeometries += 1;
      } catch (error) {
        if (error instanceof GeoJSONValidationError && error.context.code === 'MAX_POSITIONS') {
          truncated = true;
          this.warn({
            path: error.context.path,
            code: 'MAX_POSITIONS_TRUNCATED',
            message: `Chargement interrompu a la feature ${index}/${input.features.length}: limite de ${this.maxPositions} positions atteinte (${features.length} features conservees).`,
          });
          return;
        }
        if (this.mode === 'strict' || !(error instanceof GeoJSONValidationError)) throw error;
        this.stats.rejectedFeatures += 1;
        this.warn({ path: error.context.path, code: error.context.code, message: error.message });
      }
    });
    this.stats.acceptedFeatures = features.length;
    return { type: 'FeatureCollection', features };
  }

  feature(value, path) {
    if (!isObject(value) || value.type !== 'Feature') this.fail(path, 'INVALID_FEATURE', 'Feature invalide');
    let properties = value.properties;
    if ((properties === undefined || (properties !== null && !isObject(properties))) && this.repairPolygons) {
      properties = null;
      this.stats.repairedFeatures += 1;
      this.warn({ path: `${path}.properties`, code: 'PROPERTIES_DEFAULTED', message: 'Proprietes absentes ou non conformes remplacees explicitement par null' });
    }
    if (properties !== null && !isObject(properties)) this.fail(`${path}.properties`, 'INVALID_PROPERTIES', 'properties doit etre un objet ou null');
    if (value.geometry !== null && !isObject(value.geometry)) this.fail(`${path}.geometry`, 'INVALID_GEOMETRY', 'geometry doit etre un objet ou null');
    let id = value.id;
    if (id !== undefined && typeof id !== 'string' && typeof id !== 'number') {
      if (!this.repairPolygons) this.fail(`${path}.id`, 'INVALID_ID', 'id doit etre un texte ou nombre');
      id = undefined;
      this.stats.repairedFeatures += 1;
      this.warn({ path: `${path}.id`, code: 'ID_DROPPED', message: 'Identifiant non conforme ignore sans supprimer la feature' });
    }
    let geometry = value.geometry === null ? null : this.geometry(value.geometry, `${path}.geometry`, 1);
    if (geometry) geometry = this.normalize(geometry, `${path}.geometry`);
    if (value.geometry !== null && geometry === null) {
      this.warn({ path: `${path}.geometry`, code: 'GEOMETRY_EMPTY_AFTER_REPAIR', message: 'Feature conservee sans geometrie: aucune partie dessinable' });
    }
    return { type: 'Feature', ...(id !== undefined ? { id } : {}), properties, geometry };
  }

  normalize(geometry, path) {
    if (!this.normalizeWinding) return geometry;
    const normalized = normalizeGeometryWinding(geometry);
    if (normalized.changed) {
      this.stats.normalizedRings += normalized.changed;
      this.warnAggregated({ path, code: 'WINDING_NORMALIZED', message: 'Anneaux reorientes explicitement' }, normalized.changed);
    }
    return normalized.geometry;
  }

  geometry(value, path, depth) {
    if (depth > this.maxDepth) this.fail(path, 'MAX_DEPTH', 'Profondeur maximale depassee');
    if (!isObject(value) || !TYPES.has(value.type)) this.fail(path, 'INVALID_GEOMETRY', 'Type de geometrie inconnu');
    if (value.type === 'GeometryCollection') return this.geometryCollection(value, path, depth);
    if (value.type === 'Polygon') {
      if (this.repairPolygons && coordinateDepth(value.coordinates) === 4) {
        this.stats.retypedGeometries += 1;
        this.warn({ path, code: 'GEOMETRY_TYPE_REPAIRED', message: 'Type Polygon corrige en MultiPolygon selon la profondeur des coordonnees' });
        return this.multiPolygon({ type: 'MultiPolygon', coordinates: value.coordinates }, path);
      }
      const rings = this.polygonCoordinates(value.coordinates, `${path}.coordinates`);
      if (!rings) return null;
      const parts = this.polygonParts(rings, `${path}.coordinates`);
      return parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts };
    }
    if (value.type === 'MultiPolygon') {
      if (this.repairPolygons && coordinateDepth(value.coordinates) === 3) {
        this.stats.retypedGeometries += 1;
        this.warn({ path, code: 'GEOMETRY_TYPE_REPAIRED', message: 'Type MultiPolygon corrige en Polygon selon la profondeur des coordonnees' });
        const rings = this.polygonCoordinates(value.coordinates, `${path}.coordinates`);
        if (!rings) return null;
        const parts = this.polygonParts(rings, `${path}.coordinates`);
        return parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts };
      }
      return this.multiPolygon(value, path);
    }
    if (value.type === 'PolyhedralSurface' || value.type === 'TIN') return this.surface(value, path);
    return { type: value.type, coordinates: this.coordinates(value.coordinates, DEPTH[value.type], `${path}.coordinates`) };
  }

  geometryCollection(value, path, depth) {
    if (!Array.isArray(value.geometries)) this.fail(`${path}.geometries`, 'INVALID_COLLECTION', 'geometries doit etre un tableau');
    const geometries = [];
    value.geometries.forEach((item, index) => {
      try {
        const child = this.geometry(item, `${path}.geometries[${index}]`, depth + 1);
        if (child) geometries.push(child);
      } catch (error) {
        if (!this.canRepair(error)) throw error;
        this.stats.droppedGeometries += 1;
        this.warn({ path: error.context.path, code: 'GEOMETRY_DROPPED', message: `Geometrie invalide ignoree: ${error.message}` });
      }
    });
    return geometries.length ? { type: value.type, geometries } : null;
  }

  multiPolygon(value, path) {
    if (!Array.isArray(value.coordinates)) this.fail(`${path}.coordinates`, 'INVALID_COORDINATES', 'MultiPolygon.coordinates doit etre un tableau');
    const coordinates = [];
    value.coordinates.forEach((polygon, index) => {
      try {
        const valid = this.polygonCoordinates(polygon, `${path}.coordinates[${index}]`);
        if (valid) coordinates.push(...this.polygonParts(valid, `${path}.coordinates[${index}]`));
      } catch (error) {
        if (!this.canRepair(error)) throw error;
        this.stats.droppedPolygons += 1;
        this.warn({ path: error.context.path, code: 'POLYGON_DROPPED', message: `Partie invalide du MultiPolygon ignoree: ${error.message}` });
      }
    });
    return coordinates.length ? { type: value.type, coordinates } : null;
  }
  surface(value, path) {
    if (!Array.isArray(value.coordinates)) this.fail(`${path}.coordinates`, 'INVALID_COORDINATES', `${value.type}.coordinates doit etre un tableau de faces`);
    let facesInput = value.coordinates;
    const depth = coordinateDepth(facesInput);
    if (depth === 2 && facesInput.every((position) => Array.isArray(position) && position.length >= 2 && Number.isFinite(Number(position[0])))) facesInput = [facesInput];
    const faces = [];
    facesInput.forEach((face, index) => {
      try {
        if (!Array.isArray(face)) this.fail(`${path}.coordinates[${index}]`, 'INVALID_SURFACE_FACE', 'Une face 3D doit etre un tableau de points ou d anneaux');
        const ringsInput = face.length && Array.isArray(face[0]) && Array.isArray(face[0][0]) ? face : [face];
        const rings = ringsInput.map((ring, ringIndex) => this.readSurfaceRing(ring, `${path}.coordinates[${index}][${ringIndex}]`));
        if (value.type === 'TIN') {
          if (rings.length !== 1) this.fail(`${path}.coordinates[${index}]`, 'TIN_HOLES_UNSUPPORTED', 'Une face TIN doit contenir exactement un anneau');
          if (rings[0].length !== 4) this.fail(`${path}.coordinates[${index}]`, 'TIN_NOT_TRIANGLE', 'Une face TIN doit contenir trois sommets plus la fermeture');
          this.stats.tinTriangles += 1;
        }
        this.stats.surfaceFaces += 1;
        faces.push(rings);
      } catch (error) {
        if (!this.canRepair(error)) throw error;
        this.stats.droppedPolygons += 1;
        this.warn({ path: error.context?.path ?? `${path}.coordinates[${index}]`, code: 'SURFACE_FACE_DROPPED', message: `Face ${value.type} invalide ignoree: ${error.message}` });
      }
    });
    return faces.length ? { type: value.type, coordinates: faces } : null;
  }

  readSurfaceRing(value, path) {
    if (!Array.isArray(value)) this.fail(path, 'INVALID_SURFACE_RING', 'Une face 3D doit etre un tableau de positions');
    const positions = value.map((item, index) => this.position(item, `${path}[${index}]`));
    const ring = [];
    for (const position of positions) {
      const previous = ring.at(-1);
      if (!previous || previous.some((component, componentIndex) => component !== position[componentIndex])) ring.push(position);
    }
    if (ring.length < 3) this.fail(path, 'INVALID_SURFACE_SIZE', 'Une face 3D doit contenir au moins trois sommets distincts');
    const first = ring[0]; const last = ring.at(-1);
    if (first.some((component, index) => component !== last[index])) {
      if (!this.repairRings) this.fail(path, 'UNCLOSED_SURFACE_RING', 'Une face 3D doit etre fermee');
      ring.push([...first]);
      this.stats.repairedRings += 1;
      this.warn({ path, code: 'SURFACE_RING_CLOSED', message: 'Face 3D ouverte fermee explicitement pendant le chargement' });
    }
    const a = ring[0], b = ring[1], c = ring[2];
    const ab = [b[0]-a[0], b[1]-a[1], (b[2]??0)-(a[2]??0)];
    const ac = [c[0]-a[0], c[1]-a[1], (c[2]??0)-(a[2]??0)];
    const normal = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]];
    if (Math.hypot(...normal) <= Number.EPSILON) this.fail(path, 'DEGENERATE_SURFACE_FACE', 'Une face 3D ne peut pas etre collineaire');
    return ring;
  }


  coordinates(value, depth, path) {
    if (depth === 0) return this.position(value, path);
    if (!Array.isArray(value)) this.fail(path, 'INVALID_COORDINATES', 'Coordonnees imbriquees attendues');
    return value.map((item, index) => this.coordinates(item, depth - 1, `${path}[${index}]`));
  }

  position(value, path) {
    if (!Array.isArray(value) || value.length < 2 || value.length > this.maxDimensions) this.fail(path, 'INVALID_POSITION', `Une position contient entre 2 et ${this.maxDimensions} nombres`);
    let output = value;
    if (!value.every(Number.isFinite) && this.repairPolygons) {
      const converted = value.map((component) => typeof component === 'string' && component.trim() !== '' ? Number(component) : component);
      if (converted.every(Number.isFinite)) {
        output = converted;
        this.stats.repairedPositions += 1;
        this.warnAggregated({ path, code: 'NUMERIC_COORDINATE_COERCED', message: 'Coordonnees numeriques textuelles converties explicitement en nombres' });
      }
    }
    if (!output.every(Number.isFinite)) this.fail(path, 'INVALID_NUMBER', 'Les coordonnees doivent etre finies');
    if (output[0] < -180 || output[0] > 180 || output[1] < -90 || output[1] > 90) {
      const epsilon = 1e-7;
      const closeToRange = output[0] >= -180 - epsilon && output[0] <= 180 + epsilon && output[1] >= -90 - epsilon && output[1] <= 90 + epsilon;
      if (!this.repairPolygons || !closeToRange) this.fail(path, 'OUT_OF_RANGE', 'Longitude ou latitude hors limites');
      output = [...output];
      output[0] = Math.max(-180, Math.min(180, output[0]));
      output[1] = Math.max(-90, Math.min(90, output[1]));
      this.stats.repairedPositions += 1;
      this.warnAggregated({ path, code: 'COORDINATE_CLAMPED', message: 'Tres faibles depassements de longitude/latitude corriges explicitement' });
    }
    this.positionCount += 1;
    if (this.positionCount > this.maxPositions) {
      throw new GeoJSONValidationError('Limite globale de positions GeoJSON atteinte', {
        path, code: 'MAX_POSITIONS', maxPositions: this.maxPositions, positionCount: this.positionCount,
      });
    }
    if (output.length > 3 && !this.reportedExtraDimensions) {
      this.reportedExtraDimensions = true;
      this.warn({ path, code: 'EXTRA_DIMENSIONS', message: 'Dimensions supplementaires XYZM validees et conservees' });
    }
    return [...output];
  }

  polygonCoordinates(value, path) {
    if (!Array.isArray(value) || !value.length) this.fail(path, 'EMPTY_POLYGON', 'Un Polygon doit contenir au moins un anneau');
    const rings = [];
    for (let index = 0; index < value.length; index += 1) {
      try {
        rings.push(this.readRing(value[index], `${path}[${index}]`));
      } catch (error) {
        if (!this.canRepair(error)) throw error;
        this.stats.droppedRings += 1;
        this.warn({ path: error.context.path, code: 'RING_DROPPED', message: `Anneau invalide ignore: ${error.message}` });
      }
    }
    if (rings.length) return rings;
    this.stats.droppedPolygons += 1;
    this.warn({ path, code: 'POLYGON_DROPPED', message: 'Polygon sans anneau valide ignore' });
    return null;
  }

  polygonParts(rings, path) {
    if (!this.repairPolygons) return [rings];
    const classified = classifyPolygonRings(rings);
    this.stats.duplicateRings += classified.duplicateCount;
    this.stats.promotedPolygons += classified.promotedOuterCount;
    if (classified.duplicateCount) this.warn({ path, code: 'DUPLICATE_RINGS_DROPPED', message: `${classified.duplicateCount} anneau(x) duplique(s) ignore(s)` });
    if (classified.promotedOuterCount) this.warn({ path, code: 'DISJOINT_RINGS_PROMOTED', message: `${classified.promotedOuterCount} contour(s) disjoint(s) converti(s) en MultiPolygon` });
    return classified.polygons;
  }

  readRing(value, path) {
    if (!Array.isArray(value)) this.fail(path, 'INVALID_RING', 'Un anneau doit etre un tableau');
    const positions = [];
    value.forEach((item, index) => {
      try {
        positions.push(this.position(item, `${path}[${index}]`));
      } catch (error) {
        if (!this.canRepair(error)) throw error;
        this.stats.droppedPositions += 1;
        this.warn({ path: error.context.path, code: 'POSITION_DROPPED', message: `Position invalide ignoree: ${error.message}` });
      }
    });
    return this.linearRing(positions, path);
  }

  linearRing(input, path) {
    if (!Array.isArray(input)) this.fail(path, 'INVALID_RING', 'Un anneau doit etre un tableau');
    const ring = [];
    for (const position of input) {
      const previous = ring.at(-1);
      if (!previous || previous[0] !== position[0] || previous[1] !== position[1]) ring.push(position);
    }
    if (ring.length < 3) this.fail(path, 'INVALID_RING_SIZE', 'Un anneau doit contenir au moins trois sommets distincts');
    const first = ring[0]; const last = ring.at(-1);
    if (first[0] !== last[0] || first[1] !== last[1]) {
      if (!this.repairRings) this.fail(path, 'UNCLOSED_RING', 'Un anneau GeoJSON doit etre ferme');
      ring.push([...first]);
      this.stats.repairedRings += 1;
      this.warn({ path, code: 'RING_CLOSED', message: 'Anneau ouvert ferme explicitement pendant le chargement' });
    }
    if (ring.length < 4) this.fail(path, 'INVALID_RING_SIZE', 'Un anneau ferme doit contenir au moins quatre positions');
    let area = 0;
    for (let index = 1; index < ring.length; index += 1) area += ring[index - 1][0] * ring[index][1] - ring[index][0] * ring[index - 1][1];
    if (Math.abs(area) <= Number.EPSILON) {
      const origin = ring[0];
      const hasSurface = ring.slice(1, -1).some((point, index, points) => {
        const next = points[index + 1] ?? ring[1];
        return Math.abs((point[0] - origin[0]) * (next[1] - origin[1]) - (point[1] - origin[1]) * (next[0] - origin[0])) > Number.EPSILON;
      });
      if (!this.repairPolygons || !hasSurface) this.fail(path, 'DEGENERATE_RING', 'Un anneau ne peut pas avoir une aire nulle');
      this.warn({ path, code: 'SELF_INTERSECTION_KEPT', message: 'Anneau potentiellement auto-intersecte conserve en mode compatibilite' });
    }
    return ring;
  }

  canRepair(error) {
    return this.repairPolygons && error instanceof GeoJSONValidationError && error.context.code !== 'MAX_POSITIONS';
  }

  warn(warning) {
    this.warningCount += 1;
    if (this.warnings.length < this.maxWarnings) this.warnings.push(warning);
    else this.stats.suppressedWarnings += 1;
  }

  warnAggregated(warning, occurrences = 1) {
    this.warningCount += occurrences;
    const existing = this.aggregatedWarnings.get(warning.code);
    if (existing) {
      existing.occurrences += occurrences;
      existing.message = `${existing.baseMessage} (${existing.occurrences} occurrences)`;
      return;
    }
    const stored = { ...warning, baseMessage: warning.message, occurrences };
    if (occurrences > 1) stored.message = `${stored.baseMessage} (${occurrences} occurrences)`;
    this.aggregatedWarnings.set(warning.code, stored);
    if (this.warnings.length < this.maxWarnings) this.warnings.push(stored);
    else this.stats.suppressedWarnings += 1;
  }

  fail(path, code, message) { throw new GeoJSONValidationError(message, { path, code }); }
}

export function asFeatureCollection(data) {
  if (data.type === 'FeatureCollection') return data;
  if (data.type === 'Feature') return { type: 'FeatureCollection', features: [data] };
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: null, geometry: data }] };
}