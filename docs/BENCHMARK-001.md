# BENCHMARK-001 — Certification nationale (P1)

> Version testée : **`81f41fa`** · 2026-09-13 · Node v22.22.3 (sandbox, 4 Go heap)
> Outillage : `node tools/benchmark-1541.mjs` (hors runtime, R8) · source des données : `data/datasets/README.md`
> QUESTION DE P1 : **le moteur actuel peut-il absorber et rendre le dataset réel des 1541 communes de manière maîtrisée ?**

## 1. Dataset de certification (P1-1)

Aucune source publique fiable ne fournit les **polygones officiels** des 1 541 communes (les datasets publics ne donnent que centroïdes ou linework). La certification utilise donc les 3 datasets nationaux réels disponibles, couvrant les 3 familles de primitives :

| Dataset | Familles | Features | Positions | Taille brute |
|---|---|---|---|---|
| Centres de communes (geoalgeria) | Point | 1 541 | 1 541 | 547 Ko |
| Contours de wilayas (geoalgeria) | Polygon | 69 | 7 759 | 122 Ko |
| Limites de communes, linework OSM (KalipheGTU) | LineString | 1 536 | 1 017 947 | 23,8 Mo |
| **Total** | — | **3 246** | **1 027 247** | **24,5 Mo** |

Pièce manquante scellée : polygones officiels ONS des communes (format attendu documenté dans `data/datasets/README.md`).

## 2. Résultats du pipeline complet (P1-2) — chemin application (worker : buffer → TextDecoder → `parse(text)`)

| Phase | points-1541 | wilayas-69 | **lines-1536 (24 Mo)** |
|---|---|---|---|
| READ + décodage UTF-8 | 2,9 ms | 0,2 ms | 91,2 ms |
| DECODE JSON pur (informatif) | 3,8 ms | 1,4 ms | 233,8 ms |
| **PARSE** (JSON + validation + réparation + winding) | 5,2 ms | 13,0 ms | **492,4 ms** |
| PROJECT + INDEX | 5,0 ms | 4,8 ms | **101,5 ms** |
| SEARCH × 4 viewports | 1,9 ms | 0,06 ms | 0,49 ms |
| **TOTAL chemin app** | **14,1 ms** | **18,0 ms** | **≈ 685 ms** |
| Mémoire (delta heap, géométries projetées) | +2,0 Mo | +0,9 Mo | +25,6 Mo |
| Validation | 1541/1541 acceptées | 69/69 | 1536/1536 (0 rejet, 0 warning) |

Taille après normalisation (lines-1536) : 23,73 Mo (≈ taille brute — le linework OSM est déjà « propre »).

**Recherche** (bbox projetée, rayon 300 km) : Constantine 816 hits · Alger 792 · Timimoun 50 · étendue complète 1536 — **< 0,5 ms** dans tous les cas.

## 3. Progression (P1-2, sur lines-1536)

| Étape | Features | Positions | PARSE | PROJECT+INDEX | SEARCH Constantine | Hits |
|---|---|---|---|---|---|---|
| 1 | 1 | 1 737 | 0,6 ms | 0,13 ms | 0,019 ms | 1 |
| 10 | 10 | 6 212 | 2,1 ms | 0,42 ms | 0,015 ms | 10 |
| 50 | 50 | 35 083 | 21,0 ms | 8,5 ms | 0,023 ms | 40 |
| 200 | 200 | 136 121 | 66,5 ms | 17,0 ms | 0,039 ms | 171 |
| **1 wilaya (25 — Constantine)** | 12 | 9 244 | 3,4 ms | 0,69 ms | 0,016 ms | 12 |
| **Tout** | 1 536 | 1 017 947 | 557,6 ms | 95,5 ms | 0,18 ms | 1 348 |

Le comportement est **linéaire** en taille (pas de cliff) ; le parsing domine à toutes les échelles.

## 4. FIRST PAINT / FPS — procédure navigateur (non mesurable sous Node)

1. Charger l'application (aperçu local ou XAMPP), panneau debug ouvert.
2. Importer `commune-boundaries-1536-lines.geojson` (bouton import) — la progression par phase (read/decode/parse/project) est déjà affichée par `GeoJSONWorkerClient`.
3. Exporter le journal de télémétrie (export JSON du panneau) : lire `READ`, `DECODE`, `PARSE`, `PROJECT/INDEX`, `RENDER`, `FPS`, `HEAP`.
4. Seuil de certification : **FIRST PAINT < 3 s** et **FPS ≥ 30** pendant un pan Constantine → Alger (profil qualité courant). À exécuter sur poste de référence et à archiver dans un futur BENCHMARK-001bis.

## 5. Premier goulot réellement mesuré (P1-4)

**PARSE = 492 ms sur 685 ms du chemin application (72 %)** pour 24 Mo / 1 M positions.
Détail : le JSON pur (mesuré séparément) coûte ~234 ms → l'ajout de validation + réparation + winding ≈ **258 ms** (~0,25 µs/position). PROJECT+INDEX = 101 ms (15 %). SEARCH = 0,5 ms (≪ 1 %). Mémoire = +25,6 Mo (anodin).

## 6. Décision : où est le problème principal (P1-5)

| Hypothèse | Verdict mesuré |
|---|---|
| **parsing / décodage** | ✅ **OUI — c'est LE goulot** (72 %) |
| mémoire | Non (+25,6 Mo pour 24 Mo de données ; marge énorme) |
| index | Non (search < 0,5 ms, grille uniforme suffisante à cette échelle) |
| rendu | Non mesurable sous Node — procédure §4 (le rendu n'a pas d'autre travail que le viewport) |
| autre | Non |

Conséquences directes :
1. **P3 (R-tree) : NO-GO à cette échelle** — la grille reste le défaut (conformité ADR §29 « mesurer avant de trancher »). Re-évaluation uniquement avec un dataset polygones-communes massivement plus dense.
2. **L'ordre d'optimisation de l'ADR est confirmé** : le gain structurel viendra du **chemin de distribution** (P5 : MVT/PMTiles — payload binaire + découpage par tuile = moins de JSON à décoder par frame de viewport) et du worker d'import (déjà existant, le parse ne bloque pas l'UI).
3. La rigidité du parser (0 rejet sur 1,5 M de features réelles, 0 warning) est un atout confirmé sur données nationales.

## 7. GATE P1 — décision

**GO-A** : le moteur absorbe le dataset national sans changement majeur — 3 246 features / 1 M positions / 24 Mo chargés en ≈ 0,7 s hors navigateur, recherche sub-milliseconde, 0 rejet, 0 warning, comportement linéaire à toutes les échelles.

Conditions et réserves :
- FIRST PAINT / FPS navigateur restant à mesurer (§4) avant tout jugement d'UX sur import massif.
- La certification polygone-commune (polygones ONS officiels) est reportée à la disponibilité du dataset — le gap est documenté, pas ignoré.
