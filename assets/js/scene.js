import { geometryPositionGroups } from '../../geo-engine/core/geometry.js';
import { simplifyLine, simplifyRing } from '../../geo-engine/geometry/simplify.js';
import { clipLine, clipPolygon } from '../../geo-engine/geometry/clip.js';
import { buildGroundGrid } from '../../geo-engine/render/grid3d.js';

const lineStyleFor = (feature, zoom) => {
  const roadClass = feature.properties?.routeClass;
  let color = '#7a8a86'; let baseWidth = .8;
  if (roadClass === 'primary' || roadClass === 'route-nationale') { color = '#e8b86a'; baseWidth = 2.2; }
  else if (roadClass === 'secondary' || roadClass === 'route-wilaya') { color = '#c9925a'; baseWidth = 1.4; }
  else if (roadClass === 'route') { color = '#a9a06f'; baseWidth = 1.1; }
  const zoomFactor = Math.max(.6, Math.min(1.6, zoom / 8));
  return { stroke: color, strokeOpacity: .85, width: baseWidth * zoomFactor };
};

const styleFor = (feature, zoom, renderType) => {
  const kind = feature.properties?.kind;
  if (kind === 'country') return { fill: '#163d42', fillOpacity: .92, stroke: '#68d7bd', strokeOpacity: .9, width: 1.4 };
  if (renderType === 'line') return lineStyleFor(feature, zoom);
  return { fill: '#f5d99c', stroke: '#09252a', strokeWidth: 1.5, radius: 3.5 };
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

export function buildScene(cache, camera, options, marginRatio = 0) {
  const primitives = [];
  const bounds = viewportBounds(camera);
  const marginXWorld = (camera.width * marginRatio) / camera.scale;
  const marginYWorld = (camera.height * marginRatio) / camera.scale;
  const searchBounds = marginRatio
    ? { minX: bounds.minX - marginXWorld, minY: bounds.minY - marginYWorld, maxX: bounds.maxX + marginXWorld, maxY: bounds.maxY + marginYWorld }
    : bounds;
  const candidates = cache.search(searchBounds);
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
        paths = group.map((path) => path.map((point) => camera.worldToScreen({ x: point[0], y: point[1] })));
      } else if (type === 'line') {
        for (const path of group) {
          const simplified = simplifyLine(path, tolerance).map((point) => {
            const screen = camera.worldToScreen({ x: point[0], y: point[1] });
            return [screen.x, screen.y];
          });
          paths.push(...clipLine(simplified, screenBounds).map((line) => line.map(([x, y]) => ({ x, y }))));
        }
      } else {
        paths = group.map((ring) => (options.simplifyPolygons ? simplifyRing(ring, tolerance) : ring).map((point) => {
          const screen = camera.worldToScreen({ x: point[0], y: point[1] });
          return [screen.x, screen.y];
        })).map((ring) => {
          const output = options.clipPolygons ? clipPolygon(ring, screenBounds) : ring;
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
    appendGeometry(item.geometry, item.feature);
    if (primitives.length > before) renderedFeatures += 1;
  }
  return {
    width: camera.width, height: camera.height, background: '#071d22', primitives,
    labelDensity: options.labelDensity ?? 1,
    marginXPx, marginYPx,
    stats: { totalFeatures: cache.features.length, candidates: candidates.length, culled: Math.max(0, cache.features.length - candidates.length), renderedFeatures, primitives: primitives.length, paths: renderedPaths, positions: renderedPositions },
  };
}

export function build3DScene(cache) {
  const features = cache.features.filter((item) => item.geometry?.type === 'PolyhedralSurface' || item.geometry?.type === 'TIN');
  const counts = { PolyhedralSurface: 0, TIN: 0 };
  features.forEach((item) => { counts[item.geometry.type] += 1; });
  const grid = buildGroundGrid();
  return { version: cache.version, features, grid, counts, elevationExaggeration: .18, stats: { totalFeatures: cache.features.length, surfaceFeatures: features.length, polyhedralFeatures: counts.PolyhedralSurface, tinFeatures: counts.TIN, gridTriangles: grid.triangles, triangles: 0, vertices: 0 } };
}
