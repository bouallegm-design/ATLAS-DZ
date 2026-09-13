// P0-2 — geometry/ring-topology.js (classification trous/exterieurs, duplication)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInRing, classifyPolygonRings, ringBBox } from '../geo-engine/geometry/ring-topology.js';

const SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
const HOLE = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75], [0.25, 0.25]];
const OTHER = [[10, 10], [11, 10], [11, 11], [10, 11], [10, 10]];

test('pointInRing : interieur / exterieur / sur segment', () => {
  assert.ok(pointInRing([0.5, 0.5], SQUARE));
  assert.ok(!pointInRing([2, 0.5], SQUARE));
  assert.ok(pointInRing([0.5, 0], SQUARE), 'un point sur un segment est considere dans l\'anneau');
  assert.ok(pointInRing([1, 0.5], SQUARE));
});

test('ringBBox', () => {
  assert.deepEqual(ringBBox(SQUARE), { minX: 0, minY: 0, maxX: 1, maxY: 1 });
});

test('classify : exterieur + trou -> 1 polygone a 2 anneaux', () => {
  const result = classifyPolygonRings([SQUARE, HOLE]);
  assert.equal(result.polygons.length, 1);
  assert.equal(result.polygons[0].length, 2);
  assert.equal(result.duplicateCount, 0);
  assert.equal(result.promotedOuterCount, 0);
});

test('classify : 2 contours disjoints -> promotion en 2 polygones', () => {
  const result = classifyPolygonRings([SQUARE, OTHER]);
  assert.equal(result.polygons.length, 2);
  assert.equal(result.promotedOuterCount, 1);
});

test('classify : anneau duplique (rotation/ordres differents) supprime', () => {
  const rotated = [SQUARE[1], SQUARE[2], SQUARE[3], SQUARE[0], SQUARE[1]];
  const reversed = SQUARE.slice().reverse();
  const result = classifyPolygonRings([SQUARE, rotated, reversed]);
  assert.equal(result.duplicateCount, 2);
  assert.equal(result.polygons.length, 1);
  assert.equal(result.polygons[0].length, 1);
});

test('classify : double imbriquation (exterieur > trou > islet)', () => {
  const islet = [[0.45, 0.45], [0.55, 0.45], [0.55, 0.55], [0.45, 0.55], [0.45, 0.45]];
  const result = classifyPolygonRings([SQUARE, HOLE, islet]);
  assert.equal(result.polygons.length, 2);
  const withHole = result.polygons.find((p) => p.length === 2);
  const alone = result.polygons.find((p) => p.length === 1);
  assert.ok(withHole && alone, 'le trou reste dans le carre ; l\'islet devient un polygone');
});
