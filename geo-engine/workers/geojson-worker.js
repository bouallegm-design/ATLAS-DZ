import { GeoJSONSource, asFeatureCollection } from '../../plugins/geojson/geojson-source.js?v=20260913-geometry12';
import { ProjectedFeatureCache } from '../geometry/projected-cache.js';
import { WebMercatorProjection } from '../core/web-mercator.js';
import { collectionContainsPolygon, collectionGeometrySummary } from '../geometry/inspect.js';

self.addEventListener('message', (event) => {
  const { id, buffer, options, request = {} } = event.data;
  const started = performance.now();
  try {
    const decodeStarted = performance.now();
    const text = new TextDecoder().decode(buffer);
    self.postMessage({ id, progress: { phase: 'decode', message: 'Decodage UTF-8 termine', progress: 0.23, elapsedMs: performance.now() - decodeStarted, chars: text.length } });
    const parseStarted = performance.now();
    const result = new GeoJSONSource(options).parse(text);
    const data = asFeatureCollection(result.data);
    const parseMs = performance.now() - parseStarted;
    self.postMessage({ id, progress: { phase: 'parse', message: 'Validation / normalisation terminee', progress: 0.55, elapsedMs: parseMs, stats: result.stats } });
    const projectStarted = performance.now();
    const projected = new ProjectedFeatureCache(new WebMercatorProjection()).load(data, { retainSourceGeometry: request.compact !== true });
    const projectMs = performance.now() - projectStarted;
    self.postMessage({ id, progress: { phase: 'project', message: 'Projection et indexation terminees', progress: 0.9, elapsedMs: projectMs } });
    const payload = { id, ok: true, data: request.compact === true ? null : data, warnings: result.warnings, stats: result.stats, summary: { featureCount: data.features.length, containsPolygon: collectionContainsPolygon(data), geometry: collectionGeometrySummary(data) }, timings: { totalMs: performance.now() - started, decodeMs: performance.now() - decodeStarted, parseMs, projectMs }, projected: projected.features, projectedIndex: projected.serializeIndex() };
    self.postMessage(payload);
  } catch (error) {
    self.postMessage({ id, ok: false, error: { name: error.name, message: error.message, context: error.context ?? {} } });
  }
});