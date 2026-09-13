import { RendererError } from '../../geo-engine/core/errors.js';

export class CanvasRenderer {
  initialize(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    if (!this.context) throw new RendererError('Canvas 2D indisponible');
    this.dpr = 1;
  }

  resize(width, height, dpr = 1) {
    if (!this.canvas || !this.context) return;
    this.dpr = Math.max(1, dpr);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  render(scene) {
    const ctx = this.context;
    if (!ctx || !this.canvas) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, scene.width, scene.height);
    this.grid(scene);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, scene.height);
    ctx.clip();
    scene.primitives.forEach((primitive) => this.primitive(primitive));
    ctx.restore();
    this.labels(scene);
  }

  grid(scene) {
    const ctx = this.context;
    const gap = Math.max(48, Math.min(105, scene.width / 9));
    ctx.save(); ctx.strokeStyle = 'rgba(124,190,181,.075)'; ctx.lineWidth = 1;
    for (let x = gap / 2; x < scene.width; x += gap) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, scene.height); ctx.stroke(); }
    for (let y = gap / 2; y < scene.height; y += gap) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(scene.width, y); ctx.stroke(); }
    ctx.restore();
  }

  primitive(item) {
    const ctx = this.context;
    ctx.save();
    if (item.type === 'circle') {
      ctx.globalAlpha = item.style.fillOpacity ?? 1;
      for (const path of item.paths) {
        const point = path[0];
        if (!point) continue;
        ctx.beginPath(); ctx.arc(point.x, point.y, item.style.radius ?? 3.5, 0, Math.PI * 2);
        if (item.style.fill) { ctx.fillStyle = item.style.fill; ctx.fill(); }
        if (item.style.stroke) { ctx.strokeStyle = item.style.stroke; ctx.lineWidth = item.style.strokeWidth ?? item.style.width ?? 1.5; ctx.stroke(); }
      }
      ctx.restore(); return;
    }
    ctx.beginPath();
    item.paths.forEach((path) => {
      path.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
      if (item.type === 'polygon') ctx.closePath();
    });
    if (item.style.fill) { ctx.globalAlpha = item.style.fillOpacity ?? 1; ctx.fillStyle = item.style.fill; ctx.fill('evenodd'); }
    ctx.globalAlpha = item.style.strokeOpacity ?? 1; ctx.strokeStyle = item.style.stroke; ctx.lineWidth = item.style.width ?? 1; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
  }

  labels(scene) {
    const ctx = this.context;
    ctx.save(); ctx.font = '500 11px monospace'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(231,245,239,.88)';
    const rows = [];
    const labels = scene.primitives.filter((item) => item.type === 'circle' && item.label);
    const step = Math.max(1, Math.ceil(1 / (scene.labelDensity ?? 1)));
    let labelIndex = 0;
    labels.forEach((item) => {
      item.paths.forEach((path) => {
        const point = path[0]; const visible = labelIndex++ % step === 0;
        if (!visible || !point || point.x < 0 || point.y < 0 || point.x > scene.width || point.y > scene.height) return;
        if (rows.some((y) => Math.abs(y - point.y) < 13)) return;
        rows.push(point.y); ctx.fillText(item.label, point.x + 9, point.y);
      });
    });
    ctx.restore();
  }

  destroy() { this.canvas = null; this.context = null; }
}