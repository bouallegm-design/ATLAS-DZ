// P4 — tile engine : scheme, cache LRU, scheduler, manager + monolith (Mode A)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TileScheme, zxyKey, parseZxyKey } from '../geo-engine/tiles/tile-scheme.js';
import { TileCache } from '../geo-engine/tiles/tile-cache.js';
import { TileScheduler } from '../geo-engine/tiles/tile-scheduler.js';
import { TileSource, MonolithTileSource } from '../geo-engine/tiles/tile-source.js';
import { TileManager } from '../geo-engine/tiles/tile-manager.js';
import { WebMercatorProjection, WORLD_SIZE } from '../geo-engine/core/web-mercator.js';
import { ProjectedFeatureCache } from '../geo-engine/geometry/projected-cache.js';
import { clipGeometry } from '../geo-engine/geometry/clip.js';

const projection = new WebMercatorProjection();
const scheme = new TileScheme({ projection });
const root = new URL('..', import.meta.url).pathname;
const wilayas = JSON.parse(readFileSync(root + 'data/datasets/wilaya-boundaries-69.geojson', 'utf8'));
const cache = new ProjectedFeatureCache(projection).load(wilayas);

// ---------------------------------------------------------------- scheme
test('TileScheme : golden values XYZ (slippy maps)', () => {
  // z=1 : 2x2 tuiles. Longitude 0 est dans la moitie est (x=1) ;
  // l equateur est sur la frontiere nord/sud -> y=1 (la frontiere va au sud).
  assert.deepEqual(scheme.tileAtLonLat(0, 0, 1), { z: 1, x: 1, y: 1 });
  // z=0 : le monde entier est une seule tuile
  assert.deepEqual(scheme.tileAtLonLat(-180, 85, 0), { z: 0, x: 0, y: 0 });
  assert.deepEqual(scheme.tileAtLonLat(179, -85, 0), { z: 0, x: 0, y: 0 });
  // z=1 : coin sud-est du monde
  assert.deepEqual(scheme.tileAtLonLat(179, -85, 1), { z: 1, x: 1, y: 1 });
  // z=4 : 16x16. Constantine (6.61E, 36.27N)
  const tile = scheme.tileAtLonLat(6.61, 36.27, 4);
  assert.equal(tile.z, 4);
  const bounds = scheme.boundsOf(4, tile.x, tile.y);
  const { x, y } = projection.forward(6.61, 36.27);
  assert.ok(x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY);
});

test('TileScheme : roundtrip centre de tuile, enfants, parent', () => {
  for (let z = 0; z <= 6; z += 1) {
    const n = 2 ** z;
    for (let i = 0; i < 20; i += 1) {
      const x = (i * 7919) % n; const y = (i * 104729) % n;
      const b = scheme.boundsOf(z, x, y);
      const center = scheme.tileAt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z);
      assert.deepEqual(center, { z, x, y }, `roundtrip z${z} ${x}/${y}`);
    }
  }
  const parent = { z: 3, x: 5, y: 7 };
  const children = scheme.childTiles(3, 5, 7);
  assert.equal(children.length, 4);
  const pb = scheme.boundsOf(3, 5, 7);
  let coveredX = pb.minX;
  for (const child of children) {
    const cb = scheme.boundsOf(child.z, child.x, child.y);
    assert.ok(cb.minX >= pb.minX && cb.maxX <= pb.maxX && cb.minY >= pb.minY && cb.maxY <= pb.maxY);
    assert.equal(scheme.parentTile(child.z, child.x, child.y).x, 5);
    assert.equal(scheme.parentTile(child.z, child.x, child.y).y, 7);
  }
  // 4 enfants emboites sans lacune le long de X (par paires) :
  // minX triees = [a, a, a+w, a+w] avec w = demi-largeur du parent
  const xs = children.map((c) => scheme.boundsOf(c.z, c.x, c.y).minX).sort((a, b) => a - b);
  const halfWidth = (pb.maxX - pb.minX) / 2;
  assert.equal(xs[1] - xs[0], 0, 'deux enfants partagent le meme minX');
  assert.ok(Math.abs((xs[2] - xs[1]) - halfWidth) < 1e-6, 'pas de lacune entre les deux colonnes');
});

test('TileScheme : tilesForBounds couvre le monde et la marge', () => {
  const world = { minX: -WORLD_SIZE / 2, minY: -WORLD_SIZE / 2, maxX: WORLD_SIZE / 2, maxY: WORLD_SIZE / 2 };
  for (const z of [0, 2, 5]) {
    assert.equal(scheme.tilesForBounds(world, z, 0).length, 4 ** z, `monde z${z}`);
  }
  const c = projection.forward(3.05, 36.35);
  const small = { minX: c.x - 5000, minY: c.y - 5000, maxX: c.x + 5000, maxY: c.y + 5000 };
  const z = 4;
  const tiles = scheme.tilesForBounds(small, z, 1);
  // marge 1 : la vue + anneau ; chaque centre de tuile est proche du centre
  const center = scheme.tileAt(c.x, c.y, z);
  const keys = new Set(tiles.map((t) => zxyKey(t.z, t.x, t.y)));
  assert.ok(keys.has(zxyKey(z, center.x, center.y)), 'la tuile du centre est dans le set');
  assert.ok(tiles.length >= 4, 'marge presente');
  for (const t of tiles) {
    const d = Math.max(Math.abs(t.x - center.x), Math.abs(t.y - center.y));
    assert.ok(d <= 1, 'marge de 1 tuile respectee');
  }
});

test('zxyKey : roundtrip et validation', () => {
  assert.deepEqual(parseZxyKey(zxyKey(12, 3456, 789)), { z: 12, x: 3456, y: 789 });
  assert.throws(() => parseZxyKey('12/3456'), RangeError);
});

// ---------------------------------------------------------------- cache
test('TileCache : LRU eviction et stats', () => {
  const lru = new TileCache({ maxEntries: 3 });
  lru.set('a', { id: 'a' }); lru.set('b', { id: 'b' }); lru.set('c', { id: 'c' });
  lru.get('a'); // a devient le plus recent
  lru.set('d', { id: 'd' }); // evictue b (le plus ancien)
  assert.ok(lru.has('a') && lru.has('c') && lru.has('d'));
  assert.ok(!lru.has('b'));
  assert.equal(lru.stats.evictions, 1);
  assert.equal(lru.get('b'), undefined);
  assert.equal(lru.stats.misses, 1);
  lru.clear();
  assert.equal(lru.size, 0);
});

// ------------------------------------------------------------- scheduler
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('TileScheduler : ordre par priorite, concurrence, annulation, dedup', async () => {
  const order = [];
  let maxConcurrent = 0; let concurrent = 0;
  const make = (key, priority, delay) => ({
    key,
    priority,
    run: async (signal) => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!signal.cancelled) concurrent -= 1;
      return { key, cancelled: signal.cancelled };
    },
    onDone: (result) => order.push(`${key}:${result.cancelled ? 'cancelled' : 'done'}`),
  });
  const scheduler = new TileScheduler({ concurrency: 1 });
  // Le scheduler est work-conserving : le premier slot va au seul candidat
  // present. On bloque donc le slot, puis on enfile les 3 jobs : quand le
  // slot se libere, l ordre doit etre par priorite (high > mid > low).
  scheduler.enqueue(make('blocker', 100, 10));
  scheduler.enqueue(make('low', 1, 1));
  scheduler.enqueue(make('high', 9, 1));
  scheduler.enqueue(make('mid', 5, 1));
  await new Promise((resolve) => setTimeout(resolve, 60)); // 10 + 1 + 1 + 1 ms + marge
  assert.deepEqual(order, ['blocker:done', 'high:done', 'mid:done', 'low:done'], 'ordre par priorite quand le slot se libere');
  assert.equal(maxConcurrent, 1, 'concurrency 1 respectee');

  const s2 = new TileScheduler({ concurrency: 2 });
  let peak = 0; let cur = 0;
  const track = (key) => ({
    key, priority: 0,
    run: async () => { cur += 1; peak = Math.max(peak, cur); await tick(); cur -= 1; return { key }; },
    onDone: () => {},
  });
  s2.enqueue(track('a')); s2.enqueue(track('b')); s2.enqueue(track('c'));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(peak >= 2, `concurrence utilisee (pic ${peak})`);
  assert.ok(peak <= 2, `concurrency 2 respectee (pic ${peak})`);

  // annulation d un job en file
  const cancelled = [];
  const s3 = new TileScheduler({ concurrency: 1 });
  s3.enqueue({ key: 'busy', priority: 0, run: async (signal) => { await new Promise((r) => setTimeout(r, 5)); return { cancelled: signal.cancelled }; }, onDone: () => {} });
  s3.enqueue({ key: 'victim', priority: 0, run: async () => {}, onDone: (r) => cancelled.push(r.cancelled) });
  s3.cancel('victim');
  await tick();
  assert.deepEqual(cancelled, [true], 'job en file annule -> onDone cancelled');
  assert.equal(s3.stats.cancelled, 1);
  assert.equal(s3.enqueue({ key: 'busy', priority: 0, run: async () => {}, onDone: () => {} }), null, 'dedup job actif');
  s3.cancelAll(); // busy (actif) recoit signal.cancelled ; il devient idle quand son run termine
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(s3.idle, 'idle apres cancelAll (run du job actif termine)');
});

// ------------------------------------------------- manager + monolithe
function makeSource(cacheToUse) {
  const source = new MonolithTileSource(cacheToUse);
  source.loadTileCalls = 0;
  const original = source.loadTile.bind(source);
  source.loadTile = async (tile, context) => {
    source.loadTileCalls += 1;
    return original(tile, context);
  };
  return source;
}

test('GATE : chargement par viewport + clipping correct (Mode A)', async () => {
  const source = makeSource(cache);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 4 });
  const c = projection.forward(6.61, 36.27); // Constantine
  const bounds = { minX: c.x - 2_000_000, minY: c.y - 1_000_000, maxX: c.x + 2_000_000, maxY: c.y + 1_000_000 };
  const z = 3;
  const result = await manager.loadViewport(bounds, z);
  assert.equal(result.cancelled, false);
  assert.ok(result.tiles.length > 0);
  const generated = result.tiles.filter((t) => t.data);
  assert.ok(generated.length > 0, 'au moins une tuile generee');
  // Chaque feature de chaque tuile est DANS la bbox de la tuile
  for (const entry of generated) {
    const tb = scheme.boundsOf(entry.tile.z, entry.tile.x, entry.tile.y);
    for (const feature of entry.data.features) {
      assert.ok(feature.bbox.minX >= tb.minX - 1e-6 && feature.bbox.maxX <= tb.maxX + 1e-6, 'bbox feature <= bbox tuile (X)');
      assert.ok(feature.bbox.minY >= tb.minY - 1e-6 && feature.bbox.maxY <= tb.maxY + 1e-6, 'bbox feature <= bbox tuile (Y)');
      // Forme backend-compatible : les 4 cles des items du cache
      assert.deepEqual(Object.keys(feature).sort(), ['bbox', 'feature', 'geometry', 'id']);
    }
  }
  // Aucune feature dupliquee DANS une meme tuile
  for (const entry of generated) {
    const ids = entry.data.features.map((f) => f.id);
    assert.equal(new Set(ids).size, ids.length, 'pas de doublon intra-tuile');
  }
  assert.ok(source.loadTileCalls > 0);
});

test('GATE : absence de duplication inter-tuiles (feature dans exactement N tuiles)', async () => {
  const source = makeSource(cache);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 8 });
  // Vue nationale a z=3 : les contours de wilayas traversent beaucoup de bordures
  const world = { minX: -WORLD_SIZE / 2, minY: -WORLD_SIZE / 2, maxX: WORLD_SIZE / 2, maxY: WORLD_SIZE / 2 };
  const result = await manager.loadViewport(world, 3, { margin: 0 });
  const occurrences = new Map(); // id -> Set(cles de tuiles)
  for (const entry of result.tiles) {
    if (!entry.data) continue;
    for (const feature of entry.data.features) {
      if (!occurrences.has(feature.id)) occurrences.set(feature.id, new Set());
      occurrences.get(feature.id).add(zxyKey(entry.tile.z, entry.tile.x, entry.tile.y));
    }
  }
  // Recalcul par brute force : pour chaque feature du cache, combien de tuiles
  // du viewport la recoupent (clip non vide) ?
  const tiles = scheme.tilesForBounds(world, 3, 0);
  for (const item of cache.features) {
    if (!item.geometry) continue;
    let expected = 0;
    for (const tile of tiles) {
      const tb = scheme.boundsOf(tile.z, tile.x, tile.y);
      if (!item.bbox || item.bbox.maxX < tb.minX || item.bbox.minX > tb.maxX
        || item.bbox.maxY < tb.minY || item.bbox.minY > tb.maxY) continue;
      if (clipGeometry(item.geometry, tb)) expected += 1;
    }
    const got = occurrences.get(item.id)?.size ?? 0;
    assert.equal(got, expected, `feature ${item.id} presente dans ${expected} tuiles (obtenu ${got})`);
  }
});

test('GATE : cache — deux viewports identiques consecutifs = 0 appel source', async () => {
  const source = makeSource(cache);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 4 });
  const c = projection.forward(3.05, 36.75); // Alger
  const bounds = { minX: c.x - 1_500_000, minY: c.y - 1_000_000, maxX: c.x + 1_500_000, maxY: c.y + 1_000_000 };
  const first = await manager.loadViewport(bounds, 4);
  assert.ok(first.tiles.length > 0);
  const callsAfterFirst = source.loadTileCalls;
  assert.ok(callsAfterFirst > 0);
  const second = await manager.loadViewport(bounds, 4);
  assert.equal(source.loadTileCalls, callsAfterFirst, 'aucun nouvel appel source');
  assert.ok(second.tiles.every((entry) => entry.fromCache), 'tout vient du cache');
  assert.equal(manager.cache.size, new Set(second.tiles.map((entry) => entry.key)).size);
});

function makeSlowSource(cacheToUse, delay) {
  const source = new MonolithTileSource(cacheToUse);
  source.loadTileCalls = 0;
  const realLoad = source.loadTile.bind(source);
  source.loadTile = async (tile, context) => {
    source.loadTileCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, delay));
    return realLoad(tile, context);
  };
  return source;
}

test('GATE : dedup — deux viewports concurrents partagent les jobs', async () => {
  // Source lente pour garantir le chevauchement
  const source = makeSlowSource(cache, 5);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 2 });
  const c = projection.forward(3.05, 36.75);
  const bounds = { minX: c.x - 1_500_000, minY: c.y - 1_000_000, maxX: c.x + 1_500_000, maxY: c.y + 1_000_000 };
  const [a, b] = await Promise.all([manager.loadViewport(bounds, 4), manager.loadViewport(bounds, 4)]);
  const tileKeys = new Set(a.tiles.map((entry) => entry.key));
  assert.ok(tileKeys.size > 1, 'plusieurs tuiles');
  // Le deuxieme viewport a reconfirme les jobs : la source n a ete appelee
  // qu UNE fois par tuile.
  assert.equal(source.loadTileCalls, tileKeys.size, 'un appel source par tuile (dedup)');
  assert.ok(manager.stats.duplicatesPrevented >= tileKeys.size, 'duplicatesPrevented compte');
  assert.ok(a.tiles.length === b.tiles.length);
});

test('GATE : annulation — nouveau viewport annule les jobs hors vue', async () => {
  const source = makeSlowSource(cache, 8);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 2 });
  const c1 = projection.forward(6.61, 36.27); // Constantine
  const c2 = projection.forward(0.25, 26.0); // deep Sahara (aucun chevauchement a z3)
  const b1 = { minX: c1.x - 1_000_000, minY: c1.y - 1_000_000, maxX: c1.x + 1_000_000, maxY: c1.y + 1_000_000 };
  const b2 = { minX: c2.x - 1_000_000, minY: c2.y - 1_000_000, maxX: c2.x + 1_000_000, maxY: c2.y + 1_000_000 };
  const p1 = manager.loadViewport(b1, 3);
  const p2 = manager.loadViewport(b2, 3); // annule les jobs de Constantine
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.cancelled, true, 'viewport 1 annule');
  assert.equal(r2.cancelled, false, 'viewport 2 intact');
  assert.ok(r1.tiles.some((entry) => entry.cancelled), 'resultats annules visibles');
  assert.ok(manager.stats.cancelled > 0, 'stats.cancelled > 0');
  // Le viewport 2 est complet et cache
  assert.ok(r2.tiles.every((entry) => entry.data || entry.fromCache));
});

test('GATE : stabilite — 3 viewports identiques = 1 seule generation de tuiles', async () => {
  const source = makeSource(cache);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 4 });
  const c = projection.forward(3.05, 36.75);
  const bounds = { minX: c.x - 1_500_000, minY: c.y - 1_000_000, maxX: c.x + 1_500_000, maxY: c.y + 1_000_000 };
  await manager.loadViewport(bounds, 4);
  const calls = source.loadTileCalls;
  await manager.loadViewport(bounds, 4);
  await manager.loadViewport(bounds, 4);
  assert.equal(source.loadTileCalls, calls, 'stabilite : 0 appel supplementaire');
  assert.equal(manager.stats.viewportLoads, 3);
});

test('TileSource est abstrait ; MonolithTileSource sans cache refuse', () => {
  assert.throws(() => new TileSource(), RangeError);
  assert.throws(() => new MonolithTileSource(null), RangeError);
});
