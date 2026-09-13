import { bboxIntersects } from '../core/bbox.js';

export class GridSpatialIndex {
  constructor(options = {}) {
    this.cellSize = options.cellSize ?? 250000;
    this.maxCellsPerItem = options.maxCellsPerItem ?? 4096;
    if (!(this.cellSize > 0)) throw new RangeError('cellSize doit etre positif');
    this.cells = new Map();
    this.items = new Set();
    this.overflow = new Set();
  }

  cell(value) { return Math.floor(value / this.cellSize); }
  key(x, y) { return `${x}:${y}`; }

  range(bounds) {
    return {
      minX: this.cell(bounds.minX), minY: this.cell(bounds.minY),
      maxX: this.cell(bounds.maxX), maxY: this.cell(bounds.maxY),
    };
  }

  insert(item) {
    if (!item?.bbox || this.items.has(item)) return;
    this.items.add(item);
    const range = this.range(item.bbox);
    const cellCount = (range.maxX - range.minX + 1) * (range.maxY - range.minY + 1);
    if (cellCount > this.maxCellsPerItem) { this.overflow.add(item); return; }
    for (let x = range.minX; x <= range.maxX; x += 1) {
      for (let y = range.minY; y <= range.maxY; y += 1) {
        const key = this.key(x, y);
        if (!this.cells.has(key)) this.cells.set(key, new Set());
        this.cells.get(key).add(item);
      }
    }
  }

  remove(item) {
    if (!this.items.delete(item)) return;
    if (this.overflow.delete(item)) return;
    const range = this.range(item.bbox);
    for (let x = range.minX; x <= range.maxX; x += 1) {
      for (let y = range.minY; y <= range.maxY; y += 1) {
        const key = this.key(x, y);
        const bucket = this.cells.get(key);
        bucket?.delete(item);
        if (bucket?.size === 0) this.cells.delete(key);
      }
    }
  }

  search(bounds) {
    const candidates = new Set(this.overflow);
    const range = this.range(bounds);
    for (let x = range.minX; x <= range.maxX; x += 1) {
      for (let y = range.minY; y <= range.maxY; y += 1) {
        this.cells.get(this.key(x, y))?.forEach((item) => candidates.add(item));
      }
    }
    return [...candidates].filter((item) => bboxIntersects(item.bbox, bounds));
  }

  clear() { this.cells.clear(); this.items.clear(); this.overflow.clear(); }

  serialize(orderedItems) {
    const indices = new Map(orderedItems.map((item, index) => [item, index]));
    return {
      cellSize: this.cellSize,
      cells: [...this.cells].map(([key, bucket]) => [key, [...bucket].map((item) => indices.get(item))]),
      overflow: [...this.overflow].map((item) => indices.get(item)),
    };
  }

  static hydrate(data, orderedItems) {
    const index = new GridSpatialIndex({ cellSize: data.cellSize });
    orderedItems.forEach((item) => index.items.add(item));
    data.cells.forEach(([key, indices]) => index.cells.set(key, new Set(indices.map((itemIndex) => orderedItems[itemIndex]))));
    data.overflow.forEach((itemIndex) => index.overflow.add(orderedItems[itemIndex]));
    return index;
  }
  get size() { return this.items.size; }
}