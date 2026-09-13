// P0-2 — geometry/simplify.js (Douglas-Peucker)
import test from 'node:test';
import assert from 'node:assert/strict';
import { simplifyLine, simplifyRing, maxDeviation } from '../geo-engine/geometry/simplify.js';

const EPS = 1e-9;

test('simplifyLine : points colineaires supprimes, bornes conservees', () => {
  const line = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]];
  const out = simplifyLine(line, 0.5);
  assert.deepEqual(out, [[0, 0], [4, 0]]);
  assert.equal(out[0][0], line[0][0]);
  assert.equal(out.at(-1)[0], line.at(-1)[0]);
});

test('simplifyLine : pic au-dela de la tolerance conserve', () => {
  const zigzag = [[0, 0], [1, 0.2], [2, 2], [3, 0.2], [4, 0]];
  const out = simplifyLine(zigzag, 0.7);
  assert.ok(out.some((p) => p[1] === 2), 'le sommet (2,2) doit rester');
  assert.equal(out.length, 3, 'les points faibles (0.2) sont supprimes, le pic reste');
  assert.ok(maxDeviation(zigzag, out) <= 0.7 + EPS, 'ecart max <= tolerance');
});

test('simplifyLine : tolerance 0 ou 2 points -> copie', () => {
  const line = [[0, 0], [1, 1], [2, 0]];
  assert.deepEqual(simplifyLine(line, 0), line);
  assert.equal(simplifyLine(line, 0) === line, false, 'copie, pas meme reference');
  assert.deepEqual(simplifyLine([[0, 0], [1, 1]], 1), [[0, 0], [1, 1]]);
});

test('simplifyRing : anneau ferme reste ferme, bornes conservees', () => {
  // Octogone regulier ~ cercle : une tolerance forte reduit a un polygone grossier.
  const ring = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    ring.push([Math.round(Math.cos(a) * 10 * 100) / 100, Math.round(Math.sin(a) * 10 * 100) / 100]);
  }
  ring.push([...ring[0]]);
  const out = simplifyRing(ring, 3);
  assert.ok(out.length >= 4, 'un anneau simplifie garde au moins 4 positions');
  assert.equal(out[0][0], out.at(-1)[0]);
  assert.equal(out[0][1], out.at(-1)[1], 're-fermeture explicite');
  assert.equal(out[0][0], ring[0][0]);
  assert.equal(out[0][1], ring[0][1], 'point de depart conserve');
});

test('simplifyRing : carre non simplifiable (pic a tous les sommets)', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const out = simplifyRing(square, 1);
  assert.deepEqual(out, square);
});

test('maxDeviation : 0 quand rien n\'est supprime', () => {
  const line = [[0, 0], [1, 2], [2, 0]];
  assert.equal(maxDeviation(line, line), 0);
});
