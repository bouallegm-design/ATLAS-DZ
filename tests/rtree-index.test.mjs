// P3 — spatial/rtree-index.js : correctness (parite brute force) + interfaces
import test from 'node:test';
import assert from 'node:assert/strict';
import { RTreeSpatialIndex } from '../geo-engine/spatial/rtree-index.js';
import { GridSpatialIndex } from '../geo-engine/spatial/grid-index.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBoxes(count, seed, spread = 40_000_000, size = 300_000) {
  const rnd = mulberry32(seed);
  const items = [];
  for (let i = 0; i < count; i += 1) {
    const x = rnd() * spread;
    const y = rnd() * spread;
    const w = 1 + rnd() * size;
    const h = 1 + rnd() * size;
    items.push({ id: i, bbox: { minX: x, minY: y, maxX: x + w, maxY: y + h } });
  }
  return items;
}

function bruteForce(items, bounds) {
  return items.filter((item) =>
    item.bbox.minX <= bounds.maxX && item.bbox.maxX >= bounds.minX
    && item.bbox.minY <= bounds.maxY && item.bbox.maxY >= bounds.minY);
}

const SET_MATCH = (got, expected) => {
  const a = new Set(got); const b = new Set(expected);
  if (a.size !== b.size) throw new Error(`tailles differentes : ${a.size} vs ${b.size}`);
  for (const item of b) if (!a.has(item)) throw new Error('element manquant / inexistant');
};

test('R-tree : build STR = brute force (1000 boites, 40 queries)', () => {
  const items = randomBoxes(1000, 42);
  const tree = new RTreeSpatialIndex().build(items);
  assert.equal(tree.size, 1000);
  const rnd = mulberry32(7);
  for (let q = 0; q < 40; q += 1) {
    const x = rnd() * 40_000_000; const y = rnd() * 40_000_000;
    const w = 5_000_000 * rnd(); const h = 5_000_000 * rnd();
    const bounds = { minX: x, minY: y, maxX: x + w, maxY: y + h };
    SET_MATCH(tree.search(bounds), bruteForce(items, bounds));
  }
});

test('R-tree : insert unitaire = brute force (300 insertions)', () => {
  const items = randomBoxes(300, 1337);
  const tree = new RTreeSpatialIndex();
  items.forEach((item) => tree.insert(item));
  assert.equal(tree.size, 300);
  const expected = bruteForce(items, { minX: 0, minY: 0, maxX: 40_000_000, maxY: 40_000_000 });
  SET_MATCH(tree.search({ minX: 0, minY: 0, maxX: 40_000_000, maxY: 40_000_000 }), expected);
  // insert dupliquee : idempotent
  tree.insert(items[0]);
  assert.equal(tree.size, 300);
});

test('R-tree : remove garde la coherence', () => {
  const items = randomBoxes(400, 99);
  const tree = new RTreeSpatialIndex().build(items);
  const toRemove = items.slice(0, 150);
  toRemove.forEach((item) => { assert.ok(tree.remove(item), 'remove retourne true'); });
  assert.ok(!tree.remove(toRemove[0]), 'double remove = false');
  assert.equal(tree.size, 250);
  const remaining = items.slice(150);
  const bounds = { minX: 0, minY: 0, maxX: 40_000_000, maxY: 40_000_000 };
  SET_MATCH(tree.search(bounds), bruteForce(remaining, bounds));
});

test('R-tree : cas vides et simples', () => {
  const tree = new RTreeSpatialIndex();
  assert.deepEqual(tree.search({ minX: 0, minY: 0, maxX: 10, maxY: 10 }), []);
  tree.insert({ bbox: { minX: 2, minY: 2, maxX: 8, maxY: 8 } });
  assert.equal(tree.search({ minX: 0, minY: 0, maxX: 3, maxY: 3 }).length, 1);
  assert.equal(tree.search({ minX: 9, minY: 9, maxX: 20, maxY: 20 }).length, 0);
  tree.clear();
  assert.equal(tree.size, 0);
  assert.deepEqual(tree.search({ minX: 0, minY: 0, maxX: 10, maxY: 10 }), []);
});

test('R-tree : parite avec la grille sur le meme dataset (500 boites, 25 queries)', () => {
  const items = randomBoxes(500, 2026);
  const grid = new GridSpatialIndex().build?.(items) ?? (() => { const g = new GridSpatialIndex(); items.forEach((i) => g.insert(i)); return g; })();
  const tree = new RTreeSpatialIndex().build(items);
  const rnd = mulberry32(555);
  for (let q = 0; q < 25; q += 1) {
    const x = rnd() * 40_000_000; const y = rnd() * 40_000_000;
    const bounds = { minX: x, minY: y, maxX: x + 2_000_000 * rnd(), maxY: y + 2_000_000 * rnd() };
    SET_MATCH(tree.search(bounds), grid.search(bounds));
  }
});

test('R-tree : dataset national (1536 limites de communes) — parite brute force', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(new URL('..', import.meta.url).pathname + 'data/datasets/commune-boundaries-1536-lines.geojson', 'utf8');
  const fc = JSON.parse(text);
  const { WebMercatorProjection } = await import('../geo-engine/core/web-mercator.js');
  const projection = new WebMercatorProjection();
  const items = fc.features.map((feature, i) => {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    const walk = (coords) => {
      if (typeof coords[0] === 'number') {
        const { x, y } = projection.forward(coords[0], coords[1]);
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      } else coords.forEach(walk);
    };
    walk(feature.geometry.coordinates);
    return { id: i, bbox: { minX, minY, maxX, maxY } };
  });
  const tree = new RTreeSpatialIndex().build(items);
  assert.equal(tree.size, 1536);
  const queries = [
    { minX: 0, minY: 0, maxX: 40_000_000, maxY: 40_000_000 }, // tout
  ];
  const c = projection.forward(3.05, 36.35); // Constantine 300 km
  queries.push({ minX: c.x - 300_000, minY: c.y - 300_000, maxX: c.x + 300_000, maxY: c.y + 300_000 });
  const a = projection.forward(3.05, 36.75); // Alger
  queries.push({ minX: a.x - 300_000, minY: a.y - 300_000, maxX: a.x + 300_000, maxY: a.y + 300_000 });
  for (const bounds of queries) SET_MATCH(tree.search(bounds), bruteForce(items, bounds));
});
