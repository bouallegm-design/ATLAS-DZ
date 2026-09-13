const SESSION_KEY = 'atlas-dz-tech-log-v1';

function now() { return performance.now(); }

function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return null;
  const idx = Math.min(sortedAsc.length - 1, Math.floor(p * sortedAsc.length));
  return sortedAsc[idx];
}

function emptyFrameBucket() {
  return { durations: [], first: null, best: null, worst: null };
}

/**
 * Two-tier telemetry (see docs/ADR-001 point 7):
 *  - LIVE:   `events` + `counters`, driving the on-screen debug panel.
 *    Every autoLog()/event()/start()/end() call lands here, sparse by
 *    nature (a handful per import/interaction), so this stays small.
 *  - AI LOG: `frame()` no longer appends one record per rendered frame to
 *    `events` (that's what made exported sessions balloon on long runs).
 *    Instead it feeds a per-mode running distribution, summarized at
 *    export time into { frames, avgMs, medianMs, p95Ms, p99Ms, minMs,
 *    maxMs, first, best, worst } - exactly what an agent needs to say
 *    "import is fast, render is slow" without wading through thousands
 *    of near-duplicate frame entries.
 */
export class TechnicalTelemetry {
  constructor(context = {}) {
    this.sessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.startedAt = new Date().toISOString();
    this.context = { app: 'ATLAS/DZ', ...context };
    this.events = [];
    this.counters = Object.create(null);
    this.spans = new Map();
    this.frameStats = { '2d': emptyFrameBucket(), '3d': emptyFrameBucket() };
  }

  event(phase, message, data = {}) {
    const record = {
      t: Number(now().toFixed(3)),
      at: new Date().toISOString(),
      phase,
      message,
      ...this.memorySnapshot(),
      data,
    };
    this.events.push(record);
    return record;
  }

  count(name, increment = 1) {
    this.counters[name] = (this.counters[name] ?? 0) + increment;
  }

  start(name, data = {}) {
    const started = now();
    this.spans.set(name, { started, data });
    this.event('start', name, data);
    return started;
  }

  end(name, data = {}) {
    const span = this.spans.get(name);
    if (!span) return null;
    this.spans.delete(name);
    const durationMs = now() - span.started;
    const record = this.event('end', name, { ...span.data, ...data, durationMs: Number(durationMs.toFixed(3)) });
    return durationMs;
  }

  measure(name, callback, data = {}) {
    this.start(name, data);
    try {
      const result = callback();
      if (result && typeof result.then === 'function') {
        return result.then((value) => { this.end(name); return value; }, (error) => { this.end(name, { error: error?.message ?? String(error) }); throw error; });
      }
      this.end(name);
      return result;
    } catch (error) {
      this.end(name, { error: error?.message ?? String(error) });
      throw error;
    }
  }

  // AI LOG side: no per-frame event pushed to `events` anymore, only a
  // running distribution + first/best/worst representative samples.
  frame(data) {
    this.count('frames');
    const mode = data.mode === '3d' ? '3d' : '2d';
    const bucket = this.frameStats[mode];
    const duration = Number.isFinite(data.durationMs) ? data.durationMs : 0;
    const sample = { ...data, durationMs: Number(duration.toFixed(3)) };
    bucket.durations.push(sample.durationMs);
    if (!bucket.first) bucket.first = sample;
    if (!bucket.best || sample.durationMs < bucket.best.durationMs) bucket.best = sample;
    if (!bucket.worst || sample.durationMs > bucket.worst.durationMs) bucket.worst = sample;
  }

  summarizeFrames(mode) {
    const bucket = this.frameStats[mode];
    if (!bucket || !bucket.durations.length) return { frames: 0 };
    const sorted = [...bucket.durations].sort((a, b) => a - b);
    const sum = sorted.reduce((total, value) => total + value, 0);
    const mid = Math.floor(sorted.length / 2);
    const medianMs = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return {
      frames: sorted.length,
      avgMs: Number((sum / sorted.length).toFixed(2)),
      medianMs: Number(medianMs.toFixed(2)),
      p95Ms: Number(percentile(sorted, 0.95).toFixed(2)),
      p99Ms: Number(percentile(sorted, 0.99).toFixed(2)),
      minMs: Number(sorted[0].toFixed(2)),
      maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
      first: bucket.first,
      best: bucket.best,
      worst: bucket.worst,
    };
  }

  reset() {
    this.events.length = 0;
    this.counters = Object.create(null);
    this.frameStats = { '2d': emptyFrameBucket(), '3d': emptyFrameBucket() };
  }

  memorySnapshot() {
    const memory = performance.memory;
    if (!memory) return {};
    return { memory: {
      usedJSHeapSize: memory.usedJSHeapSize,
      totalJSHeapSize: memory.totalJSHeapSize,
      jsHeapSizeLimit: memory.jsHeapSizeLimit,
    }};
  }

  snapshot(extra = {}) {
    return {
      schema: 'atlas-dz-tech-log/v2',
      sessionId: this.sessionId,
      startedAt: this.startedAt,
      endedAt: new Date().toISOString(),
      context: this.context,
      counters: this.counters,
      render: {
        '2d': this.summarizeFrames('2d'),
        '3d': this.summarizeFrames('3d'),
      },
      events: this.events,
      ...extra,
    };
  }

  download(filename = `atlas-dz-tech-log-${this.sessionId}.json`) {
    const payload = JSON.stringify(this.snapshot(), null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    this.event('export', 'log technique exporte', { filename, bytes: payload.length });
    try { localStorage.setItem(SESSION_KEY, payload); } catch (_) { /* stockage optionnel */ }
    return payload;
  }

  restorePrevious() {
    try {
      const value = localStorage.getItem(SESSION_KEY);
      return value ? JSON.parse(value) : null;
    } catch (_) { return null; }
  }
}
