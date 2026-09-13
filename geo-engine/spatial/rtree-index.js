// P3 — R-tree (index adaptatif) en PARALLELE de GridSpatialIndex.
//
// Meme contrat public que la grille :
//   insert(item) / remove(item) / search(bounds) / clear() / size
// + build(items) : chargement en vrac STR (Sort-Tile-Recursive),
//   le chemin build rapide (principal du benchmark P3-2).
//
// Entries = objets avec .bbox = { minX, minY, maxX, maxY } (espace projete,
// metres) — identique au contrat ProjectedFeatureCache / GridSpatialIndex.
import { bboxIntersects } from '../core/bbox.js';

const DEFAULT_MAX = 16;
const DEFAULT_MIN = Math.floor(DEFAULT_MAX / 2);

function makeBBox() { return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }; }

function union(a, b) {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function area(b) {
  if (!b) return 0;
  return Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY);
}

function enlargement(current, other) {
  if (!current) return 0;
  return area(union(current, other)) - area(current);
}

function recompute(node) {
  let bbox = makeBBox();
  for (const child of node.children) bbox = union(bbox, child.bbox);
  node.bbox = node.children.length ? bbox : null;
}

class RTNode {
  constructor(isLeaf) {
    this.isLeaf = isLeaf;
    this.children = []; // feuille : items (avec .bbox) ; interne : RTNode
    this.bbox = null;
  }
}

export class RTreeSpatialIndex {
  constructor(options = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX;
    this.minEntries = options.minEntries ?? DEFAULT_MIN;
    this.root = new RTNode(true);
    this._items = new Map();
  }

  // --- build en vrac (STR) ----------------------------------------------
  build(items) {
    this.clear();
    const list = items.filter((item) => item?.bbox);
    list.forEach((item) => this._items.set(item, true));
    if (list.length) this.root = this._strBuild(list, 0);
    return this;
  }

  _strBuild(entries, depth) {
    if (entries.length <= this.maxEntries) {
      const leaf = new RTNode(true);
      leaf.children = entries;
      recompute(leaf);
      return leaf;
    }
    const B = Math.ceil(Math.sqrt(entries.length));
    const isVertical = depth % 2 === 0;
    const primary = isVertical ? 'minY' : 'minX';
    const secondary = isVertical ? 'minX' : 'minY';
    const ordered = [...entries].sort((a, b) => a.bbox[primary] - b.bbox[primary] || a.bbox[secondary] - b.bbox[secondary]);
    const node = new RTNode(false);
    const sliceSize = Math.ceil(entries.length / B);
    for (let i = 0; i < ordered.length; i += sliceSize) {
      const slice = ordered.slice(i, i + sliceSize);
      slice.sort((a, b) => (isVertical ? a.bbox[secondary] - b.bbox[secondary] : a.bbox[primary] - b.bbox[primary]));
      node.children.push(this._strBuild(slice, depth + 1));
    }
    recompute(node);
    return node;
  }

  // --- insertion unitaire -------------------------------------------------
  insert(item) {
    if (!item?.bbox || this._items.has(item)) return;
    this._items.set(item, true);
    const sibling = this._insertRec(this.root, item);
    if (sibling) {
      const newRoot = new RTNode(false);
      newRoot.children = [this.root, sibling];
      recompute(newRoot);
      this.root = newRoot;
    }
  }

  // Renvoie un noeud "frere" si un split s'est propage, sinon null.
  _insertRec(node, item) {
    if (node.isLeaf) {
      node.children.push(item);
      if (node.children.length > this.maxEntries) return this._splitNode(node);
      recompute(node);
      return null;
    }
    let best = node.children[0];
    let bestScore = Infinity;
    let bestArea = Infinity;
    for (const child of node.children) {
      const score = enlargement(child.bbox, item.bbox);
      const childArea = area(child.bbox);
      if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && childArea < bestArea)) {
        bestScore = score; bestArea = childArea; best = child;
      }
    }
    const sibling = this._insertRec(best, item);
    if (sibling) node.children.push(sibling);
    recompute(node);
    if (node.children.length > this.maxEntries) return this._splitNode(node);
    return null;
  }

  // Quadratic split (Guttman) : node garde groupA, un nouveau noeud separe
  // groupB. Renvoie le noeud separe.
  _splitNode(node) {
    const children = node.children;
    let seedA = 0; let seedB = 1; let worst = -Infinity;
    for (let i = 0; i < children.length; i += 1) {
      for (let j = i + 1; j < children.length; j += 1) {
        const waste = area(union(children[i].bbox, children[j].bbox)) - area(children[i].bbox) - area(children[j].bbox);
        if (waste > worst) { worst = waste; seedA = i; seedB = j; }
      }
    }
    const groupA = [children[seedA]];
    const groupB = [children[seedB]];
    let boxA = { ...children[seedA].bbox };
    let boxB = { ...children[seedB].bbox };
    const unallocated = children.filter((_, i) => i !== seedA && i !== seedB);
    while (unallocated.length) {
      let forced = null;
      if (groupA.length + unallocated.length === this.minEntries) forced = unallocated[0];
      else if (groupB.length + unallocated.length === this.minEntries) forced = unallocated.at(-1);
      if (forced) {
        unallocated.splice(unallocated.indexOf(forced), 1);
        const costA = enlargement(boxA, forced.bbox);
        const costB = enlargement(boxB, forced.bbox);
        if (costA < costB || (costA === costB && area(boxA) <= area(boxB))) {
          groupA.push(forced); boxA = union(boxA, forced.bbox);
        } else {
          groupB.push(forced); boxB = union(boxB, forced.bbox);
        }
        continue;
      }
      if (unallocated.length === 1) {
        const only = unallocated.pop();
        const costA = enlargement(boxA, only.bbox);
        const costB = enlargement(boxB, only.bbox);
        if (costA < costB || (costA === costB && area(boxA) <= area(boxB))) {
          groupA.push(only); boxA = union(boxA, only.bbox);
        } else {
          groupB.push(only); boxB = union(boxB, only.bbox);
        }
        continue;
      }
      let bestI = 0; let bestJ = 1; let bestDif = -Infinity;
      for (let i = 0; i < unallocated.length; i += 1) {
        for (let j = i + 1; j < unallocated.length; j += 1) {
          const dif = area(union(unallocated[i].bbox, unallocated[j].bbox)) - area(unallocated[i].bbox) - area(unallocated[j].bbox);
          if (dif > bestDif) { bestDif = dif; bestI = i; bestJ = j; }
        }
      }
      const a = unallocated[bestI];
      const b = unallocated[bestJ];
      unallocated.splice(Math.max(bestI, bestJ), 1);
      unallocated.splice(Math.min(bestI, bestJ), 1);
      const costA = enlargement(boxA, a.bbox);
      const costB = enlargement(boxB, a.bbox);
      const costA2 = enlargement(boxA, b.bbox);
      const costB2 = enlargement(boxB, b.bbox);
      if (Math.abs((costA + costB2) - (costB + costA2)) <= 1e-9) {
        groupA.push(a); boxA = union(boxA, a.bbox);
        groupB.push(b); boxB = union(boxB, b.bbox);
      } else if (costA + costB2 < costB + costA2) {
        if (costA < costB || (costA === costB && area(boxA) <= area(boxB))) {
          groupA.push(a); boxA = union(boxA, a.bbox);
          groupB.push(b); boxB = union(boxB, b.bbox);
        } else {
          groupB.push(a); boxB = union(boxB, a.bbox);
          groupA.push(b); boxA = union(boxA, b.bbox);
        }
      } else {
        if (costB < costA || (costB === costA && area(boxB) <= area(boxA))) {
          groupB.push(a); boxB = union(boxB, a.bbox);
          groupA.push(b); boxA = union(boxA, b.bbox);
        } else {
          groupA.push(a); boxA = union(boxA, a.bbox);
          groupB.push(b); boxB = union(boxB, b.bbox);
        }
      }
    }
    node.children = groupA;
    recompute(node);
    const sibling = new RTNode(node.isLeaf);
    sibling.children = groupB;
    recompute(sibling);
    return sibling;
  }

  // --- suppression --------------------------------------------------------
  // Suppression simple (pas de borrow/merge complet) : l'arbre reste
  // CORRECT pour la recherche a tout moment ; la qualite des noeuds est
  // geree par le build STR et les splits. Documente dans l'ADR-011.
  remove(item) {
    if (!this._items.has(item)) return false;
    this._items.delete(item);
    const leaf = this._findLeaf(this.root, item);
    if (!leaf) return false;
    const idx = leaf.children.indexOf(item);
    if (idx !== -1) leaf.children.splice(idx, 1);
    recompute(leaf);
    if (this.root.children.length === 1 && !this.root.isLeaf) this.root = this.root.children[0];
    this._recomputeAll(this.root);
    return true;
  }

  _findLeaf(node, item) {
    if (node.isLeaf) return node.children.includes(item) ? node : null;
    for (const child of node.children) {
      if (bboxIntersects(child.bbox, item.bbox)) {
        const found = this._findLeaf(child, item);
        if (found) return found;
      }
    }
    return null;
  }

  _recomputeAll(node) {
    for (const child of node.children) {
      if (!child.isLeaf) this._recomputeAll(child);
    }
    recompute(node);
  }

  // --- recherche ----------------------------------------------------------
  search(bounds) {
    const results = [];
    this._search(this.root, bounds, results);
    return results;
  }

  _search(node, bounds, results) {
    if (!node.bbox || !bboxIntersects(node.bbox, bounds)) return;
    if (node.isLeaf) {
      for (const item of node.children) {
        if (bboxIntersects(item.bbox, bounds)) results.push(item);
      }
      return;
    }
    for (const child of node.children) this._search(child, bounds, results);
  }

  // --- interface commune ---------------------------------------------------
  clear() { this.root = new RTNode(true); this._items.clear(); }
  get size() { return this._items.size; }
  get nodeCount() { return this._countNodes(this.root); }
  _countNodes(node) { return node.isLeaf ? 1 : 1 + node.children.reduce((sum, child) => sum + this._countNodes(child), 0); }
}
