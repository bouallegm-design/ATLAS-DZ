import { RendererError } from '../../geo-engine/core/errors.js';

/**
 * CanvasRenderer draws the 2D scene built by scene.js#buildScene.
 *
 * Perf note (see docs/ADR-001, "pipeline incremental / cache"):
 * Rebuilding every path + re-tessellating fill/stroke for ~1.5k features
 * / ~1M positions on *every* frame was the dominant render cost
 * (~240-268ms/frame when the whole dataset is visible). Panning and small
 * camera moves don't actually change the geometry - only where it sits on
 * screen. So instead of redrawing straight to the visible canvas every
 * frame, static geometry (everything scene.js produces: polygons, lines,
 * points, labels) is rendered once into an off-screen buffer that is
 * larger than the viewport (a margin on every side). As long as the
 * camera only pans within that margin and the zoom level doesn't change,
 * subsequent frames just `drawImage` the buffer at a shifted offset -
 * no path construction, no fill/stroke, no re-simplification. The buffer
 * is only rebuilt when zoom, viewport size/dpr, layer options, or the
 * data itself changes (see `renderScene`/`cacheReusable`).
 */
export class CanvasRenderer {
  initialize(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    if (!this.context) throw new RendererError('Canvas 2D indisponible');
    this.dpr = 1;
    this.cache = { valid: false, buffer: null, bufW: 0, bufH: 0 };
  }

  resize(width, height, dpr = 1) {
    if (!this.canvas || !this.context) return;
    this.dpr = Math.max(1, dpr);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    if (this.cache) this.cache.valid = false;
  }

  // Direct, uncached full draw straight to the visible canvas. Kept as a
  // simple fallback path (e.g. first paint before any cache exists, or
  // callers that don't go through renderScene).
  render(scene) {
    const ctx = this.context;
    if (!ctx || !this.canvas) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, scene.width, scene.height);
    if (scene.camera) this.grid(scene.camera);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, scene.height);
    ctx.clip();
    this.drawPrimitivesTo(ctx, scene);
    ctx.restore();
  }

  drawPrimitivesTo(ctx, scene) {
    scene.primitives.forEach((primitive) => this.primitive(primitive, ctx));
    this.labels(scene, ctx);
  }

  // --- Incremental static-layer cache -----------------------------------

  /** True if the existing buffer can be reused as-is (just shifted) for `camera`. */
  cacheReusable(camera, epoch) {
    const cache = this.cache;
    if (!cache || !cache.valid || cache.epoch !== epoch || !cache.buffer) return false;
    if (Math.abs(camera.scale - cache.scale) > 1e-6) return false;
    const marginPx = Math.min(camera.width, camera.height) * cache.marginRatio;
    if (marginPx <= 0) return false;
    const dxPx = Math.abs((camera.center.x - cache.originCenter.x) * camera.scale);
    const dyPx = Math.abs((camera.center.y - cache.originCenter.y) * camera.scale);
    return dxPx < marginPx && dyPx < marginPx;
  }

  /**
   * Render the scene, reusing the static buffer when possible.
   * `buildSceneFn(camera, marginRatio) -> scene` is only invoked when a
   * rebuild is actually needed (cache miss).
   * Returns the frame's stats, plus cacheHit/rebuildMs/compositeMs so the
   * telemetry layer can tell a cheap "shift" frame from an expensive
   * "rebuild" frame.
   */
  renderScene(buildSceneFn, camera, epoch, marginRatio = 0.6) {
    const ctx = this.context;
    if (!ctx || !this.canvas) return null;
    let stats;
    let cacheHit;
    let rebuildMs = 0;
    if (this.cacheReusable(camera, epoch)) {
      stats = this.cache.stats;
      cacheHit = true;
    } else {
      const rebuildStart = performance.now();
      const scene = buildSceneFn(camera, marginRatio);
      this.rebuildCache(scene, camera, epoch, marginRatio);
      rebuildMs = performance.now() - rebuildStart;
      stats = scene.stats;
      cacheHit = false;
    }
    const compositeStart = performance.now();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.cache.background ?? '#071d22';
    ctx.fillRect(0, 0, camera.width, camera.height);
    this.grid(camera);
    this.compositeCache(camera);
    const compositeMs = performance.now() - compositeStart;
    return { ...stats, cacheHit, rebuildMs: Number(rebuildMs.toFixed(2)), compositeMs: Number(compositeMs.toFixed(2)) };
  }

  rebuildCache(scene, camera, epoch, marginRatio) {
    const dpr = this.dpr;
    const marginX = camera.width * marginRatio;
    const marginY = camera.height * marginRatio;
    const bufW = Math.max(1, Math.round((camera.width + marginX * 2) * dpr));
    const bufH = Math.max(1, Math.round((camera.height + marginY * 2) * dpr));
    if (!this.cache.buffer || this.cache.bufW !== bufW || this.cache.bufH !== bufH) {
      this.cache.buffer = (typeof OffscreenCanvas !== 'undefined')
        ? new OffscreenCanvas(bufW, bufH)
        : Object.assign(document.createElement('canvas'), { width: bufW, height: bufH });
      this.cache.bufW = bufW;
      this.cache.bufH = bufH;
    }
    const bctx = this.cache.buffer.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.clearRect(0, 0, camera.width + marginX * 2, camera.height + marginY * 2);
    bctx.save();
    bctx.translate(marginX, marginY);
    bctx.beginPath();
    bctx.rect(-marginX, -marginY, camera.width + marginX * 2, camera.height + marginY * 2);
    bctx.clip();
    this.drawPrimitivesTo(bctx, scene);
    bctx.restore();
    this.cache.valid = true;
    this.cache.epoch = epoch;
    this.cache.originCenter = { ...camera.center };
    this.cache.scale = camera.scale;
    this.cache.marginRatio = marginRatio;
    this.cache.marginX = marginX;
    this.cache.marginY = marginY;
    this.cache.stats = scene.stats;
    this.cache.background = scene.background;
  }

  compositeCache(camera) {
    const ctx = this.context;
    const cache = this.cache;
    if (!cache.buffer) return;
    const dpr = this.dpr;
    const dxWorld = camera.center.x - cache.originCenter.x;
    const dyWorld = camera.center.y - cache.originCenter.y;
    const shiftX = -dxWorld * camera.scale;
    const shiftY = dyWorld * camera.scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, camera.width, camera.height);
    ctx.clip();
    ctx.drawImage(cache.buffer, -cache.marginX + shiftX, -cache.marginY + shiftY, cache.bufW / dpr, cache.bufH / dpr);
    ctx.restore();
  }

  grid(camera) {
    const ctx = this.context;
    const topLeft = camera.screenToWorld({ x: 0, y: 0 });
    const bottomRight = camera.screenToWorld({ x: camera.width, y: camera.height });
    const targetPixels = 88;
    const rawStep = targetPixels / camera.scale;
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(rawStep, 1e-12)));
    const normalized = rawStep / magnitude;
    const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
    const firstX = Math.floor(Math.min(topLeft.x, bottomRight.x) / step) * step;
    const lastX = Math.ceil(Math.max(topLeft.x, bottomRight.x) / step) * step;
    const firstY = Math.floor(Math.min(topLeft.y, bottomRight.y) / step) * step;
    const lastY = Math.ceil(Math.max(topLeft.y, bottomRight.y) / step) * step;
    ctx.save();
    ctx.strokeStyle = 'rgba(124,190,181,.12)';
    ctx.lineWidth = 1;
    for (let worldX = firstX; worldX <= lastX + step * .5; worldX += step) {
      const screenX = camera.worldToScreen({ x: worldX, y: 0 }).x;
      ctx.beginPath(); ctx.moveTo(screenX, 0); ctx.lineTo(screenX, camera.height); ctx.stroke();
    }
    for (let worldY = firstY; worldY <= lastY + step * .5; worldY += step) {
      const screenY = camera.worldToScreen({ x: 0, y: worldY }).y;
      ctx.beginPath(); ctx.moveTo(0, screenY); ctx.lineTo(camera.width, screenY); ctx.stroke();
    }
    const originX = camera.worldToScreen({ x: 0, y: 0 }).x;
    const originY = camera.worldToScreen({ x: 0, y: 0 }).y;
    ctx.strokeStyle = 'rgba(232,184,106,.35)'; ctx.lineWidth = 1.25;
    if (originX >= 0 && originX <= camera.width) { ctx.beginPath(); ctx.moveTo(originX, 0); ctx.lineTo(originX, camera.height); ctx.stroke(); }
    if (originY >= 0 && originY <= camera.height) { ctx.beginPath(); ctx.moveTo(0, originY); ctx.lineTo(camera.width, originY); ctx.stroke(); }
    ctx.restore();
  }

  primitive(item, ctx = this.context) {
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

  labels(scene, ctx = this.context) {
    ctx.save(); ctx.font = '500 11px monospace'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(231,245,239,.88)';
    const rows = [];
    const labels = scene.primitives.filter((item) => item.type === 'circle' && item.label);
    const step = Math.max(1, Math.ceil(1 / (scene.labelDensity ?? 1)));
    // When building into the margin-expanded static buffer, points that sit
    // in the margin (outside the "live" viewport but inside the cached
    // buffer) must still get labels, or they'd pop in empty once a pan
    // reveals them without a rebuild.
    const marginX = scene.marginXPx ?? 0;
    const marginY = scene.marginYPx ?? 0;
    let labelIndex = 0;
    labels.forEach((item) => {
      item.paths.forEach((path) => {
        const point = path[0]; const visible = labelIndex++ % step === 0;
        if (!visible || !point || point.x < -marginX || point.y < -marginY || point.x > scene.width + marginX || point.y > scene.height + marginY) return;
        if (rows.some((y) => Math.abs(y - point.y) < 13)) return;
        rows.push(point.y); ctx.fillText(item.label, point.x + 9, point.y);
      });
    });
    ctx.restore();
  }

  destroy() { this.canvas = null; this.context = null; this.cache = { valid: false, buffer: null, bufW: 0, bufH: 0 }; }
}
