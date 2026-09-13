// P0-2 — core/camera.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../geo-engine/core/camera.js';
import { WORLD_SIZE } from '../geo-engine/core/web-mercator.js';

const EPS = 1e-6;

function makeCamera() {
  const c = new Camera({ x: 0, y: 0 }, 3, 512);
  c.resize(1000, 500);
  return c;
}

test('scale = tileSize * 2^zoom / WORLD_SIZE', () => {
  const c = makeCamera();
  assert.ok(Math.abs(c.scale - 512 * 2 ** 3 / WORLD_SIZE) < 1e-12);
  c.zoom = 0;
  assert.ok(Math.abs(c.scale - 512 / WORLD_SIZE) < 1e-12);
});

test('worldToScreen / screenToWorld : bijection', () => {
  const c = makeCamera();
  const world = { x: 1234567, y: -987654 };
  const screen = c.worldToScreen(world);
  const back = c.screenToWorld(screen);
  assert.ok(Math.abs(back.x - world.x) < EPS);
  assert.ok(Math.abs(back.y - world.y) < EPS);
  const center = c.worldToScreen({ x: 0, y: 0 });
  assert.equal(center.x, 500);
  assert.equal(center.y, 250);
});

test('zoomAt : l\'ancre ecran reste fixee sur le meme point monde', () => {
  const c = makeCamera();
  const anchor = { x: 321, y: 129 };
  const worldBefore = c.screenToWorld(anchor);
  c.zoomAt(2, anchor.x, anchor.y);
  const worldAfter = c.screenToWorld(anchor);
  assert.ok(Math.abs(worldAfter.x - worldBefore.x) < EPS);
  assert.ok(Math.abs(worldAfter.y - worldBefore.y) < EPS);
  c.zoomAt(0.5, anchor.x, anchor.y);
  assert.ok(Math.abs(c.zoom - 3) < 1e-9);
  c.zoomAt(-1, 0, 0); // facteur invalide : sans effet
  assert.ok(Math.abs(c.zoom - 3) < 1e-9);
});

test('pan : deplacement ecran -> centre monde inverse', () => {
  const c = makeCamera();
  const centerBefore = { x: c.center.x, y: c.center.y };
  c.pan(100, -50);
  const screenOfOldCenter = c.worldToScreen(centerBefore);
  assert.ok(Math.abs(screenOfOldCenter.x - 600) < EPS, 'l\'ancien centre est decale de +100 px en x');
  assert.ok(Math.abs(screenOfOldCenter.y - 200) < EPS, 'l\'ancien centre est decale de -50 px en y (contenu monte)');
});

test('fitBounds : centre = centre bounds, les bounds restent a l\'ecran', () => {
  const c = makeCamera();
  const bounds = { minX: -1000, minY: -500, maxX: 1000, maxY: 500 };
  c.fitBounds(bounds, { padding: 40 });
  assert.ok(Math.abs(c.center.x - 0) < EPS && Math.abs(c.center.y - 0) < EPS);
  const topLeft = c.worldToScreen({ x: bounds.minX, y: bounds.maxY });
  const bottomRight = c.worldToScreen({ x: bounds.maxX, y: bounds.minY });
  const TOL = 1e-9;
  assert.ok(topLeft.x >= 40 - TOL && topLeft.y >= 40 - TOL);
  assert.ok(bottomRight.x <= 960 + TOL && bottomRight.y <= 460 + TOL);
});
