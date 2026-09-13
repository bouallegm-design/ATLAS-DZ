function signedArea2D(points) {
  let area = 0;
  for (let i = 1; i < points.length; i += 1) area += points[i - 1][0] * points[i][1] - points[i][0] * points[i - 1][1];
  return area * 0.5;
}

function cross(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
function insideTriangle(a, b, c, p) {
  const c1 = cross(a, b, p); const c2 = cross(b, c, p); const c3 = cross(c, a, p);
  const hasNeg = c1 < -Number.EPSILON || c2 < -Number.EPSILON || c3 < -Number.EPSILON;
  const hasPos = c1 > Number.EPSILON || c2 > Number.EPSILON || c3 > Number.EPSILON;
  return !(hasNeg && hasPos);
}

function dominantAxis(points) {
  let nx = 0; let ny = 0; let nz = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = points[0]; const b = points[i]; const c = points[i + 1];
    const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = (b[2] ?? 0) - (a[2] ?? 0);
    const vx = c[0] - a[0]; const vy = c[1] - a[1]; const vz = (c[2] ?? 0) - (a[2] ?? 0);
    nx += uy * vz - uz * vy; ny += uz * vx - ux * vz; nz += ux * vy - uy * vx;
  }
  const ax = Math.abs(nx); const ay = Math.abs(ny); const az = Math.abs(nz);
  return ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
}

function projectPoint(point, axis) {
  if (axis === 0) return [point[1], point[2] ?? 0];
  if (axis === 1) return [point[0], point[2] ?? 0];
  return [point[0], point[1]];
}

export function triangulateRing(points) {
  if (!Array.isArray(points) || points.length < 4) return [];
  const ring = points.slice(0, -1);
  if (ring.length < 3) return [];
  const axis = dominantAxis(ring);
  const projected = ring.map((point) => projectPoint(point, axis));
  const indices = Array.from({ length: ring.length }, (_, index) => index);
  const triangles = [];
  const orientation = signedArea2D(projected) >= 0 ? 1 : -1;
  let guard = ring.length * ring.length;

  while (indices.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < indices.length; i += 1) {
      const ia = indices[(i - 1 + indices.length) % indices.length];
      const ib = indices[i];
      const ic = indices[(i + 1) % indices.length];
      const a = projected[ia]; const b = projected[ib]; const c = projected[ic];
      if (orientation * cross(a, b, c) <= Number.EPSILON) continue;
      let contains = false;
      for (const index of indices) {
        if (index === ia || index === ib || index === ic) continue;
        if (insideTriangle(a, b, c, projected[index])) { contains = true; break; }
      }
      if (contains) continue;
      triangles.push([ring[ia], ring[ib], ring[ic]]);
      indices.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (indices.length === 3) triangles.push(indices.map((index) => ring[index]));
  return triangles;
}

export function triangulateSurfaceFaces(geometry) {
  const triangles = [];
  for (const face of geometry.coordinates ?? []) {
    const outer = face?.[0];
    if (Array.isArray(outer)) triangles.push(...triangulateRing(outer));
  }
  return triangles;
}
