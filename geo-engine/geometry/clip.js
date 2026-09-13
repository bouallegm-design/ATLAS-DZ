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