const inside = (point, edge, bounds) => {
  if (edge === 0) return point[0] >= bounds.minX;
  if (edge === 1) return point[0] <= bounds.maxX;
  if (edge === 2) return point[1] >= bounds.minY;
  return point[1] <= bounds.maxY;
};

const intersection = (a, b, edge, bounds) => {
  if (edge < 2) {
    const x = edge === 0 ? bounds.minX : bounds.maxX;
    const t = (x - a[0]) / (b[0] - a[0]);
    return [x, a[1] + (b[1] - a[1]) * t];
  }
  const y = edge === 2 ? bounds.minY : bounds.maxY;
  const t = (y - a[1]) / (b[1] - a[1]);
  return [a[0] + (b[0] - a[0]) * t, y];
};

export function clipPolygon(ring, bounds) {
  let output = ring.slice();
  for (let edge = 0; edge < 4 && output.length; edge += 1) {
    const input = output; output = [];
    let previous = input.at(-1);
    for (const current of input) {
      const currentInside = inside(current, edge, bounds);
      const previousInside = inside(previous, edge, bounds);
      if (currentInside) {
        if (!previousInside) output.push(intersection(previous, current, edge, bounds));
        output.push(current);
      } else if (previousInside) output.push(intersection(previous, current, edge, bounds));
      previous = current;
    }
  }
  return output;
}

function code(point, bounds) {
  let value = 0;
  if (point[0] < bounds.minX) value |= 1; else if (point[0] > bounds.maxX) value |= 2;
  if (point[1] < bounds.minY) value |= 4; else if (point[1] > bounds.maxY) value |= 8;
  return value;
}

function pointInBounds(point, bounds) {
  return point[0] >= bounds.minX && point[0] <= bounds.maxX && point[1] >= bounds.minY && point[1] <= bounds.maxY;
}

/**
 * Clippe une geometrie projetee (tableau de positions [x, y, z?]) a une bbox.
 * Retourne la geometrie (clipee) ou null si plus rien ne survit.
 * Une LineString peut se decomposer en MultiLineString dans une meme tuile
 * (segments discontigus a l'interieur de la bbox).
 */
export function clipGeometry(geometry, bounds) {
  if (!geometry) return null;
  switch (geometry.type) {
    case 'Point':
      return pointInBounds(geometry.coordinates, bounds) ? geometry : null;
    case 'MultiPoint': {
      const kept = geometry.coordinates.filter((point) => pointInBounds(point, bounds));
      return kept.length ? { type: 'MultiPoint', coordinates: kept } : null;
    }
    case 'LineString': {
      const paths = clipLine(geometry.coordinates, bounds);
      if (!paths.length) return null;
      if (paths.length === 1) return { type: 'LineString', coordinates: paths[0] };
      return { type: 'MultiLineString', coordinates: paths };
    }
    case 'MultiLineString': {
      const kept = [];
      for (const line of geometry.coordinates) {
        for (const path of clipLine(line, bounds)) kept.push(path);
      }
      return kept.length ? { type: 'MultiLineString', coordinates: kept } : null;
    }
    case 'Polygon': {
      const rings = geometry.coordinates.map((ring) => clipPolygon(ring, bounds)).filter((ring) => ring.length >= 4);
      return rings.length ? { type: 'Polygon', coordinates: rings } : null;
    }
    case 'MultiPolygon': {
      const kept = geometry.coordinates
        .map((rings) => rings.map((ring) => clipPolygon(ring, bounds)).filter((ring) => ring.length >= 4))
        .filter((rings) => rings.length);
      return kept.length ? { type: 'MultiPolygon', coordinates: kept } : null;
    }
    case 'GeometryCollection': {
      const kept = geometry.geometries.map((child) => clipGeometry(child, bounds)).filter(Boolean);
      return kept.length ? { type: 'GeometryCollection', geometries: kept } : null;
    }
    default:
      return geometry;
  }
}

export function clipLine(points, bounds) {
  const paths = []; let path = [];
  for (let i = 1; i < points.length; i += 1) {
    let a = [...points[i - 1]]; let b = [...points[i]]; let aCode = code(a, bounds); let bCode = code(b, bounds); let accepted = false;
    while (true) {
      if (!(aCode | bCode)) { accepted = true; break; }
      if (aCode & bCode) break;
      const out = aCode || bCode; let point;
      if (out & 8) point = [a[0] + (b[0] - a[0]) * (bounds.maxY - a[1]) / (b[1] - a[1]), bounds.maxY];
      else if (out & 4) point = [a[0] + (b[0] - a[0]) * (bounds.minY - a[1]) / (b[1] - a[1]), bounds.minY];
      else if (out & 2) point = [bounds.maxX, a[1] + (b[1] - a[1]) * (bounds.maxX - a[0]) / (b[0] - a[0])];
      else point = [bounds.minX, a[1] + (b[1] - a[1]) * (bounds.minX - a[0]) / (b[0] - a[0])];
      if (out === aCode) { a = point; aCode = code(a, bounds); } else { b = point; bCode = code(b, bounds); }
    }
    if (accepted) {
      if (!path.length || path.at(-1)[0] !== a[0] || path.at(-1)[1] !== a[1]) path.push(a);
      path.push(b);
    } else if (path.length) { paths.push(path); path = []; }
  }
  if (path.length) paths.push(path);
  return paths;
}