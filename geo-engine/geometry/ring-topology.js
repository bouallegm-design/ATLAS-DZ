import { signedRingArea } from './winding.js';

const EPSILON = 1e-12;

export function ringBBox(ring) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const point of ring) {
    bounds.minX = Math.min(bounds.minX, point[0]); bounds.minY = Math.min(bounds.minY, point[1]);
    bounds.maxX = Math.max(bounds.maxX, point[0]); bounds.maxY = Math.max(bounds.maxY, point[1]);
  }
  return bounds;
}

function bboxContains(outer, inner) {
  return inner.minX >= outer.minX - EPSILON && inner.maxX <= outer.maxX + EPSILON
    && inner.minY >= outer.minY - EPSILON && inner.maxY <= outer.maxY + EPSILON;
}

function pointOnSegment(point, a, b) {
  const cross = (point[1] - a[1]) * (b[0] - a[0]) - (point[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(cross) > EPSILON) return false;
  return point[0] >= Math.min(a[0], b[0]) - EPSILON && point[0] <= Math.max(a[0], b[0]) + EPSILON
    && point[1] >= Math.min(a[1], b[1]) - EPSILON && point[1] <= Math.max(a[1], b[1]) + EPSILON;
}

export function pointInRing(point, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index]; const b = ring[previous];
    if (pointOnSegment(point, a, b)) return true;
    const crosses = (a[1] > point[1]) !== (b[1] > point[1]);
    if (crosses && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function ringContainedBy(child, outer) {
  const points = openRing(child);
  const sampleCount = Math.min(12, points.length);
  for (let sample = 0; sample < sampleCount; sample += 1) {
    const index = Math.floor(sample * points.length / sampleCount);
    if (!pointInRing(points[index], outer)) return false;
  }
  return true;
}

function openRing(ring) {
  return ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
}

function canonicalStart(points) {
  let start = 0;
  for (let index = 1; index < points.length; index += 1) {
    if (points[index][0] < points[start][0] || (points[index][0] === points[start][0] && points[index][1] < points[start][1])) start = index;
  }
  return start;
}

function ringsEqual(aRing, bRing) {
  const a = openRing(aRing); const b = openRing(bRing);
  if (a.length !== b.length) return false;
  const aStart = canonicalStart(a); const bStart = canonicalStart(b);
  let forward = true; let reverse = true;
  for (let offset = 0; offset < a.length && (forward || reverse); offset += 1) {
    const point = a[(aStart + offset) % a.length];
    const direct = b[(bStart + offset) % b.length];
    const inverse = b[(bStart - offset + b.length) % b.length];
    forward = forward && point[0] === direct[0] && point[1] === direct[1];
    reverse = reverse && point[0] === inverse[0] && point[1] === inverse[1];
  }
  return forward || reverse;
}

function ringSignature(ring) {
  const bounds = ringBBox(ring);
  return `${ring.length}:${bounds.minX}:${bounds.minY}:${bounds.maxX}:${bounds.maxY}:${Math.abs(signedRingArea(ring))}`;
}

export function classifyPolygonRings(inputRings) {
  const seen = new Map(); let duplicateCount = 0;
  const records = [];
  inputRings.forEach((ring, sourceIndex) => {
    const key = ringSignature(ring);
    const possibleDuplicates = seen.get(key) ?? [];
    if (possibleDuplicates.some((candidate) => ringsEqual(candidate, ring))) { duplicateCount += 1; return; }
    possibleDuplicates.push(ring); seen.set(key, possibleDuplicates);
    records.push({ ring, sourceIndex, bbox: ringBBox(ring), area: Math.abs(signedRingArea(ring)), parent: null, depth: 0 });
  });
  records.sort((a, b) => b.area - a.area);
  for (let index = 0; index < records.length; index += 1) {
    const child = records[index]; let parent = null;
    for (let candidateIndex = 0; candidateIndex < index; candidateIndex += 1) {
      const candidate = records[candidateIndex];
      if (!bboxContains(candidate.bbox, child.bbox) || !ringContainedBy(child.ring, candidate.ring)) continue;
      if (!parent || candidate.area < parent.area) parent = candidate;
    }
    child.parent = parent;
    child.depth = parent ? parent.depth + 1 : 0;
  }
  const polygons = [];
  const polygonByOuter = new Map();
  for (const record of records) {
    if (record.depth % 2 === 0) {
      const polygon = [record.ring]; polygons.push(polygon); polygonByOuter.set(record, polygon);
    } else {
      let outer = record.parent;
      while (outer && outer.depth % 2 !== 0) outer = outer.parent;
      polygonByOuter.get(outer)?.push(record.ring);
    }
  }
  return { polygons, duplicateCount, promotedOuterCount: Math.max(0, polygons.length - 1) };
}