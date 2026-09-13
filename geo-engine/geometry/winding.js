export function signedRingArea(ring) {
  let area = 0;
  for (let index = 0; index < ring.length - 1; index += 1) area += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  return area / 2;
}

function orientRing(ring, counterClockwise) {
  const shouldReverse = counterClockwise ? signedRingArea(ring) < 0 : signedRingArea(ring) > 0;
  return { ring: shouldReverse ? ring.slice().reverse() : ring, changed: shouldReverse };
}

function normalizePolygon(rings) {
  let changed = 0;
  const coordinates = rings.map((ring, index) => {
    const result = orientRing(ring, index === 0);
    if (result.changed) changed += 1;
    return result.ring;
  });
  return { coordinates, changed };
}

export function normalizeGeometryWinding(geometry) {
  if (geometry.type === 'Polygon') {
    const result = normalizePolygon(geometry.coordinates);
    return { geometry: { ...geometry, coordinates: result.coordinates }, changed: result.changed };
  }
  if (geometry.type === 'MultiPolygon') {
    let changed = 0;
    const coordinates = geometry.coordinates.map((polygon) => {
      const result = normalizePolygon(polygon); changed += result.changed; return result.coordinates;
    });
    return { geometry: { ...geometry, coordinates }, changed };
  }
  if (geometry.type === 'GeometryCollection') {
    let changed = 0;
    const geometries = geometry.geometries.map((child) => {
      const result = normalizeGeometryWinding(child); changed += result.changed; return result.geometry;
    });
    return { geometry: { ...geometry, geometries }, changed };
  }
  return { geometry, changed: 0 };
}