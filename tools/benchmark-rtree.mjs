// P3-2 — Benchmark GRILLE vs R-TREE sur le dataset P1 + distributions synthetiques.
// Usage: node tools/benchmark-rtree.mjs [--json]
// Regle R2 : mesure avant decision. Output = donnees de l'ADR-011.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const { WebMercatorProjection } = await import(root + 'geo-engine/core/web-mercator.js');
const { GridSpatialIndex } = await import(root + 'geo-engine/spatial/grid-index.js');
const { RTreeSpatialIndex } = await import(root + 'geo-engine/spatial/rtree-index.js');

const projection = new WebMercatorProjection();
const heapUsed = () => process.memoryUsage().heapUsed / 1048576;
const now = () => performance.now();

function bboxOf(feature) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  const walk = (coords) => {
    if (typeof coords[0] === 'number') {
      const { x, y } = projection.forward(coords[0], coords[1]);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    } else coords.forEach(walk);
  };
  walk(feature.geometry.coordinates);
  return { minX, minY, maxX, maxY };
}

function benchmarkIndex(label, factory, items, queries) {
  const h0 = heapUsed();
  const t0 = now();
  const index = factory(items);
  const buildMs = now() - t0;
  const h1 = heapUsed();
  let queryMs = 0;
  let totalHits = 0;
  const perQuery = [];
  for (const q of queries) {
    const s = now();
    const hits = index.search(q.bounds);
    queryMs += now() - s;
    totalHits += hits.length;
    perQuery.push({ name: q.name, hits: hits.length, ms: +(now() - s).toFixed(3) });
  }
  const h2 = heapUsed();
  return { label, buildMs: +buildMs.toFixed(2), memMB: +(h2 - h0).toFixed(1), queryMs: +queryMs.toFixed(2), perQuery, totalHits };
}

// --- dataset national (P1) -------------------------------------------------
const fc = JSON.parse(readFileSync(root + 'data/datasets/commune-boundaries-1536-lines.geojson', 'utf8'));
const items = fc.features.map((f, i) => ({ id: i, bbox: bboxOf(f) }));

const q = (lon, lat, span) => {
  const { x, y } = projection.forward(lon, lat);
  return { minX: x - span, minY: y - span, maxX: x + span, maxY: y + span };
};
const queries = [
  { name: 'constantine-300km', bounds: q(3.05, 36.35, 300_000) },
  { name: 'alger-300km', bounds: q(3.05, 36.75, 300_000) },
  { name: 'timimoun-300km', bounds: q(2.8, 31.0, 300_000) },
  { name: 'full-extent', bounds: { minX: -20_037_508, minY: -20_037_508, maxX: 20_037_508, maxY: 20_037_508 } },
  { name: 'petite-bbox-10km-constantine', bounds: q(6.61, 36.27, 10_000) },
];

// --- distribution synthetique : Alger dense / Sahara vide (pire cas grille) --
function denseSynthetic(count = 5000, seed = 2026) {
  let a = seed;
  const rnd = () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
  const out = [];
  const alger = projection.forward(3.05, 36.75);
  for (let i = 0; i < count; i += 1) {
    let x; let y;
    if (i < count * 0.8) { // 80% dans un rayon de 100 km autour d Alger
      x = alger.x + (rnd() - 0.5) * 200_000;
      y = alger.y + (rnd() - 0.5) * 200_000;
    } else { // 20% reparties sur tout le pays
      x = -18_000_000 + rnd() * 36_000_000;
      y = -14_000_000 + rnd() * 28_000_000;
    }
    const s = 10_000 + rnd() * 40_000;
    out.push({ id: i, bbox: { minX: x, minY: y, maxX: x + s, maxY: y + s } });
  }
  return out;
}
const denseItems = denseSynthetic();
const denseQueries = [
  { name: 'alger-centre-50km', bounds: q(3.05, 36.75, 50_000) },
  { name: 'sahara-vide-500km', bounds: q(0.2, 26.0, 500_000) },
  { name: 'full-extent', bounds: { minX: -20_037_508, minY: -20_037_508, maxX: 20_037_508, maxY: 20_037_508 } },
];

function run(label, setItems, setQueries) {
  const grid = benchmarkIndex('grille', (its) => { const g = new GridSpatialIndex(); its.forEach((i) => g.insert(i)); return g; }, setItems, setQueries);
  const rtreeStr = benchmarkIndex('rtree-STR', (its) => new RTreeSpatialIndex().build(its), setItems, setQueries);
  const rtreeInsert = benchmarkIndex('rtree-insert', (its) => { const t = new RTreeSpatialIndex(); its.forEach((i) => t.insert(i)); return t; }, setItems, setQueries);
  return { label, grid, rtreeStr, rtreeInsert };
}

const version = execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const report = {
  version,
  date: new Date().toISOString(),
  node: process.version,
  national: run('national-1536-limites-communes', items, queries),
  dense: run('synthetique-alger-dense-5000', denseItems, denseQueries),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const section of ['national', 'dense']) {
    const r = report[section];
    console.log(`\n=== ${r.label} ===`);
    for (const idx of [r.grid, r.rtreeStr, r.rtreeInsert]) {
      console.log(`  ${idx.label.padEnd(14)} build=${idx.buildMs}ms mem=+${idx.memMB}MB queries=${idx.queryMs}ms`);
      for (const pq of idx.perQuery) console.log(`     ${pq.name.padEnd(32)} hits=${String(pq.hits).padStart(5)} ${pq.ms}ms`);
    }
  }
}
