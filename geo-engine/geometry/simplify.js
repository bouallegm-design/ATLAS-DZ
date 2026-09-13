function squaredSegmentDistance(point, start, end) {
  let x = start[0]; let y = start[1];
  let dx = end[0] - x; let dy = end[1] - y;
  if (dx || dy) {
    const t = ((point[0] - x) * dx + (point[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = end[0]; y = end[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = point[0] - x; dy = point[1] - y;
  return dx * dx + dy * dy;
}

export function simplifyLine(points, tolerance = 0) {
  if (points.length <= 2 || tolerance <= 0) return points.slice();
  const sqTolerance = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1; keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDistance = sqTolerance; let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const distance = squaredSegmentDistance(points[i], points[first], points[last]);
      if (distance > maxDistance) { index = i; maxDistance = distance; }
    }
    if (index !== -1) { keep[index] = 1; stack.push([first, index], [index, last]); }
  }
  return points.filter((_, index) => keep[index]);
}

export function simplifyRing(ring, tolerance = 0) {
  if (ring.length < 5 || tolerance <= 0) return ring.slice();
  const closed = ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
  const points = closed ? ring.slice(0, -1) : ring.slice();
  let split = 1; let farthest = -1;
  for (let index = 1; index < points.length; index += 1) {
    const dx = points[index][0] - points[0][0]; const dy = points[index][1] - points[0][1];
    const distance = dx * dx + dy * dy;
    if (distance > farthest) { farthest = distance; split = index; }
  }
  const firstArc = simplifyLine(points.slice(0, split + 1), tolerance);
  const secondArc = simplifyLine([...points.slice(split), points[0]], tolerance);
  const simplified = [...firstArc, ...secondArc.slice(1, -1)];
  if (simplified.length < 3) return ring.slice();
  if (closed) simplified.push([...simplified[0]]);
  return simplified;
}

export function maxDeviation(original, simplified) {
  let maximum = 0;
  for (const point of original) {
    let nearest = Infinity;
    for (let i = 1; i < simplified.length; i += 1) nearest = Math.min(nearest, Math.sqrt(squaredSegmentDistance(point, simplified[i - 1], simplified[i])));
    maximum = Math.max(maximum, nearest);
  }
  return maximum;
}