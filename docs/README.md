# Documentation technique

La vision d'architecture future du moteur est conservee dans [`ADR-001-geospatial-architecture-v3.md`](ADR-001-geospatial-architecture-v3.md). Ce document reste volontairement plus large que le runtime actuel : il decrit les formats, les tuiles, les analyses et les evolutions envisagees.

## Flux de demarrage

```text
index.php
  -> app/views/map.php
  -> assets/js/app.js
      -> data/shapes.js
       -> plugins/geojson/ et plugins/formats/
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

La grille 2D n'est pas fixee a l'ecran : ses lignes sont calculees depuis la camera et les coordonnees monde projetees, avec des pas adaptatifs `1/2/5` et deux axes visibles a l'origine `0,0`. Elle donne un repere de type tuilage XYZ sans ajouter de serveur de tuiles. La grille 3D conserve ce principe visuel avec des lignes mineures, majeures et des axes renforces sur le plan de base.

## Import et normalisation des fichiers

Le bouton d'import accepte `.json`, `.geojson`, GeoJSONL/NDJSON, `.osm`/XML OSM, `.gpx` et `.kml`. `plugins/formats/vector-source.js` transforme les ways OSM, tracks/routes GPX et placemarks KML en FeatureCollection GeoJSON; les elevations GPX et les tags OSM sont conserves dans les proprietes ou la troisieme dimension. Le traitement GeoJSON utilise un Worker lorsque le navigateur le permet; les formats XML passent par `DOMParser` sur le thread principal puis suivent le meme validateur, la meme projection et le meme index spatial.

Un import annule laisse la source precedente active. Un fichier invalide ne remplace pas la carte courante.

## Debug des LineStrings

`geo-engine/geometry/linework.js` conserve des references vers les coordonnees de chaque LineString/MultiLineString. `geo-engine/geometry/junctions.js` inscrit les vertices, puis utilise un index de segments pour trouver les croisements, les jonctions partagees, les T-junctions et les points d'attache d'un anneau ferme de giratoire. La vue affiche un code couleur: turquoise pour une jonction, corail pour un croisement et ambre pour un attachement de rond-point.

Le bouton `SOLO` filtre la scene sur une feature. Le bouton `EDIT` capture un sommet visible, le deplace dans l'espace projete, reindexe la source et conserve la fermeture des anneaux. `Annuler sommets` restaure la copie de depart et `Exporter GeoJSON` reconvertit les coordonnees en longitude/latitude.

## Regle de mise a jour

Pour chaque changement structurel :

1. Mettre a jour `README.md` si le demarrage ou la structure change.
2. Mettre a jour ce document si un contrat interne change.
3. Mettre a jour `ADR-001-geospatial-architecture-v3.md` si une decision d'architecture change.
4. Verifier la syntaxe des modules JavaScript avec `node --check` si Node.js est disponible.

Cette distribution ne contient volontairement aucun fichier de test, benchmark, screenshot, archive, source TypeScript ou configuration npm.
