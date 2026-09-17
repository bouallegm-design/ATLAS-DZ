import { collectFeatureLinePaths } from './linework.js';

const EPSILON = 1e-9;

const cross = (a, b) => a.x * b.y - a.y * b.x;
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function within(value, min = 0, max = 1, epsilon = EPSILON) {
  return value >= min - epsilon && value <= max + epsilon;
}

function onSegment(point, start, end, tolerance) {
  return point.x >= Math.min(start.x, end.x) - tolerance
    && point.x <= Math.max(start.x, end.x) + tolerance
    && point.y >= Math.min(start.y, end.y) - tolerance
    && point.y <= Math.max(start.y, end.y) + tolerance;
}

function uniquePoints(points, tolerance) {
  const output = [];
  points.forEach((point) => {
    if (!output.some((other) => distance(point, other) <= tolerance)) output.push(point);
  });
  return output;
}

/** Return all proper, T and shared-endpoint hits between two segments. */
function segmentHits(a, b, c, d, tolerance) {
  const r = subtract(b, a);
  const s = subtract(d, c);
  const denominator = cross(r, s);
  const cMinusA = subtract(c, a);
  if (Math.abs(denominator) <= EPSILON) {
    // Parallel non-collinear segments do not attach.
    if (Math.abs(cross(cMinusA, r)) > tolerance) return [];
    // For collinear ways, keep only meaningful endpoints. This avoids
    // producing a point for every millimetre of an overlapping road.
    return uniquePoints([a, b, c, d].filter((point) => onSegment(point, a, b, tolerance) && onSegment(point, c, d, tolerance)), tolerance)
      .map((point) => ({ point, interiorA: distance(point, a) > tolerance && distance(point, b) > tolerance, interiorB: distance(point, c) > tolerance && distance(point, d) > tolerance }));
  }
  const t = cross(cMinusA, s) / denominator;
  const u = cross(cMinusA, r) / denominator;
  if (!within(t) || !within(u)) return [];
  return [{
    point: { x: a.x + r.x * t, y: a.y + r.y * t },
    interiorA: t > EPSILON && t < 1 - EPSILON,
    interiorB: u > EPSILON && u < 1 - EPSILON,
  }];
}

function clusterFor(clusters, point, tolerance) {
  const cellX = Math.floor(point.x / tolerance);
  const cellY = Math.floor(point.y / tolerance);
  // Check neighbouring buckets as a point close to a bucket edge can belong
  // to the adjacent cell after a vertex is dragged by a fraction of a pixel.
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      const bucket = clusters.get(`${cellX + dx}:${cellY + dy}`) ?? [];
      const match = bucket.find((candidate) => distance(candidate, point) <= tolerance);
      if (match) return match;
    }
  }
  const created = {
    x: point.x,
    y: point.y,
    attachments: new Set(),
    featureIds: new Set(),
    roundabout: false,
    crossing: false,
    endpointCount: 0,
    hitCount: 0,
  };
  const key = `${cellX}:${cellY}`;
  if (!clusters.has(key)) clusters.set(key, []);
  clusters.get(key).push(created);
  return created;
}

function addAttachment(cluster, path) {
  cluster.attachments.add(`${path.featureId}:${path.pathKey}`);
  cluster.featureIds.add(path.featureId);
  cluster.roundabout ||= Boolean(path.roundabout);
}

function buildSegmentIndex(paths, tolerance, options = {}) {
  const segments = [];
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  paths.forEach((path) => path.coordinates.forEach((coordinate, index) => {
    const next = path.coordinates[index + 1];
    if (!coordinate || !next || coordinate.length < 2 || next.length < 2) return;
    const segment = {
      id: segments.length,
      path,
      segmentIndex: index,
      a: { x: coordinate[0], y: coordinate[1] },
      b: { x: next[0], y: next[1] },
    };
    segment.minX = Math.min(segment.a.x, segment.b.x); segment.maxX = Math.max(segment.a.x, segment.b.x);
    segment.minY = Math.min(segment.a.y, segment.b.y); segment.maxY = Math.max(segment.a.y, segment.b.y);
    minX = Math.min(minX, segment.minX); minY = Math.min(minY, segment.minY); maxX = Math.max(maxX, segment.maxX); maxY = Math.max(maxY, segment.maxY);
    segments.push(segment);
  }));
  if (!segments.length) return { segments, buckets: new Map(), overflow: [], cellSize: tolerance * 24 };
  const extent = Math.max(maxX - minX, maxY - minY, tolerance * 24);
  const cellSize = Math.max(tolerance * 24, options.segmentCellSize ?? extent / 64);
  const maxCellsPerSegment = options.maxCellsPerSegment ?? 128;
  const buckets = new Map(); const overflow = [];
  const addToBucket = (key, segment) => { if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(segment); };
  segments.forEach((segment) => {
    const firstX = Math.floor(segment.minX / cellSize); const lastX = Math.floor(segment.maxX / cellSize);
    const firstY = Math.floor(segment.minY / cellSize); const lastY = Math.floor(segment.maxY / cellSize);
    if ((lastX - firstX + 1) * (lastY - firstY + 1) > maxCellsPerSegment) { overflow.push(segment); return; }
    for (let x = firstX; x <= lastX; x += 1) for (let y = firstY; y <= lastY; y += 1) addToBucket(`${x}:${y}`, segment);
  });
  return { segments, buckets, overflow, cellSize };
}

/**
 * Find shared vertices, T-junctions, crossings and roundabout attachments in
 * projected LineStrings. Coordinates are returned in projected world units,
 * ready for Camera.worldToScreen().
 */
export function findLineJunctions(items, options = {}) {
  const tolerance = Math.max(1e-7, options.tolerance ?? 1);
  const maxIntersections = Math.max(1, options.maxIntersections ?? 5000);
  const paths = [];
  for (const item of items ?? []) paths.push(...collectFeatureLinePaths(item));

  const buckets = new Map();
  const allClusters = [];
  const clusterSet = new Set();
  const addPoint = (point) => {
    const cluster = clusterFor(buckets, point, tolerance);
    if (!clusterSet.has(cluster)) { clusterSet.add(cluster); allClusters.push(cluster); }
    return cluster;
  };

  // First register every real GeoJSON vertex. Shared OSM nodes therefore
  // become joins even when no segment pair needs to be tested.
  paths.forEach((path) => {
    path.coordinates.forEach((coordinate) => {
      if (!coordinate || coordinate.length < 2) return;
      const cluster = addPoint({ x: coordinate[0], y: coordinate[1] });
      cluster.endpointCount += 1;
      addAttachment(cluster, path);
    });
  });

  let testedPairs = 0;
  let intersections = 0;
  const segmentIndex = buildSegmentIndex(paths, tolerance, options);
  const tested = new Set();
  const testSegmentPair = (first, second) => {
    if (intersections >= maxIntersections) return;
    if (first.path.featureId === second.path.featureId && first.path.pathKey === second.path.pathKey) return;
    const pairKey = first.id < second.id ? `${first.id}:${second.id}` : `${second.id}:${first.id}`;
    if (tested.has(pairKey)) return;
    tested.add(pairKey);
    testedPairs += 1;
    const hits = segmentHits(first.a, first.b, second.a, second.b, tolerance);
    for (const hit of hits) {
      if (intersections >= maxIntersections) break;
      const cluster = addPoint(hit.point);
      cluster.hitCount += 1;
      cluster.crossing ||= hit.interiorA && hit.interiorB;
      addAttachment(cluster, first.path);
      addAttachment(cluster, second.path);
      intersections += 1;
    }
  };
  for (const bucket of segmentIndex.buckets.values()) {
    for (let firstIndex = 0; firstIndex < bucket.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < bucket.length; secondIndex += 1) testSegmentPair(bucket[firstIndex], bucket[secondIndex]);
      if (intersections >= maxIntersections) break;
    }
    if (intersections >= maxIntersections) break;
  }
  // Very long segments are kept out of the regular grid. They are uncommon
  // in OSM extracts but must still be compared to every segment for a true
  // road crossing.
  if (intersections < maxIntersections) {
    for (const first of segmentIndex.overflow) {
      for (const second of segmentIndex.segments) testSegmentPair(first, second);
      if (intersections >= maxIntersections) break;
    }
  }

  const junctions = allClusters.filter((cluster) => {
    const sharedPath = cluster.attachments.size > 1;
    const roundaboutAttachment = cluster.roundabout && (sharedPath || cluster.hitCount > 0);
    return roundaboutAttachment || cluster.crossing || sharedPath;
  }).map((cluster) => {
    const isRoundaboutAttachment = cluster.roundabout && (cluster.attachments.size > 1 || cluster.hitCount > 0);
    const kind = isRoundaboutAttachment ? 'roundabout' : cluster.crossing ? 'crossing' : 'join';
    return {
      x: cluster.x,
      y: cluster.y,
      kind,
      featureIds: [...cluster.featureIds],
      attachmentCount: cluster.attachments.size,
      hitCount: cluster.hitCount,
    };
  });

  return {
    junctions,
    paths,
    stats: {
      lineStrings: paths.length,
      testedPairs,
      intersections,
      junctions: junctions.length,
      roundabouts: junctions.filter((item) => item.kind === 'roundabout').length,
      crossings: junctions.filter((item) => item.kind === 'crossing').length,
      joins: junctions.filter((item) => item.kind === 'join').length,
      capped: intersections >= maxIntersections,
    },
  };
}
