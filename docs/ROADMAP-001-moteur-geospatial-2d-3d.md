# ROADMAP-001 — Moteur géospatial 2D/3D industriel

> **Date** : 2026-09-13 · **Base** : `3c6eead` · **Complément de** : `TECH-REPORT-001-plan-ameliorations-2d-3d.md`
>
> Objectif : construire, **sans dépendance externe**, un moteur cartographique 2D/3D de niveau « application d'État » (fonction publique algérienne : données locales, offline d'abord, multilingue FR/AR/EN), en phases petites et vérifiables — **chaque tâche = 1 commit atomique codable par un agent IA** avec ses critères d'acceptation.

---

## A. Analyse profonde de l'existant (ce que le moteur sait déjà faire)

Inventory complet — c'est déjà un vrai moteur, pas un prototype de démo :

| Domaine | Ce qui existe | État |
|---|---|---|
| Projection | Web Mercator EPSG:3857 sphérique, roundtrip exact, clamp ±85,05° | ✅ solide |
| Caméra 2D | pan, zoom ancre, pinch, double-clic, `fitBounds`, bornes 0–22 | ✅ solide |
| Données | GeoJSON **validé en mode safe** : réparation contrôlée (anneaux, winding, re-typage, nombres textuels, clamp), limites (depth, positions, dimensions), avertissements par chemin, statistiques complètes | ✅ au-dessus de la moyenne |
| Index | Grille spatiale + culling viewport + sérialisation/hydratation (transferable Worker) | ✅ bon |
| Rendu 2D | Canvas2D **avec cache incrémental** (buffer hors écran + marge, pan = `drawImage`), WebGL1/2 avec **sommets quantisés** (`u_quantization`, façon MVT), points antialiasés en shader | ✅ bon |
| Rendu 3D | WebGL2 + **WebGPU** (WGSL), orbite, éclairage par normales, triangulation ear-clipping, grille native, normalisation z | ✅ bon pour la taille |
| Capabilities | Probe GPU réel (pixel de sortie), sélection backend, repli WebGL→Canvas, **qualité dynamique** 3 paliers (FPS, DPR, simplification, labels) | ✅ excellent |
| Picking | Hit-test CPU (points, segments, polygones avec trous, collections) | ⚠️ OK petit dataset, plafonne sur le gros |
| Pipeline import | Worker + fallback synchrone, annulation par génération, progression, 512 Mo / 10 M positions | ✅ solide |
| Télémétrie | v2 : distributions par mode (p95/p99), export JSON IA, mémoire | ✅ bon |
| Squelette web | Front controller PHP, CSP, anti path-traversal, cache-busting | ✅ correct |
| UI | 7 couches, inspecteur technique, coordonnées curseur, panneau télémétrie live, import/export | ✅ fonctionnel |
| Réseau | **Aucun** (contrainte assumée : 100 % local) | ✅ par conception |

**Ce que l'analyse révèle comme ADN** : le moteur reproduit déjà, en miniature, le pipeline MapLibre (Worker de parse → layout → index → render GPU) et le modèle de quantification MVT. Ce qu'il manque n'est pas « la brique de base » mais **les 4 piliers des moteurs industriels** :

1. **La pyramide de tuiles** (z/x/y) → charger du volume sans tout charger ;
2. **Le style déclaratif** (Style Spec) → séparer les données de la cartographie ;
3. **Le monde 3D cartographique** (pitch/terrain/extrusion) plutôt qu'un orbiteur de modèles isolés ;
4. **L'interopérabilité OGC** (protocoles et formats du monde institutionnel).

La roadmap de la partie F est construite exactement sur ces 4 piliers.

---

## B. Comment fonctionnent les grands moteurs mondiaux

### B.1 MapLibre GL JS / Mapbox GL JS — la référence 2D/3D WebGL

Fork communautaire de Mapbox GL JS v1 (BSD), ~250 Ko gzip, **4 M de téléchargements npm/semaine** ; Mapbox GL est sa version gérée (licence propriétaire, tokens) [1][2]. C'est le standard 2026 des nouvelles cartes web [4].

**Pipeline** (c'est LE schéma à copier) [3] :

```
Fetch tuile (MVT .pbf)
  → WebWorker : parse PBF + « layout » (Buckets par famille de couches,
      vertex/index buffers prêts pour le GPU, FeatureIndex en grille)
  → Upload GPU (une fois par tuile)
  → Par frame : Painter itère les couches du style → bind programme + drawElements
```

- **Style JSON déclaratif** (Mapbox Style Spec v8) : `sources` + `layers` (background, fill, line, circle, symbol, raster, heatmap, **fill-extrusion**, hillshade…) avec propriétés `paint`/`layout` **data-driven** (expressions `get`, `match`, `interpolate`, `step`) — le client change le rendu sans re-encoder les tuiles [1][5].
- **MVT** : géométrie binaire Protobuf, **sommets quantisés 14 bits par tuile**, multi-couches, attributs par feature → on envoie la géométrie une fois, on la style à l'infini [1][5].
- **3D** : `pitch` + `bearing` (rotation/inclinaison), **terrain** via tuiles quantized-mesh, **fill-extrusion** (bâtiments), sky, nuages — le tout sur le même canvas WebGL que le 2D [2][5].
- **PMTiles** : source locale de fait (un fichier, range requests) [6][7].
- **Labels** : glyphes SDF dans des atlas PBF + collision temps réel [3].

**Leçon pour ATLAS-DZ** : la tuile + le style JSON sont les deux abstractions qui font tout le reste (LOD, offline, multi-styles, performance).

### B.2 Leaflet — la légèreté (et sa limite)

~42 Ko gzip, **pas de WebGL** : tuiles raster dans le DOM, vecteurs en **SVG/Canvas**, API impérative, 6,7 M téléchargements/semaine, 200+ plugins [1][4]. À 10 000 features en mode Canvas : **~15-20 FPS** et dégradation ; aucune 3D [2].

**Leçons** : (1) la simplicité de l'API publique est une valeur industrielle (Leaflet est partout parce qu'on le code en 10 lignes) ; (2) le plafond raster/DOM est exactement ce qu'ATLAS-DZ doit éviter — nos données 2D partent tout de suite vers le GPU ; (3) un bon moteur expose une API du niveau « `map.setView([30.05, 3.05], 10)` ».

### B.3 OpenLayers — le couteau suisse OGC

Canvas + WebGL vectoriel, **toute projection Proj4** (seul à faire du re-projetage natif client), **WMS/WFS/WMTS/WCS first-class**, peut lire les styles Mapbox (`ol-mapbox-style`), ~40-50 FPS à 10 k features [2][4].

**Leçons** : (1) pour une application d'État, le support OGC natif est ce que demande l'écosystème institutionnel ; (2) la reprojection client est lourde — mieux vaut la faire serveur (WMS/WMTS) et rester EPSG:4326/3857 côté client (décision §G).

### B.4 QGIS — la référence desktop (et son modèle 3D)

- **Modèle 2D** : `QgsMapLayer` → `Qgs{Abstract}Renderer` (quelles features) → `QgsSymbol` (comment elles se rendent) — le même schéma Renderer/Symbol s'applique en 3D [8]. C'est l'abstraction « couche → style → symbole » que reprendra notre Style Spec (§C).
- **Vecteur tuilé** : couche MVT (MVT d'un serveur XYZ, MBTiles local ou dossier), lecture du **style Mapbox GL converti en QML** — preuve que le Style Spec est devenu un format d'échange inter-applications [9].
- **Vue 3D** : rendu par **chunked entities** (LOD paginé), terrain DEM en tuiles, lecture de **quantized-mesh** (AGI/Cesium) comme source d'élévation, extractum piloté par les attributs [8].
- **OGC** : WMS/WFS/WMTS/WCS natifs, OGC API Tiles en cours d'adoption [10].

**Leçons** : (1) Renderer/Symbol = le bon découpage de notre système de style ; (2) quantized-mesh est **déjà le format terrain interopérable de facto** (QGIS, Cesium, ArcGIS) ; (3) le LOD paginé par chunks est la façon d'absorber le volume.

### B.5 Cesium — la référence 3D planétaire

- **3D Tiles** : glTF + `geometricError` par tuile → conversion en **SSE (pixels)** → raffinement récursif au-dessus d'un seuil (~16 px), stratégies `REPLACE`/`ADD` ; bounding volumes (sphère/BOB/région) pour le culling [11].
- **Optimisations production** : SSE dynamique (distance), **SSE fovéée** (centre d'abord), résolution progressive basse qualité d'abord, **budget mémoire** (`cacheBytes`) avec déchargement des tuiles hors vue [12].
- **Terrain** : quantized-mesh (16 bits par coordonnée) [13].
- Telemétrie interne : SSE mesurée **par tuile et par frame** (`tileScreenSpaceErrorThisFrame`) [14].

**Leçons** : le SSE en pixels est l'unité de décision LOD universelle (2D et 3D) — il devient notre métrique de certification (§F, P6).

### B.6 ArcGIS (Maps SDK / Enterprise) — le catalogue industriel

Le **catalogue de types de couches** d'ArcGIS SDK JavaScript est la liste de courses de l'« app d'État » [15] : `TileLayer`, `VectorTileLayer`, `FeatureLayer`, `GeoJSONLayer`, `CSVLayer`, `KMLLayer`, `ImageryLayer`, `OGCFeatureLayer`, `OpenStreetMapLayer`, **`WMTSLayer`**, `WebTileLayer`, **`IntegratedMesh3DTilesLayer`** (3D Tiles), **`IntegratedMeshLayer`**, `ElevationLayer`, `PointCloudLayer` (LiDAR), `VoxelLayer` (sous-sol), `GaussianSplatLayer` (photogrammétrie), `BuildingSceneLayer`, `MediaLayer` (image/vidéo géoréférencée)… Les **web scenes** = JSON d'état (basemap, couches, styles, popups) — l'ancêtre de nos presets de style. `hitTest()` = picking unifié 2D/3D.

**Leçons** : (1) chaque couche est une classe avec une source, un style et des limites documentées — c'est notre contrat `Source`/`Layer` ; (2) les formats 3D institutionnels = 3D Tiles + glTF + quantized-mesh (rien d'autre ne passe le cap) ; (3) l'état de la carte sérialisable en JSON (web map) est une exigence « application d'État » (partager une vue entre services).

### B.7 La chaîne de production OSM (le monde de la donnée)

```
OSM .osm.pbf (planète)
  → osm2pgsql / imposm          (charge PostGIS, update incrémental)
  → tippecanoe / Planetiler     (découpe en tuiles MVT/MBTiles/PMTiles, simplification par zoom)
  → tileserver-gl / martin      (service des tuiles)   — ou directement un fichier .pmtiles
  → MapLibre + style JSON + glyphes PBF (Noto…) + sprites PNG
```

Protomaps publie le **planétaire en PMTiles (~120 Go, z0–15) gratuitement**, avec extraction régionale par CLI ; GDAL ≥ 3.8 lit/écrit PMTiles nativement ; PostGIS génère du MVT à la volée (`ST_AsMVT`) [16][17][18].

**Leçons** : (1) le **PMTiles régional** (l'Algérie entière ≈ quelques Go) est la donnée de base de notre app : offline, versionnée, sans serveur ; (2) la simplification se fait **par zoom** à la production — notre simplification client (DP/VW) ne doit que peaufiner ; (3) les glyphes sont des atlas PBF — on pourra porter le format (ou le générer en interne).

### B.8 deck.gl / Kepler.gl — la visualisation massive

Layers WebGL sur MapLibre/Mapbox, **picking GPU « color picking »** (ID par pixel, 24 bits), instancing, 10 M+ points [19]. **Leçon** : le picking couleur est le standard pour toute sélection en masse (P4-4).

---

## C. Protocoles & formats — la grille d'interopérabilité

| Famille | Format / protocole | Rôle | Moteurs de référence | Priorité ATLAS-DZ |
|---|---|---|---|---|
| Vectoriel texte | **GeoJSON** (RFC 7946) | échange, import | tous | ✅ **existant** (meilleur validateur du projet) |
| Vectoriel binaire | **MVT** (Protobuf, sommets 14 bits) | tuiles vectorielles | MapLibre, QGIS, ArcGIS | ⭐ P1 (lecteur natif) |
| Tuiles | **PMTiles** (1 fichier, range requests) | archive de pyramide | Protomaps, MapLibre, GDAL | ⭐ P1 (lecteur natif) — format local de référence |
| Tuiles | MBTiles (SQLite) | archive legacy | tippecanoe | via conversion → PMTiles (pas de SQLite navigateur sans dépendance) |
| Vectoriel | TopoJSON (topologie) | fichiers compacts | mapshaper | P5 (optionnel) |
| Vectoriel | WKT / WKB | texte/binaire de géométrie | tous SIG | P5 (petit, utile aux tables d'État) |
| Vectoriel | GeoPackage (GPKG, SQLite) | base locale | QGIS, ArcGIS | P7 (exigera WASM/sqlite natif — décision §G) |
| 3D maillages | **glTF 2.0 / .glb** | modèles 3D | Cesium, ArcGIS, three.js | ⭐ P4 (decoder minimal) |
| 3D tuiles | **3D Tiles 1.1** (tileset.json + glTF + `geometricError`) | villes, scènes massives | Cesium, ArcGIS | ⭐ P5 (client) |
| Terrain | **quantized-mesh** (16 bits) | élévation tuilée | Cesium, QGIS, ArcGIS | ⭐ P4 (decoder natif, ~100 lignes) |
| Raster | **XYZ / TMS** (tuiles PNG/JPEG) | basemaps | tous | P5 (trivial : grille d'images) |
| Raster | **WMTS** (OGC, GetCapabilities) | tuiles institutionnelles | OpenLayers, ArcGIS, QGIS | P5 |
| Raster | **WMS** (OGC, image à la demande) | legacy institutionnel | tous | P5 (overlay image) |
| Raster | WCS / COG / GeoTIFF | couvertures, DEM | ArcGIS, deck.gl | P7 (optionnel) |
| API REST | **OGC API – Features** (GeoJSON + bbox + CQL) | le remplaçant moderne de WFS | QGIS, pygeoapi, GeoServer | P5 (client simple) |
| API REST | OGC API – Tiles | tuiles standards | QGIS (en cours) | P6 |
| Catalogue | STAC | imagerie spatio-temporelle | satellite.gov | hors périmètre (suivi) |
| 3D volumétrique | Point cloud (LAS/LAZ), voxels, Gaussian splat | LiDAR, sous-sol | ArcGIS | hors périmètre (suivi) |
| Style | **Mapbox Style Spec v8** (JSON) | déclaration du rendu | MapLibre, QGIS (converti), ArcGIS | ⭐ P2 (sous-ensemble contrôlé) |
| Style legacy | SLD, CartoCSS | WMS/Mapnik | GeoServer | P6 (lecture partielle, si besoin) |
| Découverte | GetCapabilities (XML) / OGC API landing page (JSON) | découverte de services | tous | P5 |

**Politique réseau** : le moteur reste **offline par conception** (fichier local ouvert, `File → URL.createObjectURL → range requests`). Chaque protocole distant est une **Source optionnée** activable (ex. `allowNetwork: true`) — l'« app d'État » fonctionne sans réseau et s'abonne aux services OGC quand il y en a.

---

## D. Gap fonctionnel complet (ce qu'il faut ajouter, comparé au marché)

Légende : ✅ = existe · ⚠️ = partiel · ❌ = manquant. Phases = roadmap §F.

### D.1 2D — données & rendu

| Fonctionnalité | MapLibre | QGIS | ArcGIS | ATLAS-DZ | Phase |
|---|---|---|---|---|---|
| Pyramide de tuiles z/x/y (chargement par viewport) | ✅ | ✅ | ✅ | ❌ | **P1** |
| Décodage MVT | ✅ | ✅ | ✅ | ❌ | **P1** |
| Lecture PMTiles (fichier local) | ✅ | ⚠️ | ⚠️ | ❌ | **P1** |
| Cache de tuiles LRU + priorité par zoom | ✅ | ✅ | ✅ | ❌ (cache 2D partiel) | **P1** |
| Style JSON déclaratif (sources/layers) | ✅ | ⚠️ (converti) | ✅ (web map) | ⚠️ (options JS impératives) | **P2** |
| Expressions data-driven (zoom, `get`, `match`) | ✅ | ✅ | ✅ | ❌ (styles codés `scene.js`) | **P2** |
| Calques : fill, line, circle, symbol, raster, heatmap, hillshade | ✅ | ✅ | ✅ | ⚠️ (fill/line/circle manuels) | **P2** |
| Labels : atlas glyphes, collision, halo | ✅ | ✅ | ✅ | ⚠️ (texte Canvas brut, densité) | **P2** |
| Tuiles raster XYZ/TMS | ✅ | ✅ | ✅ | ❌ | **P5** |
| Rotation `bearing` + interpolation de style au zoom | ✅ | ❌ | ✅ | ❌ | P3 |
| Animations `flyTo` / transitions fluides | ✅ | ❌ | ✅ | ❌ (saut direct) | P3 |
| Scale bar, nord, fond de carte commutable | ✅ | ✅ | ✅ | ❌ | P3 |
| Geolocation + bouton recentrer | ✅ | ✅ | ✅ | ❌ (recentrage seul) | P3 |
| Recherche / géocodage local | ✅ | ✅ | ✅ | ❌ | P3 |
| Export PNG / SVG / GeoJSON de la vue | ⚠️ | ✅ | ✅ | ❌ (export télémétrie seul) | P3 |
| État de la carte sérialisable (partage de vue) | ✅ | ✅ (web map) | ✅ (web scene) | ❌ | P3 |
| Feature state (surbrillance persistante) | ✅ | ✅ | ✅ | ❌ | P4 |
| Clustering / heatmap / density | ✅ | ⚠️ | ✅ | ❌ (hors périmètre assumé) | P7 (si demandé) |
| Simplification Visvalingam–Whyatt (complément DP) | ✅ (MVT) | ✅ | ✅ | ⚠️ (DP seul) | **P6** |
| Instancing points (1 draw call / N points) | ✅ | ✅ | ✅ | ❌ (N arcs canvas / quantifié GL) | **P6** |

### D.2 3D — du modèle orbital à la vraie carte 3D

| Fonctionnalité | MapLibre | Cesium | QGIS | ArcGIS | ATLAS-DZ | Phase |
|---|---|---|---|---|---|---|
| Pitch/bearing sur la carte Mercator (2D→3D continu) | ✅ | ✅ | ⚠️ | ✅ | ❌ (3D = orbiteur séparé) | **P4** |
| fill-extrusion (bâtiments : polygone + hauteur) | ✅ | ✅ | ✅ | ✅ | ❌ | **P4** |
| Terrain 3D quantized-mesh (shading, ombrage) | ✅ | ✅ | ✅ | ✅ | ❌ (TIN import seulement) | **P4** |
| Picking 3D GPU (color picking 1 pixel) | ✅ | ✅ | ✅ | ✅ (`hitTest`) | ❌ (3D non cliquable) | **P4** |
| Ciel / soleil / brouillard / ambiance | ✅ | ✅ | ✅ | ✅ | ❌ | P4 |
| Modèles glTF/.glb (monuments, équipements) | ⚠️ (deck.gl) | ✅ | ✅ | ✅ | ❌ (PolyhedralSurface seul) | **P4** |
| 3D Tiles (tileset.json, LOD SSE, culling) | ⚠️ | ✅ | ⚠️ | ✅ | ❌ | **P5** |
| LOD par screen-space error (raffinement) | ⚠️ | ✅ (fovéé, progressive) | ✅ (chunks) | ✅ | ❌ | **P6** |
| Mesures 3D (distance surfacique, profil d'altitude) | ⚠️ | ✅ | ✅ | ✅ | ❌ | P7 |
| Ombres / PBR | ⚠️ | ✅ | ✅ | ✅ | ❌ | P7 (lux) |

### D.3 Application (ce qui fait « app d'État »)

| Fonctionnalité | Réf. | ATLAS-DZ | Phase |
|---|---|---|---|
| Gestionnaire de couches (ajouter/reordonner/visionner) | tous | ⚠️ (7 toggles fixes) | **P3** |
| Presets de style officiels (thème « administration » : Wilayas, routes, points d'eau) | ArcGIS web map | ❌ | P2/P3 |
| Multilingue FR / **AR (RTL)** / EN | exigence locale | ❌ (FR seul) | **P3** |
| Accessibilité clavier + ARIA complet | exigence publique | ⚠️ (ARIA partiel) | P3 |
| Services OGC institutionnels (ANRB, AND, portails wilayas) | QGIS/ArcGIS OGC | ❌ | **P5** |
| Import multi-formats (GeoJSON ✅, + MVT/PMTiles/WKT/CSV/GeoCSV) | ArcGIS (20+ couches) | ⚠️ (GeoJSON seul) | P1/P5 |
| Édition de géométrie (déplacer un sommet, dessiner) | QGIS, ArcGIS Edit | ❌ | P7 |
| Dimension temporelle (dates dans les features, timeline) | Kepler.gl, Cesium | ❌ | P7 |
| Impression / rapport officiel (plan A4, légende, échelle, attribution) | QGIS Print, ArcGIS | ❌ | P7 |
| Packaging distribution (1 dossier, zéro build) | contrainte projet | ✅ (déjà) | maintenu |

---

## E. Blueprint — la bonne façon de coder le moteur (et comment l'appliquer ici)

### E.1 Les 7 couches du moteur cible

```
┌─────────────────────────────────────────────────────────────┐
│  7. UI / App        (panneaux, style spec, i18n, a11y)      │
│  6. Interaction     (navigation, picking GPU, zoom)         │
│  5. Rendu           (Canvas2D / WebGL2 / WebGPU + scheduler)│
│  4. Layout          (Buckets : features → buffers GPU,      │
│                      simplif., clipping, quantification)    │
│  3. Modèles         (Camera, Tile, Bucket, Feature, Style)  │
│  2. Sources         (GeoJSON, PMTiles, MVT, XYZ, WMTS,      │
│                      OGC API, glTF, quantized-mesh)         │
│  1. Cœur            (projection, bbox, index, erreurs,      │
│                      workers, télémétrie)                    │
└─────────────────────────────────────────────────────────────┘
```

### E.2 Les contrats (interfaces) à fixer d'abord — ils figent l'architecture

```js
// 1. Source : « d'où viennent les données »
interface Source {
  id: string;
  type: 'geojson' | 'pmtiles' | 'mvt' | 'xyz-raster' | 'wmts' | 'ogc-features' | 'gltf' | 'terrain-qm';
  capabilities: { offline: boolean, network: boolean, layers: string[] };
  fetchTile(z, x, y): Promise<Uint8Array | null>;      // tuiles
  fetchGeometry(bounds, opts): Promise<FeatureCollection>; // plein
}

// 2. Bucket : le produit du layout (le modèle MapLibre)
interface Bucket {
  kind: 'fill' | 'line' | 'circle' | 'symbol' | 'extrusion' | 'terrain';
  vertexArray: Float32Array;      // déjà quantisé
  indexArray: Uint32Array;
  featureIds: Uint32Array;        // pour le picking couleur
  layerIds: string[];
}

// 3. Style : le JSON déclaratif (sous-ensemble Style Spec v8, §G-ADR-005)
interface AtlasStyle { version: 1; sources: {...}; layers: [
  { id, type, source, 'source-layer'?, filter?, layout?, paint? } ] }

// 4. Renderer : le contrat déjà existant (initialize/resize/render/destroy)
//    + extension : renderBuckets(buckets, styleRes) — un draw call par bucket
// 5. Picker : { pick(x, y): { layerId, featureId, depth } }  (GPU en P4, CPU en attendant)
// 6. Telemetry : v2 existant + SSE + hit-rate cache + draw calls
```

### E.3 Mapping sur le code existant (on ne recrée rien)

| Cible | Ce qui existe déjà à réutiliser |
|---|---|
| Cœur (L1) | `geo-engine/core/*` (projection, bbox, camera, errors), `spatial/grid-index.js`, `workers/*`, `telemetry.js` |
| Sources (L2) | `plugins/geojson/*` (déjà un Source complet avec Worker) → servir de **template** pour `pmtiles-source.js`, `mvt-decoder.js`, `xyz-raster-source.js` |
| Modèles (L3) | `ProjectedFeatureCache` → évoluer vers `TileCache` ; `camera.js` → ajouter `pitch`/`bearing` en P4 |
| Layout (L4) | `scene.js#buildScene` (simplification, clipping, culling) + `tessellate.js` + `projected-cache.js` → se spécialiser en « builders de buckets » par couche ; `simplify.js` (DP) → + `simplify-vw.js` en P6 |
| Rendu (L5) | `plugins/canvas/*`, `render/webgl1|webgl2|webgpu/*` → ajouter le pass buckets + picking couleur |
| Interaction (L6) | `plugins/interaction/*` (pinch déjà fait en 2D) → + orbite tactile, clavier |
| UI (L7) | `app/views/map.php`, `app.js` → refonte panneaux selon les phases |

### E.4 Règle « zéro dépendance » appliquée aux algorithmes (à décider en ADR-003)

| Algorithme | Taille estimée | Option A : porter natif | Option B : vendoriser (fichier permissif) |
|---|---|---|---|
| Décodage PBF (MVT) | ~200-300 l. | ✅ faisable (protocole binaire simple) | `pbf.js` (BSD) |
| Lecteur PMTiles (header + index + range) | ~250 l. | ✅ faisable (format documenté, pas de compression requise si `zstd off`) | `pmtiles.js` (MIT) |
| earcut (triangulation polygonale, O(n log n)) | ~500 l. | ⚠️ possible mais long | `earcut` (ISC) — recommandé |
| Visvalingam–Whyatt pondéré (min-heap) | ~150 l. | ✅ | — |
| geojson-vt (découpage GeoJSON → tuiles) | ~500 l. | ⚠️ | ISC — recommandé si on veut du GeoJSON tuilé sans MVT |
| GL decoders (glTF 2.0) | ~300 l. (buffers + accès + mat4) | ✅ possible pour .glb binaire | — |
| quantized-mesh decode | ~100 l. | ✅ | — |
| Glyphes (mesure texte → atlas) | ~200 l. | ✅ (Canvas `measureText` + texture) | — |

---

## F. Roadmap en phases — « codable mode agent IA »

### Règles du mode agent (à afficher dans chaque session de travail)

1. **1 tâche = 1 commit atomique** (1 objectif, ≤ ~400 lignes de diff, nommage `P#-T# : description`).
2. Chaque tâche a : **fichiers cibles**, **critères d'acceptation vérifiables** (test `node --test` ou scénario e2e écrit avant le code), **dépendances** explicites.
3. **Aucune phase ne démarre tant que la précédente n'est pas verte** (tous les tests passent, CI OK).
4. Toute tâche qui touche un flux existant met à jour `README.md` / `docs/README.md` (règle de maintenance du projet).
5. Les algorithmes de §E.4 suivent la décision ADR-003 (porter vs vendoriser) — fixer AVANT la P1.
6. Budget cible par tâche : **une session d'agent** ; au-delà, la tâche est découpée.

### Phase 0 — Socle & stabilité (≈ 6 sessions) — *prérequis de tout*

> But : le moteur passe ses propres tests et les P0 du TECH-REPORT-001 sont corrigés.

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T0-1** Correctif re-typage Polygon→MultiPolygon (bug P0-1) + test de régression | `plugins/geojson/geojson-source.js`, `tests/` | Feature « Polygon » profondeur 4 → `MultiPolygon` typé ; import worker OK |
| **T0-2** Jeu de données unique : imports 3D en AUTO et en 3D conservés (P0-2/P0-3) | `assets/js/app.js` | Scénarios : import 3D en AUTO → données rendues (pas la pyramide) ; import en 3D → retour 2D → données importées présentes |
| **T0-3** WebGPU `device.lost` → repli WebGL2 3D → Canvas2D (P0-4) | `webgpu3d-renderer.js`, `app.js` | Perte simulée → `#backend-status` bascule, carte reste visible |
| **T0-4** Plafond du buffer cache 2D (140 Mpx) (P0-5) | `canvas-renderer.js` | 4K+dpr2 : buffer ≤ 140 Mpx (mesuré en télémétrie) |
| **T0-5** Suite `node --test` : projection, validation GeoJSON, bbox, index grille, triangulation, winding, clip | `tests/*.test.js` | ≥ 40 assertions vertes, 0 dépendance |
| **T0-6** CI GitHub Actions (`node --check` + `node --test` + aperçu statique) | `.github/workflows/ci.yml` | CI verte sur chaque push |

**Sortie de phase** : CI verte, bugs P0 clos, `TECH-REPORT-001 §1.3` entièrement épinglé.

### Phase 1 — Moteur de tuiles (≈ 8-10 sessions) — *pilier 1*

> But : charger et afficher une **pyramide de tuiles** (PMTiles/MVT) au lieu d'un catalogue en mémoire.

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T1-1** Pyramide : maths tuile ↔ bornes Mercator (tile matrix, super-tuiles, z0–z22) | `geo-engine/core/tile.js` + tests | Roundtrip z/x/y ↔ bbox exact ; tests de coins et équateurs |
| **T1-2** `TileCache` LRU (taille par quality tier, eviction, priorité z) | `geo-engine/spatial/tile-cache.js` | LRU testé : capacité, éviction, hit-rate mesurée en télémétrie |
| **T1-3** Décodeur **MVT natif** (PBF minimal + spécification Mapbox : layers, features, tags, sommets delta/14 bits) | `plugins/mvt/mvt-decoder.js` + tests golden (tuiles réelles) | 3 tuiles MVT de référence décodées identiques au décodeur de référence (golden) |
| **T1-4** Lecteur **PMTiles natif** (header, index binaire, `fetch` par range sur `Blob`/URL locale, décompression optionnelle off) | `plugins/pmtiles/pmtiles-source.js` + tests | PMTiles régional (extrait Algérie z0–z14) lu 100 % local, `fetchTile` correct |
| **T1-5** `PMTilesSource` → `TileSource` + Worker (parse MVT hors thread, transfert `ArrayBuffer`) | `plugins/pmtiles/pmtiles-worker.{js,client.js}` | 50 tuiles parallèles sans bloquer le thread (frame p95 < 16 ms pendant zoom) |
| **T1-6** Rendu 2D des tuiles vectorielles (clip par tuile, quantification déjà en place, fallback canvas) | `scene.js`, `plugins/canvas/*`, `render/webgl1|2/*` | Tuiles MVT affichées 2D à z4 (région) — ciselé, sans fissures inter-tuiles (test golden d'écran) |
| **T1-7** Culling & chargement proactif (viewport + 1 anneau, priorité centre) | `app.js`, `tile-cache.js` | Pan rapide : 0 tuile manquante visible (test e2e « pan stress ») |

**Sortie de phase** : « Ouvre un PMTiles → carte MVT interactive 60 fps » — la démo qui change tout.

### Phase 2 — Système de style déclaratif (≈ 8 sessions) — *pilier 2*

> But : séparer données et cartographie ; le Style JSON devient la source de vérité visuelle.

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T2-1** `AtlasStyle` v1 : sources + 6 couches (background, fill, line, circle, symbol, raster) ; validation du JSON | `geo-engine/style/*.js` + tests | Style minimal valide/rejeté avec messages par chemin (même rigueur que GeoJSONSource) |
| **T2-2** Moteur d'expressions minimal : `get`, `literal`, `step`, `interpolate` (zoom/propriété), `match` | `geo-engine/style/expressions.js` + tests | Résolveur testé : 20 expressions de référence → valeurs exactes |
| **T2-3** Résolution style → `Bucket` par couche (remplace `styleFor()` codé) | `scene.js` → `layout/` | Mêmes rendu qu'avant sur le style démo (golden d'écran) MAIS piloté par JSON |
| **T2-4** Moteur de labels : atlas glyphes (Canvas → texture), halo, **collision**, densité par zoom | `layout/labels.js`, renderers | 500 labels : pas de superposition (test), halo lisible sur fond clair/sombre (golden) |
| **T2-5** Couche raster (texture dans le pass buckets, opacity/blur) | renderers | Tuile PNG (XYZ, même API) affichée avec interpolation zoom |
| **T2-6** 2 presets de style officiels (thème « admin » FR : Wilayas + routes ; thème « terrain ») | `data/styles/*.json` | Bascule de style à chaud, 0 rechargement de données |

**Sortie de phase** : changer l'apparence = changer un JSON, pas du code.

### Phase 3 — Application 2D de niveau service public (≈ 8 sessions) — *l'« app d'État »*

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T3-1** Gestionnaire de couches (ajouter/reordonner/masquer, persisté) | `app/` | 3 sources (PMTiles + GeoJSON + raster) simultanées, ordre respecté |
| **T3-2** `flyTo` + transitions (easing, durée, survol) | `camera.js` | Vol 2 000 km → ville en < 2 s, 60 fps, annulable au geste |
| **T3-3** i18n **FR / AR (RTL) / EN** : UI + labels (polices, mirroring) | `app/`, `assets/` | Page en AR : RTL complet, pas de texte inversé (test e2i18n) |
| **T3-4** Barre d'échelle, nord, geolocation, coordonées GRG (UTM 26N) + WGS84 | `app/` | Échelle correcte à z4/z10 (test), UTM 26N exact (golden) |
| **T3-5** Recherche : index local de toponymes (features `kind=city`) + bbox | `app/` | « Constantine » → vol + encadré, < 100 ms |
| **T3-6** Export PNG / GeoJSON de la vue / **partage d'état** (URL ou JSON « web map ») | `app/` | Vue exportée ré-ouverte à l'identique (test aller-retour) |
| **T3-7** Accessibilité clavier (pan flèches, zoom +/−, focus couche, ARIA) | `app/` | Parcours complet clavier (test e2e) |

**Sortie de phase** : un opérateur municipal peut utiliser l'app sans formation.

### Phase 4 — Vrai 3D cartographique (≈ 10 sessions) — *pilier 3*

> But : passer de l'orbiteur de modèle à **la carte en perspective** (pitch/bearing) avec terrain et bâtiments.

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T4-1** Caméra 3D sur Mercator : `pitch` 0–85°, `bearing`, projection perspective, passage continu 2D↔3D | `core/camera.js` | pitch 45° : la grille reste stable (golden), 0 pop au pivotement |
| **T4-2** **fill-extrusion** : polygones + `height` (données ou expression) → murs + toits | `layout/extrusion.js`, renderers | 1 000 bâtiments : 60 fps (mesuré), ombres simples (2 passes) |
| **T4-3** **Terrain quantized-mesh** : décodeur 16 bits + shading par pente | `plugins/terrain/qm-decoder.js`, renderers | MNT d'une wilaya (QM ou généré) rendu en perspective, pente visible (golden) |
| **T4-4** **Picking GPU** (color picking 1 pixel, ID par feature, 2D + 3D) | renderers (pass picking) | Clic sur bâtiment à z15 → inspecteur exact, < 8 ms (100 k objets) |
| **T4-5** Ciel, soleil (positionheure/latitude), brouillard de distance | shader | Snapshot jour/crépuscule (golden), 0 impact frame |
| **T4-6** **glTF minimal** (.glb binaire : buffers + mesh + mat4) → placement géoréférencé | `plugins/gltf/gltf-decoder.js` + tests | 1 monument (.glb) posé au bon GPS, LOD distance |

**Sortie de phase** : « Constantine en 3D » — relief, bâti, monument, cliquable.

### Phase 5 — Interopérabilité OGC & institutionnelle (≈ 8 sessions) — *pilier 4*

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T5-1** **OGC API – Features** : client REST (bbox, limit, CQL2 basique) → Source | `plugins/ogc/ogc-features-source.js` | 2 portails publics (test) : features dans la carte, hors-ligne = désactivé proprement |
| **T5-2** Tuiles raster **XYZ/TMS** + cache (réutilise T1-2) | `plugins/raster/xyz-source.js` | Basemap OSM/IGN (si réseau) ou fichier local : tuiles correctes aux bords |
| **T5-3** **WMTS** : GetCapabilities (XML) → styles/tiling scheme → tuiles | `plugins/ogc/wmts-source.js` | 1 service WMTS réel (ex. AND/ANRB s'il existe, sinon WMTS public) affiché |
| **T5-4** **WMS** : overlay image à la demande (bbox à la vue) | `plugins/ogc/wms-source.js` | 1 service WMS réel affiché, cache des dernières vues |
| **T5-5** **3D Tiles** : `tileset.json` + glTF + raffinement `geometricError`→SSE (P6 le peaufine) | `plugins/3dtiles/tileset-client.js` | 1 tileset public (ex. Cesium samples) rendu, LOD visible au zoom |
| **T5-6** WKT/WKB + CSV/GeoCSV en import | `plugins/import/` | 3 échantillons institutionnels importés (tests) |

**Sortie de phase** : l'app consomme le monde OGC réel, sans réseau elle reste complète.

### Phase 6 — Performance de pointe (≈ 8 sessions) — *le niveau SOTA*

| Tâche | Fichiers | Acceptation |
|---|---|---|
| **T6-1** **LOD/SSE** unifié : raffinement par erreur d'écran (tuiles + 3D), SSE fovéée, budget mémoire | `render/`, `tile-cache.js` | Scénario « zoom monde→rue » : SSE max < 16 px, RAM bornée (télémétrie) |
| **T6-2** **Instancing** points/cercles (1 draw call / N) WebGL2 + WebGPU | renderers | 100 k points : ≤ 2 draw calls (mesuré GPU), p95 < 16 ms |
| **T6-3** **Simplification Visvalingam–Whyatt pondéré** (min-heap) + choix DP/VW par couche | `geometry/simplify-vw.js` | Côtes 5 % : meilleur rendu visuel que DP (golden comparatif), 10× plus rapide que DP naïf sur 100 k points |
| **T6-4** Triangulation `earcut` (port ou vendor ADR-003) pour grandes faces | `geometry/triangulate.js` | 100 k-gon : < 50 ms (test) |
| **T6-5** Index H3 (ou Hilbert) pour > 10 k cellules, même API `search` | `spatial/h3-index.js` | Parité de résultats avec la grille (test), 1,5 M features |
| **T6-6** **Suite de benchmarks** calée sur ADR-001 §5 : import 100 Mo, 1 M positions, 100 k points, pan stress, zoom monde→rue ; rapports auto en JSON | `tests/bench/` + CI | Seuils documentés §TECH-REPORT-001 §4 respectés, régression détectée en CI |

### Phase 7 — Avancé & différenciation (à la demande, 4-6 sessions par item)

| Tâche | Note |
|---|---|
| **T7-1** Mesures : distance/aire 2D, **distance surfacique + profil d'altitude** en 3D | outil officiel (topo) |
| **T7-2** Édition : déplacement de sommet, dessin point/ligne/polygone, validateur réutilisé (T0-5) | « SIG léger » |
| **T7-3** Dimension temporelle : champ date dans les features + timeline (randonnée du rendu) | données administratives datées |
| **T7-4** Clustering + heatmap (si demandé) | deck.gl-style, en buckets |
| **T7-5** GeoPackage (si la décision GPKG est prise) | exigerait sqlite/WASM — ADR préalable |
| **T7-6** Impression / rapport officiel : plan A4, légende, échelle, attribution, signature | « app d'État » finale |

---

## G. Décisions à trancher (ADRs à rédiger avant d'aller plus loin)

| ADR | Décision | Recommandation |
|---|---|---|
| **ADR-003** | Algorithmes : porter natif vs vendoriser (§E.4) | **Vendoriser** `earcut` (ISC) et le décodeur PBF (BSD) ; porter natif MVT, PMTiles, VW, QM, glTF — la licence reste documentée dans le dépôt |
| **ADR-004** | Format de données local de référence | **PMTiles** (1 fichier, range requests, ecosysteme Protomaps/GDAL) ; MBTiles relégué à « convertir » |
| **ADR-005** | Périmètre du Style Spec v1 | 6 couches (P2) + fill-extrusion + hillshade en P4 ; expressions limitées à `get/match/step/interpolate` |
| **ADR-006** | Projections | **EPSG:4326 + 3857 uniquement** côté client ; toute autre CRS = service distant (WMS/WMTS) — évite de porter PROJ |
| **ADR-007** | Réseau | Offline par défaut ; `allowNetwork` par source ; aucun appel par défaut dans le mode démo |

---

## H. Risques

| Risque | Mitigation |
|---|---|
| Dispersion : trop de formats à la fois | Un seul format par phase ; la P1 ne connaît QUE PMTiles+MVT |
| Complexité du Style Spec | Sous-ensemble figé (ADR-005) ; chaque couche = 1 tâche |
| Perte de la contrainte « zéro dépendance » | ADR-003 écrit avant la P1 ; CI vérifie l'absence de `node_modules`/build |
| Regression des flux existants (import, 3D actuel) | Golden d'écran + e2e dès T0-5/T0-6 |
| Coût WebGPU (Firefox Linux/macOS partiels) | Repli WebGL2 obligatoire (déjà en place, T0-3) |
| Données MNT/3D locales indisponibles | Générateur de tuiles de démo (QM simple) fourni en `data/` |

---

## I. Sources

1. MapLibre GL JS — Architecture (workers, Buckets, ArrayGroup, Painter/drawElements) : <https://github.com/maplibre/maplibre-gl-js/blob/main/ARCHITECTURE.md>
2. Self-hosted web mapping — Leaflet vs OpenLayers vs MapLibre (performance 10 k features, OGC, taille) : <https://www.pistack.xyz/posts/2026-06-15-self-hosted-web-mapping-libraries-leaflet-openlayers-maplibre/>
3. MapLibre GL JS — pipeline & PMTiles (bucket compilation, GPU upload, layers) : <https://www.infrynetechworks.com/blog/maplibre-gl-js-guide>
4. Map libraries comparison 2026 (Leaflet 42 Ko, MapLibre le default, OpenLayers GIS) : <https://www.pkgpulse.com/guides/mapbox-vs-leaflet-vs-maplibre-interactive-maps-2026> · <https://sumguy.com/leaflet-vs-maplibre-vs-openlayers/>
5. MapLibre vs Leaflet — MVT, style JSON data-driven, 3D terrain/pitch : <https://www.bathyl.com/en/blog/when-to-use-maplibre-instead-of-leaflet>
6. Self-hosted OSM avec PMTiles (range requests, Protomaps, style + glyphes) : <https://www.hititmedya.com/blog/self-host-openstreetmap-tiles-pmtiles> · <https://dunkelheit.medium.com/your-maps-your-server-self-hosting-openstreetmap-so-you-never-depend-on-google-again-9796b68c0c3c>
7. PMTiles — création (tippecanoe, GDAL 3.8+, builds Protomaps) : <https://docs.protomaps.com/pmtiles/create>
8. QGIS 3D — QEP (renderer/symbol, chunked LOD, quantized-mesh DEM) : <https://github.com/qgis/QGIS-Enhancement-Proposals/issues/105>
9. QGIS Vector Tiles — QEP (MVT, MBTiles local, style Mapbox→QML) : <https://github.com/qgis/QGIS-Enhancement-Proposals/issues/162> · OGC API Tiles : <https://github.com/qgis/QGIS/issues/50296>
10. OGC Testbed-13 — Vector Tiles (pipeline DATA>TILING>CLIPPING>FILTERING>MAPPING>RENDERING) : <https://docs.ogc.org/per/17-041.html>
11. OGC — How 3D Tiles implements hierarchy (geometricError → SSE, REPLACE/ADD) : <https://portal.ogc.org/files/92685>
12. Cesium — Cesium3DTileset (maximumScreenSpaceError, foveated, cacheBytes, progressive) : <https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html>
13. Cesium — QuantizedMeshTerrainData (16 bits lon/lat/height, jupes) : <https://cesium.com/learn/ion-sdk/ref-doc/QuantizedMeshTerrainData.html>
14. cesium-native — `tileScreenSpaceErrorThisFrame` (SSE mesurée par frame) : <https://github.com/CesiumGS/cesium-native/blob/main/CHANGES.md>
15. ArcGIS Maps SDK — catalogue de couches (IntegratedMesh3DTiles, Elevation, PointCloud, WMTS, OGCFeature, GaussianSplat…) & web scenes : <https://developers.arcgis.com/javascript/latest/api-reference/esri-layers-Layer.html> · <https://developers.arcgis.com/javascript/latest/scenes-3d/>
16. awesome-vector-tiles (tippecanoe, planetiler, tilemaker, PostGIS ST_AsMVT, martin…) : <https://github.com/mapbox/awesome-vector-tiles>
17. OSM pipeline (osm2pgsql/imposm, update incrémental) : <https://gis.stackexchange.com/questions/414313>
18. Protomaps builds planetaires (~120 Go, z0-15) : <https://pmtiles.io/>
19. deck.gl — picking GPU (color picking, 24 bits, hover) : <https://deck.gl/docs/developer-guide/custom-layers/picking>
20. OGC services (WMS/WMTS/WFS/WCS, GetCapabilities, OGC API Features successor) : <https://doc.esri.com/en/arcgis-pro/latest/help/data/services/ogc-services.html> · <https://atlas.co/courses/gis-basics/ogc-services-wms-wfs-wmts/>
21. WebGPU 2026 (Safari 26, Firefox 141, repli WebGL2) : <https://app.cinevva.com/guides/webgpu-vs-webgl-games>
22. Simplification (DP vs VW pondéré) : <https://mapshaper.org/docs/guides/simplification.html>
