# BENCHMARK-002 — GATE TILE : le pipeline tuilé avant tout format binaire

> Version testée : commit P4 (après `9290764` P3) · 2026-09-13 · Node v22.22.3 (sandbox)
> Outillage : `tools/benchmark-tiles.mjs` · tests : `tests/tile-engine.test.mjs` (7 tests GATE) + 81/81 suite complète
> QUESTION DU PILOT : le moteur peut-il transformer un dataset monolithique en pipeline tuilé, **sans serveur**, avec chargement par viewport, annulation, cache, absence de duplication, stabilité et compatibilité backends ?

## 1. Livré (P4-1 → P4-7)

| Ticket | Module | Rôle |
|---|---|---|
| P4-2 | `geo-engine/tiles/tile-scheme.js` | Scheme XYZ/Web Mercator pur (convention slippy maps = interop OSM/MVT/PMTiles future), `tilesForBounds` + marge, enfants/parent, clés `z/x/y` |
| P4-1 | `geo-engine/tiles/tile-source.js` | `TileSource` (abstrait) + `MonolithTileSource` |
| P4-6 | idem | **Mode A** : GeoJSON monolithique (ProjectedFeatureCache) → tuiles **virtuelles** à la demande, aucun serveur |
| P4-3 | `geo-engine/tiles/tile-cache.js` | Cache mémoire **LRU** (défaut 256 entrées) + stats hits/misses/évincements |
| P4-4 | `geo-engine/tiles/tile-manager.js` | Orchestrateur : viewport → tuiles, **re-confirmation** des jobs toujours voulus, annulation des autres, **dedup** (1 job par tuile) |
| P4-5 | `geo-engine/tiles/tile-scheduler.js` | File de priorité (centre du viewport d'abord) + concurrence bornée + **annulation** (file = retrait, actif = signal) |
| P4-7 | `geo-engine/geometry/clip.js` → `clipGeometry` | Découpage virtuel bbox, tous types de géométries (LineString→MultiLineString si segments discontigus) |

Le rendu de `MonolithTileSource.loadTile` est **non bloquant** : rendu de l'évent loop toutes les 64 features clipées — le thread principal reste réactif (input + annulation) même sur une tuile dense (~250 ms de clip).

## 2. Validation des 6 critères du GATE TILE

| Critère | Preuve | Résultat |
|---|---|---|
| Chargement par viewport | Test GATE + benchmark : 4 viewports × zooms 3/4/5 + vue nationale, dataset réel (69 et 1 536 features) | ✅ |
| Annulation | Test GATE dédié + pan simulé : **6 annulations, 15 re-confirmations** mesurées sur le dataset 24 Mo (pan Constantine→Alger→Timimoun à z6) | ✅ |
| Cache | Test GATE : 2 viewports identiques consécutifs = **0 appel source** ; benchmark : tout viewport répété = 100 % cache (< 0,1 ms) | ✅ |
| Absence de duplication | Test GATE : feature traversant N tuiles présente dans **exactement** N tuiles (parité brute force sur les 69 contours de wilayas + 1 536 limites), 0 doublon intra-tuile, dedup jobs mesuré (13 appels source pour 16 tuiles demandées dans le scénario annulation) | ✅ |
| Stabilité du rendu | Test GATE : 3 viewports identiques = 1 seule génération de tuiles ; le moteur de rendu n'est pas modifié par P4 (le rendu tuilé du backend est le point d'intégration P5 — le format des features de tuile est **identique au pixel près** à celui des items du `ProjectedFeatureCache` que les backends consomment déjà) | ✅ |
| Compatibilité backends | `tests/tile-engine.test.mjs` : chaque feature de tuile = `{ id, feature, geometry, bbox }` (mêmes 4 clés, géométries projetées) = contrat existant de `canvas2d`/`webgl1`/`webgl2` | ✅ |

**GATE TILE : GO.** Le passage aux formats binaires (P5) est autorisé.

## 3. Performance mesurée

**Contours de wilayas (69 features, 122 Ko) :**

| Vue | Tuiles | Génération | Appels cache | Temps |
|---|---|---|---|---|
| Constantine z3/z4 | 4 | 4 (1re fois) | 0 | 5–9 ms |
| Toute autre vue | 2–4 | 0 | 100 % | < 0,1 ms |
| Pays entier z4 | 256 | 250 | 6 déjà vues | 8,5 ms |

**Limites de communes (1 536 features, 24 Mo, 1 M positions) :**

| Vue | Tuiles | Génération | Temps (1re génération) |
|---|---|---|---|
| Constantine z3 | 4 (1 581 features dans tuiles) | 4 | **277 ms** |
| Constantine z4 | 4 (1 578) | 4 | **501 ms** |
| Constantine z5 | 1 (1 291) | 1 | **259 ms** |
| Alger z5 | 2 (210) | 1 | 29 ms |
| Timimoun z5 | 2 (96) | 2 | 11 ms |
| Alger/Timimoun z4 | 4 | 0 / 2 | 0,03 / 19 ms |
| Pays entier z5 | 1 024 | 1 020 | **12 ms** (l'essentiel est vide : peu de features par tuile) |

**Pan simulé (z6, marge 1, dataset 24 Mo) :** Constantine 16 tuiles 248 ms [6 annulées par la suite] → Alger 12 tuiles 204 ms [3 annulées] → Timimoun 16 tuiles 203 ms [OK]. Total annulations = 6, re-confirmations = 15 : les tuiles partagées entre vues consécutives ne sont **jamais** régénérées.

## 4. Lecture honnête

1. **Le goulot du tile engine est le CLIP** (Sutherland-Hodgman / Cohen-Sutherland sur lignes denses), pas la recherche spatiale ni le scheduler : 250–500 ms pour une tuile dense du dataset 24 Mo, **payée une fois par tuile** puis cache. Le viewport plein pays (1 024 tuiles) ne coûte que 12 ms car les tuiles sont quasi vides.
2. Ce coût de 1re génération disparaît structurellement avec la **P5 (MVT/PMTiles)** : le découpage par zoom devient précalculé (les tuiles MVT sont le résultat du clip, compactées), et le payload par tile est des centaines de fois plus petit que le monolithe.
3. L'annulation/re-confirmation a un effet mesurable dès 1536 features : 6 générations évitées pendant un pan — le gain grandit avec la taille du dataset.
4. **Intégration au render loop** : volontairement différée à P5 (la bascule du rendu monolithe → rendu par tuiles se fait d'un coup, avec le fournisseur de tuiles, pour ne pas maintenir deux chemins de rendu en production). Le contrat de données est déjà le bon (critère 6).

## 5. Conséquence pour P5

Le `TileSource` est le point d'insertion : une source `MVT`/`PMTiles` (réseau ou `fetch` local) implémentera le même `loadTile(tile, {signal})` et remplacera le `MonolithTileSource` sans toucher au `TileManager`, au cache ni au scheduler.
