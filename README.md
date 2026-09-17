# ATLAS/DZ

Catalogue geospatial autonome de formes GeoJSON, servi par PHP et JavaScript natif. Le projet ne necessite ni Node.js, ni npm, ni dependance externe, ni connexion distante.

## Demarrage avec XAMPP

1. Placer ce dossier dans `C:\xampp\htdocs\GEOSPATIAL`.
2. Demarrer Apache depuis XAMPP.
3. Ouvrir `http://localhost/GEOSPATIAL/`.

Le fichier `index.php` sert la page et les fichiers statiques depuis le meme dossier. Pour un test local hors XAMPP, utiliser `php -S localhost:8000 index.php`, puis ouvrir `http://localhost:8000/`.

## Fonctions

- Affichage d'un catalogue de formes en Web Mercator EPSG:3857.
- Extension 3D du pivot pour `PolyhedralSurface` et `TIN` avec coordonnées XYZ.
- `data/shapes.js` est charge par defaut au demarrage; `data/model3d.js` est charge uniquement lors du passage en mode 3D.
- Mode `AUTO` intelligent : rendu 2D au demarrage, puis modele 3D de test sur demande.
- Canvas 3D sans dépendance externe : pyramide, grille au niveau zéro, orbite, rotation, zoom, éclairage par normales et triangulation des faces.
- Grille 2D ancree dans l'espace monde : pas adaptatif de type 1/2/5, lignes fixes sur les coordonnees projetees et axes d'origine `0,0`.
- Demonstration de `Point`, `MultiPoint`, `LineString`, `MultiLineString`, `Polygon` avec trou, `MultiPolygon` et `GeometryCollection`.
- Clic sur une forme pour afficher son type, son identifiant, sa bbox, son nombre de positions et ses proprietes techniques.
- Selection automatique WebGL2, WebGL1 ou Canvas 2D.
- Navigation par glisser, molette, zoom et recentrage.
- Activation ou desactivation des villes, axes et labels.
- Import local de GeoJSON/GeoJSONL, OSM XML, GPX et KML avec validation, reparation controlee, index spatial et Worker pour les gros GeoJSON.
- Les ways OSM, tracks GPX et LineStrings redeviennent des features GeoJSON editables; les ronds-points fermes et les tags `highway` sont conserves.
- Detection des croisements, jonctions partagees, T-junctions et points d'attache de giratoire directement dans les LineStrings projetes.
- Mode `SOLO` pour isoler une feature, sommets visibles et mode `EDIT` pour deplacer les vertices au pointeur, restaurer la source et exporter le GeoJSON modifie.
- Fallback synchrone si les Workers ne sont pas disponibles.
- Import des polygones avec fallback Canvas pour conserver leur fidelite.

## Structure maintenue

```text
index.php                         Front controller PHP
app/views/map.php                 Shell HTML de l'application
assets/css/app.css                Styles locaux
assets/js/app.js                  Entree navigateur et orchestration
assets/js/scene.js                Construction des scenes 2D/3D
assets/js/telemetry.js            Journal technique et export AI
data/shapes.js                    Catalogue initial de geometries
data/model3d.js                   Modele 3D de test charge a la demande
geo-engine/render/grid3d.js       Grille 3D native au niveau z=0
plugins/geojson/                  Validation GeoJSON et client Worker
plugins/formats/                  Adaptateurs OSM XML, GPX, KML et GeoJSONL
plugins/canvas/                   Rendu Canvas 2D
plugins/interaction/              Pan, zoom, selection et orbite 3D
geo-engine/core/                  Types geospatiaux, camera, projection et erreurs
geo-engine/geometry/              Validation geometrique, cache, jonctions, clipping et simplification
geo-engine/spatial/               Index spatial en grille
geo-engine/render/                Ordonnanceur, tessellation et backends WebGL
geo-engine/render/webgpu/         Backend WebGPU 3D natif
geo-engine/geometry/triangulate.js  Triangulation des faces 3D
geo-engine/capabilities/          Detection materielle et profils de qualite
geo-engine/workers/               Projection GeoJSON hors thread principal
data/                             Donnees locales de demonstration
docs/                             Notes techniques maintenues
docs/ADR-001-geospatial-architecture-v3.md
```

Le sous-dossier `assets/js/` contient aussi les fichiers `app.js` et `scene.js`; la ligne est volontairement detaillee ci-dessus pour garder la lecture rapide de l'architecture.

## Maintenance

- Toute modification du comportement navigateur commence dans `assets/js/app.js` ou `assets/js/scene.js`.
- Toute modification de projection, d'index ou de geometrie va dans `geo-engine/`.
- Toute nouvelle source de donnees va dans `plugins/` et doit rester locale ou explicitement fournie par l'utilisateur.
- Mettre a jour ce README et `docs/README.md` lorsqu'un dossier, un module ou un flux d'import change.
- La vision d'architecture future est conservee dans [`docs/ADR-001-geospatial-architecture-v3.md`](docs/ADR-001-geospatial-architecture-v3.md).
- Ne pas reintroduire de build npm, de copie Arena, de screenshot, de TypeScript ou de tests dans cette distribution runtime.

## Formats et limites connues

- GeoJSON reste le format de reference. GeoJSONL/NDJSON, OSM XML (`.osm`), GPX (`.gpx`) et KML (`.kml`) sont normalises localement vers une FeatureCollection.
- Les OSM PBF binaires, tuiles distantes, PMTiles et MVT ne font pas partie de cette distribution autonome; exporter un extrait OSM XML ou GeoJSON depuis votre outil local pour l'analyser ici.
- Les relations OSM complexes sont signalees puis ignorees; les nodes etiquetes et les ways routiers restent charges.
- Les donnees initiales sont integrees dans `data/shapes.js`.
- La mesure avancee et le clustering restent hors perimetre.
