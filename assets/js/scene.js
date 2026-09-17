import { geometryPositionGroups } from '../../geo-engine/core/geometry.js';
import { simplifyLine, simplifyRing } from '../../geo-engine/geometry/simplify.js';
import { clipLine, clipPolygon } from '../../geo-engine/geometry/clip.js';
import { buildGroundGrid } from '../../geo-engine/render/grid3d.js';
import { findLineJunctions } from '../../geo-engine/geometry/junctions.js';
import { collectFeatureLinePaths, linePathVertexKey } from '../../geo-engine/geometry/linework.js';

const lineStyleFor = (feature, zoom) => {
  const properties = feature.properties ?? {};
  const roadClass = properties.routeClass;
  const highway = properties.highway;
  let color = '#7a8a86'; let baseWidth = .8;
  if (['primary', 'route-nationale'].includes(roadClass) || ['motorway', 'trunk', 'primary', 'motorway_link', 'trunk_link', 'primary_link'].includes(highway)) { color = '#e8b86a'; baseWidth = 2.2; }
  else if (['secondary', 'route-wilaya'].includes(roadClass) || ['secondary', 'tertiary', 'secondary_link', 'tertiary_link'].includes(highway)) { color = '#c9925a'; baseWidth = 1.4; }
  else if (roadClass === 'route' || highway) { color = '#a9a06f'; baseWidth = 1.1; }
  const zoomFactor = Math.max(.6, Math.min(1.6, zoom / 8));
  return { stroke: color, strokeOpacity: .88, width: baseWidth * zoomFactor };
};

const styleFor = (feature, zoom, renderType) => {
  const kind = feature.properties?.kind;
  if (kind === 'country') return { fill: '#163d42', fillOpacity: .92, stroke: '#68d7bd', strokeOpacity: .9, width: 1.4 };
  if (renderType === 'line') return lineStyleFor(feature, zoom);
  return { fill: '#f5d99c', fillOpacity: .95, stroke: '#09252a', strokeWidth: 1.5, radius: 3.5 };
};

const primitiveType = (type) => {
  if (type === 'Point' || type === 'MultiPoint') return 'circle';
  if (type === 'LineString' || type === 'MultiLineString') return 'line';
  if (type === 'Polygon' || type === 'MultiPolygon') return 'polygon';
  return null;
};

const viewportBounds = (camera) => {
  const a = camera.screenToWorld({ x: 0, y: camera.height });
  const b = camera.screenToWorld({ x: camera.width, y: 0 });
  return { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y };
};

function lineCandidates(candidates, options) {
  return candidates.filter((item) => {
    if (!item.geometry || options.lines === false || options.routes === false) return false;
    return collectFeatureLinePaths(item).length > 0;
  });
}

function pointOnScreen(camera, coordinate) {
  return camera.worldToScreen({ x: coordinate[0], y: coordinate[1] });
}

function appendNetworkDebug(primitives, lineItems, camera, options, screenBounds) {
  if (!lineItems.length) return { junctions: 0, vertices: 0, stats: null };
  const analysis = findLineJunctions(lineItems, {
    tolerance: Math.max(1e-7, (options.junctionTolerancePx ?? 7) / camera.scale),
    maxIntersections: options.maxJunctions ?? 5000,
  });
  let vertexCount = 0;
  let junctionCount = 0;

  if (options.junctions !== false) {
    const colors = { join: '#63d9bf', crossing: '#f16b5f', roundabout: '#f0b86a' };
    analysis.junctions.forEach((junction) => {
      const point = camera.worldToScreen(junction);
      if (point.x < screenBounds.minX || point.y < screenBounds.minY || point.x > screenBounds.maxX || point.y > screenBounds.maxY) return;
      const color = colors[junction.kind] ?? colors.join;
      // A translucent halo makes attachment points readable over dense OSM
      // roads; the smaller ring carries the actual junction classification.
      primitives.push({
        type: 'circle', paths: [[{ x: point.x, y: point.y }]],
        style: { fill: color, fillOpacity: .15, stroke: color, strokeOpacity: .35, strokeWidth: 1, radius: 8 },
        label: '', meta: { role: 'junction-halo', kind: junction.kind },
      });
      primitives.push({
        type: 'circle', paths: [[{ x: point.x, y: point.y }]],
        style: { fill: color, fillOpacity: .96, stroke: '#071d22', strokeOpacity: .95, strokeWidth: 1.5, radius: junction.kind === 'roundabout' ? 4.8 : 4 },
        label: '', meta: { role: 'junction', kind: junction.kind, featureIds: junction.featureIds },
      });
      junctionCount += 1;
    });
  }

  if (options.vertices !== false) {
    lineItems.forEach((item) => collectFeatureLinePaths(item).forEach((path) => {
      path.coordinates.forEach((coordinate, index) => {
        if (!coordinate || coordinate.length < 2) return;
        // The final coordinate of a closed OSM way is the same as the first;
        // one handle is enough, while the editor updates both coordinates.
        if (path.closed && index === path.coordinates.length - 1) return;
        const point = pointOnScreen(camera, coordinate);
        if (point.x < screenBounds.minX || point.y < screenBounds.minY || point.x > screenBounds.maxX || point.y > screenBounds.maxY) return;
        const key = linePathVertexKey(path, index);
        const selected = options.selectedVertexKey === key;
        primitives.push({
          type: 'circle', paths: [[point]],
          style: selected
            ? { fill: '#f5d99c', fillOpacity: 1, stroke: '#f16b5f', strokeOpacity: 1, strokeWidth: 2, radius: 4.8 }
            : { fill: '#0b2a2e', fillOpacity: .98, stroke: '#8affc1', strokeOpacity: .9, strokeWidth: 1.1, radius: 2.8 },
          label: '', meta: { role: 'vertex', key, featureId: path.featureId, pathKey: path.pathKey, index },
        });
        vertexCount += 1;
      });
    }));
  }
  return { junctions: junctionCount, vertices: vertexCount, stats: analysis.stats };
}

export function buildScene(cache, camera, options, marginRatio = 0) {
  const primitives = [];
  const bounds = viewportBounds(camera);
  const marginXWorld = (camera.width * marginRatio) / camera.scale;
  const marginYWorld = (camera.height * marginRatio) / camera.scale;
  const searchBounds = marginRatio
    ? { minX: bounds.minX - marginXWorld, minY: bounds.minY - marginYWorld, maxX: bounds.maxX + marginXWorld, maxY: bounds.maxY + marginYWorld }
    : bounds;
  const candidates = cache.search(searchBounds).filter((item) => options.solo !== true || options.soloId === null || options.soloId === undefined || String(item.id) === String(options.soloId));
  const marginXPx = camera.width * marginRatio;
  const marginYPx = camera.height * marginRatio;
  const screenBounds = { minX: -2 - marginXPx, minY: -2 - marginYPx, maxX: camera.width + 2 + marginXPx, maxY: camera.height + 2 + marginYPx };
  const tolerance = (options.simplifyTolerancePx ?? .7) / camera.scale;
  let renderedFeatures = 0;
  let renderedPaths = 0;
  let renderedPositions = 0;

  const appendGeometry = (geometry, feature) => {
    if (geometry.type === 'GeometryCollection') {
      if (options.collections === false) return;
      geometry.geometries.forEach((child) => appendGeometry(child, feature));
      return;
    }
    const kind = feature.properties?.kind;
    if (kind === 'city' && !options.cities) return;
    const type = primitiveType(geometry.type);
    if (type === 'circle' && options.points === false) return;
    if (type === 'line' && options.lines === false) return;
    if (type === 'polygon' && options.surfaces === false) return;
    if (!type || (type === 'line' && !options.routes)) return;
    for (const group of geometryPositionGroups(geometry)) {
      let paths = [];
      if (type === 'circle') {
        paths = group.map((path) => path.map((point) => pointOnScreen(camera, point)));
      } else if (type === 'line') {
        for (const path of group) {
          const simplified = simplifyLine(path, tolerance).map((point) => pointOnScreen(camera, point));
          paths.push(...clipLine(simplified.map(({ x, y }) => [x, y]), screenBounds).map((line) => line.map(([x, y]) => ({ x, y }))));
        }
      } else {
        paths = group.map((ring) => (options.simplifyPolygons ? simplifyRing(ring, tolerance) : ring).map((point) => pointOnScreen(camera, point))).map((ring) => {
          const output = options.clipPolygons ? clipPolygon(ring.map(({ x, y }) => [x, y]), screenBounds) : ring.map(({ x, y }) => [x, y]);
          return output.map(([x, y]) => ({ x, y }));
        }).filter((ring) => ring.length >= 3);
      }
      if (paths.length) {
        primitives.push({ type, paths, style: styleFor(feature, camera.zoom, type), label: options.labels ? String(feature.properties?.name ?? '') : '' });
        renderedPaths += paths.length;
        paths.forEach((path) => { renderedPositions += path.length; });
      }
    }
  };

  for (const item of candidates) {
    if (!item.geometry) continue;
    const before = primitives.length;
    appendGeometry(item.geometry, item.feature ?? { properties: null });
    if (primitives.length > before) renderedFeatures += 1;
  }

  const network = appendNetworkDebug(primitives, lineCandidates(candidates, options), camera, options, screenBounds);
  return {
    width: camera.width,
    height: camera.height,
    background: '#071d22',
    primitives,
    labelDensity: options.labelDensity ?? 1,
    marginXPx,
    marginYPx,
    stats: {
      totalFeatures: cache.features.length,
      candidates: candidates.length,
      culled: Math.max(0, cache.features.length - candidates.length),
      renderedFeatures,
      primitives: primitives.length,
      paths: renderedPaths,
      positions: renderedPositions,
      junctions: network.junctions,
      vertices: network.vertices,
      junctionStats: network.stats,
    },
  };
}

export function build3DScene(cache) {
  const features = cache.features.filter((item) => item.geometry?.type === 'PolyhedralSurface' || item.geometry?.type === 'TIN');
  const counts = { PolyhedralSurface: 0, TIN: 0 };
  features.forEach((item) => { counts[item.geometry.type] += 1; });
  const grid = buildGroundGrid();
  return { version: cache.version, features, grid, counts, elevationExaggeration: .18, stats: { totalFeatures: cache.features.length, surfaceFeatures: features.length, polyhedralFeatures: counts.PolyhedralSurface, tinFeatures: counts.TIN, gridTriangles: grid.triangles, triangles: 0, vertices: 0 } };
}
