export class FpsMonitor {
  constructor(options = {}) {
    this.frames = [];
    this.onDegrade = options.onDegrade ?? (() => {}); this.onImprove = options.onImprove ?? (() => {});
    this.lowFps = options.lowFps ?? 24; this.highFps = options.highFps ?? 55; this.sampleWindow = options.sampleWindow ?? 30;
    this.degradeDelay = options.degradeDelay ?? 2000; this.improveDelay = options.improveDelay ?? 5000;
    this.now = options.now ?? (() => performance.now()); this.lastTransition = this.now();
    this.lowSince = null; this.highSince = null; this.averageFps = 0;
  }

  tick(frameTimeMs) {
    if (!(frameTimeMs > 0) || !Number.isFinite(frameTimeMs)) return;
    this.frames.push(frameTimeMs); if (this.frames.length > this.sampleWindow) this.frames.shift();
    if (this.frames.length < this.sampleWindow) return;
    this.averageFps = 1000 / (this.frames.reduce((sum, value) => sum + value, 0) / this.frames.length);
    const now = this.now();
    if (this.averageFps < this.lowFps) {
      this.highSince = null; this.lowSince ??= now;
      if (now - this.lowSince >= this.degradeDelay && now - this.lastTransition >= this.degradeDelay) { this.lastTransition = now; this.lowSince = now; this.onDegrade(this.averageFps); }
    } else if (this.averageFps > this.highFps) {
      this.lowSince = null; this.highSince ??= now;
      if (now - this.highSince >= this.improveDelay && now - this.lastTransition >= this.improveDelay) { this.lastTransition = now; this.highSince = now; this.onImprove(this.averageFps); }
    } else { this.lowSince = null; this.highSince = null; }
  }
}