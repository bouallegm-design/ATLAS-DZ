# ATLAS-DZ — Analyse comparative & Feuille de route moteur 2D/3D

**Compagnon d'exécution de `docs/ADR-001-geospatial-architecture-v3.md`.**
Ce document ne remplace pas l'ADR : il traduit sa vision en tickets exécutables, phase par phase, en s'appuyant sur une analyse comparative des moteurs cartographiques de référence (MapLibre, Mapbox GL, Leaflet, QGIS/GDAL, OpenStreetMap, ArcGIS/Esri, Cesium) et des protocoles OGC.

---

## 0. Ce qui existe déjà — et pourquoi ce n'est pas un projet amateur

Après lecture complète du code (`geo-engine/`, `plugins/`, `assets/js/`), voici la réalité technique, sans complaisance :

| Domaine | Ce qui est implémenté | Niveau |
|---|---|---|
| Projection | Web Mercator maison (`web-mercator.js`), clampée à ±85.05°, cohérente avec l'implémentation MapLibre/Mapbox | Correct, conforme au standard |
| Caméra | `Camera` avec `worldToScreen`/`screenToWorld`, zoom log2, `fitBounds` | Équivalent conceptuel de `Transform` dans MapLibre GL JS |
| Index spatial | Grille uniforme (`GridSpatialIndex`) avec gestion d'overflow | Fonctionnel jusqu'à une densité moyenne ; pas encore un R-tree hiérarchique (voir §3) |
| Validation GeoJSON | `GeoJSONSource` — mode strict/repair, réparation d'anneaux, promotion MultiPolygon, déduplication d'anneaux, limites de positions, warnings agrégés | **Supérieur à la plupart des parsers GeoJSON open-source amateurs** ; comparable en rigueur à `@mapbox/geojson-rewind` + une partie de `geojson-validation` combinés |
| Topologie | `classifyPolygonRings` (classification trous/exteriors par confinement bbox + point-in-ring, façon algorithme du "polygonizer" de GEOS simplifié) | Solide pour Phase 1 ; pas de topologie partagée façon TopoJSON (assumé et documenté dans l'ADR) |
| Simplification | Douglas-Peucker itératif (`simplify.js`) | Standard, identique en esprit à `simplify-js` / Turf |
| Clipping | Sutherland-Hodgman (polygones) + Cohen-Sutherland (lignes) | Standard industrie |
| Triangulation | Ear-clipping avec détection d'axe dominant pour les faces 3D non planes | Correct pour des polygones simples ; **pas de gestion des trous dans la tessellation GPU actuelle** (le commentaire dans `tessellate.js` le documente honnêtement) |
| Rendu | Canvas2D (avec cache de buffer décalé au pan — optimisation non triviale, déjà appliquée), WebGL1, WebGL2, WebGL2-3D, **WebGPU** | Le pipeline WebGPU est déjà écrit (WGSL, pipeline de rendu, depth buffer) — c'est en avance sur l'écosystème (MapLibre n'a ajouté un support WebGPU expérimental qu'en 2025) |
| Qualité adaptative | Détection matérielle réelle (probes WebGL/WebGPU/Canvas2D), profils low/medium/high, `FpsMonitor` à hystérésis | Comparable à la logique de "quality tiers" utilisée dans les moteurs de jeu, rarement vue dans un moteur cartographique custom |
| Import | Worker dédié, transfert `ArrayBuffer` (zero-copy), progression par phase, annulation, fallback synchrone | Architecture saine, proche de ce que fait `maplibre-gl-js` en interne (`WorkerTile`) |
| Télémétrie | Journal structuré BOOT→READ→DECODE→PARSE→PROJECT/INDEX→RENDER→FPS→HEAP, export JSON versionné | Rare à ce niveau de détail dans un projet non-corporate |

**Verdict honnête** : ce n'est pas "un lecteur GeoJSON de plus". C'est un moteur vectoriel avec un vrai pipeline (parse → valider → réparer → projeter → indexer → simplifier → clipper → tesséliser → rendre), quatre backends de rendu interchangeables, et une discipline d'architecture (séparation pivot/format, ADR versionné) que beaucoup de projets commerciaux n'ont pas avant leur v3. La faiblesse n'est pas la qualité du code : c'est la **surface fonctionnelle** — normal à ce stade, et déjà cartographié dans votre propre ADR.

---

## 1. Comment fonctionnent les grands moteurs — synthèse comparative

### 1.1 MapLibre GL JS / Mapbox GL JS
Pipeline : tuiles vectorielles (protobuf/MVT) récupérées par zoom/x/y → décodées et "layout" sur des **Web Workers** → regroupées en `Bucket` par famille de style → converties en buffers WebGL → un `Painter` compile les shaders dynamiquement via des `#pragma` selon les propriétés data-driven du style → composées en couches ordonnées.
Points clés transposables chez vous :
- **Style Specification déclarative** (JSON : couches, filtres, expressions, propriétés data-driven zoom/feature) — vous n'avez qu'un style codé en dur dans `scene.js` (`styleFor`).
- **Bucket = regroupement par style avant tessellation** — vous le faites déjà partiellement (`styleKey` dans `tessellate.js`). Bon réflexe, à généraliser.
- Rendu 100 % GPU, aucune primitive Canvas2D en fallback (contrairement à vous, ce qui est un choix assumé et documenté).

### 1.2 Mapbox Vector Tile (MVT) & protocole de tuiles
Format binaire Protobuf, un tile = un ensemble de "layers", chaque feature encodée avec des commandes de dessin compactes (MoveTo/LineTo/ClosePath) en coordonnées locales quantifiées 0–4096 (ou 8192). C'est exactement la logique de quantification que votre ADR §10 ter envisage déjà pour le futur format ATLAS — bon alignement.

### 1.3 Leaflet
Philosophie inverse de MapLibre : léger, DOM/SVG/Canvas2D, pas de WebGL natif, architecture à plugins (`L.Layer`, `L.GridLayer`). Sa force : simplicité d'intégration et écosystème de plugins immense. Votre architecture `plugins/` (canvas, geojson, interaction) suit une philosophie proche de Leaflet, mais avec des renderers GPU en plus — bon compromis hybride.

### 1.4 QGIS + GDAL/OGR/GEOS + PostGIS
Pile desktop/serveur : GDAL/OGR lit/écrit ~200 formats, GEOS fait les opérations géométriques (OGC Simple Features : union, intersection, buffer, validité) avec un index R-tree STR (Sort-Tile-Recursive) packé, PostGIS ajoute un index GiST par-dessus PostgreSQL. Votre `geometry/` + `spatial/grid-index.js` couvre une fraction de ce que GEOS fait — c'est normal et volontairement scoping-réduit selon l'ADR, mais la comparaison montre clairement le prochain palier : **un vrai R-tree** remplacera avantageusement la grille uniforme dès que la densité de features devient très inégale (ex. Alger dense vs. Sahara vide).

### 1.5 OpenStreetMap (le modèle de données, pas un moteur de rendu)
Modèle *nodes/ways/relations* + tags, distribué en `.osm.pbf` (Protobuf) ou fichiers `.osm` XML. Interrogé via l'API Overpass. Ce n'est pas un moteur 2D/3D, c'est une base de données géographique + un format d'échange. Pertinent pour vous seulement comme **source d'import potentielle** (Étape 5 de votre ADR : GPX/KML/TopoJSON — OSM PBF pourrait s'y ajouter).

### 1.6 ArcGIS / Esri
Deux formats clés : **I3S** (Indexed 3D Scene Layer, standard OGC depuis 2016, JSON + buffers binaires, LOD par nœud, conçu pour maillages/bâtiments/nuages de points) et le moteur de rendu propriétaire ArcGIS Pro/Scene Viewer (WebGL). Architecture "Web GIS" : couches, services, portails, gestion de licence/attribution par source — exactement le principe que votre ADR §35 (attribution et provenance) reprend déjà correctement.

### 1.7 Cesium / 3D Tiles (le vrai standard pour le 3D géospatial massif)
**3D Tiles** (OGC Community Standard depuis 2018, v1.1 en cours) : hiérarchie spatiale (octree/quadtree/k-d tree implicite) de tuiles glTF, chaque tuile avec son propre "geometric error" pour le LOD, permettant de streamer un jeu de données hétérogène (bâtiments, nuages de points, maillages, terrain) à l'échelle planétaire. C'est la référence pour tout moteur 3D géospatial sérieux — **votre pivot `PolyhedralSurface`/`TIN` est un bon début conceptuel mais n'a ni notion de LOD, ni de tuilage 3D, ni de streaming**. C'est votre plus gros écart avec l'état de l'art 3D (voir Phase 5).

### 1.8 Protocoles OGC (WMS / WMTS / WFS / OGC API)
- **WMS** : génère une image à la demande pour n'importe quelle bbox/CRS — flexible, pas de cache.
- **WMTS** : sert des tuiles pré-calculées à des niveaux de zoom fixes — rapide, cache-friendly, standard pour le raster (et peut aussi véhiculer du MVT, cf. OGC Testbed-13).
- **WFS** : sert des *features* vectorielles brutes (pas des tuiles) avec requêtes filtrées — proche de ce que vous faites en mode "dataset monolithique".
- **OGC API - Features/Tiles** : la nouvelle génération REST/JSON de WFS/WMTS, plus simple à consommer côté web moderne.
Aucun de ces protocoles n'est nécessaire immédiatement, mais votre `TileManager` futur (ADR §13) devrait pouvoir parler à au moins un client WMTS/OGC API Tiles pour rester interopérable avec les infrastructures étatiques (cadastre, IGN-like, données Algérie).

### 1.9 PMTiles (le format qui compte le plus pour votre cas d'usage)
Archive mono-fichier (spec v3), tuiles adressées par ID Hilbert, répertoire compressé tenant dans les 16 premiers Ko, lecture par **HTTP Range Requests** — zéro serveur de tuiles nécessaire, hébergeable sur un simple bucket S3/objet statique. **C'est probablement le format à adapter en premier pour distribuer les 1541 communes en production**, avant même de concevoir votre format propriétaire : il coche déjà la moitié des objectifs de l'ADR §10 quinquies (conteneur mono-fichier + index de tuiles + lecture partielle) sans coût de conception.

### 1.10 Indexation spatiale à grande échelle : H3 / S2 / R-tree
- **R-tree (STR-packed)** : structure de référence pour l'indexation de géométries arbitraires (utilisée par GEOS, PostGIS/GiST, RBush côté JS). Remplaçant naturel de votre grille uniforme actuelle.
- **H3 (Uber)** : grille hexagonale hiérarchique, excellente pour l'agrégation/analytics (densité, choropleth), pas pour le rendu de géométries précises.
- **S2 (Google)** : grille en carrés sur une sphère projetée depuis un cube, subdivision exacte en 4, très utilisé pour les jointures spatiales à très grande échelle (Google Maps, Lyft).
Pour ATLAS-DZ : le R-tree est la priorité immédiate (remplace la grille) ; H3/S2 ne deviennent utiles que si vous ajoutez une couche d'analytics/agrégation par commune plus tard.

---


## 2. État de référence corrigé — ce qui est confirmé, à corriger ou à arbitrer

Cette section devient la référence de vérité opérationnelle pour les agents.  
Elle distingue explicitement :

- **CONFIRMÉ** : présent dans le code ou explicitement vérifié ;
- **PARTIEL** : commencé mais incomplet ;
- **SPÉCIFIÉ** : prévu dans l'ADR mais non implémenté ;
- **PLANIFIÉ** : décidé dans la roadmap, sans code attendu à ce stade ;
- **GO/NO-GO** : dépend d'une mesure avant implémentation définitive.

### 2.1 Capacités déjà confirmées

| Domaine | État | Décision |
|---|---|---|
| Web Mercator | CONFIRMÉ | Conserver |
| Caméra / transformations | CONFIRMÉ | Conserver |
| GridSpatialIndex | CONFIRMÉ | Conserver comme baseline |
| Validation/réparation GeoJSON | CONFIRMÉ | Conserver et tester sur données nationales |
| Topologie des anneaux | CONFIRMÉ | Conserver |
| Douglas-Peucker | CONFIRMÉ | Conserver |
| Sutherland-Hodgman / Cohen-Sutherland | CONFIRMÉ | Conserver |
| `styleKey` avant quantification/tessellation | CONFIRMÉ | Généraliser progressivement selon besoin |
| Canvas2D / WebGL1 / WebGL2 / WebGL2-3D / WebGPU | CONFIRMÉ | Conserver les backends interchangeables |
| `FpsMonitor` avec hystérésis | CONFIRMÉ | Conserver |
| Worker + transfert `ArrayBuffer` | CONFIRMÉ | Conserver, mais mesurer le coût du `TextDecoder`/`JSON.parse` |
| Télémétrie pipeline | CONFIRMÉ | Devient la base des benchmarks de décision |

### 2.2 Capacités confirmées mais incomplètes

| Domaine | État | Limite actuelle |
|---|---|---|
| Tessellation GPU | PARTIEL | Les trous ne sont pas encore tessellés |
| Style | PARTIEL | `styleFor()` / fonctions associées encore codées en dur |
| Picking | PARTIEL | Disponible côté pipeline mais pas de picking 3D complet |
| 3D | PARTIEL | Modèle initial, sans terrain réel, LOD ni streaming |
| Index spatial | PARTIEL | Grille uniforme, pas encore R-tree |
| Import | PARTIEL | GeoJSON prioritaire ; formats futurs non intégrés |

### 2.3 Corrections de l'analyse historique intégrées au moteur

**CSP :** ne pas créer une CSP fictivement absente. La CSP existe déjà dans `index.php`. Le travail futur est son durcissement, notamment la réduction de `'unsafe-inline'` si la politique de l'application le permet.

**CRS / Algérie :** ne plus mentionner « UTM 26N ». Pour l'Algérie, la roadmap de travail retient les zones **UTM 29N / 30N / 31N** comme référence pertinente pour les travaux projetés, avec les références GRG/DGSN lorsque le besoin métier l'exige. La logique de projection doit rester séparée du moteur de rendu.

**Indexation :** la cible n'est pas H3/Hilbert comme remplacement générique du spatial index. Le candidat primaire est le **R-tree**, avec choix définitif après benchmark conformément au principe « mesurer avant de trancher ». H3/S2 restent des candidats éventuels pour l'analytics/agrégation, pas pour remplacer l'index géométrique principal.

**ADRs futurs :** ne pas réutiliser ADR-002…ADR-010 si l'ADR-001 actuel réserve déjà cette plage. Les nouveaux documents de décision issus de cette roadmap commencent à **ADR-011** et suivent l'ordre disponible.

**ADR-008 :** si deux sujets portent actuellement le même numéro dans l'ADR existant, ne pas réécrire rétroactivement l'historique sans décision explicite. La roadmap signale le conflit et réserve les nouveaux ADR à 011+.

### 2.4 Arbitrages définitivement retenus

1. **R-tree : GO/NO-GO après P1.** La grille reste intacte comme baseline. Le R-tree ne devient le défaut qu'après comparaison réelle.
2. **Picking 3D : GPU color picking en voie principale.** Le ray-casting CPU reste un fallback de compatibilité/debug.
3. **Terrain :** viser à terme un modèle de type **quantized-mesh** pour l'interopérabilité 3D ; accepter GeoTIFF/grille de points comme sources locales de départ.
4. **Style :** le moteur de style déclaratif arrive **après le noyau TileManager** et avant que l'application 2D ne dépende fortement de couches dynamiques.
5. **PMTiles / format ATLAS :** PMTiles est le format de lecture/distribution prioritaire ; le format ATLAS propriétaire reste une éventuelle capacité d'écriture après mesures et démonstration d'un gain réel.
6. **Tests :** les tests appartiennent au chantier de développement/CI et ne doivent jamais devenir une dépendance du runtime de production.

---

## 3. Ce qu'il manque pour un moteur « état industriel »

La liste reste volontairement exhaustive, mais chaque manque est désormais relié à une phase et à un **Gate**. Aucun agent ne doit implémenter un manque majeur uniquement parce qu'il figure dans cette section.

### A. Tuilage & streaming
- `TileManager`
- `TileSource`
- `TileCache`
- `Scheduler`
- annulation hors viewport
- priorisation
- cache mémoire puis persistant
- découpage virtuel avant serveur réel

### B. Formats & protocoles
- PMTiles
- MVT
- WMTS / OGC API Tiles en lecture
- GPX
- KML
- TopoJSON
- exports dédiés selon besoin

### C. Moteur de style
- style JSON déclaratif
- expressions minimales
- couches ordonnées
- filtres
- visibilité
- min/max zoom
- thèmes pilotés par données

### D. Labels
- centroïdes de polygones
- lignes
- anti-collision écran
- SDF ultérieur si nécessaire

### E. Analyse géométrique
- distance
- bearing
- aire
- longueur
- centroïde
- point-in-polygon public
- autres opérations seulement sur preuve de besoin

### F. Indexation
- R-tree
- sélection adaptative grille/R-tree si les mesures le justifient

### G. Recherche / inspection
- recherche par nom/propriété
- sélection multiple
- historique

### H. 3D
- DEM/MNT réel
- trous dans triangulation
- terrain
- LOD
- tuilage 3D
- picking GPU
- glTF
- éclairage/ombres évolués

### I. CRS / mesures
- moteur de reprojection généraliste
- projections de travail pertinentes en Algérie
- mesures géodésiques indépendantes de Web Mercator

### J. Format ATLAS
- quantification
- delta encoding
- varint
- conteneur tuilé
- checksum
- éventuelle topologie partagée

### K. Édition
- nœuds
- snapping
- undo/redo
- transactions

### L. Industrialisation
- tests
- CI
- lint
- documentation API
- versionnement de schéma

### M. Accessibilité / i18n
- clavier
- ARIA
- stratégie linguistique nationale

### N. Réseau / sécurité
- retry
- backoff
- rate limiting
- CSP durcie
- limites côté réseau

### O. Production de données
- chaîne de génération MVT/PMTiles
- validation
- checksum
- version
- reproductibilité

---

## 4. Feuille de route officielle ATLAS-DZ — exécution par phases avec PAUSE/GO

### Règle générale

Une phase majeure suit toujours :

`IMPLEMENT → TEST → MESURE → RAPPORT → PAUSE → GO/NO-GO`

**PAUSE obligatoire** signifie : aucun agent ne commence la phase suivante tant que le rapport de sortie n'est pas produit et validé.

Une phase peut contenir plusieurs tickets atomiques, mais un agent ne doit pas modifier plusieurs domaines architecturaux à la fois sans ticket explicite.

---

## P0 — Durcissement du socle

### Objectif
Rendre le moteur mesurable et modifiable sans casser le comportement actuel.

### Tickets

**P0-1 — Correctif ciblé `geojson-source.js`**
- Corriger le problème de re-typage identifié autour de `geojson-source.js:150`.
- Ajouter le test de non-régression correspondant.
- Ne rien refactorer autour sans nécessité.

**P0-2 — Tests `node --test`**
- Tests minimaux sur `geometry/`, `spatial/`, `core/`.
- Les tests restent hors runtime.

**P0-3 — CI minimale**
- lancer tests
- lint si configuré
- bloquer une régression évidente

**P0-4 — Matrice de compatibilité**
- Canvas2D
- WebGL1
- WebGL2
- WebGPU

**P0-5 — Baseline**
- définir une version de référence
- conserver les métriques
- documenter les anomalies connues

### Artefacts obligatoires
- `docs/BENCHMARK-000-BASELINE.md`
- rapport de tests P0
- éventuellement `docs/ADR-011-...` seulement si une vraie décision d'architecture est prise

### ⏸ PAUSE P0
Aucun développement fonctionnel majeur.

### GO P1 si
- tests P0 verts
- baseline reproductible
- aucune régression renderer critique

### NO-GO P1 si
- le correctif change le comportement GeoJSON sans test
- une régression rendering existe
- les métriques baseline ne sont pas reproductibles

---

# P1 — Certification nationale GeoJSON

### Objectif
Répondre à la question fondamentale :

> le moteur actuel peut-il absorber et rendre le dataset réel des 1541 communes de manière maîtrisée ?

### Progression

`1 commune → 10 → 50 → 200 → 1 wilaya → 1541`

### Mesures obligatoires

- READ
- DECODE
- PARSE
- NORMALIZE
- VALIDATE/REPAIR
- PROJECT
- INDEX
- FIRST PAINT
- FPS
- HEAP/MEMORY
- taille brute
- taille après normalisation
- nombre de features
- nombre de coordonnées
- temps total

### P1-1
Intégrer le dataset réel.

### P1-2
Exécuter le pipeline complet.

### P1-3
Produire `docs/BENCHMARK-001.md`.

### P1-4
Identifier le premier goulot réellement mesuré.

### P1-5
Décider si le problème principal est :
- parsing
- mémoire
- index
- rendu
- autre

### ⏸ PAUSE P1 — GATE ARCHITECTURAL

C'est le premier **grand arrêt obligatoire**.

Aucune optimisation structurelle ne doit être entreprise avant le rapport.

### Décisions possibles

**GO-A :** le moteur absorbe le dataset sans changement majeur.  
**GO-B :** optimisation ciblée nécessaire.  
**GO-C :** architecture de chargement à modifier.  
**NO-GO :** certification impossible dans l'état actuel.

Le rapport P1 devient la référence pour les décisions suivantes.

---

# P2 — Analyse géométrique minimale

Cette phase n'est lancée qu'après P1.

### Tickets
- distance
- aire
- longueur
- centroïde
- point-in-polygon public
- exposition dans l'inspecteur

### Règle
Ne pas développer buffer/union/intersection uniquement parce qu'ils existent dans la liste comparative.

### ⏸ PAUSE P2
Vérifier :
- exactitude
- performances
- cohérence CRS
- absence de dépendance inutile au Web Mercator

---

# P3 — R-tree / index adaptatif

### Déclencheur

P3 n'est **pas automatiquement obligatoire**.

Elle dépend du résultat de P1.

### P3-1
Implémenter `RTreeSpatialIndex` en parallèle de `GridSpatialIndex`.

### P3-2
Benchmark identique sur le dataset P1.

### P3-3
Comparer :
- build time
- query time
- mémoire
- pires cas
- distribution Alger / zones peu denses

### ⏸ PAUSE P3 — GO/NO-GO

**GO R-tree** si le gain réel est démontré.

**NO-GO R-tree** si la grille reste suffisamment performante.

Dans ce cas, conserver la grille et documenter la décision.

---

# P4 — Tile Engine

### Objectif
Transformer le dataset monolithique en pipeline tuilé sans dépendre immédiatement d'un serveur.

### P4-1
`TileSource`

### P4-2
`TileScheme`

### P4-3
`TileCache` mémoire LRU

### P4-4
`TileManager`

### P4-5
Scheduler + annulation

### P4-6
Mode A : GeoJSON monolithique → tuile virtuelle

### P4-7
Découpage virtuel bbox

### ⏸ PAUSE P4 — GATE TILE

Valider avant tout format binaire :
- chargement par viewport
- annulation
- cache
- absence de duplication
- stabilité du rendu
- compatibilité avec les backends actuels

---

# P5 — PMTiles + MVT

### P5-1 — PMTiles
- header
- directory
- lecture Range
- sélection de tile

### P5-2 — MVT
- Protobuf minimal compatible runtime
- layers
- geometries
- properties

### P5-3
Connecter PMTiles → MVT → TileManager → renderer.

### P5-4
Benchmarks comparatifs :
- GeoJSON monolithique
- GeoJSON virtuellement tuilé
- PMTiles/MVT

### ⏸ PAUSE P5 — GATE DISTRIBUTION

Décider :
- format de distribution recommandé
- cache recommandé
- taille et performances
- contraintes réseau

**Important :** ceci ne valide pas encore le format ATLAS propriétaire.

---

# P6 — Style Engine déclaratif

Cette phase arrive **après le noyau tuilé**, mais **avant que l'application 2D ne dépende fortement d'un système de couches dynamique**.

### Tickets
- schéma JSON minimal
- `layers`
- `source`
- `filter`
- `paint`
- `layout`
- `minzoom`
- `maxzoom`
- `get`
- comparateurs
- interpolation zoom

### P6-1
Introduire une abstraction de style sans changer le rendu.

### P6-2
Migrer progressivement `styleFor()`.

### P6-3
Conserver un mode fallback/debug.

### ⏸ PAUSE P6
Comparer l'ancien et le nouveau rendu avant de supprimer l'ancien chemin.

---

# P7 — Labels / recherche / inspection

### Tickets
- centroïdes
- labels linéaires
- anti-collision
- recherche
- sélection multiple
- historique

### ⏸ PAUSE P7
Validation UX + performance avant SDF.

---

# P8 — Industrialisation des données

Cette phase devient une vraie couche de moteur.

### Metadata minimum
`sourceId, provider, license, attribution, version, date, checksum, schemaVersion`

### Tickets
- provenance
- checksum
- versionnement
- rejet de schéma incompatible
- reproductibilité de génération

### Sécurité
La CSP est **déjà présente** : P8 ne doit donc pas la « créer », mais la **resserrer** et documenter les exceptions nécessaires.

### ⏸ PAUSE P8
Audit de provenance et reproductibilité.

---

# P9 — 3D niveau 2

Ne pas avancer sur le 3D massif avant la stabilisation du pipeline 2D/tuilé.

### P9-1
Terrain réel via source locale :
- GeoTIFF
- grille de points
- autre source contrôlée

### P9-2
Cible d'interopérabilité : quantized-mesh.

### P9-3
Corriger les trous de triangulation.

### P9-4
LOD minimal.

### P9-5
Tuilage 3D.

### P9-6
Picking GPU par color picking.

### P9-7
Ray-casting CPU comme fallback/debug.

### P9-8
glTF seulement après validation du pipeline terrain/LOD.

### ⏸ PAUSE P9 — GATE 3D
Comparer :
- FPS
- mémoire GPU
- nombre de triangles
- coût du LOD
- temps de streaming

---

# P10 — Format propriétaire ATLAS

### Précondition obligatoire

P10 ne démarre **que si** les benchmarks P1/P3/P5 montrent un besoin que les formats existants ne satisfont pas suffisamment.

### Étapes
1. tableau `coût mesuré → problème → solution envisagée`
2. quantification
3. delta encoding
4. varint
5. compression si justifiée
6. conteneur tuilé
7. header/index
8. checksum
9. comparaison GeoJSON/MVT/PMTiles/ATLAS

### ⏸ PAUSE P10 — GO/NO-GO FINAL

**GO ATLAS** seulement si le gain est mesuré.

Sinon :
**NO-GO** et adoption des standards existants.

---

# P11 — Interopérabilité externe

Après stabilisation du noyau :

- WMTS
- OGC API Tiles
- OGC API Features
- GPX
- KML
- TopoJSON
- autres sources selon besoin

---

# P12 — Édition géométrique

Phase séparée, avec ADR dédié.

- nœuds
- ajout/suppression
- snapping
- undo/redo
- transactions
- validation topologique

Ne pas anticiper cette phase pendant la construction du moteur de lecture/streaming.

---

# P13 — Optimisation avancée / analytics

Seulement après disponibilité des données et mesures :

- H3/S2 pour agrégation si besoin réel
- analytics spatiale
- densité
- choroplèthes
- agrégation multi-échelle

H3/S2 ne remplacent pas le R-tree géométrique.

---

## 5. Règles absolues pour les agents IA

### R1 — Un ticket = un objectif architectural
Pas de refactor global opportuniste.

### R2 — Aucun changement majeur sans benchmark
Respect strict du principe ADR « mesurer avant de trancher ».

### R3 — Une seule phase active à la fois
Un agent peut préparer plusieurs tickets uniquement dans la même phase.

### R4 — PAUSE obligatoire après chaque Gate
Pas de passage automatique à la phase suivante.

### R5 — Compatibilité avant optimisation
Le comportement existant doit rester disponible jusqu'à validation du remplacement.

### R6 — Pas de format propriétaire prématuré
Les standards existants doivent être benchmarkés avant d'inventer ATLAS.

### R7 — Pas d'extension 3D prématurée
Le pipeline 2D, tuilé et distribué est prioritaire.

### R8 — Tests hors runtime
Le dossier `tests/` ne doit jamais devenir une dépendance de production.

### R9 — Les décisions ADR sont permanentes
Toute modification d'architecture significative doit être documentée dans un nouvel ADR à partir de **ADR-011**.

### R10 — Aucun numéro ADR déjà utilisé ne doit être recyclé.

---

## 6. Gantt logique du moteur

```text
P0 Socle
  │
  ├── PAUSE
  ↓
P1 Certification 1541 communes
  │
  ├── PAUSE / décision bottleneck
  ↓
P2 Analyse géométrique
  │
  ├── PAUSE
  ↓
P3 R-tree ? ────── NO-GO → conserver Grid
  │
 GO
  ↓
P4 Tile Engine
  │
  ├── PAUSE
  ↓
P5 PMTiles + MVT
  │
  ├── PAUSE distribution
  ↓
P6 Style
  │
  ├── PAUSE
  ↓
P7 Labels / recherche
  │
  ├── PAUSE
  ↓
P8 Data / provenance / sécurité
  │
  ├── PAUSE
  ↓
P9 3D terrain / LOD / picking
  │
  ├── PAUSE
  ↓
P10 ATLAS propriétaire ?
  │
  ├── NO-GO → standards
  └── GO → ATLAS
  ↓
P11 Interop OGC
  ↓
P12 Édition
  ↓
P13 Analytics
```

---

## 7. Priorité officielle actuelle

L'ordre de travail de référence devient :

1. **P0 — tests, CI, correctifs ciblés et baseline**
2. **P1 — certification sur les 1541 communes**
3. **P2 — analyse géométrique minimale**
4. **P3 — R-tree uniquement si P1 le justifie**
5. **P4 — TileManager + mode GeoJSON virtuel**
6. **P5 — PMTiles + MVT**
7. **P6 — style déclaratif**
8. **P7 — labels / recherche**
9. **P8 — provenance / versionnement / sécurité**
10. **P9 — 3D terrain + LOD + picking GPU**
11. **P10 — format ATLAS seulement si démontré nécessaire**
12. **P11 — interopérabilité OGC**
13. **P12 — édition**
14. **P13 — analytics spatiale**

### Chemin critique

```text
P0 → P1 → P4 → P5
        └→ P3 (conditionnel)
```

Le reste dépend de la stabilisation de ce noyau.

---

## 8. Première mission de l'agent

### P0-1

Commencer uniquement par :

1. examiner le problème de re-typage signalé dans `geojson-source.js:150` ;
2. corriger sans refactor global ;
3. ajouter le test de non-régression ;
4. exécuter la suite `node --test` ;
5. rapporter précisément :
   - fichiers modifiés ;
   - tests ajoutés ;
   - résultats ;
   - éventuelles régressions.

**NE PAS passer à P0-2/P1 dans la même mission sans validation du Gate P0-1.**

---

## 9. Documents de référence

| Document | Rôle |
|---|---|
| `docs/ADR-001-geospatial-architecture-v3.md` | architecture et décisions historiques |
| `ATLAS-DZ-MOTEUR-ROADMAP-v3.md` | **moteur opérationnel et feuille de route** |
| `docs/BENCHMARK-000-BASELINE.md` | baseline |
| `docs/BENCHMARK-001.md` | certification dataset national |
| ADR-011+ | nouvelles décisions architecturales issues de cette roadmap |

Ce document reste le **moteur de pilotage**.  
L'ADR reste la source des décisions architecturales formelles.  
Les benchmarks constituent la preuve expérimentale.  
Les agents exécutent les tickets, puis s'arrêtent aux Gates.
