// P4 — TileManager : orchestrate scheme + source + cache + scheduler.
//
// Contrats du GATE TILE (valides par tests/ et BENCHMARK-002) :
//  - chargement par viewport : loadViewport(bounds, z) couvre la vue + marge ;
//  - annulation : chaque appel incremente la generation ; les tuiles encore
//    voulues par le nouveau viewport RECONFIRMENT leur job en cours
//    (entry.generation = generation) ; les autres jobs (file + actifs)
//    sont annules, leurs promesses resolvent avec cancelled: true ;
//  - cache : une tuile deja cachee ne relance JAMAIS la source ;
//  - absence de duplication : deux viewports demandant la meme tuile
//    partagent le meme job (stats.duplicatesPrevented) ; une feature qui
//    traverse N tuiles apparait clippee dans exactement N tuiles, jamais
//    deux fois dans la meme tuile ;
//  - stabilite : deux viewports identiques consecutifs = 0 appel source.
import { zxyKey } from './tile-scheme.js';
import { TileCache } from './tile-cache.js';
import { TileScheduler } from './tile-scheduler.js';

export class TileManager {
  /**
   * @param {import('./tile-source.js').TileSource} source
   * @param {import('./tile-scheme.js').TileScheme} scheme
   */
  constructor(source, scheme, options = {}) {
    this.source = source;
    this.scheme = scheme;
    this.cache = new TileCache(options);
    this.scheduler = new TileScheduler(options);
    this.margin = options.margin ?? 1;
    this.generation = 0;
    this._inFlight = new Map(); // key -> { promise, resolve, generation, tile }
    this.stats = { viewportLoads: 0, tileLoads: 0, duplicatesPrevented: 0, cancelled: 0 };
  }

  /** Tuiles demandees pour une vue (bbox projetee + marge). */
  viewportTiles(bounds, z, margin = this.margin) {
    return this.scheme.tilesForBounds(bounds, z, margin);
  }

  /**
   * Charge (ou retrouve au cache) toutes les tuiles du viewport.
   * @returns {Promise<{generation, tiles, cancelled}>} — tiles = resultats
   *   par cle { key, tile, data, fromCache } ou { cancelled: true }.
   */
  async loadViewport(bounds, z, options = {}) {
    this.generation += 1;
    const generation = this.generation;
    this.stats.viewportLoads += 1;
    const tiles = this.viewportTiles(bounds, z, options.margin ?? this.margin);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const wanted = new Map();
    const entries = [];
    for (const tile of tiles) {
      const key = zxyKey(tile.z, tile.x, tile.y);
      const cached = this.cache.get(key);
      if (cached) {
        entries.push(Promise.resolve({ key, tile, data: cached, fromCache: true }));
        continue;
      }
      let entry = this._inFlight.get(key);
      if (entry) {
        entry.generation = generation; // re-confirmation : le job en cours sert la nouvelle vue
        this.stats.duplicatesPrevented += 1;
      } else {
        const tileBounds = this.scheme.boundsOf(tile.z, tile.x, tile.y);
        const dx = (tileBounds.minX + tileBounds.maxX) / 2 - centerX;
        const dy = (tileBounds.minY + tileBounds.maxY) / 2 - centerY;
        const priority = z * 1000 - Math.sqrt(dx * dx + dy * dy) / 1e5;
        entry = this._createJob(tile, key, priority);
      }
      wanted.set(key, entry);
      entries.push(entry.promise);
    }
    // Annule les jobs qui ne servent plus le viewport courant.
    this._inFlight.forEach((entry, key) => {
      if (!wanted.has(key)) this.scheduler.cancel(key);
    });
    const settled = await Promise.all(entries);
    return { generation, tiles: settled, cancelled: settled.some((result) => result?.cancelled) };
  }

  _createJob(tile, key, priority) {
    this.stats.tileLoads += 1;
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    const entry = { promise, resolve, generation: this.generation, tile };
    this._inFlight.set(key, entry);
    this.scheduler.enqueue({
      key,
      priority,
      run: async (signal) => {
        const data = await this.source.loadTile(tile, { signal, scheme: this.scheme });
        if (data?.cancelled) return data;
        if (entry.generation === this.generation) {
          this.cache.set(key, { tile, data, sourceVersion: this.source.sourceVersion }, { generation: entry.generation });
          return { key, tile, data, fromCache: false };
        }
        return { cancelled: true }; // generation depasse : pas de cache d une tuile obsolete
      },
      onDone: (result) => {
        this._inFlight.delete(key);
        if (result?.cancelled) this.stats.cancelled += 1;
        resolve(result ?? { cancelled: true });
      },
    });
    return entry;
  }

  /** Nombre de tuiles en generation (file + actives). */
  get inFlightCount() { return this._inFlight.size; }
}
