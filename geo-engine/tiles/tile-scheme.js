// P4 — TileScheme : scheme XYZ / Web Mercator (convention slippy maps).
//
// Maths pures, aucune dependance reseau ni serveur (regle ADR-001 :
// le moteur ne depend pas d'un serveur de tuiles). x vers l'est depuis
// -180 degres, y vers le sud depuis le pole nord — identique a OSM/MVT/
// PMTiles, ce qui garantit l'interopabilite future (P5).
import { WORLD_SIZE } from '../core/web-mercator.js';

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 22;

export function zxyKey(z, x, y) { return `${z}/${x}/${y}`; }

export function parseZxyKey(key) {
  const [z, x, y] = String(key).split('/').map(Number);
  if (![z, x, y].every(Number.isFinite)) throw new RangeError(`cle de tuile invalide: ${key}`);
  return { z, x, y };
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class TileScheme {
  constructor(options = {}) {
    this.minZoom = options.minZoom ?? MIN_ZOOM;
    this.maxZoom = options.maxZoom ?? MAX_ZOOM;
    this.origin = { x: -WORLD_SIZE / 2, y: -WORLD_SIZE / 2 };
    this.projection = options.projection ?? null;
  }

  tilesAtZoom(z) {
    if (z < this.minZoom || z > this.maxZoom) throw new RangeError(`zoom hors bornes [${this.minZoom}, ${this.maxZoom}]: ${z}`);
    return 2 ** z;
  }

  /** Tuile contenant un point projetee {x, y} (metres). */
  tileAt(x, y, z) {
    const n = this.tilesAtZoom(z);
    const size = WORLD_SIZE / n;
    const tx = clamp(Math.floor((x - this.origin.x) / size), 0, n - 1);
    const ty = clamp(Math.floor((this.origin.y + WORLD_SIZE - y) / size), 0, n - 1);
    return { z, x: tx, y: ty };
  }

  /** Tuile contenant une position lon/lat (projection requise). */
  tileAtLonLat(lon, lat, z) {
    if (!this.projection) throw new RangeError('projection non configuree pour tileAtLonLat');
    const { x, y } = this.projection.forward(lon, lat);
    return this.tileAt(x, y, z);
  }

  /** Bbox projetee ({minX,minY,maxX,maxY}) d une tuile. */
  boundsOf(z, x, y) {
    const n = this.tilesAtZoom(z);
    const size = WORLD_SIZE / n;
    const minX = this.origin.x + x * size;
    const maxX = minX + size;
    const maxY = this.origin.y + WORLD_SIZE - y * size;
    return { minX, minY: maxY - size, maxX, maxY };
  }

  /**
   * Tuiles couvrant une bbox projetee, avec marge de `margin` tuiles
   * (rendu sans bordure vide au pan/zoom).
   */
  tilesForBounds(bounds, z, margin = 1) {
    const n = this.tilesAtZoom(z);
    const size = WORLD_SIZE / n;
    const x0 = clamp(Math.floor((bounds.minX - this.origin.x) / size) - margin, 0, n - 1);
    const x1 = clamp(Math.ceil((bounds.maxX - this.origin.x) / size) - 1 + margin, 0, n - 1);
    const y0 = clamp(Math.floor((this.origin.y + WORLD_SIZE - bounds.maxY) / size) - margin, 0, n - 1);
    const y1 = clamp(Math.ceil((this.origin.y + WORLD_SIZE - bounds.minY) / size) - 1 + margin, 0, n - 1);
    const tiles = [];
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) tiles.push({ z, x, y });
    }
    return tiles;
  }

  childTiles(z, x, y) {
    if (z >= this.maxZoom) return [];
    return [
      { z: z + 1, x: x * 2, y: y * 2 },
      { z: z + 1, x: x * 2 + 1, y: y * 2 },
      { z: z + 1, x: x * 2, y: y * 2 + 1 },
      { z: z + 1, x: x * 2 + 1, y: y * 2 + 1 },
    ];
  }

  parentTile(z, x, y) {
    if (z <= this.minZoom) return null;
    return { z: z - 1, x: Math.floor(x / 2), y: Math.floor(y / 2) };
  }

  /** Distance quadtree entre deux tuiles (ordre de quantite pour la priorite). */
  distance(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) * 8;
  }
}
