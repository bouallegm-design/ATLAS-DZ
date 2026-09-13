// P0-2 — geometry/winding.js (sens des anneaux, RFC 7946 : exterieur CCW, trous CW)
import test from 'node:test';
import assert from 'node:assert/strict';
import { signedRingArea, normalizeGeometryWinding } from '../geo-engine/geometry/winding.js';

const CCW_SQUARE = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
const CW_SQUARE = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];

test('signedRingArea : CCW positif, CW negatif, valeur exacte', () => {
  assert.equal(signedRingArea(CCW_SQUARE), 1);
  assert.equal(signedRingArea(CW_SQUARE), -1);
  const big = [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]];
  assert.equal(signedRingArea(big), 12);
});

test('normalize : exterieur CW re-inverti en CCW, count de changements', () => {
  const result = normalizeGeometryWinding({ type: 'Polygon', coordinates: [CW_SQUARE] });
  assert.equal(result.changed, 1);
  assert.equal(signedRingArea(result.geometry.coordinates[0]), 1);
  const already = normalizeGeometryWinding({ type: 'Polygon', coordinates: [CCW_SQUARE] });
  assert.equal(already.changed, 0);
  assert.equal(already.geometry.coordinates[0], CCW_SQUARE, 'sans changement : meme reference');
});

test('normalize : les trous (index > 0) doivent finir CW', () => {
  const holeCCW = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75], [0.25, 0.25]];
  const result = normalizeGeometryWinding({ type: 'Polygon', coordinates: [CCW_SQUARE, holeCCW] });
  assert.equal(signedRingArea(result.geometry.coordinates[0]), 1, 'exterieur CCW');
  assert.equal(signedRingArea(result.geometry.coordinates[1]), -0.25, 'trou CW (aire 0.5x0.5)');
  assert.equal(result.changed, 1);
});

test('normalize : MultiPolygon et GeometryCollection recursifs', () => {
  const holeRing = [[0.25, 0.25], [0.25, 0.75], [0.75, 0.75], [0.75, 0.25], [0.25, 0.25]];
  const mp = normalizeGeometryWinding({
    type: 'MultiPolygon',
    coordinates: [[CW_SQUARE], [holeRing]],
  });
  assert.equal(mp.changed, 2, 'les deux exterieurs CW sont reinvertis');
  assert.equal(signedRingArea(mp.geometry.coordinates[0][0]), 1);
  assert.equal(signedRingArea(mp.geometry.coordinates[1][0]), 0.25, 'le second exterieur finit CCW');
  const gc = normalizeGeometryWinding({
    type: 'GeometryCollection',
    geometries: [{ type: 'Polygon', coordinates: [CW_SQUARE] }, { type: 'Point', coordinates: [0, 0] }],
  });
  assert.equal(gc.changed, 1);
  const point = normalizeGeometryWinding({ type: 'Point', coordinates: [1, 2] });
  assert.equal(point.changed, 0);
});
