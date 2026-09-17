export class PointerNavigation {
  constructor(canvas, camera, callbacks = {}) {
    this.canvas = canvas;
    this.camera = camera;
    this.callbacks = callbacks;
    this.pointers = new Map();
    this.pointerModes = new Map();
    this.pinch = null;
    this.dragged = false;
    this.bind();
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  bind() {
    this.onDown = (event) => {
      const point = this.point(event);
      this.canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, point);
      this.dragged = false;
      const mode = this.callbacks.pointerdown?.(point, event);
      if (mode) this.pointerModes.set(event.pointerId, mode === true ? 'custom' : mode);
    };
    this.onMove = (event) => {
      const point = this.point(event);
      this.callbacks.pointermove?.(point);
      const previous = this.pointers.get(event.pointerId);
      if (!previous) return;
      this.pointers.set(event.pointerId, point);
      const mode = this.pointerModes.get(event.pointerId);
      if (mode) {
        this.callbacks.editmove?.(point, event);
        this.dragged = true;
        return;
      }
      const points = [...this.pointers.values()];
      if (points.length > 1) {
        const [a, b] = points;
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (this.pinch) { this.camera.pan(mid.x - this.pinch.x, mid.y - this.pinch.y); this.camera.zoomAt(distance / Math.max(1, this.pinch.distance), mid.x, mid.y); this.callbacks.change?.(); }
        this.pinch = { ...mid, distance }; this.dragged = true; return;
      }
      const dx = point.x - previous.x; const dy = point.y - previous.y;
      if (dx || dy) { this.camera.pan(dx, dy); this.dragged = true; this.callbacks.change?.(); }
    };
    this.onUp = (event) => {
      const point = this.point(event);
      const mode = this.pointerModes.get(event.pointerId);
      this.pointers.delete(event.pointerId); this.pointerModes.delete(event.pointerId); this.pinch = null;
      if (mode) this.callbacks.editup?.(point, event);
      else if (!this.dragged) this.callbacks.click?.(point);
      if (!this.pointers.size) this.dragged = false;
    };
    this.onWheel = (event) => { event.preventDefault(); const point = this.point(event); this.camera.zoomAt(2 ** (-event.deltaY * .0015), point.x, point.y); this.callbacks.change?.(); this.callbacks.pointermove?.(point); };
    this.onDouble = (event) => { const point = this.point(event); this.camera.zoomAt(2, point.x, point.y); this.callbacks.change?.(); };
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this.onDouble);
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('dblclick', this.onDouble);
    this.pointers.clear(); this.pointerModes.clear();
  }
}
