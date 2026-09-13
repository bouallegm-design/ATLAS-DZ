# Source des données de certification (P1)

Données nationales réelles utilisées par `tools/benchmark-1541.mjs`.

| Fichier | Contenu | Taille | Source | SHA-256 |
|---|---|---|---|---|
| `communes-1541-points.geojson` | 1 541 communes — centroïdes (Point) + `name_fr`/`name_ar`, `wilaya_code`, `daira`, `postal_code` | 547 Ko | [yasserstudio/geoalgeria](https://github.com/yasserstudio/geoalgeria) — `packages/dataset/data/geojson/communes.geojson` (récupéré 2026-09-13) | `73a08250957fe96cb689960aa1d0a0771bf765fd2f0f334e55f3cfcbb8cb3076` |
| `wilaya-boundaries-69.geojson` | 69 wilayas — contours (Polygon) | 122 Ko | [yasserstudio/geoalgeria](https://github.com/yasserstudio/geoalgeria) — `wilaya-boundaries.geojson` (récupéré 2026-09-13) | `e83a73f460af05aeedd85b67c518d399f90af98ceb9256b4cc4f5fd99308c6bd` |
| `commune-boundaries-1536-lines.geojson` | 1 536 limites de communes (LineString, linework OSM simplifié) + noms FR/AR/Kabyle, `ref:ONS`, population, wikidata | 23,8 Mo | [KalipheGTU/Algerie-communes](https://github.com/KalipheGTU/Algerie-communes) — `communes-algeria-low.geojson` (récupéré 2026-09-13) | `baa9fd8b1cb55aee08cff32840f8cbaad9ccd173a0daecb5c8816688a281022f` |

**Conventions**
- Les deux petits fichiers sont versionnés (données de référence, volume raisonnable).
- Le fichier 23,8 Mo est **hors Git** (`.gitignore`) : trop lourd pour le dépôt ; il est nécessaire pour le benchmark complet. Pour le récupérer : `git clone --depth 1 https://github.com/KalipheGTU/Algerie-communes /tmp/kc && cp /tmp/kc/communes-algeria-low.geojson data/datasets/commune-boundaries-1536-lines.geojson` puis vérifier le SHA-256.
- Licence des données : à clarifier avec les sources avant toute redistribution (les données OSM sont ODbL ; les données ONS/ONS-DZA sont soumises à la réglementation algérienne en vigueur). À trancher en P8 (provenance).

**Pièce manquante connue** : les **polygones officiels des 1 541 communes** (ONS). Aucun source publique fiable trouvée (les datasets GitHub publics ne fournissent que centroïdes ou linework). La certification à l'échelle polygone-commune sera complétée dès qu'un dataset officiel (format GeoJSON MultiPolygon avec `name`, `wilaya_code`, `code_commune`) sera fourni. Voir BENCHMARK-001.
