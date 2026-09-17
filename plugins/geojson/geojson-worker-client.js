import { GeoEngineError } from '../../geo-engine/core/errors.js';
import { GeoJSONSource, asFeatureCollection } from './geojson-source.js?v=20260913-geometry10';
import { ProjectedFeatureCache } from '../../geo-engine/geometry/projected-cache.js';
import { WebMercatorProjection } from '../../geo-engine/core/web-mercator.js';
import { collectionContainsPolygon, collectionGeometrySummary } from '../../geo-engine/geometry/inspect.js';
import { detectVectorFormat, parseVectorText } from '../formats/vector-source.js';

export class GeoJSONWorkerClient {
  constructor(options = {}) {
    this.options = options;
    this.sequence = 0;
    this.maxBytes = options.maxBytes ?? 512 * 1024 * 1024;
    this.active = null;
  }

  async parseFile(file, options = {}) {
    this.cancel('Un nouvel import a remplace le precedent');
    if (file.size > this.maxBytes) {
      throw new GeoEngineError('Fichier vectoriel trop volumineux avant decodage', {
        code: 'MAX_BYTES', bytes: file.size, maxBytes: this.maxBytes,
      });
    }
    const requestId = ++this.sequence;
    const readStarted = performance.now();
    options.onProgress?.({ phase: 'read', message: 'Lecture du fichier', progress: 0.05, elapsedMs: 0 });
    const buffer = await file.arrayBuffer();
    options.onProgress?.({ phase: 'read', message: 'Fichier lu en memoire', progress: 0.12, elapsedMs: performance.now() - readStarted, bytes: buffer.byteLength });
    const knownName = String(file.name ?? '').toLowerCase();
    const initialFormat = detectVectorFormat(file.name);
    const needsTextProbe = initialFormat === 'geojson' && !/\.(json|geojson)$/i.test(knownName);
    const text = initialFormat !== 'geojson' || needsTextProbe ? new TextDecoder().decode(buffer) : null;
    const format = text === null ? initialFormat : detectVectorFormat(file.name, text);

    // XML track/network formats are deliberately parsed on the main thread:
    // DOMParser is broadly available in browsers, while the GeoJSON worker
    // remains dedicated to large JSON payloads and transferable caches.
    if (format !== 'geojson') return this.fallback(text, { ...options, format, fileName: file.name });
    if (options.useWorker === false || typeof Worker === 'undefined') return this.fallback(text ?? new TextDecoder().decode(buffer), { ...options, format, fileName: file.name });
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('../../geo-engine/workers/geojson-worker.js?v=20260913-geometry10', import.meta.url), { type: 'module' });
      const id = requestId;
      this.active = { id, worker, reject };
      worker.onmessage = (event) => {
        if (event.data.id !== id) return;
        if (event.data.progress) {
          options.onProgress?.(event.data.progress);
          return;
        }
        worker.terminate();
        if (this.active?.id === id) this.active = null;
        if (event.data.ok) resolve({
          data: event.data.data ?? null, summary: event.data.summary,
          warnings: event.data.warnings ?? [], stats: event.data.stats ?? {}, timings: event.data.timings ?? {},
          projected: event.data.projected, projectedIndex: event.data.projectedIndex, worker: true, format: 'geojson',
        });
        else reject(new GeoEngineError(event.data.error.message, event.data.error.context));
      };
      worker.onerror = () => {
        worker.terminate();
        if (this.active?.id === id) this.active = null;
        // The original buffer is detached after transfer. Re-read only on the
        // exceptional fallback path instead of doubling memory for every import.
        file.arrayBuffer().then((fallbackBuffer) => this.fallback(new TextDecoder().decode(fallbackBuffer), options)).then(resolve, reject);
      };
      worker.postMessage({ id, buffer, options: this.options, request: { compact: options.compact === true } }, [buffer]);
    });
  }

  cancel(message = 'Import annule') {
    if (!this.active) return false;
    const { worker, reject } = this.active;
    this.active = null;
    worker.terminate();
    reject(new GeoEngineError(message, { code: 'IMPORT_ABORTED' }));
    return true;
  }

  fallback(text, options = {}) {
    const decodeStart = performance.now();
    options.onProgress?.({ phase: 'decode', message: 'Decodage UTF-8 termine', progress: 0.2, elapsedMs: performance.now() - decodeStart, chars: text.length });
    const parseStart = performance.now();
    options.onProgress?.({ phase: 'parse', message: 'Lecture et normalisation du format', progress: 0.32 });
    const parsed = parseVectorText(text, options.format ?? detectVectorFormat(options.fileName ?? '', text));
    const result = new GeoJSONSource(this.options).parse(JSON.stringify(parsed.data));
    const data = asFeatureCollection(result.data);
    const summary = {
      featureCount: data.features.length,
      containsPolygon: collectionContainsPolygon(data),
      geometry: collectionGeometrySummary(data),
    };
    const warnings = [...(parsed.warnings ?? []), ...result.warnings];
    const stats = { ...result.stats, warnings: (result.stats.warnings ?? 0) + (parsed.warnings?.length ?? 0) };
    const parseMs = performance.now() - parseStart;
    if (options.compact !== true) return Promise.resolve({ data, summary, warnings, stats, timings: { decodeMs: performance.now() - decodeStart, parseMs }, worker: false, format: parsed.format });
    options.onProgress?.({ phase: 'project', message: 'Projection et indexation', progress: 0.72, elapsedMs: parseMs });
    const projectStart = performance.now();
    const projected = new ProjectedFeatureCache(new WebMercatorProjection()).load(data, {
      retainSourceGeometry: false,
      reuseCoordinates: true,
    });
    options.onProgress?.({ phase: 'ready', message: 'Source prete', progress: 1 });
    return Promise.resolve({
      data: null, summary, warnings, stats,
      timings: { decodeMs: performance.now() - decodeStart, parseMs, projectMs: performance.now() - projectStart },
      projected: projected.features, projectedIndex: projected.serializeIndex(), worker: false, format: parsed.format,
    });
  }
}