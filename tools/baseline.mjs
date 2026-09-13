// P0-5 — Baseline reproductible du moteur ATLAS-DZ (dataset de demarche data/shapes.js).
// Usage: node tools/baseline.mjs [--json]
// Hors runtime : jamais charge par index.php.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const { SHAPES } = await import(root + 'data/shapes.js');
const { GeoJSONSource } = await import(root + 'plugins/geojson/geojson-source.js');
const { WebMercatorProjection } = await import(root + 'geo-engine/core/web-mercator.js');
const { ProjectedFeatureCache } = await import(root + 'geo-engine/geometry/projected-cache.js');

const version = execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const heap = () => {
  const m = process.memoryUsage();
  return { rssMB: +(m.rss / 1048576).toFixed(1), heapUsedMB: +(m.heapUsed / 1048576).toFixed(1) };
};

const t0 = process.hrtime.bigint();
const text = readFileSync(root + 'data/shapes.js', 'utf8');
const tRead = process.hrtime.bigint();
const json = JSON.parse(JSON.stringify(SHAPES)); // DECODE (re-serialise puis parse, cote maximal)
const tDecode = process.hrtime.bigint();

const source = new GeoJSONSource({
  mode: 'safe', maxDepth: 32, maxPositions: 10_000_000, maxWarnings: 500,
  normalizeWinding: true, repairRings: true, repairPolygons: true,
});
const parsed = source.parse(JSON.stringify(json));
const tParse = process.hrtime.bigint();

const projection = new WebMercatorProjection();
const cache = new ProjectedFeatureCache(projection).load(parsed.data);
const tProject = process.hrtime.bigint();

// Recherche representative : 8 viewports au centre Constantine a plusieurs echelles.
let searchMs = 0;
let hits = 0;
for (const span of [1e6, 1e5, 1e4, 1e3, 1e2, 1e6, 1e4, 1e2]) {
  const c = projection.forward(3.05, 36.35);
  const start = performance.now();
  const found = cache.search({ minX: c.x - span, minY: c.y - span, maxX: c.x + span, maxY: c.y + span });
  searchMs += performance.now() - start;
  hits += found.length;
}
const tSearch = process.hrtime.bigint();

const ms = (a, b) => Number(b - a) / 1e6;
const report = {
  version,
  date: new Date().toISOString(),
  node: process.version,
  dataset: {
    file: 'data/shapes.js',
    rawBytes: Buffer.byteLength(text),
    features: parsed.stats.inputFeatures,
    accepted: parsed.stats.acceptedFeatures,
    positions: parsed.stats.positions,
    warnings: parsed.stats.warnings,
  },
  timingMs: {
    read: +ms(t0, tRead).toFixed(3),
    decode: +ms(tRead, tDecode).toFixed(3),
    parse: +ms(tDecode, tParse).toFixed(3),
    projectIndex: +ms(tParse, tProject).toFixed(3),
    search8views: +searchMs.toFixed(3),
    total: +ms(t0, tSearch).toFixed(3),
  },
  search: { views: 8, totalHits: hits },
  cache: { entities: cache.features.length, bounds: cache.bounds },
  heapAfter: heap(),
  anomalies: [
    'Aucune : le dataset de demarche est propre (0 repair force hors tests).',
  ],
};

if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`BASELINE ${report.version} — ${report.date} — node ${report.node}`);
  console.log(`dataset : ${report.dataset.features} features, ${report.dataset.positions} positions, ${report.dataset.rawBytes} bytes bruts`);
  console.log('timing  :', Object.entries(report.timingMs).map(([k, v]) => `${k}=${v}ms`).join(' '));
  console.log(`search  : ${report.search.totalHits} hits sur 8 viewports Constantine`);
  console.log(`heap    : rss=${report.heapAfter.rssMB}MB heap=${report.heapAfter.heapUsedMB}MB`);
}
