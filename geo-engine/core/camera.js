import { bboxCenter, bboxHeight, bboxWidth } from './bbox.js';
import { WORLD_SIZE } from './web-mercator.js';

export class Camera {
  constructor(center, zoom = 1, tileSize = 512) {
    this.center = { ...center };
    this.zoom = zoom;
    this.tileSize = tileSize;
    this.width = 1;
    this.height = 1;
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
  }

  get scale() { return this.tileSize * 2 ** this.zoom / WORLD_SIZE; }

  worldToScreen(point) {
    return { x: this.width / 2 + (point.x - this.center.x) * this.scale, y: this.height / 2 - (point.y - this.center.y) * this.scale };
  }

  screenToWorld(point) {
    return { x: this.center.x + (point.x - this.width / 2) / this.scale, y: this.center.y - (point.y - this.height / 2) / this.scale };
  }

  pan(dx, dy) {
    this.center.x -= dx / this.scale;
    this.center.y += dy / this.scale;
  }

  zoomAt(factor, screenX, screenY) {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const anchor = this.screenToWorld({ x: screenX, y: screenY });
    this.zoom = Math.max(0, Math.min(22, this.zoom + Math.log2(factor)));
    const moved = this.screenToWorld({ x: screenX, y: screenY });
    this.center.x += anchor.x - moved.x;
    this.center.y += anchor.y - moved.y;
  }

  fitBounds(bounds, options = {}) {
    const padding = options.padding ?? 48;
    const scale = Math.min(
      Math.max(1, this.width - padding * 2) / Math.max(1, bboxWidth(bounds)),
      Math.max(1, this.height - padding * 2) / Math.max(1, bboxHeight(bounds)),
    );
    this.zoom = Math.max(0, Math.min(options.maxZoom ?? 22, Math.log2(scale * WORLD_SIZE / this.tileSize)));
    this.center = bboxCenter(bounds);
  }
}