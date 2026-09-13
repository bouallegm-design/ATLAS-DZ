// P0-2 — spatial/grid-index.js (grille uniforme + overflow + serialisation)
import test from 'node:test';
import assert from 'node:assert/strict';
import { GridSpatialIndex } from '../geo-engine/spatial/grid-index.js';

function item(id, bbox) { return { id, bbox }; }

test('insert/search/remove', () => {
  const index = new GridSpatialIndex({ cellSize: 10 });
  const a = item('a', { minX: 0, minY: 0, maxX: 5, maxY: 5 });
  const b = item('b', { minX: 20, minY: 20, maxX: 25, maxY: 25 });
  index.insert(a);
  index.insert(a); // idempotent
  assert.equal(index.size, 1);
  index.insert(b);
  assert.equal(index.size, 2);
  const near = index.search({ minX: -1, minY: -1, maxX: 6, maxY: 6 });
  assert.deepEqual(near.map((i) => i.id), ['a']);
  const far = index.search({ minX: 15, minY: 15, maxX: 30, maxY: 30 });
  assert.deepEqual(far.map((i) => i.id), ['b']);
  index.remove(a);
  assert.equal(index.size, 1);
  assert.equal(index.search({ minX: -1, minY: -1, maxX: 6, maxY: 6 }).length, 0);
  index.remove(a); // deja absent : sans effet
  assert.equal(index.size, 1);
});

test('la recherche filtre finement par intersection de bbox', () => {
  const index = new GridSpatialIndex({ cellSize: 100 });
  const thin = item('thin', { minX: 0, minY: 40, maxX: 60, maxY: 60 });
  const below = item('below', { minX: 0, minY: 0, maxX: 60, maxY: 30 });
  index.insert(thin);
  index.insert(below);
  const hit = index.search({ minX: 0, minY: 35, maxX: 60, maxY: 45 });
  assert.deepEqual(hit.map((i) => i.id), ['thin'], 'seule la bbox qui intersecte est retournee');
});

test('overflow : bbox trop large toujours candidate', () => {
  const index = new GridSpatialIndex({ cellSize: 10, maxCellsPerItem: 4 });
  const huge = item('huge', { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 });
  const local = item('local', { minX: 0, minY: 0, maxX: 5, maxY: 5 });
  index.insert(huge);
  index.insert(local);
  const any = index.search({ minX: 500, minY: 500, maxX: 600, maxY: 600 });
  assert.deepEqual(any.map((i) => i.id).sort(), ['huge']);
  index.remove(huge);
  assert.equal(index.search({ minX: 500, minY: 500, maxX: 600, maxY: 600 }).length, 0);
});

test('serialize/hydrate : roundtrip fonctionnel', () => {
  const index = new GridSpatialIndex({ cellSize: 25 });
  const items = [
    item('a', { minX: 0, minY: 0, maxX: 10, maxY: 10 }),
    item('b', { minX: 100, minY: 100, maxX: 120, maxY: 120 }),
    item('c', { minX: -5000, minY: -5000, maxX: 5000, maxY: 5000 }),
  ];
  items.forEach((i) => index.insert(i));
  const serialized = index.serialize(items);
  const revived = GridSpatialIndex.hydrate(serialized, items);
  // 'c' (overflow) intersecte les deux requetes : toujours candidate.
  assert.deepEqual(revived.search({ minX: -1, minY: -1, maxX: 11, maxY: 11 }).map((i) => i.id).sort(), ['a', 'c']);
  assert.deepEqual(revived.search({ minX: 90, minY: 90, maxX: 130, maxY: 130 }).map((i) => i.id).sort(), ['b', 'c']);
  assert.equal(revived.size, 3);
});

test('cellSize invalide -> RangeError', () => {
  assert.throws(() => new GridSpatialIndex({ cellSize: 0 }), RangeError);
  assert.throws(() => new GridSpatialIndex({ cellSize: -5 }), RangeError);
});
