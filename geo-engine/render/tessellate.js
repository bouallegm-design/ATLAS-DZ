const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const polygonArea = (points) => points.reduce((sum, point, index) => {
  const next = points[(index + 1) % points.length]; return sum + point.x * next.y - next.x * point.y;
}, 0) / 2;

export function cleanRing(input) {
  const points = [];
  for (const point of input) {
    const previous = points.at(-1);
    if (!previous || previous.x !== point.x || previous.y !== point.y) points.push(point);
  }
  if (points.length > 2 && points[0].x === points.at(-1).x && points[0].y === points.at(-1).y) points.pop();
  let changed = true;
  while (changed && points.length > 3) {
    changed = false;
    for (let index = 0; index < points.length; index += 1) {
      const previous = points[(index - 1 + points.length) % points.length];
      const current = points[index];
      const next = points[(index + 1) % points.length];
      if (Math.abs(cross(previous, current, next)) <= 1e-9) {
        points.splice(index, 1); changed = true; break;
      }
    }
  }
  return points;
}

function pointInTriangle(point, a, b, c) {
  const d1 = cross(point, a, b); const d2 = cross(point, b, c); const d3 = cross(point, c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

export function triangulateRing(input) {
  const points = cleanRing(input);
  if (points.length < 3) return [];
  const order = Array.from({ length: points.length }, (_, index) => index);
  if (polygonArea(points) < 0) order.reverse();
  const triangles = []; let guard = points.length * points.length;
  while (order.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let cursor = 0; cursor < order.length; cursor += 1) {
      const previous = order[(cursor - 1 + order.length) % order.length]; const current = order[cursor]; const next = order[(cursor + 1) % order.length];
      if (cross(points[previous], points[current], points[next]) <= 0) continue;
      if (order.some((index) => index !== previous && index !== current && index !== next && pointInTriangle(points[index], points[previous], points[current], points[next]))) continue;
      triangles.push(previous, current, next); order.splice(cursor, 1); clipped = true; break;
    }
    if (!clipped) break;
  }
  if (order.length === 3) triangles.push(...order);
  return triangles;
}

function styleKey(type, style) { return `${type}:${JSON.stringify(style)}`; }

function pushArcFan(vertices, indices, center, radius, startAngle, sweep, segments) {
  const centerIndex = vertices.length / 2;
  vertices.push(center.x, center.y);
  const rimStart = vertices.length / 2;
  for (let step = 0; step <= segments; step += 1) {
    const angle = startAngle + sweep * step / segments;
    vertices.push(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius);
  }
  for (let step = 0; step < segments; step += 1) indices.push(centerIndex, rimStart + step, rimStart + step + 1);
}

function directedSweep(start, end, direction) {
  let sweep = end - start;
  while (sweep <= -Math.PI) sweep += Math.PI * 2;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  if (direction > 0 && sweep < 0) sweep += Math.PI * 2;
  if (direction < 0 && sweep > 0) sweep -= Math.PI * 2;
  return sweep;
}

export function tessellateLinePath(path, width) {
  const vertices = []; const indices = []; const radius = Math.max(.25, width / 2);
  const segments = [];
  for (let index = 1; index < path.length; index += 1) {
    const a = path[index - 1]; const b = path[index]; const dx = b.x - a.x; const dy = b.y - a.y; const length = Math.hypot(dx, dy);
    if (!length) continue;
    segments.push({ a, b, dx: dx / length, dy: dy / length, nx: -dy / length, ny: dx / length });
  }
  if (!segments.length) return { vertices, indices };
  for (const segment of segments) {
    const base = vertices.length / 2; const nx = segment.nx * radius; const ny = segment.ny * radius;
    vertices.push(segment.a.x + nx, segment.a.y + ny, segment.a.x - nx, segment.a.y - ny, segment.b.x + nx, segment.b.y + ny, segment.b.x - nx, segment.b.y - ny);
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  for (let index = 1; index < segments.length; index += 1) {
    const previous = segments[index - 1]; const current = segments[index];
    if (previous.b.x !== current.a.x || previous.b.y !== current.a.y) continue;
    const turn = previous.dx * current.dy - previous.dy * current.dx;
    if (Math.abs(turn) < 1e-7) continue;
    const side = turn > 0 ? -1 : 1;
    const start = Math.atan2(previous.ny * side, previous.nx * side);
    const end = Math.atan2(current.ny * side, current.nx * side);
    const sweep = directedSweep(start, end, Math.sign(turn));
    const fanSegments = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 6)));
    pushArcFan(vertices, indices, current.a, radius, start, sweep, fanSegments);
  }
  const first = segments[0]; const last = segments.at(-1);
  pushArcFan(vertices, indices, first.a, radius, Math.atan2(first.ny, first.nx), Math.PI, 6);
  pushArcFan(vertices, indices, last.b, radius, Math.atan2(-last.ny, -last.nx), Math.PI, 6);
  return { vertices, indices };
}

function lineTriangles(path, width, vertices, indices) {
  const line = tessellateLinePath(path, width);
  const base = vertices.length / 2;
  vertices.push(...line.vertices);
  indices.push(...line.indices.map((index) => base + index));
}

export function tessellateScene(scene, options = {}) {
  const requestedQuantization = options.quantization ?? 4;
  const quantization = Math.min(requestedQuantization, 32760 / Math.max(1, scene.width ?? 1, scene.height ?? 1));
  const groups = new Map();
  for (const primitive of scene.primitives) {
    const key = styleKey(primitive.type, primitive.style);
    if (!groups.has(key)) groups.set(key, { type: primitive.type, style: primitive.style, vertices: [], indices: [], valid: true });
    const group = groups.get(key);
    if (primitive.type === 'circle') {
      primitive.paths.forEach((path) => { if (path[0]) group.vertices.push(path[0].x, path[0].y); });
    } else if (primitive.type === 'line') {
      primitive.paths.forEach((path) => lineTriangles(path, primitive.style.width ?? 1, group.vertices, group.indices));
    } else {
      // Le premier anneau est tesselle; les trous restent au backend Canvas jusqu'au bridge d'anneaux.
      const ring = cleanRing(primitive.paths[0] ?? []);
      const base = group.vertices.length / 2;
      ring.forEach((point) => group.vertices.push(point.x, point.y));
      const triangles = triangulateRing(ring);
      if (ring.length < 3 || Math.abs(polygonArea(ring)) <= 1e-9 || triangles.length !== (ring.length - 2) * 3) group.valid = false;
      triangles.forEach((index) => group.indices.push(base + index));
      if (primitive.style.stroke) {
        const outlineStyle = { stroke: primitive.style.stroke, strokeOpacity: primitive.style.strokeOpacity, width: primitive.style.width ?? 1 };
        const outlineKey = styleKey('line', outlineStyle);
        if (!groups.has(outlineKey)) groups.set(outlineKey, { type: 'line', style: outlineStyle, vertices: [], indices: [], valid: true });
        const outline = groups.get(outlineKey);
        primitive.paths.forEach((path) => lineTriangles(path, outlineStyle.width, outline.vertices, outline.indices));
      }
    }
  }
  return [...groups.values()].map((group) => {
    const quantized = group.vertices.map((value) => Math.max(-32768, Math.min(32767, Math.round(value * quantization))));
    const IndexArray = group.vertices.length / 2 > 65535 ? Uint32Array : Uint16Array;
    const fillRadius = group.type === 'circle' ? Math.max(.5, Number(group.style.radius) || 0) : 0;
    const strokeWidth = group.type === 'circle' && group.style.stroke ? Number(group.style.strokeWidth ?? group.style.width ?? 1) || 1 : 0;
    return {
      type: group.type, style: group.style, quantization, vertices: Int16Array.from(quantized), indices: IndexArray.from(group.indices),
      fillRadius, outerRadius: fillRadius + strokeWidth, valid: group.valid,
    };
  });
}