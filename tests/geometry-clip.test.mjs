// P0-2 — geometry/clip.js (Sutherland-Hodgman + Cohen-Sutherland)
import test from 'node:test';
import assert from 'node:assert/strict';
import { clipPolygon, clipLine } from '../geo-engine/geometry/clip.js';

const BOUNDS = { minX: 2.5, minY: 2.5, maxX: 7.5, maxY: 7.5 };
const SQUARE = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];

function ringArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area / 2);
}

test('clipPolygon : intersection carre/volant -> carre 5x5', () => {
  const out = clipPolygon(SQUARE, BOUNDS);
  assert.ok(out.length >= 4 && out.length <= 5, `attendu 4-5 sommets, obtenu ${out.length}`);
  assert.ok(ringArea(out) > 24.9 && ringArea(out) < 25.1, 'aire = 25');
  for (const [x, y] of out) {
    assert.ok(x >= BOUNDS.minX - 1e-9 && x <= BOUNDS.maxX + 1e-9);
    assert.ok(y >= BOUNDS.minY - 1e-9 && y <= BOUNDS.maxY + 1e-9);
  }
});

test('clipPolygon : entierement dedans -> inchange ; entierement dehors -> vide', () => {
  const small = [[3, 3], [4, 3], [4, 4], [3, 4], [3, 3]];
  const inside = clipPolygon(small, BOUNDS);
  assert.equal(inside.length, small.length);
  assert.deepEqual(inside, small);
  const far = [[20, 20], [21, 20], [21, 21], [20, 21], [20, 20]];
  assert.equal(clipPolygon(far, BOUNDS).length, 0);
});

test('clipPolygon : coin coupe (quart de carre 1.5x1.5)', () => {
  const corner = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
  const out = clipPolygon(corner, BOUNDS);
  assert.ok(ringArea(out) > 2.24 && ringArea(out) < 2.26, 'aire = 2.25 (coin 1.5x1.5)');
});

test('clipLine : traversante horizontale -> 1 segment aux bornes', () => {
  const paths = clipLine([[-5, 5], [15, 5]], BOUNDS);
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0], [[2.5, 5], [7.5, 5]]);
});

test('clipLine : traversante verticale et entree-sortie multiples', () => {
  assert.deepEqual(clipLine([[5, -5], [5, 15]], BOUNDS), [[[5, 2.5], [5, 7.5]]]);
  const v = clipLine([[5, -5], [5, 5], [15, 5]], BOUNDS);
  assert.equal(v.length, 1);
  assert.deepEqual(v[0], [[5, 2.5], [5, 5], [7.5, 5]]);
});

test('clipLine : entierement dedans / entierement dehors', () => {
  const inside = [[3, 3], [4, 4], [6, 6]];
  assert.deepEqual(clipLine(inside, BOUNDS), [inside]);
  assert.deepEqual(clipLine([[20, 20], [21, 21]], BOUNDS), []);
  assert.deepEqual(clipLine([[1, 1], [1.5, 1.5]], BOUNDS), []);
});
