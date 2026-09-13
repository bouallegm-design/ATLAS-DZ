# ROADMAP-001 (v2 fusion) — Moteur géospatial 2D/3D industriel

> **Date** : 2026-09-13 · **Base** : `3c6eead` · **Complément de** : `TECH-REPORT-001-plan-ameliorations-2d-3d.md`
>
> **v2 = fusion arbitrée** de deux analyses : la ROADMAP-001 v1 (état de l'art 2025-2026, gap complet, phases) et l'analyse comparative « Compagnon d'exécution de l'ADR-001 » (tickets alignés sur les Étapes 0-10 de l'ADR, 1541 communes, R-tree, analyse géométrique, attribution). Toutes les affirmations factuelles ont été **vérifiées contre le code et l'ADR-001** (§0). Chaque tâche = 1 commit atomique codable par un agent IA, avec critères d'acceptation.

---

## 0. Cross-check — vérifications et arbitrages

### 0.1 Vérification des affirmations de l'analyse comparée (contre le code réel)

| Affirmation | Verdict | Preuve |
|---|---|---|
| `styleKey` présent dans `tessellate.js` (regroupement par style) | ✅ Vrai | `tessellate.js:53` — `styleKey(type, style)`, utilisé lignes 119/136 : les primitives sont déjà groupées par style avant quantification |
| Trous **non** tessellés en GPU, documenté honnêtement | ✅ Vrai | Commentaire `tessellate.js` : « Le premier anneau est tesselle ; les trous restent au backend Canvas jusqu'au bridge d'anneaux » ; confirmé aussi dans `buildMesh` (WebGL3D : `face[0]` seul) |
| `FpsMonitor` à hystérésis | ✅ Vrai | `fps-monitor.js` : fenêtre 30 frames, dégradation après 2 s < 24 fps, amélioration après 5 s > 55 fps |
| Clipping Sutherland-Hodgman (polygones) + Cohen-Sutherland (lignes) | ✅ Vrai | `clip.js` : `clipPolygon` = S-H sur les 4 arêtes ; `clipLine` via `code(point, bounds)` = outcodes C-S |
| ADR §13 = TileManager posé en théorie | ✅ Vrai | `# 13. Architecture cible des tuiles` |
| ADR §29 = « mesurer avant de trancher » + RBush/earcut comme références | ✅ Vrai | §29 : « Le critère reste : **mesurer avant de remplacer ou d'ajouter** » ; références RBush, earcut, Turf listées |
| ADR §35 attribution, §36 versionnement, §39 DoD format propriétaire | ✅ Vrais | sections existantes |
| Étapes 0-10 déjà définies dans l'ADR | ✅ Vrai | `# 32. Ordre de développement corrigé` — Étape 0 Socle → Étape 10 Optimisation finale |
| Étape 5 = GPX/KML/TopoJSON | ✅ Vrai | « GPX/KML/TopoJSON peuvent être ajoutés ici » |
| ADR-008 (édition) déjà nommé | ✅ Vrai | §41 — **mais l'ADR utilise deux fois le numéro ADR-008** (Topologie partagée **et** Édition géométrique) : coquille ADR à corriger |
| **1541 communes** = banc d'essai principal | ✅ Vrai, et sous-pondéré dans la v1 | ADR §2, §31 bis, §38 : « Les 1541 communes algériennes deviennent le benchmark fonctionnel principal » |
| ADR §14 = deux modes de consommation (A monolithique / B tuilage) | ✅ Vrai | La démarche « tuile virtuelle depuis GeoJSON » de l'analyse comparée est alignée sur l'ADR — intégrée (P4) |
| ADR §31 = GeoJSON/MVT/PMTiles → Interop Layer → Engine → Native | ✅ Vrai | Justifie : lecteurs de standards **d'abord**, format natif **après** certification |
| UTM 29N/30N/31N pertinentes pour l'Algérie | ✅ Vrai | GRG (grille nationale DGSN) = zones 29/30/31. Constantine (3,05°E) ≈ zone UTM standard 31N |
| WMTS peut véhiculer du MVT (OGC Testbed-13) | ✅ Vrai | rapport Testbed-13 |
| PMTiles v3 : ID Hilbert, répertoire compressé, lecture par range requests | ✅ Vrai (approximation correcte) | spec PMTiles v3 |
| I3S standard OGC depuis 2016 ; 3D Tiles OGC depuis 2018 (v1.1) | ✅ Vrais | — |
| WebGPU déjà écrit, en avance sur l'écosystème | ✅ Vrai | `geo-engine/render/webgpu/` (WGSL, depth24plus) ; MapLibre WebGPU encore expérimental |
| **« Pas de Content-Security-Policy visible dans index.php »** | ❌ **FAUX** | `index.php` envoie bien une CSP (`default-src 'self'; script-src 'self' 'unsafe-inline'; …`). La tâche correcte : **resserrer** (retirer `'unsafe-inline'`), pas créer |
| « L'ADR interdit les tests » | ⚠️ Nuance | C'est le **README** (Maintenance) qui l'écrit ; l'ADR §29 autorise les bibliothèques externes comme « référence de tests ». Ajout d'un `tests/` jamais chargé par le runtime est compatible — à acter par amendement README |

### 0.2 Corrections apportées à la ROADMAP v1 (mes erreurs, corrigées ici)

| Erreur v1 | Correction |
|---|---|
| T3-4 « coordonnées GRG (UTM 26N) » | **Faux** — 26N couvre 12°E-18°E (Libye). Correction : affichage **GRG zones 29/30/31 (DGSN)** ; Constantine ≈ UTM standard 31N |
| T6-5 « index H3 ou Hilbert » | L'ADR vise un **R-tree** (« R-tree si nécessaire », RBush en référence §29) ; H3/S2 n'y figurent pas. Correction : **R-tree STR** candidat primaire (benchmark vs grille) ; H3/S2 seulement si couche d'analyse/agrégation future |
| Numérotation ADR (v1 proposait « ADR-003 vendorisation », « ADR-004 PMTiles ») | **Conflit** : l'ADR-001 §41 réserve déjà ADR-002…010 (TileManager, pivot, cache, format, encodage, conteneur, topologie/édition, styles, labels). Correction : mes décisions politiques deviennent **ADR-011…015** (§7) |
| Saut direct vers MVT/PMTiles réels | L'ADR §14 (Mode A monolithique avant Mode B tuilage) justifie l'étape intermédiaire : **tuile virtuelle** depuis le GeoJSON existant pour valider l'API TileManager avant les vrais décodeurs (intégrée en P4) |
| Pas de phase « analyse géométrique » | L'ADR §20 la prévoit (Étape 2) — intégrée en P2 |
| Pas de phase « attribution/provenance » | ADR §35-36 — intégrée en P12 |
| 1541 communes sous-pondérées | C'est LE dataset de benchmark de l'ADR — mis en tête (P1) |

### 0.3 Arbitrages des désaccords restants

| Point | Analyse comparée | ROADMAP v1 | **Arbitrage** |
|---|---|---|---|
| Picking 3D | Ray-casting CPU sur triangles | GPU color picking | **Color picking** (standard deck.gl/webglfundamentals, O(1) en profondeur, tient 100 k objets) ; ray-casting CPU seulement comme fallback mesh faible (démo) |
| Terrain 3D | GeoTIFF simplifié / grille de points | quantized-mesh | **quantized-mesh comme cible** (interop Cesium/QGIS/ArcGIS — QGIS lit déjà le QM d'AGI) **+** lecteur GeoTIFF/grille de points comme **source** pour générer du QM local |
| Place du style | Phase 6 (après formats) | Phase 2 (avant UX) | **Après le moteur de tuiles, avant l'app 2D** : le gestionnaire de couches et la recherche ont besoin du modèle de couche (P6 fusion) |
| R-tree | Tôt (P3, après analyse) | Tard (P6) | **À l'issue des mesures P1** (ADR §29) : benchmark grille vs R-tree sur les 1541 communes, implémentation si goulot prouvé (P3 fusion) |
| IndexedDB (cache disque) | Présent (manquait en v1) | Absent | **Intégré** (ADR §25 « Cache », ADR-004 « Politique de cache mémoire/disque ») |
| Format propriétaire vs PMTiles | PMTiles = distribution production | PMTiles = lecteur + format local de référence | **Compatible** (ADR §31) : PMTiles = données internationales/production **lues** ; format ATLAS natif = chemin optimisé **écrit** après P13 (mesures) |
| Tests vs règle README « pas de tests » | P0.1 (ajouter les tests) | T0-5 (id.) | **Les deux accordés** : `tests/` ajouté, jamais chargé par `index.php` ; amendement README explicite (P0) |
| CSP | « absente » (faux, §0.1) | « resserer unsafe-inline » | **Resserrer** la CSP existante (P∥) |

---

## 1. Ce qui existe déjà (synthèse vérifiée)

| Domaine | État réel (vérifié dans le code) |
|---|---|
| Projection | Web Mercator maison, clamp ±85,05°, roundtrip exact (testé) — conforme MapLibre/Mapbox |
| Caméra 2D | `Camera` ≈ conceptuel du `Transform` MapLibre ; pan, zoom ancre, pinch, double-clic, `fitBounds` |
| Index spatial | Grille uniforme + overflow + sérialisation/hydratation (transferable Worker) — **pas encore R-tree** (P3, conditionnel) |
| Validation GeoJSON | `GeoJSONSource` strict/repair, réparation d'anneaux, promotion MultiPolygon, déduplication, limites, warnings agrégés — rigueur comparable à `geojson-rewind` + `geojson-validation` |
| Topologie | `classifyPolygonRings` (confinement bbox + point-in-ring, type « polygonizer GEOS simplifié ») ; pas de topologie partagée TopoJSON (ADR §16, différé) |
| Simplification | Douglas-Peucker itératif (`simplify.js`) — standard ; VW à ajouter (P11) |
| Clipping | Sutherland-Hodgman + Cohen-Sutherland — standard |
| Triangulation | Ear-clipping + détection d'axe dominant (faces 3D non planes) ; **trous non gérés côté GPU** (documenté) ; earcut à évaluer (P11, ADR-011) |
| Rendu | Canvas2D (cache buffer décalé au pan), WebGL1, WebGL2 (**sommets quantisés Int16, indices Uint16/32**), WebGL2-3D, **WebGPU** — 5 backends interchangeables |
| Qualité adaptative | Probes GPU réelles (pixel de sortie), profils low/med/high, `FpsMonitor` à hystérésis — rare dans un moteur cartographique custom |
| Import | Worker + transfert ArrayBuffer, progression, annulation, fallback synchrone — proche de `WorkerTile` MapLibre |
| Télémétrie | Journal v2 structuré BOOT→READ→DECODE→PARSE→PROJECT/INDEX→RENDER→FPS→HEAP, distributions p95/p99, export JSON pour agent IA |
| Réseau | Aucun (contrainte assumée) ; CSP présente dans `index.php` (à resserer) |

**Verdict commun aux deux analyses** : ce n'est pas « un lecteur GeoJSON de plus ». C'est un moteur vectoriel avec pipeline complet (parse → valider → réparer → projeter → indexer → simplifier → clipper → tesséliser → rendre), 5 backends, et une discipline d'architecture rare. La faiblesse est la **surface fonctionnelle** — cartographiée ci-dessous et dans l'ADR.

---

## 2. Comment fonctionnent les grands moteurs (synthèse comparative)

### 2.1 MapLibre GL JS / Mapbox GL JS — la référence 2D/3D WebGL
Pipeline : fetch MVT (z/x/y) → **parse + layout dans les WebWorkers** (désérialisation PBF, création de **Buckets** par famille de couches avec vertex/index buffers prêts GPU) → upload une fois par tuile → par frame le **Painter** itère les couches du **style JSON** (Mapbox Style Spec v8 : `paint`/`layout` data-driven via expressions) en `gl.drawElements` [1][3][5]. Le 3D = même canvas : `pitch`/`bearing`, terrain quantized-mesh, `fill-extrusion`, sky. **PMTiles** = source locale de fait [6][7]. Labels : atlas glyphes SDF + collision temps réel.
*Transposable* : tuile + style JSON = les deux abstractions qui déverrouillent tout ; le Bucket = ce que fait déjà `tessellate.js` via `styleKey` (à généraliser).

### 2.2 MVT (Mapbox Vector Tile)
Protobuf, tuile = layers, features = commandes MoveTo/LineTo/ClosePath en coordonnées **locales quantifiées 0-4096**. C'est exactement la logique de quantification déjà présente dans les shaders 2D (`u_quantization`) et envisagée par l'ADR §10 ter. Alignement fort.

### 2.3 Leaflet — la légèreté
~42 Ko, DOM/SVG/Canvas2D, pas de WebGL, plugins. À 10 k features Canvas : **~15-20 FPS** ; zéro 3D [2][4]. *Leçons* : simplicité d'API publique ; le plafond DOM = ce que notre architecture GPU évite.

### 2.4 QGIS + GDAL/OGR/GEOS + PostGIS
Pile de référence : GDAL/OGR (~200 formats), GEOS (OGC Simple Features), index **R-tree STR-packed**, PostGIS/GiST. Vue 3D par **chunked entities** (LOD paginé), terrain DEM, lecture **quantized-mesh** AGI, extractum par attributs [8]. Couche MVT qui **lit le style Mapbox GL converti en QML** [9] — le Style Spec est devenu un format d'échange inter-applications. *Leçons* : modèle Renderer/Symbol ; quantized-mesh = terrain interopérable de facto ; LOD par chunks.

### 2.5 OpenStreetMap (modèle de données, pas moteur)
nodes/ways/relations + tags, `.osm.pbf`, API Overpass. Pertinent comme **source d'import** (Étape 5 ADR : GPX/KML/TopoJSON — PBF en option lointaine) et comme référence de la chaîne de production : `osm2pgsql/imposm → tippecanoe/Planetiler → MVT/MBTiles/PMTiles → tileserver-gl/martin` ; Protomaps publie le planétaire en PMTiles (~120 Go, z0-15) [16][17][18].

### 2.6 ArcGIS / Esri
**I3S** (Indexed 3D Scene, OGC 2016) et **3D Tiles** ; SDK JS : catalogue de **25+ types de couches** (IntegratedMesh3DTiles, Elevation, PointCloud, Voxel, GaussianSplat, WMTS, OGCFeature, KML, Parquet, GeoJSON…) ; **web scenes** = état de carte en JSON (basemap, couches, styles, popups) ; `hitTest()` unifié 2D/3D [15]. *Leçons* : chaque couche = classe (source, style, limites) ; formats 3D institutionnels = 3D Tiles + glTF + quantized-mesh ; état sérialisable = exigence « app d'État ».

### 2.7 Cesium / 3D Tiles — le standard 3D massif
Hiérarchie spatiale de tuiles glTF avec `geometricError` → **SSE en pixels** → raffinement au seuil (~16 px), `REPLACE`/`ADD` ; bounding volumes pour culling ; SSE fovéée, résolution progressive, **budget mémoire** avec déchargement hors vue [11][12][14]. Terrain quantized-mesh 16 bits [13]. *Leçon* : le SSE est l'unité de décision LOD (2D et 3D) — il devient notre métrique de certification.

### 2.8 deck.gl / Kepler.gl
Layers WebGL sur MapLibre, **picking GPU « color picking »** (ID 24 bits par pixel, hover pass) [19], instancing, 10 M+ points. *Leçon* : le picking couleur pour toute sélection en masse (P9).

### 2.9 Indexation à grande échelle : R-tree / H3 / S2
- **R-tree STR-packed** : référence pour géométries arbitraires (GEOS, PostGIS/GiST, **RBush** en JS) — remplaçant naturel de la grille quand la densité est inégale (Alger dense vs Sahara vide). **Priorité** (P3, conditionnelle aux mesures).
- **H3 (Uber)** : hexagones hiérarchiques — agrégation/analytics (choroplèthes par commune), pas le rendu précis.
- **S2 (Google)** : carrés sur cube — jointures à très grande échelle.
*Arbitrage* : R-tree pour le moteur ; H3/S2 seulement si couche d'analyse (P11+, hors périmètre actuel).

### 2.10 PMTiles — le format qui compte le plus pour ce cas d'usage
Archive mono-fichier (v3), tuiles en ordre **Hilbert**, répertoire compressé, lecture par **HTTP Range Requests** — zéro serveur, hébergeable sur stockage statique, GDAL ≥ 3.8 natif, extraction régionale par CLI [7][18]. **C'est déjà la moitié de l'ADR §10 quinquies** (conteneur + index + lecture partielle) sans coût de conception — d'où P4 (lecteur) avant le format propriétaire (P13).

---

## 3. Protocoles & formats — grille d'interopérabilité

| Famille | Format / protocole | Moteurs de référence | Phase |
|---|---|---|---|
| Vectoriel texte | **GeoJSON** (RFC 7946) — ✅ existant (meilleur validateur) | tous | — |
| Vectoriel binaire | **MVT** (Protobuf, sommets 14 bits) | MapLibre, QGIS, ArcGIS | **P4** |
| Tuiles | **PMTiles** (mono-fichier, range requests) | Protomaps, MapLibre, GDAL | **P4** — format de distribution local |
| Tuiles | MBTiles (SQLite) | tippecanoe | convertir → PMTiles (pas de SQLite navigateur sans dépendance) |
| Vectoriel | TopoJSON (topologie) / WKT / WKB / CSV-GeoCSV | mapshaper, SIG classiques | **P5** |
| Traces | GPX / KML | tous | **P5** (ADR Étape 5) |
| 3D maillages | **glTF 2.0 / .glb** | Cesium, ArcGIS, three.js | **P9** |
| 3D tuiles | **3D Tiles 1.1** (tileset.json + glTF + geometricError) / I3S | Cesium, ArcGIS | **P10** |
| Terrain | **quantized-mesh** (16 bits) / GeoTIFF / grille de points | Cesium, QGIS, ArcGIS | **P9** (QM cible, GeoTIFF source) |
| Raster | **XYZ/TMS** (PNG/JPEG) | tous | P10 |
| Raster OGC | **WMTS** (peut porter MVT, Testbed-13) / **WMS** (image à la demande) | OpenLayers, ArcGIS, QGIS | P10 |
| Raster avancé | WCS / COG | ArcGIS, deck.gl | hors périmètre (suivi) |
| API REST | **OGC API – Features** (GeoJSON+bbox+CQL2, successeur de WFS) / OGC API – Tiles | QGIS, pygeoapi, GeoServer | P10 |
| Découverte | GetCapabilities (XML) / landing page JSON | tous | P10 |
| Catalogue | STAC | satellite | hors périmètre |
| 3D volumétrique | point cloud LAS/LAZ, voxels, Gaussian splat | ArcGIS | hors périmètre |
| Style | **Mapbox Style Spec v8** (sous-ensemble contrôlé — ADR-013) | MapLibre, QGIS, ArcGIS | **P6** |
| Style legacy | SLD, CartoCSS | GeoServer, Mapnik | hors périmètre |

**Politique réseau (ADR-015)** : offline par conception (fichier local → `File` → `URL.createObjectURL` → range requests). Chaque service distant = Source optionnée (`allowNetwork: true`) avec retry/backoff. L'app d'État fonctionne sans réseau et consomme les OGC quand ils existent.

---

## 4. Gap fonctionnel complet (ce qu'il faut ajouter)

Légende : ✅ = existe · ⚠️ = partiel · ❌ = manquant. (Tableaux fusionnés des deux analyses.)

### 4.1 2D — données & rendu

| Fonctionnalité | MapLibre | QGIS | ArcGIS | ATLAS-DZ | Phase |
|---|---|---|---|---|---|
| `TileManager`/`TileSource`/`TileCache`/`Scheduler` (théorisés ADR §13) | ✅ | ✅ | ✅ | ❌ | **P4** |
| Tuile **virtuelle** depuis GeoJSON monolithique (Mode A, ADR §14) | n/a (toujours tuilé) | ✅ | ✅ | ❌ | **P4** |
| Décodage MVT | ✅ | ✅ | ✅ | ❌ | **P4** |
| Lecture PMTiles | ✅ | ⚠️ | ⚠️ | ❌ | **P4** |
| Cache tuiles LRU mémoire **+ disque (IndexedDB)** (ADR §25) | ✅ | ✅ | ✅ | ⚠️ (cache 2D partiel) | **P4** |
| Annulation de tuiles hors viewport, priorité distance centre | ✅ | ✅ | ✅ | ❌ (annulation import seulement) | **P4** |
| Style JSON déclaratif (layers, paint, layout, filter, min/maxzoom) | ✅ | ⚠️ (converti) | ✅ (web map) | ⚠️ (`styleFor` codé dans `scene.js`) | **P6** |
| Expressions data-driven (`get`, `match`, `step`, `interpolate` zoom) | ✅ | ✅ | ✅ | ❌ | **P6** |
| Calques : fill, line, circle, symbol, raster, (heatmap, hillshade) | ✅ | ✅ | ✅ | ⚠️ (fill/line/circle manuels) | **P6** |
| Labels : centroïdes polygones, le long des lignes, anti-collision, glyphes SDF | ✅ | ✅ | ✅ | ⚠️ (texte Canvas points seul, espacement vertical simple) | **P7** |
| Tuiles raster XYZ/TMS | ✅ | ✅ | ✅ | ❌ | P10 |
| Rotation `bearing`, animation `flyTo` | ✅ | ❌ | ✅ | ❌ | P8 |
| Scale bar, nord, geolocation, coordonnées **GRG 29/30/31 (DGSN)** + WGS84 | ✅ | ✅ | ✅ | ❌ (recentrage seul) | P8 |
| Recherche / géocodage local (toponymes) | ✅ | ✅ | ✅ | ❌ | P8 |
| Export PNG / GeoJSON vue / **état de carte sérialisable** (partage de vue) | ⚠️ | ✅ | ✅ (web scene) | ❌ | P8 |
| i18n **FR / AR (RTL) / EN** + clavier/ARIA | exigence | ✅ | ✅ | ❌ (FR seul, ARIA partiel) | P8 |
| Feature state, clustering, heatmap | ✅ | ⚠️ | ✅ | ❌ | P11+ (si demandé) |
| Simplification Visvalingam–Whyatt (complément DP) | ✅ (MVT) | ✅ | ✅ | ⚠️ (DP seul) | P11 |
| Instancing points (1 draw call / N) | ✅ | ✅ | ✅ | ❌ | P11 |
| **Analyse géométrique** : Haversine, aire géodésique, longueur, centroïde, bearing, PIP public | ✅ (Turf) | ✅ (GEOS) | ✅ | ❌ (ADR §20, Étape 2) | **P2** |
| Index R-tree STR (vs grille) | n/a | ✅ (GEOS) | ✅ (GiST) | ⚠️ (grille seule) | **P3** |

### 4.2 3D — de l'orbiteur à la vraie carte 3D

| Fonctionnalité | MapLibre | Cesium | QGIS | ArcGIS | ATLAS-DZ | Phase |
|---|---|---|---|---|---|---|
| Pitch/bearing sur Mercator (2D↔3D continu) | ✅ | ✅ | ⚠️ | ✅ | ❌ (3D = orbiteur séparé) | **P9** |
| fill-extrusion (polygone + hauteur) | ✅ | ✅ | ✅ (extractum) | ✅ | ❌ | **P9** |
| Terrain 3D quantized-mesh (+ GeoTIFF/points en source) | ✅ | ✅ | ✅ | ✅ | ❌ (TIN import seul) | **P9** |
| **Trous dans les faces triangulées** (documenté `tessellate.js`) | ✅ | ✅ | ✅ | ✅ | ❌ | **P9** |
| Picking 3D (color picking GPU ; ray-cast CPU en fallback) | ✅ | ✅ | ✅ | ✅ (`hitTest`) | ❌ (3D non cliquable) | **P9** |
| Modèles glTF/.glb géoréférencés | ⚠️ (deck.gl) | ✅ | ✅ | ✅ | ❌ | **P9** |
| Ciel / soleil (heure/latitude) / brouillard | ✅ | ✅ | ✅ | ✅ | ❌ | P9 |
| LOD 3D par SSE / tuilage 3D (3D Tiles, I3S) | ⚠️ | ✅ (fovéée) | ✅ (chunks) | ✅ | ❌ | P10/P11 |
| Mesures 3D (distance surfacique, profil d'altitude) | ⚠️ | ✅ | ✅ | ✅ | ❌ | P11+ |
| Ombres / PBR | ⚠️ | ✅ | ✅ | ✅ | ❌ | P11+ (lux) |

### 4.3 Application, données, industrialisation

| Fonctionnalité | Réf. | ATLAS-DZ | Phase |
|---|---|---|---|
| Gestionnaire de couches (ajouter/reordonner/visionner, persisté) | tous | ⚠️ (7 toggles fixes) | **P8** |
| Presets de style officiels (admin : wilayas/routes/eau ; terrain) | ArcGIS web map | ❌ | P6 |
| **Attribution/provenance** par source (provider, license, checksum, version) (ADR §35) | ArcGIS, QGIS | ❌ | **P12** |
| **Versionnement de schéma** importé (rejet explicite) (ADR §36) | ArcGIS | ❌ | **P12** |
| Import multi-formats (GeoJSON ✅ + GPX, KML, TopoJSON, WKT/CSV) | ArcGIS (20+) | ⚠️ | P5 |
| Services OGC institutionnels (WMTS/WMS/OGC API — cadastre, ANRB, AND, portails wilayas) | QGIS/ArcGIS | ❌ | **P10** |
| Édition géométrie (nœuds, snapping, undo/redo) | QGIS, ArcGIS | ❌ | **P14** (ADR-008) |
| Temporel, clustering, rapport officiel, impression | Kepler/QGIS Print | ❌ | P11+ (à la demande) |
| **Tests automatisés** (aucun aujourd'hui ; README à amender) | tous | ❌ | **P0** |
| **CI/CD**, lint, docs API (JSDoc), matrice navigateur/backend | tous | ❌ | **P0/P∥** |
| Génération de tuiles locale (équivalent tippecanoe pour les 1541 communes) | OSM stack | ❌ | **hors runtime** (outillage de production, §8) |

---

## 5. Blueprint — la bonne façon de coder le moteur

### 5.1 Les 7 couches du moteur cible

```
┌─────────────────────────────────────────────────────────────┐
│  7. UI / App        (panneaux, style spec, i18n FR/AR/EN)   │
│  6. Interaction     (navigation, picking GPU, clavier)      │
│  5. Rendu           (Canvas2D / WebGL1 / WebGL2 / 3D / WebGPU)│
│  4. Layout          (Buckets : features → buffers GPU,      │
│                      simplif., clipping, quantification)    │
│  3. Modèles         (Camera, Tile, Bucket, Feature, Style,  │
│                      analysis)                               │
│  2. Sources         (GeoJSON, PMTiles, MVT, XYZ, WMTS,      │
│                      WMS, OGC API, glTF, quantized-mesh,    │
│                      GPX/KML/TopoJSON)                       │
│  1. Cœur            (projection, bbox, index, erreurs,      │
│                      workers, télémétrie)                    │
└─────────────────────────────────────────────────────────────┘
```

### 5.2 Contrats à figer d'abord

```js
// Source — « d'où viennent les données »
interface Source {
  id: string;
  type: 'geojson'|'pmtiles'|'mvt'|'xyz-raster'|'wmts'|'wms'|'ogc-features'|'gltf'|'terrain-qm'|'gpx'|'kml'|'topojson';
  capabilities: { offline: boolean, network: boolean, layers: string[] };
  fetchTile(z, x, y): Promise<Uint8Array | null>;
  fetchGeometry(bounds, opts): Promise<FeatureCollection>;
}
// Bucket — produit du layout (modèle MapLibre, déjà amorcé par styleKey/tessellate.js)
interface Bucket { kind, vertexArray /* quantisé */, indexArray, featureIds /* picking */, layerIds }
// Style — JSON déclaratif (sous-ensemble Style Spec v8 — ADR-013)
interface AtlasStyle { version: 1; sources: {...}; layers: [{ id, type, source, filter?, layout?, paint?, minzoom?, maxzoom? }] }
// Renderer — contrat existant (initialize/resize/render/destroy) + renderBuckets
// Picker — { pick(x,y): { layerId, featureId } } (GPU P9, CPU en attendant)
// Analysis — Haversine, aire, longueur, centroïde, bearing, PIP (P2)
// Telemetry — v2 + SSE + hit-rate cache + draw calls
```

### 5.3 Mapping sur le code existant (on ne recrée rien)

| Cible | Réutilisation |
|---|---|
| Cœur (L1) | `geo-engine/core/*`, `spatial/grid-index.js` (+ R-tree P3), `workers/*`, `telemetry.js` |
| Sources (L2) | `plugins/geojson/*` = **template** pour pmtiles/mvt/xyz/wmts/ogc/gltf/qm |
| Modèles (L3) | `ProjectedFeatureCache` → + `TileCache` (P4) ; `camera.js` → + pitch/bearing (P9) ; `analysis/` (P2) |
| Layout (L4) | `scene.js#buildScene` + `tessellate.js` (`styleKey` déjà là) → builders de buckets ; `simplify-vw.js` (P11) |
| Rendu (L5) | 5 backends existants → + pass buckets + picking couleur |
| Interaction (L6) | `plugins/interaction/*` (pinch OK) → + orbite tactile, clavier (P8) |
| UI (L7) | `app/views/map.php`, `app.js` → refonte par phase |

### 5.4 Zéro dépendance : politique des algorithmes (ADR-011)

| Algorithme | Taille | Décision recommandée |
|---|---|---|
| PBF/MVT | ~200-300 l. | porter natif (ou `pbf.js` BSD) |
| PMTiles | ~250 l. | porter natif (spec documentée, sans zstd) |
| R-tree STR | ~250-400 l. | porter natif, **RBush comme référence de tests** (ADR §29 l'autorise) |
| earcut | ~500 l. | vendoriser (ISC) — le ear-clipping actuel est O(n²) gardé par `guard` |
| VW pondéré (min-heap) | ~150 l. | porter natif |
| quantized-mesh decode | ~100 l. | porter natif |
| glTF 2.0 minimal (.glb) | ~300 l. | porter natif (buffers + accès + mat4) |
| Glyphes (mesure Canvas → atlas) | ~200 l. | porter natif |

---

## 6. Roadmap fusionnée — mode agent IA

**Règles du mode agent** : 1 tâche = 1 commit atomique (≤ ~400 lignes de diff, `P#-T# : description`) ; fichiers cibles + critères d'acceptation testables + dépendances ; aucune phase sans la précédente verte ; mise à jour README/docs à chaque flux modifié ; budget = 1 session d'agent par tâche.

### Phase 0 — Durcissement du socle (≈ 6 sessions) — *ADR Étape 0*

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **P0-1** Correctif re-typage Polygon→MultiPolygon (bug TECH-REPORT P0-1) + test | `plugins/geojson/geojson-source.js`, `tests/` | Feature profondeur 4 → `MultiPolygon` typé ; import OK |
| **P0-2** Jeu de données unique 2D/3D (bugs P0-2/P0-3) | `assets/js/app.js` | Import 3D en AUTO → données rendues (pas la pyramide) ; import en 3D → retour 2D conservé |
| **P0-3** WebGPU `device.lost` → repli WebGL2 3D → Canvas2D | `webgpu3d-renderer.js`, `app.js` | Perte simulée → repli visible, carte visible |
| **P0-4** Plafond buffer cache 2D (140 Mpx) | `canvas-renderer.js` | 4K+dpr2 : buffer plafonné (télémétrie) |
| **P0-5** Suite `node --test` (projection, validation, bbox, index, triangulation, winding, clip, simplification) + **amendement README** (`tests/` jamais chargé par le runtime — compatible « zéro dépendance runtime ») | `tests/*.test.js`, `README.md` | ≥ 40 assertions vertes |
| **P0-6** CI GitHub Actions (`node --check` + `node --test` + aperçu) + matrice navigateur/backend dans `docs/README.md` | `.github/workflows/ci.yml` | CI verte sur chaque push |
| **P0-7** Resserrer la CSP existante (retirer `'unsafe-inline'`, aucun script inline) | `index.php` | CSP stricte, app intacte (e2e) |

### Phase 1 — Certification sur données réelles (≈ 4 sessions) — *ADR Étape 1 + 7, §31 bis*

> **Le dataset de l'ADR : les 1541 communes algériennes.** Tout le reste en dépend.

| Tâche | Acceptation |
|---|---|
| **P1-1** Obtention + normalisation du GeoJSON 1541 communes (sous-ensemble 1 wilaya d'abord, ex. Constantine) | Fichier de référence versionné dans un dépôt de données (hors runtime si gros) |
| **P1-2** Script de benchmark reproductible exploitant la télémétrie existante (LOAD/PARSE/NORMALIZE/INDEX/FIRST PAINT/FPS/MEMORY) sur wilaya puis 1541 | Rapport JSON horodaté par run |
| **P1-3** `docs/BENCHMARK-001.md` daté : résultats + **premier goulot identifié** (attendu : parsing JSON + reconstruction d'objets, ADR §5.2 bis) | Document commité, conclusions chiffrées |
| **P1-4** Benchmark grille spatiale vs densité inégale (Alger/Sahara) → décision R-tree avec chiffres (ADR §29 : « mesurer avant de trancher ») | Tableau grille vs R-tree (estimation ou mesure) ; go/no-go P3 |

### Phase 2 — Analyse géométrique (≈ 4 sessions) — *ADR Étape 2, §19, §20*

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **P2-1** Haversine (distance) | `geo-engine/analysis/distance.js` | Golden contre Turf (référence autorisée ADR §29) |
| **P2-2** Aire géodésique + longueur (limite Web Mercator documentée — ADR §19 : mesure du moteur, pas certification cadastrale) | `geo-engine/analysis/area.js` | Aire Constantine (bbox connue) à ±2 % |
| **P2-3** Centroïde + bearing | `geo-engine/analysis/centroid.js` | Golden |
| **P2-4** Point-in-polygon **public** (réexposer `ring-topology.js`) | `geo-engine/analysis/point-in-polygon.js` | Identique au hit-test interne (tests croisés) |
| **P2-5** Branchement inspecteur : aire/périmètre/centroïde de la commune sélectionnée + affichage coordonnées **GRG 29/30/31 (DGSN)** + WGS84 | `app.js`, `map.php` | Clic sur une commune → valeurs affichées (test e2e) |

### Phase 3 — Index spatial avancé (≈ 3 sessions) — *conditionnelle P1-4*

| Tâche | Acceptation |
|---|---|
| **P3-1** R-tree STR-packed natif (même API `insert/search/remove/serialize`) — RBush comme référence de tests | Tests d'équivalence de résultats avec la grille sur le dataset |
| **P3-2** Benchmark grille vs R-tree sur 1541 communes (recherche viewport, insertion, mémoire) | Rapport ; le perdant devient option par config |
| **P3-3** Bascule par défaut sur le gagnant mesuré | Télémétrie INDEX < avant |

*(Si P1-4 ne prouve pas de goulot : phase réduite à P3-1 + tests, bascule reportée — conformité ADR §29.)*

### Phase 4 — Moteur de tuiles (≈ 10 sessions) — *ADR §11-14, Étape 4, ADR-002 + ADR-004 + ADR-012*

> Prérequis ADR : **ADR-002** (contrat TileManager), **ADR-004** (cache mémoire/disque), **ADR-011** (provenance algorithme), **ADR-012** (PMTiles = format de distribution local).

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **P4-1** Maths tuile : tile matrix quadtree Web Mercator z0-22, bornes ↔ z/x/y, super-tuiles | `geo-engine/core/tile.js` | Roundtrip exact (tests coins/équateur/dates) |
| **P4-2** `TileScheme` + interface `TileSource` (`load(z,x,y)`, `cancel(z,x,y)`) | `geo-engine/tiles/*` | Interface testée avec une source factice |
| **P4-3** `TileCache` mémoire LRU (taille par quality tier, hit-rate télémétrie) **+ IndexedDB** (persistance optionnée) | `geo-engine/spatial/tile-cache.js` | LRU testé ; réouverture : tuiles persistées servies sans re-décodage |
| **P4-4** `TileManager` (source + cache + scheduler + **annulation hors viewport** + priorité distance centre) | `geo-engine/tiles/tile-manager.js` | Pan stress : 0 tuile manquante visible, priorité centre mesurée |
| **P4-5** **Mode A** (ADR §14) : GeoJSON monolithique = « une seule tuile virtuelle » — validation de l'API sans découpage | adapter sur `ProjectedFeatureCache` | L'app fonctionne en Mode A sans régression (e2e) |
| **P4-6** Découpage **client** du GeoJSON en tuiles virtuelles (bbox-based, simplification par zoom) | `geo-engine/tiles/virtual-tiles.js` | Rendu par tuile correct (golden d'écran), simplif. par z testée |
| **P4-7** Décodeur **MVT natif** (PBF minimal + spec Mapbox : layers, tags, delta/14 bits) | `plugins/mvt/mvt-decoder.js` | 3 tuiles MVT de référence = golden décodeur de référence |
| **P4-8** Lecteur **PMTiles natif** (header, index Hilbert, range fetch sur Blob/local, zstd off) | `plugins/pmtiles/pmtiles-source.js` | PMTiles régional (extrait Algérie z0-14) lu 100 % local |
| **P4-9** Worker tuiles (parse MVT hors thread, transfert ArrayBuffer, annulation) | `plugins/pmtiles/pmtiles-worker.*` | 50 tuiles parallèles, frame p95 < 16 ms pendant zoom |
| **P4-10** Rendu 2D des tuiles (clip par tuile, quantification existante, fallback canvas) | `scene.js`, backends | Tuiles MVT z4 région : ciselé, **0 fissures inter-tuiles** (golden) |

**Sortie** : « Ouvre un PMTiles (ou un GeoJSON en Mode A) → carte interactive 60 fps ».

### Phase 5 — Formats supplémentaires (≈ 5 sessions) — *ADR Étape 5-6*

| Tâche | Acceptation |
|---|---|
| **P5-1** Import **GPX** (traces + waypoints) | Échantillon réel importé, rendu (tests) |
| **P5-2** Import **KML** (Placemark, style minimal) | Échantillon réel |
| **P5-3** Import **TopoJSON** (bénéfice : frontières communes partagées — lien ADR §16) | 2 communes adjacentes : 0 double-trait de bordure |
| **P5-4** WKT/WKB + CSV/GeoCSV | 3 échantillons institutionnels |
| **P5-5** **Certification multi-source** (ADR Étape 6) : 3 sources simultanées (GeoJSON + PMTiles + GPX), état de la carte | Scénario e2e vert |

### Phase 6 — Moteur de style déclaratif (≈ 7 sessions) — *ADR-009 + ADR-013*

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **P6-1** `AtlasStyle` v1 : sources + 6 couches (background, fill, line, circle, symbol, raster) ; validation JSON (rigueur `GeoJSONSource`) | `geo-engine/style/*.js` | Styles valides/rejetés avec messages par chemin |
| **P6-2** Expressions minimales : `get`, `literal`, `step`, `interpolate` (zoom/propriété), `match` | `style/expressions.js` | 20 expressions de référence → valeurs exactes |
| **P6-3** Résolution style → Buckets (remplace `styleFor`/`lineStyleFor`) ; `styleKey` généralisé | `layout/` | Rendu démo identique (golden) mais piloté par JSON |
| **P6-4** Thèmes clair/sombre + **2 presets officiels** (admin FR : wilayas/routes/eau ; terrain) | `data/styles/*.json` | Bascule à chaud, 0 rechargement de données |
| **P6-5** Éditeur de style basique (textarea JSON + validation en direct) dans le panneau debug | `app/` | Erreur de style → message, pas de crash |

### Phase 7 — Labels sérieux (≈ 4 sessions) — *ADR-010*

| Tâche | Acceptation |
|---|---|
| **P7-1** Centroïdes des polygones (pas seulement points) | Communes étiquetées à z6 (golden) |
| **P7-2** Placement le long des lignes (routes) | Étiquettes routes lisibles (golden) |
| **P7-3** Anti-collision par grille d'occupation d'écran (remplace l'espacement vertical) | 500 labels : 0 superposition (test) |
| **P7-4** *(si nécessaire)* glyphes SDF pour le net en WebGL à tout zoom | Snapshot zoom in/out sans flou |

### Phase 8 — Application 2D de niveau service public (≈ 8 sessions)

| Tâche | Acceptation |
|---|---|
| **P8-1** Gestionnaire de couches (ajouter/reordonner/masquer, persisté) | 3 sources simultanées, ordre respecté, survie au rechargement |
| **P8-2** `flyTo` + transitions (easing, annulables) | Vol 2 000 km → ville < 2 s, 60 fps |
| **P8-3** **i18n FR / AR (RTL) / EN** (UI + labels, mirroring, polices) | Page AR : RTL complet (test e2e i18n) |
| **P8-4** Barre d'échelle, nord, geolocation, coordonnées **GRG 29/30/31** + WGS84 | Échelle correcte z4/z10 ; GRG exact (golden DGSN) |
| **P8-5** Recherche toponymes locale (features `kind=city` + bbox) | « Constantine » → vol + encadré < 100 ms |
| **P8-6** Export PNG / GeoJSON vue / **état de carte sérialisable** (JSON « web map » + URL) | Aller-retour vue identique (test) |
| **P8-7** Accessibilité clavier (pan flèches, zoom, focus couches, ARIA) + **orbite tactile pinch 3D** | Parcours clavier complet (e2e) |

### Phase 9 — Vrai 3D cartographique (≈ 10 sessions)

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **P9-1** Caméra 3D sur Mercator : pitch 0-85°, bearing, projection perspective, passage continu 2D↔3D | `core/camera.js` | pitch 45° : grille stable (golden), 0 pop |
| **P9-2** **fill-extrusion** (polygones + `height` ou expression) → murs + toits | `layout/extrusion.js` | 1 000 bâtiments : 60 fps, ombres simples |
| **P9-3** **Terrain quantized-mesh** : décodeur 16 bits + shading pente ; **lecteur GeoTIFF/grille de points → génération QM locale** | `plugins/terrain/*` | MNT d'une wilaya rendu en perspective (golden) |
| **P9-4** **Trous dans la triangulation** (bridge d'anneaux promis par le commentaire `tessellate.js`) + évaluation earcut (ADR-011) | `geometry/triangulate.js` | Face avec trou : triangulation correcte (tests) |
| **P9-5** **Picking GPU** (color picking 1 pixel, ID par feature, 2D+3D) ; ray-cast CPU en fallback | renderers | Clic bâtiment z15 → inspecteur exact < 8 ms (100 k objets) |
| **P9-6** Ciel, soleil (heure/latitude), brouillard | shaders | Snapshots jour/crépuscule (golden) |
| **P9-7** **glTF minimal** (.glb : buffers + mesh + mat4) → placement géoréférencé + LOD distance | `plugins/gltf/gltf-decoder.js` | 1 monument au bon GPS (tests) |

### Phase 10 — Interopérabilité OGC & 3D institutionnelle (≈ 8 sessions) — *ADR-015*

| Tâche | Acceptation |
|---|---|
| **P10-1** **OGC API – Features** (REST GeoJSON, bbox, limit, CQL2 basique) | 1 portail public réel ; hors-ligne = désactivé proprement |
| **P10-2** Tuiles raster **XYZ/TMS** (+ cache P4-3) | Basemap local ou réseau : tuiles correctes aux bords |
| **P10-3** **WMTS** (GetCapabilities XML → styles/tiling scheme → tuiles) | 1 service WMTS réel affiché |
| **P10-4** **WMS** (overlay à la demande, bbox à la vue, cache des dernières vues) | 1 service WMS réel affiché |
| **P10-5** **3D Tiles** (tileset.json + glTF + raffinement geometricError→SSE) | 1 tileset public (samples Cesium) rendu, LOD visible |
| **P10-6** Politique réseau : retry/backoff, limite de débit, attribution automatique par source (lien P12) | Service coupé mid-zoom : récupération propre (test) |

### Phase 11 — Performance de pointe (≈ 8 sessions) — *ADR Étape 10, §38*

| Tâche | Acceptation |
|---|---|
| **P11-1** **LOD/SSE unifié** : raffinement par erreur d'écran (tuiles + 3D), SSE fovéée, budget mémoire (télémétrie `sseMax` à la cesium-native) | Zoom monde→rue : SSE max < 16 px, RAM bornée |
| **P11-2** **Instancing** points/cercles (1 draw call / N) WebGL2 + WebGPU | 100 k points : ≤ 2 draw calls, p95 < 16 ms |
| **P11-3** **Simplification Visvalingam–Whyatt pondéré** (min-heap) + choix DP/VW par couche | Côtes 5 % : meilleur rendu que DP (golden), plus rapide sur 100 k pts |
| **P11-4** earcut (vendor ADR-011) pour grandes faces | 100 k-gon < 50 ms |
| **P11-5** H3/S2 **uniquement si** une couche d'analyse/agrégation est demandée (choroplèthes par commune) | go/no-go par ADR |
| **P11-6** **Suite de benchmarks CI** (1541 communes, 100 Mo, 1 M positions, 100 k points, pan stress, zoom monde→rue) calée sur ADR §31 bis/§38 | Seuils respectés ; régression détectée en CI |

### Phase 12 — Attribution, provenance, versionnement (≈ 3 sessions) — *ADR §35-36*

| Tâche | Acceptation |
|---|---|
| **P12-1** Modèle de métadonnées source (`sourceId, provider, license, attribution, version, date, checksum`) | Chaque source porte ses métadonnées (tests) |
| **P12-2** Attribution obligatoire en UI dès qu'une source externe est active | WMTS/OSM → bandeau attribution visible (e2e) |
| **P12-3** Détection de version de schéma incompatible → rejet explicite (pas de décodage incertain) | Fichier schéma inconnu → message clair |

### Phase 13 — Format propriétaire ATLAS (uniquement après mesures) — *ADR §8, §9, §10, §31, §39, Étapes 7-9*

| Tâche | Acceptation |
|---|---|
| **P13-1** Tableau de décisions « coût mesuré → technique → gain » alimenté par P1 + P3 + P11 | Document commité (base ADR-005/006/007) |
| **P13-2** Prototype quantification + delta encoding (ADR §10 ter) sur sous-ensemble de communes | Gain chiffré vs GeoJSON sur le même dataset |
| **P13-3** Comparaison **PMTiles / MVT / prototype** (critère de recette ADR §39) | Rapport ; go/no-go du conteneur |
| **P13-4** *Si et seulement si gain démontré* : conteneur tuilé mono-fichier (header/index/checksum, ADR §10 quinquies) | ADR-005/006/007 livrés ; lecteur + vérificateur |

### Phase 14 — Édition géométrique (à ne pas anticiper) — *ADR §34, ADR-008*

Reportée telle quelle (déplacement de nœuds, ajout/suppression, snapping, undo/redo, transactions, conflits) avec **son propre ADR-008** — après stabilisation des P1-P10.

### Phase ∥ — Industrialisation transverse (en parallèle, dès que possible)

- CI + lint (P0-6, puis continu) · docs API générées (JSDoc) · accessibilité clavier (P8-7) · CSP resserrée (P0-7) · politique réseau (P10-6) · matrice navigateur mise à jour à chaque backend touché.

---

## 7. ADR à rédiger (numérotation conforme à l'ADR-001 §41)

| ADR | Contenu | Avancer avant |
|---|---|---|
| **ADR-002** (réserve ADR) | Contrat définitif du TileManager | P4 |
| **ADR-004** (réserve ADR) | Politique de cache mémoire/disque (LRU + IndexedDB) | P4 |
| **ADR-009** (réserve ADR) | Système de styles (AtlasStyle) | P6 |
| **ADR-010** (réserve ADR) | Labels et anti-collision | P7 |
| **ADR-011** *(nouveau)* | Provenance des algorithmes : porter natif vs vendoriser (§5.4) | P4 |
| **ADR-012** *(nouveau)* | Format de distribution local : PMTiles ; MBTiles = convertir | P4 |
| **ADR-013** *(nouveau)* | Périmètre du Style Spec v1 (6 couches + fill-extrusion + hillshade ; expressions `get/match/step/interpolate`) | P6 |
| **ADR-014** *(nouveau)* | CRS : EPSG:4326/3857 client + affichage GRG 29/30/31 (DGSN) ; aucune reprojection native (pas de PROJ) ; mesures géodésiques indépendantes (ADR §19) | P2 |
| **ADR-015** *(nouveau)* | Réseau : offline par défaut, `allowNetwork` par source, retry/backoff, attribution auto | P10 |
| **ADR-008** (réserve ADR, **numéro dupliqué dans l'ADR** : topologie partagée vs édition) | Trancher le doublon : ADR-008 = édition (conforme §34), ADR-016 = topologie partagée | P14 |
| ADR-005/006/007 (réserve ADR) | Format/encodage/conteneur propriétaire — à l'issue de P13 | P13 |

---

## 8. Outillage de production de données (hors runtime, mais nécessaire)

Le moteur ne **produit** pas de tuiles (scope ADR : le moteur lit). Pour générer les 1541 communes en MVT/PMTiles :
- **Recommandé** : `tippecanoe` (GeoJSON → MBTiles/PMTiles, simplification par zoom) ou `Planetiler` (OSM PBF → PMTiles, profil Protomaps modifiable) — outils locaux, hors dépôt runtime ;
- **Alternative future** : script Node zéro-dépendance `tools/tilegen.mjs` (découpage bbox + MVT encodeur) **seulement si** la maintenance des outils externes devient un problème — à acter par ADR ;
- Les fichiers produits (PMTiles régionaux) sont distribués avec l'app comme données, pas comme code.

---

## 9. Priorisation — si un seul point de départ à la fois

1. **P0** (6 tâches) — sans les tests, chaque phase suivante est un pari ; les bugs P0 sont des lignes.
2. **P1** (certification 1541 communes) — l'ADR en fait la clé de voûte (Étape 1, §31 bis) ; le premier goulot mesuré oriente P3 et P13.
3. **P4** (moteur de tuiles, dont **PMTiles + MVT**) — gain massif, déverrouille le mode « production » sans serveur ; P4-5/P4-6 (Mode A, tuiles virtuelles) permettent de valider l'API **avant** les décodeurs binaires.
4. **P3** (R-tree) **seulement si** P1-4 le prouve — conformité ADR §29.
5. Ensuite dans l'ordre : P2 → P5 → P6 → P7 → P8 → P9 → P10 → P11 → P12 → P13 → P14.

---

## 10. Risques

| Risque | Mitigation |
|---|---|
| Dispersion (trop de formats à la fois) | Un seul format par phase ; P4 ne connaît que Mode A → MVT/PMTiles |
| Anticiper le format propriétaire sans mesure | P13 strictement après P1+P3+P11 (ADR §8/§39) |
| Anticiper le R-tree sans preuve | P1-4 go/no-go avant P3 (ADR §29) |
| Règle README « pas de tests » interprétée trop strictement | P0-5 : amendement explicite — `tests/` jamais chargé par le runtime, donc pas une dépendance du moteur |
| Règle « zéro dépendance » érodée par la tentation de vendoriser | ADR-011 avant P4 ; CI vérifie l'absence de `node_modules`/build |
| Régression des flux existants (import, 3D, cache) | Golden d'écran + e2e dès P0-5/P0-6 |
| WebGPU (Firefox Linux/macOS partiels) | Repli WebGL2 obligatoire (P0-3) |
| Données MNT/3D locales indisponibles | Générateur QM de démo en `data/` (P9-3) |
| ADR-008 dupliqué dans l'ADR-001 | Corriger la numérotation (§7) |

---

## 11. Sources

1. MapLibre GL JS — Architecture (workers, Buckets, ArrayGroup, Painter/drawElements) : <https://github.com/maplibre/maplibre-gl-js/blob/main/ARCHITECTURE.md>
2. Self-hosted web mapping — Leaflet vs OpenLayers vs MapLibre (10 k features, OGC, tailles) : <https://www.pistack.xyz/posts/2026-06-15-self-hosted-web-mapping-libraries-leaflet-openlayers-maplibre/>
3. MapLibre GL JS — pipeline & PMTiles : <https://www.infrynetechworks.com/blog/maplibre-gl-js-guide>
4. Map libraries 2026 : <https://www.pkgpulse.com/guides/mapbox-vs-leaflet-vs-maplibre-interactive-maps-2026> · <https://sumguy.com/leaflet-vs-maplibre-vs-openlayers/>
5. MapLibre vs Leaflet — MVT, style JSON data-driven, 3D : <https://www.bathyl.com/en/blog/when-to-use-maplibre-instead-of-leaflet>
6. Self-hosted OSM avec PMTiles (glyphes PBF, style) : <https://dunkelheit.medium.com/your-maps-your-server-self-hosting-openstreetmap-so-you-never-depend-on-google-again-9796b68c0c3c> · <https://www.hititmedya.com/blog/self-host-openstreetmap-tiles-pmtiles>
7. PMTiles — création (tippecanoe, GDAL 3.8+, builds Protomaps) : <https://docs.protomaps.com/pmtiles/create>
8. QGIS 3D — QEP (renderer/symbol, chunked LOD, quantized-mesh DEM) : <https://github.com/qgis/QGIS-Enhancement-Proposals/issues/105>
9. QGIS Vector Tiles — QEP (MVT, MBTiles, style Mapbox→QML) : <https://github.com/qgis/QGIS-Enhancement-Proposals/issues/162> · OGC API Tiles : <https://github.com/qgis/QGIS/issues/50296>
10. OGC Testbed-13 — Vector Tiles (pipeline DATA→TILING→…→RENDERING, MVT via WMTS) : <https://docs.ogc.org/per/17-041.html>
11. OGC — 3D Tiles hierarchy (geometricError → SSE, REPLACE/ADD) : <https://portal.ogc.org/files/92685>
12. Cesium — Cesium3DTileset (maxSSE, foveated, cacheBytes, progressive) : <https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html>
13. Cesium — QuantizedMeshTerrainData (16 bits, jupes) : <https://cesium.com/learn/ion-sdk/ref-doc/QuantizedMeshTerrainData.html>
14. cesium-native — `tileScreenSpaceErrorThisFrame` : <https://github.com/CesiumGS/cesium-native/blob/main/CHANGES.md>
15. ArcGIS Maps SDK — catalogue de couches & web scenes : <https://developers.arcgis.com/javascript/latest/api-reference/esri-layers-Layer.html> · <https://developers.arcgis.com/javascript/latest/scenes-3d/>
16. awesome-vector-tiles (tippecanoe, planetiler, PostGIS ST_AsMVT, martin) : <https://github.com/mapbox/awesome-vector-tiles>
17. OSM pipeline (osm2pgsql/imposm, update incrémental) : <https://gis.stackexchange.com/questions/414313>
18. Protomaps builds planetaires (~120 Go, z0-15) : <https://pmtiles.io/>
19. deck.gl — picking GPU (color picking 24 bits, hover) : <https://deck.gl/docs/developer-guide/custom-layers/picking>
20. OGC services (WMS/WMTS/WFS/WCS, GetCapabilities, OGC API Features) : <https://doc.esri.com/en/arcgis-pro/latest/help/data/services/ogc-services.html> · <https://atlas.co/courses/gis-basics/ogc-services-wms-wfs-wmts/>
21. WebGPU 2026 (Safari 26, Firefox 141, repli WebGL2) : <https://app.cinevva.com/guides/webgpu-vs-webgl-games>
22. Simplification (DP vs VW pondéré) : <https://mapshaper.org/docs/guides/simplification.html>
