const SESSION_KEY = 'atlas-dz-tech-log-v1';

function now() { return performance.now(); }

export class TechnicalTelemetry {
  constructor(context = {}) {
    this.sessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.startedAt = new Date().toISOString();
    this.context = { app: 'ATLAS/DZ', ...context };
    this.events = [];
    this.counters = Object.create(null);
    this.spans = new Map();
    this.lastMemoryAt = 0;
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

  frame(data) {
    this.count('frames');
    const nowMs = now();
    if (nowMs - this.lastMemoryAt < 500) {
      this.events.push({ t: Number(nowMs.toFixed(3)), at: new Date().toISOString(), phase: 'frame', message: 'render', data });
      return;
    }
    this.lastMemoryAt = nowMs;
    this.event('frame', 'render', data);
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
      schema: 'atlas-dz-tech-log/v1',
      sessionId: this.sessionId,
      startedAt: this.startedAt,
      endedAt: new Date().toISOString(),
      context: this.context,
      counters: this.counters,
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
