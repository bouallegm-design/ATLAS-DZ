// P4 — TileSource : point d'entree unique des tuiles + Mode A (monolithe).
//
// Mode A (P4-6) : une source GeoJSON deja chargee (ProjectedFeatureCache)
// est tranchee en tuiles VIRTUELLES a la volonte — aucun serveur, aucun
// fichier de tuiles. Le resultate de loadTile a exactement la forme des
// items du ProjectedFeatureCache ({ id, feature, geometry, bbox }), donc
// les backends de rendu existants le consomment sans changement
// (GATE TILE : compatibilite backends).
import { clipGeometry } from '../geometry/clip.js';

export class TileSource {
  constructor() {
    if (new.target === TileSource) throw new RangeError('TileSource est abstrait');
  }
  /** Version de la source (change quand les donnees changent). */
  get sourceVersion() { throw new RangeError('sourceVersion non implemente'); }
  /**
   * Charge (genere) la tuile. `context = { signal, scheme }`.
   * `signal.cancelled` doit etre consulte entre les etapes.
   * Retourne { tile, features, generatedAt } ou { cancelled: true }.
   */
  async loadTile() { throw new RangeError('loadTile non implemente'); }
}

export class MonolithTileSource extends TileSource {
  /**
   * @param {import('../geometry/projected-cache.js').ProjectedFeatureCache} cache
   */
  constructor(cache, options = {}) {
    super();
    if (!cache) throw new RangeError('MonolithTileSource requiert un ProjectedFeatureCache');
    this.cache = cache;
    this.stats = { tileGenerations: 0, featuresClipped: 0, featuresDropped: 0 };
  }

  get sourceVersion() { return this.cache.version; }

  async loadTile(tile, context = {}) {
    const signal = context.signal ?? {};
    const scheme = context.scheme;
    if (!scheme) throw new RangeError('MonolithTileSource.loadTile requiert context.scheme');
    const bounds = scheme.boundsOf(tile.z, tile.x, tile.y);
    if (signal.cancelled) return { cancelled: true };
    const candidates = this.cache.search(bounds);
    const features = [];
    let clippedSinceYield = 0;
    for (const item of candidates) {
      if (signal.cancelled) return { cancelled: true };
      const clipped = item.geometry ? clipGeometry(item.geometry, bounds) : null;
      if (!clipped) { this.stats.featuresDropped += 1; continue; }
      const bbox = computeBBox(clipped);
      features.push({ id: item.id, feature: item.feature, geometry: clipped, bbox });
      this.stats.featuresClipped += 1;
      // Rendu de l event loop toutes les 64 features clippees : le thread
      // principal reste reactif (input, annulation d un pan) meme sur une
      // tuile dense. Coute ~1ms par yield, largement inferieur au gain.
      if (++clippedSinceYield >= 64) {
        clippedSinceYield = 0;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    this.stats.tileGenerations += 1;
    return { tile, features, generatedAt: Date.now(), sourceVersion: this.sourceVersion };
  }
}

function computeBBox(geometry) {
  const bbox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const walk = (points) => {
    if (typeof points[0] === 'number') {
      bbox.minX = Math.min(bbox.minX, points[0]);
      bbox.maxX = Math.max(bbox.maxX, points[0]);
      bbox.minY = Math.min(bbox.minY, points[1]);
      bbox.maxY = Math.max(bbox.maxY, points[1]);
    } else points.forEach(walk);
  };
  const collect = (geom) => {
    if (!geom) return;
    if (geom.type === 'GeometryCollection') geom.geometries.forEach(collect);
    else if (geom.coordinates) walk(geom.coordinates);
  };
  collect(geometry);
  return Number.isFinite(bbox.minX) ? bbox : null;
}
