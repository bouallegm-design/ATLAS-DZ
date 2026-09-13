// P1 — Certification nationale : pipeline complet sur les datasets réels algériens.
// Usage: node tools/benchmark-1541.mjs [--json] [--lite]
//   --json : sortie machine complète
//   --lite : saute le dataset 24 Mo (les 3 premiers runs valident l'outillage)
// Hors runtime : jamais charge par index.php (regle R8).
//
// FIRST PAINT / FPS ne sont pas mesurables sous Node : voir la procedure
// navigateur dans docs/BENCHMARK-001.md (télémétrie de l'app, export JSON).
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const { WebMercatorProjection } = await import(root + 'geo-engine/core/web-mercator.js');
const { ProjectedFeatureCache } = await import(root + 'geo-engine/geometry/projected-cache.js');
const { GeoJSONSource } = await import(root + 'plugins/geojson/geojson-source.js');

const SOURCE_OPTIONS = {
  mode: 'safe', maxDepth: 32, maxPositions: 10_000_000, maxWarnings: 500,
  normalizeWinding: true, repairRings: true, repairPolygons: true,
}; // identique a assets/js/app.js (sourceOptions)

const datasets = [
  { id: 'points-1541', file: 'data/datasets/communes-1541-points.geojson', kind: 'Point' },
  { id: 'wilayas-69', file: 'data/datasets/wilaya-boundaries-69.geojson', kind: 'Polygon' },
  { id: 'lines-1536', file: 'data/datasets/commune-boundaries-1536-lines.geojson', kind: 'LineString' },
].filter((d) => !(process.argv.includes('--lite') && d.id === 'lines-1536'));

const projection = new WebMercatorProjection();
const heap = () => {
  const m = process.memoryUsage();
  return { heapUsedMB: +(m.heapUsed / 1048576).toFixed(1), rssMB: +(m.rss / 1048576).toFixed(1) };
};
const ms = (a, b) => +(Number(b - a) / 1e6).toFixed(3);

function countPositions(geometry) {
  if (!geometry) return 0;
  if (geometry.type === 'GeometryCollection') return geometry.geometries.reduce((s, g) => s + countPositions(g), 0);
  if (!geometry.coordinates) return 0;
  let positions = 0;
  const walk = (value) => {
    if (Array.isArray(value[0])) value.forEach(walk);
    else positions += 1;
  };
  walk(geometry.coordinates);
  return positions;
}

function benchDataset(spec) {
  const t = {};
  const t0 = process.hrtime.bigint();
  const text = readFileSync(root + spec.file, 'utf8'); // READ + TextDecoder (equiv. navigateur)
  t.read = { ms: ms(t0, (x => x)(process.hrtime.bigint())), rawBytes: Buffer.byteLength(text) };
  const t1 = process.hrtime.bigint();
  const input = JSON.parse(text); // DECODE JSON pur (informatif : chemin "format binaire" a comparer en P13)
  t.decode = { ms: ms(t1, (x => x)(process.hrtime.bigint())) };

  // Chemin application reel : worker lit le buffer, TextDecoder, puis parse(text).
  const t2 = process.hrtime.bigint();
  const source = new GeoJSONSource(SOURCE_OPTIONS);
  const parsed = source.parse(text);
  t.parse = {
    ms: ms(t2, (x => x)(process.hrtime.bigint())),
    inputFeatures: parsed.stats.inputFeatures,
    acceptedFeatures: parsed.stats.acceptedFeatures,
    rejectedFeatures: parsed.stats.rejectedFeatures,
    positions: parsed.stats.positions,
    warnings: parsed.stats.warnings,
    repairedRings: parsed.stats.repairedRings,
    normalizedRings: parsed.stats.normalizedRings,
    retypedGeometries: parsed.stats.retypedGeometries,
    normalizedBytes: JSON.stringify(parsed.data).length,
  };

  const t3 = process.hrtime.bigint();
  const heapBefore = heap();
  const cache = new ProjectedFeatureCache(projection).load(parsed.data);
  t.projectIndex = { ms: ms(t3, (x => x)(process.hrtime.bigint())) };

  // 4 viewports representatifs : Constantine, Alger, Timimoun (Sahara), etendue complete.
  const views = [
    { name: 'constantine', center: projection.forward(3.05, 36.35), span: 300000 },
    { name: 'alger', center: projection.forward(3.05, 36.75), span: 300000 },
    { name: 'timimoun', center: projection.forward(2.8, 31.0), span: 300000 },
    { name: 'full', center: projection.forward((cache.bounds.minX + cache.bounds.maxX) / 2 / 6378137 * 180 / Math.PI, 0), span: Infinity },
  ];
  const search = [];
  let searchMs = 0;
  for (const view of views) {
    const b = view.span === Infinity
      ? { minX: cache.bounds.minX - 10, minY: cache.bounds.minY - 10, maxX: cache.bounds.maxX + 10, maxY: cache.bounds.maxY + 10 }
      : { minX: view.center.x - view.span, minY: view.center.y - view.span, maxX: view.center.x + view.span, maxY: view.center.y + view.span };
    const start = performance.now();
    const hits = cache.search(b);
    searchMs += performance.now() - start;
    search.push({ name: view.name, hits: hits.length });
  }
  const heapAfter = heap();
  t.search = { ms: +searchMs.toFixed(3), results: search };
  t.memory = { heapBefore, heapAfter, heapDeltaMB: +(heapAfter.heapUsedMB - heapBefore.heapUsedMB).toFixed(1) };
  t.total = { ms: ms(t0, (x => x)(process.hrtime.bigint())) };
  return { id: spec.id, kind: spec.kind, ...t };
}

// Progression : 1 -> 10 -> 50 -> 200 -> 1 wilaya (25 Constantine) -> tout
function benchProgression(spec) {
  const t0 = process.hrtime.bigint();
  const text = readFileSync(root + spec.file, 'utf8');
  const input = JSON.parse(text);
  const byWilaya = (code) => ({
    type: 'FeatureCollection',
    features: input.features.filter((f) => String(f.properties?.['ref:ONS'] ?? f.properties?.wilaya_code ?? '').startsWith(code)),
  });
  const steps = [
    { name: '1', fc: { type: 'FeatureCollection', features: input.features.slice(0, 1) } },
    { name: '10', fc: { type: 'FeatureCollection', features: input.features.slice(0, 10) } },
    { name: '50', fc: { type: 'FeatureCollection', features: input.features.slice(0, 50) } },
    { name: '200', fc: { type: 'FeatureCollection', features: input.features.slice(0, 200) } },
    { name: 'wilaya-25-constantine', fc: byWilaya('25') },
    { name: 'all', fc: input },
  ];
  const rows = [];
  for (const step of steps) {
    const source = new GeoJSONSource(SOURCE_OPTIONS);
    const s1 = process.hrtime.bigint();
    const parsed = source.parse(JSON.stringify(step.fc));
    const s2 = process.hrtime.bigint();
    const cache = new ProjectedFeatureCache(projection).load(parsed.data);
    const s3 = process.hrtime.bigint();
    const c = projection.forward(3.05, 36.35);
    const s4 = performance.now();
    const hits = cache.search({ minX: c.x - 500000, minY: c.y - 500000, maxX: c.x + 500000, maxY: c.y + 500000 });
    const s5 = performance.now();
    rows.push({
      step: step.name,
      features: step.fc.features.length,
      positions: parsed.stats.positions,
      parseMs: +Number(s2 - s1) / 1e6,
      projectIndexMs: +Number(s3 - s2) / 1e6,
      searchConstantineMs: +(s5 - s4),
      searchHits: hits.length,
      heapMB: +(process.memoryUsage().heapUsed / 1048576).toFixed(1),
    });
  }
  return { dataset: spec.id, totalMs: +Number(process.hrtime.bigint() - t0) / 1e6, rows };
}

const version = execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const report = {
  version,
  date: new Date().toISOString(),
  node: process.version,
  note: 'FIRST PAINT / FPS a mesurer dans le navigateur (procedure docs/BENCHMARK-001.md)',
  datasets: datasets.map(benchDataset),
  progression: benchProgression(datasets.find((d) => d.id === 'lines-1536') ?? datasets.at(-1)),
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`CERTIFICATION ${report.version} — ${report.date} — node ${report.node}\n`);
  for (const d of report.datasets) {
    console.log(`■ ${d.id} (${d.kind})`);
    console.log(`   read=${d.read.ms}ms (${d.read.rawBytes} B) decode=${d.decode.ms}ms parse=${d.parse.ms}ms projectIndex=${d.projectIndex.ms}ms search=${d.search.ms}ms TOTAL=${d.total.ms}ms`);
    console.log(`   features=${d.parse.inputFeatures} accepte=${d.parse.acceptedFeatures} rejet=${d.parse.rejectedFeatures} positions=${d.parse.positions} warn=${d.parse.warnings} retype=${d.parse.retypedGeometries} anneauxNormalises=${d.parse.normalizedRings}`);
    console.log(`   normalise=${d.parse.normalizedBytes} B | memoire delta=${d.memory.heapDeltaMB}MB | search=${JSON.stringify(d.search.results)}`);
  }
  console.log(`\n■ Progression (${report.progression.dataset}) — total ${report.progression.totalMs}ms`);
  for (const r of report.progression.rows) {
    console.log(`   ${r.step.padEnd(24)} features=${String(r.features).padStart(5)} positions=${String(r.positions).padStart(8)} parse=${r.parseMs}ms projectIndex=${r.projectIndexMs}ms searchConst=${r.searchConstantineMs}ms hits=${r.searchHits} heap=${r.heapMB}MB`);
  }
}
