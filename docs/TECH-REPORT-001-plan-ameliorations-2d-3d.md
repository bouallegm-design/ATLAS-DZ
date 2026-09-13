# TECH-REPORT-001 — État de l'art 2D/3D & plan d'améliorations

> **Date** : 2026-09-13 · **Base analysée** : commit `3c6eead` (« Add pyramid 3D model and native grid ») · **Méthode** : audit local (lecture, `node --check`, smoke tests du moteur sous Node, mesures) + revue de la littérature technique 2025–2026 (sources en fin de document).
>
> Ce document ne modifie pas le runtime : il est le point de départ du plan d'amélioration. Chaque recommandation respecte la contrainte fondatrice du projet : **zéro dépendance, pas de build npm, pas de TypeScript** (README, section Maintenance).

---

## 1. Analyse du commit `3c6eead`

### 1.1 Ce qui a changé

| Zone | Changement |
|---|---|
| `data/shapes.js` | Les surfaces 3D (bloc + TIN) sont retirées du catalogue de démarrage (7 features 2D). |
| `data/model3d.js` (nouveau) | Pyramide `PolyhedralSurface` (5 faces) chargée **uniquement** au passage en mode 3D. |
| `geo-engine/render/grid3d.js` (nouveau) | Grille au sol native (76 triangles, `z = -0.205`, normales `-Y`), sans Three.js. |
| `geo-engine/render/webgpu/webgpu3d-renderer.js` (nouveau, 198 l.) | Backend 3D **WebGPU** complet (WGSL, `depth24plus`, upload via `queue.writeBuffer`), prioritaire avec repli WebGL2. |
| `plugins/canvas/canvas-renderer.js` | **Cache incrémental** : la géométrie statique est rendue dans un buffer hors écran avec marge (×1,6 de part et d'autre) ; pendant un pan, les frames ne font qu'un `drawImage` décalé. Rebuild uniquement quand l'« epoch » (zoom, couches, données) change. |
| `assets/js/app.js` | Bascule de jeu de données 2D/3D (`load3DModel` / `restore2DSource`), `has3DSource` initialement `false` (fin du hardcode), `renderScene()` pour Canvas2D, `sceneEpoch()` en JSON. |
| `assets/js/telemetry.js` | **Télémétrie v2** : plus un événement par frame (qui faisait exploser les exports) mais une distribution par mode, résumée à l'export : `{frames, avgMs, medianMs, p95Ms, p99Ms, minMs, maxMs, first, best, worst}`. |
| `webgl3d-renderer.js` | Correction de la normalisation `zScale` (`.18 * max(sx,sy)/max(sz,1)`), alignée avec le backend WebGPU ; la grille est concaténée au mesh. |

### 1.2 Ce qui est validé (mesures locales)

- ✅ Les 43 fichiers JS passent `node --check`.
- ✅ Pipeline 2D : 7 features / positions projetées, recherche grille correcte.
- ✅ Pipeline 3D : pyramide triangulée en **6 triangles** (2 base + 4 pentes), grille 76 triangles ; la normalisation `zScale` fait que **la base normalisée est toujours à z = -0,18 quel que soit le jeu de données** — la grille à -0,205 reste donc constamment juste sous la base. C'est un choix de normalisation élégant.
- ✅ Le principe du cache incrémental 2D est le bon : c'est exactement le « static layer » des moteurs de cartes (le pan ne recalcule rien, seul le décalage change).
- ✅ Le repli WebGPU → WebGL2 → Canvas2D est aligné sur l'état réel du support WebGPU en 2026 (§2.3).
- ✅ `has3DSource` n'est plus hardcodé au boot (correction de la réserve du premier audit).

### 1.3 Défauts et risques (avec reproduction)

**P0-1 · BUG (hérité, toujours présent) — re-typage Polygon→MultiPolygon sans `type`.**
`plugins/geojson/geojson-source.js:150` :

```js
return this.multiPolygon({ coordinates: value.coordinates }, path);
```

`multiPolygon()` retourne `{ type: value.type, ... }` et l'objet passé n'a pas de `type` → géométrie **sans champ `type`** (supprimé par `JSON.stringify`). Reproduit :

```
bare root => {"coordinates":[[[[...]]]]}          // pas de type
projection echoue: TypeError: value.map is not a function   // dans ProjectedFeatureCache
```

En `repairPolygons: true` (mode de l'app), un « Polygon » à coordonnées de profondeur 4 produit une géométrie orpheline qui **fait échouer tout l'import** (worker ou synchrone). Correctif d'une ligne :

```js
return this.multiPolygon({ type: 'MultiPolygon', coordinates: value.coordinates }, path);
```

**P0-2 · Import 3D en mode AUTO → remplacé par la pyramide.**
`setViewMode()` appelle `load3DModel()` **inconditionnellement** dans la branche 3D : un import contenant des surfaces 3D hydrate `projected`, puis `load3DModel()` remplace cette donnée par `MODEL_3D`. L'utilisateur voit la pyramide, pas ses données. Il faut charger la pyramide seulement quand la source active ne contient pas de 3D (ex. `if (activeDataset !== '3d' && !has3DSource)`), ou étendre la machine à états aux jeux de données (§3, item P1-2).

**P0-3 · Import en mode 3D → retour 2D → données importées perdues.**
L'instantané `current2DProjected` n'est rafraîchi que si `activeDataset === '2d'` au moment de `render()`. Un import fait pendant le mode 3D n'est jamais capturé : `restore2DSource()` ramène le **démo initial** (`SHAPES`), pas le fichier importé. Même classe de problème que P0-2 : l'état « jeu de données actif » n'est pas unique.

**P0-4 · WebGPU device lost = écran vide, sans repli.**
`webgpu3d-renderer.js` stocke `device.lost` mais ne l'utilise pas. Le chemin WebGL a un `fallbackToCanvas` sur perte de contexte ; le chemin WebGPU n'a aucun équivalent. À traiter comme le WebGL : notifier l'app (`onContextLost`) et dégrader WebGPU → WebGL2 3D → Canvas2D.

**P1-5 · La grille 3D est reconstruite à chaque frame.**
`build3DScene()` (appelée à chaque frame 3D) appelle `buildGroundGrid()`. Mesuré : ≈ 0,13 ms/call + allocation (~1,8 Ko de Float32Array) par frame. La grille est statique : la construire une fois (module ou singleton) et la referencer coûte zéro par frame.

**P1-6 · `sceneEpoch()` = `JSON.stringify` à chaque frame.**
Sert uniquement à détecter les changements ; un compteur incrémental (ou un tuple comparé champ par champ) évite l'allocation et la sérialisation par frame.

**P1-7 · WebGL3D : re-upload du buffer complet à chaque frame.**
`render()` fait `gl.bufferData` sur tout le mesh + grille même si le mesh n'a pas changé (le cache `lastMesh` existe, mais l'upload n'en profite pas). Inoffensif pour la pyramide (2 Ko), coûteux pour une surface importée de plusieurs Mo. Le backend WebGPU, lui, ne ré-uploade que quand `scene.version` change — il faut ce comportement dans le backend WebGL2.

**P1-8 · Code dupliqué entre `WebGL3DRenderer` et `WebGPU3DRenderer`.**
`buildMesh`, matrices (`perspective`, `lookAt`, `multiply`), normales : deux copies quasi identiques. Un module partagé `geo-engine/render/mesh3d.js` (construction + normalisation + concaténation grille) utilisé par les deux backends réduit la surface de bogue (la divergence `zScale` du commit `ac46cd4` est venue de cette duplication).

**P1-9 · Buffer du cache 2D sans plafond.**
Marge 0,6 de chaque côté → buffer de **(1 + 2×0,6)² = 3,24× l'aire du viewport**. À 2560×1440 CSS avec `dpr = 2`, c'est ≈ 4915×2688 device pixels ≈ **211 Mo en RGBA**. Prévoir un plafond (ex. 128–160 Mpx) avec `marginRatio` réduit automatiquement au-delà.

**P2-10 · Hygiène (mineur).**
- Cache-busting incohérent : `?v=20260913-geometry11` (`app.js`) vs `geometry10` (`geojson-worker-client.js`, URL du Worker).
- Versions divergentes : 1.0.0 (`index.php`) vs 1.1.0 (télémétrie).
- CSP `script-src 'unsafe-inline'` sans script inline → retirer.
- MIME `mvt/pbf/pmtiles/zip` servis sans lecteur associé (résidus, ou prélude à §3 P2).
- `webgl3d-renderer.js` : `lines` collectées mais jamais dessinées (code mort).
- `WebGPU3DRenderer.initialize()` : si `getContext('webgpu')` échoue après `requestDevice()`, le device n'est pas libéré (fuite rare).
- Orbite 3D sans pinch tactile ; aucun clavier (accessibilité).
- Les backends 2D WebGL1/WebGL2 ne passent pas par `renderScene()` (cache disponible uniquement pour CanvasRenderer).

---

## 2. État de l'art 2025–2026 (ce que font les meilleurs)

### 2.1 Moteurs 2D — MapLibre GL JS, Mapbox GL, deck.gl

**Le pipeline de référence** (MapLibre) est à 4 stades [1][2] :

1. **Fetch** des tuiles (ou GeoJSON) ;
2. **Parse + layout dans des WebWorkers** : désérialisation, puis « layout » — calcul *hors du thread principal* des buffers de sommets/index prêts pour le GPU (objets `Bucket` par famille de couches, `ArrayGroup` = vertexArray + indexArray) [1] ;
3. **Upload GPU** des buffers une fois par tuile ;
4. **Render par frame** : itération des couches dans l'ordre du style, bind du programme + `gl.drawElements()` — la frame ne fait que des appels GPU, pas de géométrie [1].

Autres points de référence [2][3] :

- **FeatureIndex** : index en grille des features pour `queryRenderedFeatures` — ATLAS-DZ a déjà l'équivalent (`GridSpatialIndex`) ✓.
- **Simplification** : Douglas-Peucker (garantie de déviation max, pics visibles à forte simplification) vs **Visvalingam–Whyatt** (suppression itérative du point de plus petite aire « effective »). Mapshaper utilise par défaut **Visvalingam pondéré** (sous-pèse les angles aigus) car « il produit des généralisations correctes pour la majorité des web maps » [4]. Les deux sont implémentables en ~100–150 lignes JS natif (min-heap pour VW).
- **PMTiles** : la pyramide de tuiles complète en **un seul fichier**, lu par le navigateur via des **range requests** — plus de tile server, pas d'API key, partageable par `fetch`/blob URL en local. Protomaps publie des builds planétaires quotidiens (≈ 120 Go) d'où l'on extrait une région ; c'est devenu le format local de fait pour MapLibre, et il est déjà annoncé dans l'ADR-001 d'ATLAS-DZ [5][6][7]. Les tuiles vectorielles (MVT) restent 20–50 % plus petites que l'équivalent raster [8].
- **Labels** : atlas de glyphes + SDF + passe de collision temps réel [1].
- **Points massifs** : instancing / batching (un seul buffer, un seul draw call) plutôt que N primitives [9][10].

**Constat** : l'architecture d'ATLAS-DZ (Worker de parse, index grille, sélection de backend, télémétrie) **épouse déjà ce pipeline** ; les écarts principaux sont (a) le layout GPU n'est pas précalculé pour les backends WebGL 2D, (b) pas de picking GPU, (c) pas de source tuilée, (d) simplification uniquement DP.

### 2.2 3D — Cesium, OGC 3D Tiles, quantized-mesh

**Le modèle LOD de référence est l'erreur d'écran (SSE)** [11][12] :

- Chaque tuile déclare un `geometricError` (mètres). Le runtime le convertit en **SSE en pixels** selon la distance caméra ; au-dessus d'un seuil (`maximumScreenSpaceError`, typiquement ~16 px), la tuile raffine en ses enfants (`refine: REPLACE | ADD`) [11][12].
- Optimisations production de Cesium : `dynamicScreenSpaceError` (SSE plus laxiste à distance), **`foveatedScreenSpaceError`** (centre de l'écran prioritaire, bords différés), `progressiveResolutionHeightFraction` (une passe basse résolution d'abord), **budget mémoire** `cacheBytes`/`maximumMemoryUsage` avec déchargement des tuiles hors vue [12][13].
- `cesium-native` expose d'ailleurs `tileScreenSpaceErrorThisFrame` : **ils mesurent la SSE par tuile et par frame en production** — exactement le genre de métrique qu'ATLAS-DZ peut ajouter à sa télémétrie [14].

**Formats compacts de terrain** : le **quantized-mesh** (Cesium terrain) quantise longitude, latitude et altitude de chaque sommet en **16 bits** (0–32767) dans des `Uint16Array`, avec index + hauteurs de « jupes » aux bords — un terrain entier en quelques Ko par tuile, décodable en < 1 ms [15].

**3D Tiles** = glTF + métadonnées `geometricError` + bounding volumes (sphère/BOB/région) pour le culling ; c'est le format d'échange standard OGC pour le 3D web massif [11].

### 2.3 Picking (sélection d'objets) — la technique « color picking »

Standard de l'industrie (deck.gl, webglfundamentals) [16][17] :

1. Rendre la scène **dans un buffer hors écran** avec un shader spécial : chaque objet est colorié par son **ID encodé sur les canaux RGBA** (24 bits ≈ 256 couches × 16 M d'objets) ;
2. `gl.readPixels` du **seul pixel** sous le curseur (optimisation : un frustum 1×1 au lieu de l'écran entier) ;
3. Décoder l'ID → objet.

Avantages : O(1) en profondeur de scène, aucun test CPU, compatible instancing (l'ID vient du builtin `instanceID`). deck.gl le combine avec un hover pass par frame et réutilise le dernier résultat au clic [16]. Pour ATLAS-DZ, cela résoudrait le picking 3D (inexistant) et remplacerait à terme le hit-test CPU (`geometryHit`) qui dégénère sur les gros jeux de données.

### 2.4 WebGPU — état 2025–2026

- **Support croisé** : Chrome/Edge depuis 113 (2023), **Safari 26 (sept. 2025)** sur macOS/iOS, **Firefox 141 (Windows, juil. 2025 ; Linux/macOS encore en rattrapage)**. Couverture globale ≈ 80–95 % → **le repli WebGL2 reste obligatoire** [18][19][20]. Le choix du commit `3c6eead` (WebGPU prioritaire, repli WebGL2) est donc exact pour 2026.
- **Différenciateur : compute shaders** (15–30× sur les boucles CPU) — triangulation, simplification, picking et culling peuvent migrer sur le GPU [18][19].
- WGSL est le langage de référence ; la spec est en W3C Candidate Recommendation [19].

### 2.5 Bonnes pratiques GPU transverse (WebGL2)

- **< 500 draw calls/frame** ; regrouper (batching), instancier, atlaser ; éviter `getError`/`getParameter` dans les boucles chaudes ; `powerPreference: 'high-performance'` [9][10].
- **Culling** (frustum/occlusion) et **LOD** systématiques ; budget mémoire des buffers [9][10].
- Ne jamais allouer/re-upload par frame ce qui est statique (buffers, matrices, index) [9][21].

---

## 3. Plan d'amélioration (priorisé)

Convention : **P0** = correction de justesse, **P1** = performance, **P2** = données/échelle (suivi de l'ADR-001), **P3** = fiabilité/ingénierie. Chaque item indique l'acceptation mesurable.

### P0 — Justesse (≈ 1–2 jours)

| # | Item | Approche | Acceptation |
|---|---|---|---|
| P0-1 | Correctif re-typage §1.3-P0-1 | Ligne 150 : ajouter `type: 'MultiPolygon'`. | Test : feature « Polygon » profondeur 4 → `MultiPolygon` typé + import worker OK. |
| P0-2 | Import 3D en AUTO | `load3DModel()` seulement si la source active n'a pas de 3D. | Importer un GeoJSON 3D en AUTO → les surfaces importées sont rendues, pas la pyramide. |
| P0-3 | Perte de données 3D→2D | **Une seule source de vérité** : `{ features, index, has3D }` par jeu de données (2D actif, 3D actif, import courant) ; l'import écrit toujours dans le jeu actif et les autres jeux sont mis à jour atomiquement. | Scénario « import en 3D → retour 2D » → les données importées restent affichées. |
| P0-4 | Device lost WebGPU | Remonter `device.lost` à l'app via `onContextLost` (même contrat que WebGL) ; chaîne WebGPU → WebGL2 3D → Canvas2D. | Simuler la perte (DevTools / `loseContext` équivalent) → repli visible dans `#backend-status`. |
| P0-5 | Plafond buffer cache 2D | `maxBufferAreaPx` (≈ 140 Mpx) ; au-delà, `marginRatio` réduit proportionnellement. | 4K + dpr 2 : buffer ≤ 140 Mpx, pas d'OOM mobile. |

### P1 — Performance (≈ 1 semaine)

| # | Item | Approche (état de l'art) | Acceptation |
|---|---|---|---|
| P1-6 | Grille statique | `buildGroundGrid()` une fois au module (lazy), référence immuable. | 0 allocation/frame en 3D (vérifiable à la télémétrie `HEAP`). |
| P1-7 | `mesh3d.js` partagé | Un seul builder (triangulation, normalisation, grille) utilisé par WebGL2/WebGPU — supprime la duplication §1.3-P1-8 et garantit la même `zScale` partout. | Un seul test de builder couvre les deux backends. |
| P1-8 | Upload 3D au changement | WebGL2 : `bufferData` seulement si `scene.version` change (comportement WebGPU actuel). | Pan/zoom 3D : 0 upload (DevTools Performance). |
| P1-9 | Epoch sans JSON | Compteur `epoch = 0; bumpEpoch()` aux 9 points de changement (zoom continu = bump par étape de zoom). | 0 `JSON.stringify`/frame. |
| P1-10 | **Picking GPU 3D** | Color picking : second pipeline (uniform `uPicking` + attribut `aFeatureId`), FBO 1×1 sous le curseur, `readPixels`/`GPUCommandEncoder` + resolve [16][17]. | Clic sur une face 3D → inspecteur rempli, même avec 100 k triangles. |
| P1-11 | **Instancing points 2D** | Buffer unique + `drawArraysInstanced` (WebGL2) / 1 draw call avec buffer d'instances (WebGPU) : N points = 1 draw call au lieu de N arcs [9][10]. | 50 k points : ≤ 1 draw call, frame p95 < 16 ms. |
| P1-12 | **Simplification Visvalingam–Whyatt** | VW pondéré (min-heap, ~150 lignes) en complément du DP existant ; tolérance en **pixels écran** déjà pilotée par `simplifyTolerancePx` — l'erreur d'écran (SSE) comme unité de décision, même principe que le raffinement Cesium [4][11]. | Côtes naturelles 5 % de points conservés : pas de pics (comparatif DP/VW dans un test golden). |
| P1-13 | Lignes/contours 3D | Dessiner les `lines` déjà collectées (code mort actuel) : pass `LINES` ou bords via shader. | Arêtes de la pyramide visibles en 3D. |
| P1-14 | 2D WebGL via cache | Faire passer `WebGL2Renderer`/`WebGL1Renderer` par le même contrat `renderScene` (ou au minimum le mémo de buffers par epoch). | Parité de coût de pan entre Canvas2D et WebGL2. |

### P2 — Données & échelle (2–6 semaines, en cohérence avec ADR-001)

| # | Item | Approche (état de l'art) |
|---|---|---|
| P2-15 | **Lecteur PMTiles local** | Un `.pmtiles` ouvert en `File` → `fetch`/range sur `URL.createObjectURL`, index de tuiles binaire, zstd optionnel. Décoder **MVT natif** (PBF + spec Mapbox Vector Tiles ≈ 200–300 lignes) ou le vendoriser (licence permissive) — décision à formaliser en ADR-003. C'est le chemin direct vers « le projet ne nécessite ni connexion distante » avec de vraies données massives [5][6][7]. |
| P2-16 | **Quantized-mesh** (terrain) | Décodeur `Uint16Array` 16 bits (lon/lat/alt) → nuage TIN compatible avec le pipeline `TIN` existant ; jupes de tuile contre les fissures [15]. |
| P2-17 | **glTF minimal / 3D Tiles** | Importer des maquettes (bâtiments, monuments) : glTF 2.0 binaire (`.glb`) ≈ un parser de buffers + accès ; `geometricError` → raffinement SSE à la Cesium [11][12]. |
| P2-18 | **LOD/SSE 3D** | Sur les grandes surfaces importées : simplicité par distance (pré-simplification worker par bucket de distance, ou compute shader WebGPU) — même logique de seuil en pixels que §2.2. |
| P2-19 | Index spatial scalable | Grille actuelle = OK ≤ quelques dizaines de milliers de cellules ; au-delà, H3 ou tramage de Hilbert (localité cache) en option, même API `search(bounds)` [5]. |
| P2-20 | Triangulation GPU | Compute shader WebGPU (ear-clipping ou fan + validation) pour les surfaces > 1 M de positions, hors du thread principal [18][19]. |

### P3 — Fiabilité & ingénierie

| # | Item | Approche |
|---|---|---|
| P3-21 | **Tests** | `node --test` (zéro dépendance) : projection (roundtrip, bornes Mercator), validation GeoJSON (re-typage, anneaux, winding, limites), index grille (insert/remove/serialize/hydrate), triangulation (aires, sens), simplification (invariants DP/VW). E2E minimal : Playwright headless (WebGL via SwiftShader) — boot, import, bascule 2D/3D, picking. |
| P3-22 | **CI** | GitHub Actions : `node --check` (déjà prescript par `docs/README.md`), `node --test`, build de l'aperçu, e2e. |
| P3-23 | **Télémétrie ciblée** | Ajouter à la télémétrie v2 : SSE moyenne/max des frames 3D (à la `tileScreenSpaceErrorThisFrame` de cesium-native [14]), taille buffer cache 2D, hit-rate du cache (`cacheHit` déjà renvoyé par `renderScene`), allocations par frame. |
| P3-24 | Hygiène | Une seule version ; cache-busting unique ; CSP sans `unsafe-inline` ; MIME alignés sur les formats réellement servis ; accessibilité clavier en 2D/3D (flèches, +/−, entrée) ; orbite tactile pinch. |
| P3-25 | Docs | Mettre à jour `README.md` + `docs/README.md` à chaque item livré (règle de maintenance du projet) ; ADR-003 pour la décision vendorisation/algos natifs ; ADR-004 si PMTiles devient le format d'import n° 2. |

---

## 4. Protocole de mesure (calé sur ADR-001 §5 « Critères de certification »)

La télémétrie v2 fournit déjà `p95Ms/p99Ms` par mode — les cibles ci-dessous se mesurent avec l'export IA existant :

| Scénario | Cible |
|---|---|
| Import 100 k features / ~2 M positions (fichier ~100 Mo) | Pipeline < 10 s (worker), RAM ajoutée < 1,5× la taille fichier décodée (cf. ADR-001 §5.2 bis : 100 Mo de fichier ≠ 100 Mo de RAM). |
| Pan continu (cache 2D chaud) | p95 < 4 ms/frame, **0 allocation** hors compteur de frame. |
| Frame 3D (surface 1 M triangles) | p95 < 16 ms ; draw calls < 500 ; SSE max mesurée < 20 px au zoom nominal. |
| Picking | < 8 ms au clic, quel que soit le nombre d'objets. |
| Mémoire | Buffer cache 2D plafonné (P0-5) ; mesh 3D re-uploadé seulement au changement (P1-8). |

---

## 5. Contraintes & non-objectifs

- **Zéro dépendance** (règle README) : chaque algorithme de §2 (VW, MVT, ear-clipping, H3) doit être soit **implémenté natif**, soit **vendorisé** (fichier source permissif copié, licence conservée) — à trancher par ADR ; rien ne doit passer par un build npm.
- Hors périmètre assumés (ADR-001 / README) : tuiles distantes en flux permanent, PMTiles *planétaire*, mesure avancée, clustering, WebGPU ray tracing.
- Ce rapport ne change aucun comportement : il sera appliqué item par item, chacun avec son test.

---

## Sources

1. MapLibre GL JS — Architecture (worker, Bucket, ArrayGroup, ProgramConfiguration, drawElements) : <https://github.com/maplibre/maplibre-gl-js/blob/main/ARCHITECTURE.md>
2. MapLibre GL JS — GeoJSON & Vector Data Visualization (pipeline source→worker, FeatureIndex en Grid) : <https://deepwiki.com/maplibre/maplibre-gl-js/3.3-geojson-and-vector-data-visualization>
3. MapLibre GL JS — guide pipeline & PMTiles (bucket compilation, GPU upload, layer system) : <https://www.infrynetechworks.com/blog/maplibre-gl-js-guide>
4. Mapshaper — Simplification (Douglas-Peucker vs Visvalingam, « weighted area » par défaut web maps) : <https://mapshaper.org/docs/guides/simplification.html>
5. Self-hosted vector tile servers — Tegola vs TileServer-GL vs Martin (PMTiles serverless, PMTiles vs MBTiles) : <https://www.pistack.xyz/posts/2026-05-19-self-hosted-vector-tile-servers-tegola-vs-tileserver-gl-vs-martin-guide/>
6. PMTiles — Serve OSM en un fichier statique (range requests, extraction régionale, intégration MapLibre) : <https://www.hititmedya.com/blog/self-host-openstreetmap-tiles-pmtiles>
7. Protomaps / PMTiles — format, builds planétaires, CLI d'extraction : <https://pmtiles.io/>
8. Vector tiles vs raster (taille, écosystème, outils) : <https://github.com/mapbox/awesome-vector-tiles> · <https://news.ycombinator.com/item?id=41181036>
9. Amazon (Vega) — WebGL best practices (draw calls, instancing, LOD/culling, contexte) : <https://developer.amazon.com/docs/vega/0.21/webview-webgl-best-practices>
10. Optimisation WebGL haut volume (instancing 100 k objets, coût des draw calls) : <https://velasquezdaniel.com/blog/rendering-100k-spheres-instantianing-and-draw-calls/> · <https://blog.pixelfreestudio.com/how-to-optimize-webgl-for-high-performance-3d-graphics/>
11. OGC — How 3D Tiles implements hierarchy (geometricError → SSE, raffinement REPLACE/ADD) : <https://portal.ogc.org/files/92685>
12. Cesium — Cesium3DTileset (maximumScreenSpaceError, foveated, dynamic SSE, cacheBytes, progressive resolution) : <https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html>
13. Cesium (AGI STK doc) — mêmes options LOD/mémoire : <https://help.agi.com/STKWebVisualizationLibrary/Cesium3DTileset.html>
14. cesium-native CHANGES — `tileScreenSpaceErrorThisFrame` (métrique SSE par frame en production) : <https://github.com/CesiumGS/cesium-native/blob/main/CHANGES.md>
15. Cesium — QuantizedMeshTerrainData (quantification 16 bits lon/lat/hauteur, jupes) : <https://cesium.com/learn/ion-sdk/ref-doc/QuantizedMeshTerrainData.html>
16. deck.gl — Picking (color picking, ID 24 bits, hover pass, instancing picking) : <https://deck.gl/docs/developer-guide/custom-layers/picking>
17. webglfundamentals — WebGL/WebGL2 Picking (ID par pixel, optimisation frustum 1×1) : <https://webglfundamentals.org/webgl/lessons/webgl-picking.html>
18. WebGPU vs WebGL 2026 (Safari 26, support croisé, compute, repli WebGL2) : <https://app.cinevva.com/guides/webgpu-vs-webgl-games>
19. wgpu/WebGPU 2026 (WGSL, Firefox 141 Windows, state W3C) : <https://rustify.rs/articles/rust-gpu-computing-wgpu-2026>
20. WebGPU — Grokipedia (versions stables par navigateur, couverture ≈ 80 %, W3C CRD) : <https://grokipedia.com/page/WebGPU>
21. Hershberger & Snoeyink — Douglas-Peucker O(n log n) (via TR314, line simplification) : <https://gge.ext.unb.ca/Pubs/TR314.pdf>
