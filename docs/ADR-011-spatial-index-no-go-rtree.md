# ADR-011 — Index spatial : la grille reste le défaut, le R-tree est disponible

- **Statut** : Accepté (décision GO/NO-GO de la phase P3)
- **Date** : 2026-09-13
- **Portée** : index spatial du moteur (`geo-engine/spatial/`)
- **Projet** : ATLAS-DZ
- **Version testée** : `3fe8022` (P2) — benchmarks exécutés après
- **Règle appliquée** : R2 (mesurer avant de changer) + R9 (décision documentée) + ADR-001 « mesurer avant de trancher »

---

# 1. Question posée

La phase P3 du pilot (`docs/ATLAS-DZ-MOTEUR-ROADMAP-v3.md`) est **conditionnelle** : implémenter un R-tree en parallèle de la grille uniforme, mesurer le même benchmark que P1, et trancher GO/NO-GO.

- **GO R-tree** si le gain réel est démontré.
- **NO-GO R-tree** si la grille reste suffisamment performante — dans ce cas, conserver la grille et documenter la décision.

# 2. Ce qui a été fait

1. **P3-1** — `RTreeSpatialIndex` implémenté dans `geo-engine/spatial/rtree-index.js`, même contrat que `GridSpatialIndex` (`insert`/`remove`/`search`/`clear`/`size`) + `build()` STR (Sort-Tile-Recursive) pour les chargements en vrac. Splits quadratiques (Guttman), descente par plus petit agrandissement, suppression simple (cohérence garantie, sans borrow/merge complet — documenté).
2. **P3-2** — `tools/benchmark-rtree.mjs` : grille vs R-tree (build STR, build insertions séquentielles) sur le dataset national P1 (1 536 limites de communes) et sur une distribution synthétique « Alger dense / Sahara vide » (5 000 boîtes, 80 % concentrées à ±100 km d'Alger) — le pire cas théorique de la grille uniforme.
3. **Correctness** — 6 tests (`tests/rtree-index.test.mjs`) : parité brute force sur build STR (1 000 boîtes × 40 queries), insertions unitaires (300), suppressions (150/400), parité grille/R-tree, et parité brute force sur les 1 536 bboxes réelles du dataset national.

# 3. Résultats mesurés (Node v22.22.3, sandbox 2026-09-13)

**Dataset national — 1 536 features (limites de communes) :**

| Index | Build | Mémoire | Queries (5) | full extent | Constantine 300 km |
|---|---|---|---|---|---|
| Grille (défaut) | 13,4 ms | +1,1 Mo | 4,34 ms | **3,86 ms** (1536 hits) | 0,29 ms |
| R-tree STR | 3,7 ms | +2,3 Mo | 0,42 ms | 0,12 ms | 0,20 ms |
| R-tree insertions | 23,2 ms | — | 0,24 ms | 0,08 ms | 0,09 ms |

**Distribution synthétique — 5 000 boîtes, 80 % denses autour d'Alger :**

| Index | Build | Mémoire | Algiers 50 km | Sahara vide | full extent |
|---|---|---|---|---|---|
| Grille (défaut) | 3,3 ms | +3,1 Mo | 0,17 ms (1688 hits) | 0,007 ms | 1,87 ms |
| R-tree STR | 4,6 ms | +6,2 Mo | 0,30 ms | 0,006 ms | 0,36 ms |
| R-tree insertions | 16,2 ms | — | 0,07 ms | 0,004 ms | 0,06 ms |

**Lecture :**
- Le pire cas mesuré de la grille (full extent sur 1 536 features) est **3,86 ms** — 1/4 du budget d'une frame 60 fps (16 ms), et la recherche n'est appelée qu'une fois par frame dans le moteur actuel.
- Le R-tree est ~10× plus rapide sur full extent et ~3× sur les grandes queries, **mais** légèrement plus lent que la grille sur les petites queries locales denses (0,30 ms vs 0,17 ms à Alger) et coûte **2× la mémoire**.
- La densité inégale (Alger vs Sahara) n'a pas dégradé la grille de manière pratique : la query « Sahara vide » fait 0,007 ms.
- Le gain du R-tree est **réel mais non perceptible** à l'échelle actuelle : il s'applique à une opération de quelques millisecondes, invisibles pour l'utilisateur.

# 4. Décision

**NO-GO sur l'adoption du R-tree comme index par défaut. La grille uniforme reste l'index du moteur.**

Le R-tree (P3-1) est **conservé dans le code, testé, et disponible** en parallèle — il n'est câblé dans aucun chemin runtime.

# 5. Justification

1. **Le critère du pilot doc est rempli** : « la grille reste suffisamment performante » — 3,86 ms au pire cas mesuré sur données nationales réelles, avec une marge ×4 sur le budget frame.
2. **Le gain du R-tree n'est pas « réel » au sens UX** : il améliore une opération imperceptible (quelques ms), au prix d'un coût mémoire ×2 et d'une surface de code supplémentaire (splits, condense) qui sera entretenue.
3. **La mémoire compte** : ADR-001 §5.2 insiste sur la discipline mémoire ; à +2 Mo par index, le R-tree par défaut serait un coût constant sans bénéfice visible.
4. **Rien n'est perdu** : l'infrastructure est prête, mesurée et correcte — réactiver le R-tree est un câblage, pas une réécriture.

# 6. Condition de ré-évaluation (déclencheurs objectifs)

Re-ouvrir cette décision (nouvelle ADR, pas de recyclage du numéro — R10) si **l'une** de ces conditions est mesurée en production/dev :

- la recherche par frame dépasse **2 ms** de façon reproductible dans le navigateur (télémétrie app) ;
- le dataset actif dépasse **50 000 features** indexées simultanément ;
- un dataset à densité très inégale (ordre de grandeur au-delà du scénario « Alger 80 % ») dégrade la grille de plus de 10× sur les queries locales.

Jusque-là : grille.

# 7. Conséquences

- Aucun changement de runtime (zéro diff dans les chemins d'exécution de l'app).
- `RTreeSpatialIndex` + 6 tests entrent dans la base (dette zéro : code testé, non câblé).
- Le tile engine (P4) et le conteneur MVT/PMTiles (P5) reprennent cette décision : un index par tuile/zoom n'a besoin ni de grille ni de R-tree tant qu'une tuile reste sous quelques milliers de features.
