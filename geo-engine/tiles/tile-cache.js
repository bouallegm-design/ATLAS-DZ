// P4 — TileCache : cache memoire LRU des tuiles generees.
//
// Ordre d'insertion du Map = recence (get/set re-insere). L'invalidation
// par version de source est totale (clear) : une tuile d'une ancienne
// version de donnees n'a aucune valeur.
export class TileCache {
  constructor(options = {}) {
    this.maxEntries = options.maxEntries ?? 256;
    this.map = new Map();
    this.stats = { hits: 0, misses: 0, sets: 0, evictions: 0, clears: 0 };
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) { this.stats.misses += 1; return undefined; }
    this.map.delete(key);
    this.map.set(key, entry); // rafraichit la recence
    this.stats.hits += 1;
    return entry.tile;
  }

  peek(key) { return this.map.get(key)?.tile; }

  has(key) { return this.map.has(key); }

  set(key, tile, meta = {}) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { tile, ...meta });
    this.stats.sets += 1;
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
      this.stats.evictions += 1;
    }
  }

  delete(key) { return this.map.delete(key); }

  clear() { this.map.clear(); this.stats.clears += 1; }

  get size() { return this.map.size; }
}
