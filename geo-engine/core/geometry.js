import { createBBox, expandBBox } from './bbox.js';

export function geometryPositionGroups(geometry) {
  switch (geometry.type) {
    case 'Point': return [[[geometry.coordinates]]];
    case 'MultiPoint': return geometry.coordinates.map((point) => [[point]]);
    case 'LineString': return [[geometry.coordinates]];
    case 'MultiLineString': return [geometry.coordinates];
    case 'Polygon': return [geometry.coordinates];
    case 'MultiPolygon': return geometry.coordinates;
    case 'PolyhedralSurface':
    case 'TIN': return geometry.coordinates;
    case 'GeometryCollection': return geometry.geometries.flatMap(geometryPositionGroups);
    default: return [];
  }
}

export function collectionWorldBounds(collection, projection) {
  const bounds = createBBox();
  for (const feature of collection.features) {
    if (!feature.geometry) continue;
    for (const [lon, lat] of geometryPositionGroups(feature.geometry).flat(2)) {
      const point = projection.forward(lon, lat);
      expandBBox(bounds, point.x, point.y);
    }
  }
  return bounds;
}