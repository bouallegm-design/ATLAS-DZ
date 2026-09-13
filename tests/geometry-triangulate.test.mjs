// P0-2 — geometry/triangulate.js (ear-clipping + axe dominant)
import test from 'node:test';
import assert from 'node:assert/strict';
import { triangulateRing, triangulateSurfaceFaces } from '../geo-engine/geometry/triangulate.js';

function triArea([a, b, c]) {
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
}

const SQUARE = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];

test('triangulateRing : carre (4 sommets) -> 2 triangles aires coherentes', () => {
  const triangles = triangulateRing(SQUARE);
  assert.equal(triangles.length, 2);
  const total = triangles.reduce((sum, t) => sum + triArea(t), 0);
  assert.ok(Math.abs(total - 100) < 1e-9, `aire totale 100, obtenue ${total}`);
  for (const [a, b, c] of triangles) {
    assert.ok(triArea([a, b, c]) > 1e-9, 'aucun triangle degenerate');
    for (const p of [a, b, c]) {
      assert.ok(SQUARE.some((q) => q[0] === p[0] && q[1] === p[1]), 'sommets issus de l\'anneau');
    }
  }
});

test('triangulateRing : pentagone -> 3 triangles, aire conservee', () => {
  const pentagon = [[0, 0], [10, 0], [13, 7], [5, 12], [-3, 7], [0, 0]];
  const triangles = triangulateRing(pentagon);
  assert.equal(triangles.length, 3);
  const total = triangles.reduce((sum, t) => sum + triArea(t), 0);
  const ringArea = Math.abs(triArea(pentagon.slice(0, 3)) + triArea([pentagon[0], pentagon[2], pentagon[3]]) + triArea([pentagon[0], pentagon[3], pentagon[4]]));
  assert.ok(Math.abs(total - ringArea) < 1e-6, 'somme des aires triangulaires = aire du polygone');
});

test('triangulateRing : face plane 3D (axe z dominant) triangulee en 2D', () => {
  const face = [[0, 0, 5], [10, 0, 5], [10, 10, 5], [0, 10, 5], [0, 0, 5]];
  const triangles = triangulateRing(face);
  assert.equal(triangles.length, 2);
  const total = triangles.reduce((sum, t) => sum + triArea(t), 0);
  assert.ok(Math.abs(total - 100) < 1e-9);
});

test('triangulateRing : cas degeneres (trop courts) -> []', () => {
  assert.deepEqual(triangulateRing(null), []);
  assert.deepEqual(triangulateRing([[0, 0], [1, 1]]), []);
  assert.deepEqual(triangulateRing([[0, 0], [1, 0], [0, 0]]), [], 'fermeture sans 3 sommets distincts');
});

test('triangulateSurfaceFaces : une face par anneau externe uniquement', () => {
  // coords = [ [anneaux face 1], [anneaux face 2] ] (conforme a surface() du source)
  const small = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const geometry = { type: 'PolyhedralSurface', coordinates: [[SQUARE], [small]] };
  const triangles = triangulateSurfaceFaces(geometry);
  assert.equal(triangles.length, 4);
  assert.equal(triangulateSurfaceFaces({ type: 'PolyhedralSurface', coordinates: [] }).length, 0);
});
