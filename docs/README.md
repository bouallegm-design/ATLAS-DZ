# Documentation technique

La vision d'architecture future du moteur est conservee dans [`ADR-001-geospatial-architecture-v3.md`](ADR-001-geospatial-architecture-v3.md). Ce document reste volontairement plus large que le runtime actuel : il decrit les formats, les tuiles, les analyses et les evolutions envisagees.

L'etat de l'art 2D/3D (2025-2026) et le plan d'ameliorations priorise (P0-P3) sont decrits dans [`TECH-REPORT-001-plan-ameliorations-2d-3d.md`](TECH-REPORT-001-plan-ameliorations-2d-3d.md).

La vision longue — analyse des moteurs de reference (MapLibre, Leaflet, OpenLayers, QGIS, Cesium, ArcGIS, stack OSM), protocoles, gap fonctionnel et roadmap en phases agent (P0 a P14 + P parallele) — est dans [`ROADMAP-001-moteur-geospatial-2d-3d.md`](ROADMAP-001-moteur-geospatial-2d-3d.md). La v2 est la fusion arbitree des deux analyses, cross-checkees contre le code et l'ADR-001 : commencer par P0 (tests) puis P1 (certification sur les 1541 communes).

Le **moteur de pilotage operationnel** (tickets atomiques P0 a P13, regles R1-R10, gates PAUSE/GO) est [`ATLAS-DZ-MOTEUR-ROADMAP-v3.md`](ATLAS-DZ-MOTEUR-ROADMAP-v3.md). C'est lui qui ordonne l'execution : une mission = un ticket, arret au Gate suivant validation.

## Flux de demarrage

```text
index.php
  -> app/views/map.php
  -> assets/js/app.js
      -> data/shapes.js
       -> plugins/geojson/
       -> plugins/canvas/ ou geo-engine/render/webgl*/
       -> geo-engine/core/, geometry/, spatial/, capabilities/
```

Le navigateur charge `assets/js/app.js` comme module ES. Les chemins sont relatifs au fichier servi et restent valides sous XAMPP dans `/GEOSPATIAL/`.

## Donnee et projection

La source initiale est `data/shapes.js`, chargee au demarrage. Elle couvre les geometries GeoJSON 2D rendues par le moteur : `Point`, `MultiPoint`, `LineString`, `MultiLineString`, `Polygon`, `MultiPolygon` et `GeometryCollection`. Le mode 3D charge ensuite `data/model3d.js`, qui fournit une pyramide `PolyhedralSurface` de demonstration. `geo-engine/render/grid3d.js` ajoute une grille native au niveau zero, sans Three.js. Les donnees importees sont validees par `GeoJSONSource`, projetees en Web Mercator, indexees dans `ProjectedFeatureCache`, puis filtrees par la vue avant construction de la scene.

Les bornes globales de la source sont conservees dans `ProjectedFeatureCache.bounds`. Elles servent au bouton de recentrage et au premier ajustement de la carte.

## Rendu

`buildScene()` transforme les geometries visibles en primitives. Le moteur choisit WebGL2, puis WebGL1, puis Canvas 2D selon les capacites du navigateur. Une perte de contexte WebGL bascule vers Canvas 2D.

Les polygones restent non simplifies par defaut afin d'eviter les fissures entre limites partagees. En 3D, le modele pyramide est triangule par le moteur, normalise sur les etendues Web Mercator et accompagne d'une grille native au niveau `z = 0`. Le backend WebGPU est prioritaire quand il est disponible, avec WebGL2 comme repli.

La section `Composition` filtre les points, lignes, surfaces, collections et labels. Un clic sur une geometrie visible alimente le panneau technique avec son type, son identifiant, ses positions, sa bbox projetee et ses proprietes.

## Import GeoJSON

Le bouton d'import accepte `.json` et `.geojson`. Le traitement utilise un Worker lorsque le navigateur le permet. Le traitement valide les limites de profondeur, de positions et de dimensions, puis expose les avertissements et les pertes dans l'interface.

Un import annule laisse la source precedente active. Un fichier invalide ne remplace pas la carte courante.

## Regle de mise a jour

Pour chaque changement structurel :

1. Mettre a jour `README.md` si le demarrage ou la structure change.
2. Mettre a jour ce document si un contrat interne change.
3. Mettre a jour `ADR-001-geospatial-architecture-v3.md` si une decision d'architecture change.
4. Verifier la syntaxe des modules JavaScript avec `node --check` si Node.js est disponible.

Cette distribution ne contient volontairement aucun benchmark, screenshot, archive, source TypeScript ou configuration npm. Le dossier `tests/` (exécutable via `node --test` depuis la racine) fait exception : il n'est **jamais** charge par le runtime (`index.php`) et ne doit jamais devenir une dependance de production (regle R8 de [`ATLAS-DZ-MOTEUR-ROADMAP-v3.md`](ATLAS-DZ-MOTEUR-ROADMAP-v3.md)).
