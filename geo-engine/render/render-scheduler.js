export class RenderScheduler {
  constructor(render, schedule = (callback) => requestAnimationFrame(callback), onFrame = () => {}) {
    this.render = render;
    this.schedule = schedule;
    this.dirty = false;
    this.pending = false;
    this.onFrame = onFrame;
    this.lastFrame = null;
  }

  invalidate() {
    this.dirty = true;
    if (this.pending) return;
    this.pending = true;
    this.schedule((timestamp) => {
      this.pending = false;
      if (!this.dirty) return;
      this.dirty = false;
      this.render();
      const now = Number.isFinite(timestamp) ? timestamp : performance.now();
      if (this.lastFrame !== null) this.onFrame(now - this.lastFrame);
      this.lastFrame = now;
    });
  }
}