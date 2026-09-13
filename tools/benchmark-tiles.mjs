// GATE TILE (P4) — benchmark du tile engine sur les datasets P1.
// Usage: node tools/benchmark-tiles.mjs [--json]
// Mesure : generation de tuiles (Mode A monolithe), pan simule
// (sequence de viewports -> annulation + reconfirmation), cache.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const { WebMercatorProjection, WORLD_SIZE } = await import(root + 'geo-engine/core/web-mercator.js');
const { ProjectedFeatureCache } = await import(root + 'geo-engine/geometry/projected-cache.js');
const { TileScheme } = await import(root + 'geo-engine/tiles/tile-scheme.js');
const { MonolithTileSource } = await import(root + 'geo-engine/tiles/tile-source.js');
const { TileManager } = await import(root + 'geo-engine/tiles/tile-manager.js');

const projection = new WebMercatorProjection();
const scheme = new TileScheme({ projection });
const now = () => performance.now();

function loadDataset(file) {
  const fc = JSON.parse(readFileSync(root + file, 'utf8'));
  const cache = new ProjectedFeatureCache(projection).load(fc);
  return { name: file.split('/').pop(), cache, features: cache.features.length };
}

const viewports = [
  { name: 'constantine', lon: 6.61, lat: 36.27 },
  { name: 'alger', lon: 3.05, lat: 36.75 },
  { name: 'timimoun', lon: 0.25, lat: 26.0 },
  { name: 'oranie', lon: -0.63, lat: 35.7 },
];

function boundsAround(lon, lat, spanMeters) {
  const { x, y } = projection.forward(lon, lat);
  return { minX: x - spanMeters, minY: y - spanMeters, maxX: x + spanMeters, maxY: y + spanMeters };
}

const world = { minX: -WORLD_SIZE / 2, minY: -WORLD_SIZE / 2, maxX: WORLD_SIZE / 2, maxY: WORLD_SIZE / 2 };

async function benchDataset(dataset, zooms) {
  const source = new MonolithTileSource(dataset.cache);
  const manager = new TileManager(source, scheme, { margin: 0, concurrency: 8 });
  const rows = [];
  for (const z of zooms) {
    for (const vp of viewports) {
      const span = WORLD_SIZE / 2 ** z / 3; // viewport ~ 1/3 de tuile-largeur * 3 = couvrant
      const t0 = now();
      const result = await manager.loadViewport(boundsAround(vp.lon, vp.lat, span), z);
      const generated = result.tiles.filter((entry) => entry.data).length;
      const cached = result.tiles.filter((entry) => entry.fromCache).length;
      const generatedReal = result.tiles.filter((entry) => entry.data && !entry.fromCache).length;
      rows.push({
        zoom: z, viewport: vp.name, tiles: result.tiles.length, generated: generatedReal, cached,
        cancelled: result.cancelled,
        loadMs: +(now() - t0).toFixed(2),
        featuresInTiles: result.tiles.reduce((sum, entry) => sum + (entry.data?.features?.length ?? 0), 0),
      });
    }
    // vue nationale complete
    const t0 = now();
    const full = await manager.loadViewport(world, z);
    rows.push({
      zoom: z, viewport: 'full-pays', tiles: full.tiles.length,
      generated: full.tiles.filter((entry) => entry.data && !entry.fromCache).length,
      cached: full.tiles.filter((entry) => entry.fromCache).length,
      cancelled: full.cancelled,
      loadMs: +(now() - t0).toFixed(2),
      featuresInTiles: full.tiles.reduce((sum, entry) => sum + (entry.data?.features?.length ?? 0), 0),
    });
  }
  // Pan simule : Constantine -> Alger -> Timimoun en generation successive,
  // sans attendre (les viewports precedants sont annules en cours de route).
  const panSource = new MonolithTileSource(dataset.cache);
  const panManager = new TileManager(panSource, scheme, { margin: 1, concurrency: 4 });
  // Pan a z=6 : les blocs 3x3 (marge 1) de Constantine/Alger se recoupent
  // partiellement -> teste A LA FOIS la re-confirmation et l annulation.
  const panZ = 6;
  const pan = [viewports[0], viewports[1], viewports[2]];
  const panResults = [];
  const promises = pan.map(async (vp, i) => {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 2)); // chevauchement
    const t0 = now();
    const result = await panManager.loadViewport(boundsAround(vp.lon, vp.lat, WORLD_SIZE / 2 ** panZ / 4), panZ);
    panResults.push({
      viewport: vp.name, cancelled: result.cancelled, tiles: result.tiles.length,
      loadMs: +(now() - t0).toFixed(2),
      annulees: result.tiles.filter((entry) => entry.cancelled).length,
    });
  });
  await Promise.all(promises);
  return {
    name: dataset.name,
    features: dataset.features,
    sourceStats: source.stats,
    cacheHits: manager.cache.stats.hits,
    cacheMisses: manager.cache.stats.misses,
    duplicatesPrevented: manager.stats.duplicatesPrevented,
    cancelledJobs: manager.stats.cancelled,
    rows,
    pan: { zoom: panZ, results: panResults, cancelled: panManager.stats.cancelled, duplicatesPrevented: panManager.stats.duplicatesPrevented },
  };
}

const version = execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const report = {
  version,
  date: new Date().toISOString(),
  node: process.version,
  datasets: [
    await benchDataset(loadDataset('data/datasets/wilaya-boundaries-69.geojson'), [3, 4]),
    await benchDataset(loadDataset('data/datasets/commune-boundaries-1536-lines.geojson'), [3, 4, 5]),
  ],
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const d of report.datasets) {
    console.log(`\n=== ${d.name} (${d.features} features) ===`);
    for (const row of d.rows) {
      console.log(`  z${row.zoom} ${row.viewport.padEnd(14)} tiles=${String(row.tiles).padStart(3)} generees=${String(row.generated).padStart(3)} cachees=${String(row.cached).padStart(3)} load=${row.loadMs}ms featuresTuiles=${row.featuresInTiles}${row.cancelled ? ' [ANNULEE]' : ''}`);
    }
    console.log(`  cache: ${d.cacheHits} hits / ${d.cacheMisses} misses · dedup=${d.duplicatesPrevented} · annulations=${d.cancelledJobs}`);
    for (const p of d.pan.results) {
      console.log(`  PAN z${d.pan.zoom} ${p.viewport.padEnd(12)} tiles=${p.tiles} (annulees=${p.annulees}) ${p.loadMs}ms ${p.cancelled ? '[PARTIELLEMENT ANNULE]' : '[OK]'}`);
    }
    console.log(`  PAN stats: annulations=${d.pan.cancelled} · dedup=${d.pan.duplicatesPrevented}`);
  }
}
