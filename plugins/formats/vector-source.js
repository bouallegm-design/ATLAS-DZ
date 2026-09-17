import { GeoEngineError } from '../../geo-engine/core/errors.js';

const xmlLocalName = (node) => String(node?.localName ?? node?.nodeName ?? '').split(':').pop();
const children = (node, name) => Array.from(node?.children ?? []).filter((child) => xmlLocalName(child) === name);
const descendants = (root, name) => Array.from(root?.getElementsByTagName?.('*') ?? []).filter((node) => xmlLocalName(node) === name);
const firstChild = (node, name) => children(node, name)[0] ?? null;
const textOf = (node, name) => firstChild(node, name)?.textContent?.trim() ?? '';

function parserError(document) {
  return descendants(document, 'parsererror')[0] ?? null;
}

function parseXml(text, format) {
  if (typeof DOMParser === 'undefined') throw new GeoEngineError(`Le navigateur ne sait pas lire le XML ${format.toUpperCase()}`, { code: 'XML_PARSER_UNAVAILABLE', format });
  const document = new DOMParser().parseFromString(text, 'application/xml');
  const error = parserError(document);
  if (error) throw new GeoEngineError(`XML ${format.toUpperCase()} invalide: ${error.textContent?.trim() || 'erreur de syntaxe'}`, { code: 'INVALID_XML', format });
  return document;
}

function numberAttribute(node, name) {
  const raw = node?.getAttribute?.(name);
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function tagsFor(node) {
  const tags = {};
  children(node, 'tag').forEach((tag) => {
    const key = tag.getAttribute('k');
    if (key) tags[key] = tag.getAttribute('v') ?? '';
  });
  return tags;
}

function osmRouteClass(tags) {
  const highway = tags.highway;
  if (['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link'].includes(highway)) return 'primary';
  if (['secondary', 'secondary_link', 'tertiary', 'tertiary_link'].includes(highway)) return 'secondary';
  if (highway) return 'route';
  return tags.route ? 'route' : 'route-osm';
}

function featureProperties(name, properties = {}) {
  return {
    name,
    kind: properties.kind ?? 'route',
    source: properties.source ?? 'import',
    routeClass: properties.routeClass ?? 'route',
    ...properties,
  };
}

function parseOsm(text) {
  const document = parseXml(text, 'osm');
  const nodes = new Map();
  descendants(document, 'node').forEach((node) => {
    const id = node.getAttribute('id');
    const lon = numberAttribute(node, 'lon');
    const lat = numberAttribute(node, 'lat');
    if (id === null || lon === null || lat === null) return;
    const tags = tagsFor(node);
    nodes.set(id, { coordinates: [lon, lat], tags });
  });

  const features = [];
  descendants(document, 'way').forEach((way, index) => {
    const refs = children(way, 'nd').map((nd) => nd.getAttribute('ref')).filter(Boolean);
    const coordinates = refs.map((ref) => nodes.get(ref)?.coordinates).filter(Boolean);
    if (coordinates.length < 2) return;
    const tags = tagsFor(way);
    const closed = coordinates.length > 3
      && coordinates[0][0] === coordinates.at(-1)[0]
      && coordinates[0][1] === coordinates.at(-1)[1];
    const areaWay = closed && !tags.highway && (tags.building || tags.landuse || tags.natural || tags.leisure || tags.water);
    const name = tags.name || tags.ref || `OSM way ${way.getAttribute('id') || index + 1}`;
    const properties = featureProperties(name, {
      ...tags,
      kind: areaWay ? 'area' : 'route',
      source: 'osm',
      osmType: 'way',
      osmId: way.getAttribute('id') ?? String(index),
      routeClass: osmRouteClass(tags),
      ...(tags.junction === 'roundabout' ? { roundabout: true } : {}),
    });
    features.push({
      type: 'Feature',
      id: way.getAttribute('id') ?? `way-${index}`,
      properties,
      geometry: areaWay ? { type: 'Polygon', coordinates: [coordinates] } : { type: 'LineString', coordinates },
    });
  });

  // Tagged nodes are useful anchors (traffic signals, shops, named places),
  // while untagged OSM nodes are only implementation details of a way.
  descendants(document, 'node').forEach((node, index) => {
    const id = node.getAttribute('id');
    const entry = id === null ? null : nodes.get(id);
    const tags = tagsFor(node);
    if (!entry || !Object.keys(tags).length) return;
    const name = tags.name || tags.ref || `OSM node ${id || index + 1}`;
    features.push({
      type: 'Feature', id: id ?? `node-${index}`, properties: featureProperties(name, {
        ...tags, kind: 'poi', source: 'osm', osmType: 'node', osmId: id ?? String(index), routeClass: 'point',
      }), geometry: { type: 'Point', coordinates: entry.coordinates },
    });
  });

  if (!features.length) throw new GeoEngineError('Aucun way ou nœud exploitable dans le fichier OSM', { code: 'EMPTY_OSM' });
  const relationCount = descendants(document, 'relation').length;
  const warnings = relationCount ? [{ code: 'OSM_RELATIONS_SKIPPED', path: '$.relation', message: `${relationCount} relation(s) OSM non routiere(s) ignoree(s); les ways et nodes restent charges.` }] : [];
  return { data: { type: 'FeatureCollection', features }, format: 'osm', warnings };
}

function gpxPoint(point) {
  const lon = numberAttribute(point, 'lon');
  const lat = numberAttribute(point, 'lat');
  if (lon === null || lat === null) return null;
  const elevationText = textOf(point, 'ele');
  const elevation = Number(elevationText);
  return elevationText !== '' && Number.isFinite(elevation) ? [lon, lat, elevation] : [lon, lat];
}

function gpxProperties(node, index, kind) {
  const name = textOf(node, 'name') || textOf(node, 'desc') || `${kind === 'track' ? 'Track' : 'Route'} GPX ${index + 1}`;
  return featureProperties(name, {
    source: 'gpx', kind: 'route', routeClass: 'route-gpx', gpxType: kind,
    ...(textOf(node, 'type') ? { routeType: textOf(node, 'type') } : {}),
  });
}

function parseGpx(text) {
  const document = parseXml(text, 'gpx');
  const features = [];
  descendants(document, 'trk').forEach((track, index) => {
    const segments = children(track, 'trkseg').map((segment) => children(segment, 'trkpt').map(gpxPoint).filter(Boolean)).filter((segment) => segment.length >= 2);
    if (!segments.length) return;
    const geometry = segments.length === 1 ? { type: 'LineString', coordinates: segments[0] } : { type: 'MultiLineString', coordinates: segments };
    features.push({ type: 'Feature', id: `trk-${index}`, properties: gpxProperties(track, index, 'track'), geometry });
  });
  descendants(document, 'rte').forEach((route, index) => {
    const coordinates = children(route, 'rtept').map(gpxPoint).filter(Boolean);
    if (coordinates.length < 2) return;
    features.push({ type: 'Feature', id: `rte-${index}`, properties: gpxProperties(route, index, 'route'), geometry: { type: 'LineString', coordinates } });
  });
  descendants(document, 'wpt').forEach((waypoint, index) => {
    const coordinate = gpxPoint(waypoint);
    if (!coordinate) return;
    const name = textOf(waypoint, 'name') || textOf(waypoint, 'desc') || `Waypoint GPX ${index + 1}`;
    features.push({ type: 'Feature', id: `wpt-${index}`, properties: featureProperties(name, { source: 'gpx', kind: 'poi', gpxType: 'waypoint', routeClass: 'point' }), geometry: { type: 'Point', coordinates: coordinate } });
  });
  if (!features.length) throw new GeoEngineError('Aucun track, route ou waypoint exploitable dans le fichier GPX', { code: 'EMPTY_GPX' });
  return { data: { type: 'FeatureCollection', features }, format: 'gpx', warnings: [] };
}

function coordinateText(text) {
  return text.trim().split(/\s+/).map((part) => {
    const values = part.split(',').map(Number);
    return values.length >= 2 && values.slice(0, 2).every(Number.isFinite) ? values : null;
  }).filter(Boolean);
}

function parseKml(text) {
  const document = parseXml(text, 'kml');
  const features = [];
  descendants(document, 'Placemark').forEach((placemark, index) => {
    const name = textOf(placemark, 'name') || `KML ${index + 1}`;
    const properties = featureProperties(name, { source: 'kml', kind: 'route', routeClass: 'route-kml' });
    const lineNodes = descendants(placemark, 'LineString');
    lineNodes.forEach((line, lineIndex) => {
      const coordinates = coordinateText(textOf(line, 'coordinates'));
      if (coordinates.length >= 2) features.push({ type: 'Feature', id: `kml-line-${index}-${lineIndex}`, properties, geometry: { type: 'LineString', coordinates } });
    });
    descendants(placemark, 'Point').forEach((point, pointIndex) => {
      const coordinates = coordinateText(textOf(point, 'coordinates'))[0];
      if (coordinates) features.push({ type: 'Feature', id: `kml-point-${index}-${pointIndex}`, properties: { ...properties, kind: 'poi', routeClass: 'point' }, geometry: { type: 'Point', coordinates } });
    });
    descendants(placemark, 'Polygon').forEach((polygon, polygonIndex) => {
      const outer = descendants(firstChild(polygon, 'outerBoundaryIs'), 'LinearRing')[0];
      const coordinates = outer ? coordinateText(textOf(outer, 'coordinates')) : [];
      if (coordinates.length >= 4) features.push({ type: 'Feature', id: `kml-polygon-${index}-${polygonIndex}`, properties: { ...properties, kind: 'area' }, geometry: { type: 'Polygon', coordinates: [coordinates] } });
    });
  });
  if (!features.length) throw new GeoEngineError('Aucune geometrie exploitable dans le fichier KML', { code: 'EMPTY_KML' });
  return { data: { type: 'FeatureCollection', features }, format: 'kml', warnings: [] };
}

function parseJsonLines(text) {
  const features = [];
  text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).forEach((line, index) => {
    let value;
    try { value = JSON.parse(line); } catch (error) { throw new GeoEngineError(`GeoJSONL invalide a la ligne ${index + 1}`, { code: 'INVALID_JSONL', line: index + 1, cause: String(error) }); }
    if (value.type === 'FeatureCollection') features.push(...(value.features ?? []));
    else if (value.type === 'Feature') features.push(value);
    else if (value.type) features.push({ type: 'Feature', properties: null, geometry: value });
  });
  if (!features.length) throw new GeoEngineError('Le fichier GeoJSONL ne contient aucune feature', { code: 'EMPTY_JSONL' });
  return { data: { type: 'FeatureCollection', features }, format: 'geojsonl', warnings: [] };
}

export function detectVectorFormat(name = '', text = '') {
  const lower = String(name).toLowerCase();
  if (/\.(gpx)$/.test(lower)) return 'gpx';
  if (/\.(osm|osm\.xml)$/.test(lower)) return 'osm';
  if (/\.(kml)$/.test(lower)) return 'kml';
  if (/\.(geojsonl|jsonl|ndjson)$/.test(lower)) return 'geojsonl';
  const trimmed = text.trimStart();
  if (trimmed.startsWith('<')) {
    if (/<(?:osm)(?:\s|>)/i.test(trimmed)) return 'osm';
    if (/<(?:gpx)(?:\s|>)/i.test(trimmed)) return 'gpx';
    if (/<(?:kml)(?:\s|>)/i.test(trimmed)) return 'kml';
  }
  return 'geojson';
}

export function parseVectorText(text, format = detectVectorFormat('', text)) {
  const normalizedText = String(text).replace(/^\uFEFF/, '');
  if (format === 'osm') return parseOsm(normalizedText);
  if (format === 'gpx') return parseGpx(normalizedText);
  if (format === 'kml') return parseKml(normalizedText);
  if (format === 'geojsonl') return parseJsonLines(normalizedText);
  let data;
  try { data = JSON.parse(normalizedText); } catch (error) { throw new GeoEngineError('JSON GeoJSON invalide', { code: 'INVALID_JSON', cause: String(error) }); }
  return { data, format: 'geojson', warnings: [] };
}
