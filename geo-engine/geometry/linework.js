/**
 * Utilities shared by the road network debugger and the renderer.
 *
 * GeoJSON stores a LineString as one array and a MultiLineString as an
 * array of arrays. Keeping references to those arrays (instead of copying
 * them) is intentional: the vertex editor can move a projected coordinate
 * in place and the next render immediately reflects the change.
 */

export function isClosedLine(path, tolerance = 1e-8) {
  if (!Array.isArray(path) || path.length < 4) return false;
  const first = path[0];
  const last = path[path.length - 1];
  return Boolean(first && last)
    && Math.hypot((first[0] ?? 0) - (last[0] ?? 0), (first[1] ?? 0) - (last[1] ?? 0)) <= tolerance;
}

export function collectLinePaths(geometry, prefix = '0', output = []) {
  if (!geometry) return output;
  if (geometry.type === 'LineString') {
    output.push({
      coordinates: geometry.coordinates,
      pathKey: prefix,
      closed: isClosedLine(geometry.coordinates),
    });
    return output;
  }
  if (geometry.type === 'MultiLineString') {
    geometry.coordinates.forEach((coordinates, index) => {
      output.push({ coordinates, pathKey: `${prefix}.l${index}`, closed: isClosedLine(coordinates) });
    });
    return output;
  }
  if (geometry.type === 'GeometryCollection') {
    geometry.geometries.forEach((child, index) => collectLinePaths(child, `${prefix}.g${index}`, output));
  }
  return output;
}

export function collectFeatureLinePaths(item) {
  const featureId = String(item?.id ?? 'feature');
  const properties = item?.feature?.properties ?? {};
  const paths = collectLinePaths(item?.geometry);
  // Some GeoJSON exports model a roundabout as a Polygon instead of a closed
  // road LineString. Expose its outer ring to the junction analyser without
  // treating every ordinary polygon as a road.
  const isRoundabout = properties.junction === 'roundabout' || properties.roundabout === true;
  if (!paths.length && isRoundabout) {
    const geometry = item?.geometry;
    const rings = geometry?.type === 'Polygon'
      ? [geometry.coordinates[0]]
      : geometry?.type === 'MultiPolygon'
        ? geometry.coordinates.map((polygon) => polygon[0])
        : [];
    rings.filter(Boolean).forEach((coordinates, index) => paths.push({ coordinates, pathKey: `roundabout.${index}`, closed: isClosedLine(coordinates) }));
  }
  return paths.map((path) => ({
    ...path,
    featureId,
    itemId: item?.id,
    feature: item?.feature,
    roundabout: path.closed || isRoundabout,
  }));
}

export function linePathVertexKey(path, index) {
  return `${path.featureId}:${path.pathKey}:${index}`;
}

export function collectEditableVertices(items, options = {}) {
  const soloId = options.soloId === undefined || options.soloId === null ? null : String(options.soloId);
  const vertices = [];
  for (const item of items ?? []) {
    if (soloId !== null && String(item.id) !== soloId) continue;
    for (const path of collectFeatureLinePaths(item)) {
      path.coordinates.forEach((coordinate, index) => {
        if (!Array.isArray(coordinate) || coordinate.length < 2) return;
        vertices.push({
          ...path,
          coordinate,
          index,
          key: linePathVertexKey(path, index),
          point: { x: coordinate[0], y: coordinate[1] },
        });
      });
    }
  }
  return vertices;
}
