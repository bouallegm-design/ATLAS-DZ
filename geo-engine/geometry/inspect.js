export function geometryContainsPolygon(geometry) {
  if (!geometry) return false;
  if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon' || geometry.type === 'PolyhedralSurface' || geometry.type === 'TIN') return true;
  return geometry.type === 'GeometryCollection' && geometry.geometries.some(geometryContainsPolygon);
}

export function geometryContains3D(geometry) {
  if (!geometry) return false;
  if (geometry.type === 'PolyhedralSurface' || geometry.type === 'TIN') return true;
  return geometry.type === 'GeometryCollection' && geometry.geometries.some(geometryContains3D);
}

export function collectionContainsPolygon(collection) {
  return collection.features.some((feature) => geometryContainsPolygon(feature.geometry));
}

function inspectGeometry(geometry, result) {
  if (!geometry) { result.null += 1; return; }
  result.types[geometry.type] = (result.types[geometry.type] ?? 0) + 1;
  if (geometry.type === 'Polygon') {
    result.polygonParts += 1;
    result.rings += geometry.coordinates.length;
  } else if (geometry.type === 'MultiPolygon') {
    result.polygonParts += geometry.coordinates.length;
    geometry.coordinates.forEach((polygon) => { result.rings += polygon.length; });
  } else if (geometry.type === 'PolyhedralSurface' || geometry.type === 'TIN') {
    result.surfaceFaces += geometry.coordinates.length;
    result.rings += geometry.coordinates.reduce((count, face) => count + face.length, 0);
    if (geometry.type === 'TIN') result.tinTriangles += geometry.coordinates.length;
  } else if (geometry.type === 'GeometryCollection') {
    geometry.geometries.forEach((child) => inspectGeometry(child, result));
  }
}

export function collectionGeometrySummary(collection) {
  const result = { types: {}, polygonParts: 0, rings: 0, null: 0, surfaceFaces: 0, tinTriangles: 0, has3D: false };
  collection.features.forEach((feature) => { inspectGeometry(feature.geometry, result); if (geometryContains3D(feature.geometry)) result.has3D = true; });
  return result;
}