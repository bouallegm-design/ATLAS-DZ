# ADR-001 — Architecture du moteur géospatial universel

- **Statut** : Accepté — révision 3
- **Date** : 2026-09-13
- **Portée** : noyau géospatial, ingestion, projection, tuiles, analyse, interaction, rendu, tests de charge et stratégie de format
- **Projet** : ATLAS-DZ
- **Phase actuelle** : certification du moteur sur données réelles
- **Principe de format** : représentation logique unique, codecs texte/binaire séparés, conteneur de tuiles format-agnostique
- **Phase suivante** : conception et intégration du format propriétaire vectoriel

---

# 1. Décision principale

Le projet ne doit **pas** construire son architecture autour de GeoJSON.

GeoJSON est adopté comme **format de test, de validation, de comparaison et d'interopérabilité**.

Le moteur doit être construit autour de concepts indépendants des formats :

```text
                   FORMAT D'ENTRÉE
                         │
       ┌─────────────────┼──────────────────┐
       │                 │                  │
    GeoJSON             MVT              Format
    / test             / test            propriétaire
       │                 │                  │
       └─────────────────┼──────────────────┘
                         ↓
               Adapter / Decoder
                         ↓
             PIVOT GÉOSPATIAL INTERNE
                         ↓
              Index / Cache / Tuiles
                         ↓
                Analysis / Geometry
                         ↓
             Selection / Interaction
                         ↓
                    RenderScene
                         ↓
                  Renderer
             ┌───────────┼───────────┐
             ↓           ↓           ↓
          Canvas2D     WebGL1      WebGL2
                                     │
                                WebGPU futur
```

Le **pivot géospatial interne** est la véritable fondation du moteur.

Le futur format propriétaire devra être conçu pour alimenter ce pivot efficacement, et non forcer le moteur à épouser son encodage.

---

# 2. Vision du projet

L'objectif n'est pas de créer « un autre lecteur GeoJSON ».

L'objectif est de construire un **moteur cartographique vectoriel universel, autonome et fortement contrôlé**, capable de :

- afficher des géométries complexes ;
- gérer de très gros jeux de données ;
- travailler avec un système de tuiles ;
- fonctionner avec différents backends graphiques ;
- dégrader proprement sa qualité selon les capacités du matériel ;
- sélectionner et inspecter des entités ;
- effectuer des analyses géométriques ;
- rester indépendant du framework UI ;
- accepter plusieurs formats ;
- disposer à terme d'un format vectoriel propriétaire plus compact et plus performant ;
- conserver l'interopérabilité internationale grâce aux formats standards.

La carte de l'Algérie et les **1541 communes** constituent le premier banc d'essai majeur du moteur.

---

# 3. GeoJSON n'est pas le format cœur

Cette décision corrige explicitement une ambiguïté de la première version de l'ADR.

## 3.1 Rôle de GeoJSON

GeoJSON sert à :

1. valider que le moteur sait charger des données géographiques réelles ;
2. tester les différentes géométries ;
3. comparer le rendu du moteur avec d'autres outils ;
4. tester les fonctions d'analyse ;
5. tester les performances sur de gros fichiers ;
6. fournir un format d'import/export international et largement compris.

GeoJSON **n'est donc pas considéré comme le format interne optimal**.

---

## 3.2 Pourquoi ne pas prendre GeoJSON comme format natif

Pour de très gros jeux de données, le JSON présente plusieurs coûts :

- texte verbeux ;
- répétition des coordonnées ;
- répétition de certaines métadonnées ;
- parsing coûteux ;
- allocations mémoire importantes ;
- difficulté à charger seulement la partie visible ;
- absence de représentation compacte native des primitives ;
- duplication possible lors du passage texte → objets JS → structures moteur.

Un fichier GeoJSON de l'ordre de **100 Mo** peut donc devenir un excellent stress-test, mais ce n'est pas une cible idéale pour le stockage ou le transport final.

---

# 4. Test de certification du moteur

Avant de concevoir le format propriétaire, le moteur doit être évalué sur une charge réelle.

## 4.1 Test de référence

Dataset principal :

```text
Algérie
└── 1541 communes
```

Niveau de détail :

```text
niveau maximum disponible
```

Format de test :

```text
GeoJSON
```

Scénario :

```text
un seul fichier
jusqu'à ~100 Mo
```

Le but de ce test n'est pas de démontrer que GeoJSON est performant.

Le but est de répondre à une question plus importante :

> **Quelle charge géospatiale réelle notre moteur peut-il absorber avant l'apparition d'une dégradation inacceptable ?**

---

# 5. Critères de certification

La certification doit mesurer au minimum :

## 5.1 Chargement

- temps entre demande et disponibilité des données ;
- temps de parsing ;
- temps de normalisation ;
- temps de construction de l'index ;
- temps avant premier rendu utile.

## 5.2 Mémoire

Mesurer séparément lorsque possible :

```text
fichier brut
+
texte décodé
+
objets JSON
+
pivot interne
+
index spatial
+
buffers/tessellation
+
caches
```

Le moteur ne doit pas seulement « réussir à charger » le fichier.

Il doit pouvoir expliquer où part la mémoire.

### 5.2 bis — 100 Mo de fichier ne signifie pas 100 Mo de RAM

Un GeoJSON de ~100 Mo peut produire une empreinte mémoire bien supérieure après :

```text
UTF-8 / texte
  ↓
objets JSON
  ↓
objets du pivot
  ↓
index spatial
  ↓
géométrie projetée / caches
  ↓
tessellation / buffers GPU
```

La certification doit donc mesurer l'empreinte maximale observée, et pas uniquement la taille du fichier sur disque.

Le résultat doit permettre d'identifier le coût réel de chaque étape et d'éviter de concevoir le format propriétaire sur une hypothèse non mesurée.

## 5.3 Rendu

Tester :

- vue globale de l'Algérie ;
- vue wilaya ;
- vue daïra ;
- vue commune ;
- zoom maximal ;
- déplacement rapide ;
- zoom avant/arrière répété ;
- affichage de toutes les limites communales ;
- absence de fissures artificielles entre communes adjacentes.

## 5.4 Interaction

Tester :

- clic sur commune ;
- sélection répétée ;
- déplacement de carte ;
- zoom tactile ;
- zoom souris ;
- inspection des propriétés ;
- recherche éventuelle ;
- changement de niveau de détail.

## 5.5 Stabilité

Le moteur doit rester utilisable pendant :

- plusieurs minutes de navigation ;
- rotations répétées de zoom ;
- chargements successifs ;
- annulations de chargement ;
- changement de sources ;
- changement de viewport.

---

# 6. Les performances doivent être mesurées par scénario

Le projet ne doit pas utiliser un seul chiffre « FPS ».

Le benchmark doit distinguer :

```text
LOAD
PARSE
NORMALIZE
INDEX
FIRST PAINT
INTERACTION
ZOOM
PAN
SELECT
IDLE
MEMORY
```

Exemple :

```text
Dataset : Algeria / 1541 communes
Input   : GeoJSON ~100 MB

LOAD            xxx ms
PARSE           xxx ms
NORMALIZE       xxx ms
INDEX           xxx ms
FIRST PAINT     xxx ms
GLOBAL FPS      xx
DETAIL FPS      xx
PICK            xx ms
PEAK MEMORY     xxx MB
```

Le système de qualité adaptative existant continue à utiliser le FPS, mais le benchmark d'architecture doit regarder l'ensemble de la chaîne.

---

# 7. Architecture des données

Le moteur distingue désormais quatre niveaux.

```text
Niveau 1 — Format
Niveau 2 — Pivot
Niveau 3 — Structures optimisées
Niveau 4 — GPU / RenderScene
```

## 7.1 Niveau 1 — Format

Exemples :

- GeoJSON ;
- MVT ;
- PMTiles ;
- GPX ;
- KML ;
- TopoJSON ;
- format propriétaire.

---

## 7.2 Niveau 2 — Pivot

Le pivot représente les informations géographiques nécessaires au moteur.

Conceptuellement :

```ts
Position
Geometry
Feature
FeatureCollection
Source
```

Mais ce pivot ne doit pas imposer un stockage objet inefficace.

Il décrit un **contrat logique**, pas nécessairement la structure physique finale en mémoire.

C'est une distinction fondamentale.

---

# 8. Pivot logique ≠ stockage physique

Le futur moteur pourra utiliser :

```text
ArrayBuffer
TypedArray
Float32Array
Float64Array
Uint32Array
Int32Array
```

ou d'autres structures compactes, tout en conservant le même modèle logique.

Exemple :

```text
Feature logique
       ↓
Geometry
       ↓
buffers compacts
       ↓
index
       ↓
GPU
```

Cela permet au format propriétaire d'être compact sans obliger l'API du moteur à devenir illisible ou spécifique au format.

---

# 9. Le futur format propriétaire

Le format propriétaire n'est pas conçu maintenant.

Il sera conçu **après la certification du moteur**.

Cette séparation est volontaire.

## 9.1 Pourquoi attendre

Si nous concevons maintenant le format propriétaire, nous risquons de :

- optimiser un problème qui n'est pas encore mesuré ;
- figer une mauvaise représentation ;
- créer des structures inutiles ;
- mélanger format de stockage et architecture moteur ;
- reproduire dans le format les limites actuelles du moteur.

La bonne séquence est :

```text
Moteur
  ↓
Tests réels
  ↓
Mesures
  ↓
Bottlenecks identifiés
  ↓
Besoins exacts
  ↓
Conception format propriétaire
```

---

# 10. Objectifs du format propriétaire

Lorsque la Phase suivante commencera, le format devra viser :

### 10.1 Vectoriel

Le format doit rester véritablement vectoriel.

Il doit stocker :

- points ;
- lignes ;
- polygones ;
- multipolygones ;
- trous ;
- attributs ;
- identifiants ;
- métadonnées ;
- éventuellement informations de topologie partagée.

Il ne doit pas être un conteneur d'images pré-rendues.

---

## 10.2 Compact

Objectif :

```text
moins de données
→ moins de transfert
→ moins de parsing
→ moins de mémoire
→ affichage plus rapide
```

La compacité peut venir de :

- encodage binaire ;
- deltas de coordonnées ;
- quantification ;
- partage de géométrie ;
- index ;
- compression ;
- dictionnaires d'attributs ;
- représentation en tuiles.

Le choix exact sera mesuré, pas décidé arbitrairement.

---

# 10 bis. Représentation texte : outil de développement, pas format natif

Le projet peut définir une représentation textuelle compacte pour :

- fixtures de tests ;
- debugging ;
- comparaison des décodages ;
- inspection humaine ;
- génération de petits jeux de données ;
- tests de round-trip.

Cette représentation ne devient **pas** le modèle de données du moteur et ne devient **pas** le futur format natif.

Une syntaxe de type ligne structurée peut être utilisée :

```text
P|123|48.856600|2.352200|name=Paris
L|124|48.850000,2.350000|48.860000,2.360000|name=Route
A|125|...
```

ou une représentation NDJSON compacte pour certains tests :

```text
[1,[48.8566,2.3522],{"id":123}]
```

### Décision

Ces formats servent uniquement à tester le pipeline :

```text
texte
  ↓
parser
  ↓
pivot interne
  ↓
analysis / index / render
```

La représentation textuelle ne doit jamais dicter l'architecture du moteur.

---

# 10 ter. Quantification et Delta Encoding

La future représentation binaire doit pouvoir exploiter une chaîne d'encodage de cette famille :

```text
coordonnées WGS84
        ↓
quantification
        ↓
entiers
        ↓
delta encoding
        ↓
ZigZag / Varint ou équivalent
        ↓
compression optionnelle
```

Exemple conceptuel :

```text
48.856612
48.856712
48.856812
```

peut devenir :

```text
48856612
+100
+100
```

La résolution (`scale`) doit être explicitement portée par le format ou le schéma. Elle ne doit jamais être implicite.

### Principe

La quantification est une technique d'encodage, pas une nouvelle représentation métier.

Le pivot interne conserve les coordonnées dans une représentation permettant la précision analytique nécessaire. La quantification intervient lors de la sérialisation ou de la préparation des tuiles.

---

# 10 quater. Codec binaire ≠ conteneur géospatial

Une distinction fondamentale est désormais adoptée :

```text
CODEC
= comment les données sont encodées

CONTENEUR
= comment les données sont organisées, indexées et adressées

TILE SYSTEM
= comment les données sont sélectionnées selon le viewport
```

Protobuf ou FlatBuffers peuvent être étudiés comme **technologies de sérialisation**, mais ne sont pas automatiquement le format ATLAS final.

### Protobuf

Utilisable comme :

- référence d'encodage ;
- prototype rapide ;
- interopérabilité ;
- comparaison de taille/performance ;
- étude des varints et champs empaquetés.

### FlatBuffers

Utilisable comme :

- laboratoire d'accès binaire direct ;
- comparaison des coûts de désérialisation ;
- expérimentation navigateur/mobile ;
- référence pour une lecture à faible allocation.

### Décision

Aucun des deux n'est imposé aujourd'hui comme format propriétaire définitif.

Le format final pourra réutiliser des idées de ces technologies sans devoir leur être identique.

---

# 10 quinquies. Le futur format ATLAS est un conteneur vectoriel tuilé

Le format propriétaire cible n'est pas simplement :

> « un fichier binaire de géométries ».

Il doit être pensé comme un **conteneur géospatial vectoriel tuilé**, capable de conserver un seul fichier logique tout en permettant un accès partiel.

Architecture conceptuelle :

```text
ATLAS FILE
│
├── Header
├── Metadata
├── CRS / quantification
├── Dataset bounds
├── Tile scheme
├── Tile directory / index
│      ├── tile id
│      ├── offset
│      ├── compressed size
│      ├── uncompressed size
│      └── checksum
│
├── Tile 0
│      ├── layers
│      ├── feature index
│      ├── geometry
│      └── attributes
│
├── Tile 1
│      └── ...
│
└── Tile N
```

L'objectif est de permettre, selon le support utilisé :

```text
un seul fichier
      ↓
index des tuiles
      ↓
lecture de quelques blocs
      ↓
décodage partiel
      ↓
render
```

Cela prépare l'usage local, serveur et Web avec un même modèle.

### HTTP et accès distant

Le format doit être conçu de façon compatible avec une future lecture partielle lorsque le support de transport le permet, notamment via des accès par plage (`Range Requests`).

Le moteur ne doit cependant pas dépendre d'HTTP : le même `TileSource` doit pouvoir être local, distant, mémoire ou fourni par une archive.

---

# 10 sexies. Un seul modèle logique, plusieurs représentations

Décision de principe :

```text
                 MODÈLE LOGIQUE ATLAS
                         │
          ┌──────────────┼──────────────┐
          ↓              ↓              ↓
       Texte          Binaire        Tuiles
      debug/test       codec        conteneur
          │              │              │
          └──────────────┼──────────────┘
                         ↓
                   Pivot moteur
```

Il ne doit pas exister un « modèle GeoJSON », un « modèle MVT » et un « modèle ATLAS » séparés dans le cœur du moteur.

Les formats sont des représentations externes du même contrat logique.

---

# 11. Système de tuiles universel

Le système de tuiles devient une abstraction indépendante du format.

Principe :

```text
Tile Scheme
    +
Tile Source
    +
Tile Decoder
    ↓
Pivot
```

Ainsi :

```text
GeoJSON
MVT
PMTiles
Format propriétaire
```

peuvent tous alimenter le même moteur.

---

# 12. Le système de tuiles doit être format-agnostique

Une tuile ne doit pas être synonyme de MVT.

Le moteur doit connaître :

```text
Tile ID
Zoom
X
Y
Bounds
Loading
Cancellation
Cache
Decode
Lifecycle
```

Mais il ne doit pas imposer :

```text
"une tuile = MVT"
```

Cette abstraction prépare directement l'arrivée du format propriétaire.

---

# 13. Architecture cible des tuiles

```text
                    TileManager
                        │
            ┌───────────┼────────────┐
            │           │            │
        TileSource   TileCache   Scheduler
            │
     ┌──────┼───────────┐
     │      │           │
  GeoJSON  MVT     Proprietary
                  Vector Tile
     │      │           │
     └──────┼───────────┘
            ↓
        Tile Decoder
            ↓
     Internal Pivot
```

Le `TileManager` ne doit pas savoir comment les géométries ont été compressées.

---

# 14. Deux modes de consommation des données

Le moteur doit pouvoir fonctionner avec deux stratégies.

## Mode A — Dataset monolithique

```text
un fichier
   ↓
parse
   ↓
index global
   ↓
rendu
```

C'est le mode de **test GeoJSON 100 Mo**.

---

## Mode B — Tuilage

```text
viewport
   ↓
tuiles nécessaires
   ↓
chargement
   ↓
decode
   ↓
cache
   ↓
rendu
```

C'est le mode cible pour les grands volumes.

Le moteur doit être capable de passer d'un mode à l'autre sans changer le renderer.

---

# 15. Interopérabilité internationale

Le format propriétaire ne doit pas créer un enfermement.

La stratégie est :

```text
Standards internationaux
        ⇅
Adapters
        ⇅
Pivot interne
        ⇅
Format propriétaire
```

Cela signifie :

- import GeoJSON ;
- import/export selon les besoins futurs ;
- support MVT ;
- support PMTiles ;
- autres formats si utiles ;
- format propriétaire pour les performances natives.

Le moteur reste donc compatible avec l'écosystème géospatial sans dépendre de celui-ci.

---

# 16. Topologie

La topologie partagée est intéressante pour le futur format propriétaire, particulièrement pour les frontières administratives.

Exemple :

```text
Commune A ───────┐
                 │ frontière partagée
Commune B ───────┘
```

Au lieu de stocker deux fois la même frontière :

```text
A → frontière
B → même frontière
```

le format pourrait stocker :

```text
Arc 381
  ↓
A référence 381
B référence 381
```

Avantages possibles :

- moins de stockage ;
- cohérence géométrique ;
- réduction des doublons ;
- simplification commune ;
- meilleures garanties contre les fissures.

Mais cette décision est **reportée à la conception du format propriétaire**.

Le moteur de Phase 1 n'a pas besoin d'un modèle topologique complet pour être certifié.

---

# 17. Conservation de la géométrie originale

La géométrie source ne doit jamais être détruite par une optimisation de rendu.

Pipeline :

```text
SOURCE ORIGINALE
      │
      ├──→ analysis
      │
      └──→ projection
               ↓
           simplify
               ↓
            clip
               ↓
        tessellation
               ↓
              GPU
```

La simplification et le clipping sont des vues dérivées.

Ils ne modifient jamais la source logique.

---

# 18. Données administratives algériennes

Les communes, daïras et wilayas constituent un cas particulièrement sensible.

Le moteur doit préserver les frontières partagées.

Règle Phase 1 :

> Les polygones administratifs ne sont pas simplifiés indépendamment lorsqu'une simplification peut créer une fissure artificielle.

Cette règle est cohérente avec le choix déjà documenté dans le moteur et la feuille de route. fileciteturn0file0L129-L136

Le futur format propriétaire pourra ensuite exploiter une représentation topologique partagée.

---

# 19. Système de coordonnées

La source de vérité analytique reste :

```text
WGS84 / lon-lat
```

Le rendu cartographique de Phase 1 utilise :

```text
Web Mercator
```

Les calculs géodésiques restent indépendants de l'espace écran/projeté.

Pour les superficies ou mesures nécessitant une conformité officielle, le résultat général doit être explicitement présenté comme une mesure géodésique du moteur et non comme une certification cadastrale.

Une projection locale ou un module CRS supplémentaire pourra être introduit plus tard si un besoin précis le justifie.

---

# 20. Analyse géométrique

Le module :

```text
geo-engine/analysis/
```

reste totalement indépendant du renderer.

Priorité :

```text
distance
bearing
bbox
area
length
centroid
point-in-polygon
nearest-point
```

Puis, uniquement si nécessaire :

```text
buffer
union
intersection
difference
```

La séparation avec `geometry/` est maintenue :

```text
geometry/
→ préparer pour dessiner

analysis/
→ comprendre/calculer la géométrie
```

---

# 21. Sélection et inspection

Le clic devient une chaîne indépendante du rendu :

```text
Pointer
  ↓
Screen → World
  ↓
Spatial index
  ↓
Candidates
  ↓
Exact geometry test
  ↓
Selection
  ↓
Inspector
```

L'état de sélection ne modifie pas les données sources.

---

# 22. Rendu

Le pipeline actuel doit rester un actif architectural.

```text
Pivot
 ↓
Projection
 ↓
Simplification
 ↓
Clipping
 ↓
RenderScene
 ↓
Renderer
```

Le renderer reste interchangeable.

Backends existants :

- Canvas2D ;
- WebGL1 ;
- WebGL2.

WebGPU est différé tant qu'un besoin mesuré ne justifie pas son implémentation.

---

# 23. Détection matérielle et qualité adaptative

Le système existant de détection matérielle, mesure FPS et profil de qualité adaptatif est conservé.

Mais il ne doit pas devenir dépendant du format des données.

Le moteur doit pouvoir dire :

```text
"Cette scène est trop coûteuse"
```

sans savoir si elle vient de :

- GeoJSON ;
- MVT ;
- format propriétaire ;
- PMTiles.

---

# 24. Mémoire : nouvelle contrainte de première classe

La première version de l'ADR mettait surtout l'accent sur le FPS.

Cette révision ajoute la mémoire comme métrique architecturale de premier niveau.

Pour un fichier de 100 Mo :

```text
100 Mo disque
≠
100 Mo mémoire
```

Le moteur doit donc éviter autant que possible :

```text
fichier
→ string géante
→ objet JSON géant
→ copie normalisée
→ buffers projetés
→ buffers tessellés
```

sans raison.

La certification devra identifier les allocations critiques.

Le futur format propriétaire doit précisément être capable de supprimer une partie de ce coût.

---

# 25. Cache

Le cache doit exister à plusieurs niveaux.

```text
HTTP / fichier
      ↓
Source cache
      ↓
Tile cache
      ↓
Decoded data
      ↓
Projected cache
      ↓
Tessellation cache
```

Chaque niveau doit avoir une politique d'invalidation explicite.

Les manifestes/hash existants pourront servir de base à une future persistance locale, par exemple via IndexedDB.

Cette optimisation arrive après la certification fonctionnelle, sauf si la taille des datasets la rend indispensable au test.

---

# 26. Architecture applicative

Le moteur ne dépend pas de l'UI.

```text
PHP / Shell
     ↓
Application
     ↓
Geo Engine
```

ou :

```text
React
  ↓
Geo Engine
```

ou :

```text
DOM natif
  ↓
Geo Engine
```

Toutes ces interfaces doivent pouvoir utiliser le même noyau.

---

# 27. React

React est considéré comme un outil de présentation.

Il ne doit pas devenir une dépendance du domaine géospatial.

Cette séparation est particulièrement importante si le moteur doit ensuite être embarqué dans :

- une application PHP ;
- une PWA ;
- une application desktop ;
- un autre frontend ;
- un environnement sans React.

---

# 28. JavaScript → TypeScript

Le dépôt contient aujourd'hui une base JavaScript fonctionnelle et une branche TypeScript/React en progression.

La décision reste :

> migration progressive, pas réécriture brutale.

Mais l'objectif est désormais explicite :

```text
1 contrat logique
1 comportement
1 suite de tests
1 implémentation canonique à terme
```

Aucune fonctionnalité majeure ne doit être développée deux fois simplement pour entretenir deux moteurs différents.

---

# 29. Bibliothèques externes

Le principe « zéro dépendance runtime du moteur » reste une orientation.

Les bibliothèques externes peuvent cependant servir de :

- référence algorithmique ;
- référence de tests ;
- référence de compatibilité ;
- outil de benchmark ;
- source d'inspiration d'API.

Elles ne deviennent pas automatiquement des dépendances du moteur.

Références utiles :

- Turf / d3-geo pour confronter les calculs ;
- RBush pour comparer un index ;
- earcut pour comparer la triangulation ;
- MapLibre/Mapbox pour comparer les conventions de rendu ;
- OpenLayers pour certaines interactions.

Le critère reste :

> **mesurer avant de remplacer ou d'ajouter.**

---

# 30. Formats standards à conserver

La Phase suivante ne doit pas supprimer :

- GeoJSON ;
- MVT ;
- PMTiles.

Au contraire, ils deviennent des **adaptateurs de compatibilité**.

Le moteur sera ainsi capable de démontrer :

```text
Même moteur
    ↓
GeoJSON
    ↓
MVT
    ↓
PMTiles
    ↓
Format propriétaire
```

avec une architecture commune.

---

# 31. Ce qui devient la cible native

Le format propriétaire est destiné à devenir le **chemin de données optimisé** du moteur.

Architecture cible :

```text
              INTERNATIONAL
        ┌───────────┼────────────┐
        │           │            │
    GeoJSON       MVT         PMTiles
        │           │            │
        └───────────┼────────────┘
                    ↓
              Interop Layer
                    ↓
                 ENGINE
                    ↑
                    │
             Native Format
                    │
             Propriété / local
                    │
          compact + vectoriel
          + tile-aware + versionné
```

Cela permet de concilier :

```text
performance propriétaire
+
compatibilité internationale
```

Le format natif doit cependant rester **optionnel au niveau des adapters** : l'absence du format ATLAS ne doit jamais empêcher le moteur de fonctionner avec les standards supportés.

---

# 31 bis. Protocole de certification et métriques de référence

Le dataset de **1541 communes algériennes** devient le benchmark fonctionnel principal avant la conception du format propriétaire.

Le benchmark doit être reproductible et comparer au minimum :

```text
Source                  Taille
------------------------------------------------
GeoJSON massif          jusqu'à ~100 Mo
MVT                     même couverture, mêmes niveaux
PMTiles                 même couverture, mêmes niveaux
```

Métriques minimales :

| Domaine | Mesures |
|---|---|
| Chargement | temps réseau/I/O, parsing, normalisation, index, premier rendu |
| Mémoire | pic global, pivot, index, caches, buffers GPU lorsque mesurables |
| Rendu | FPS moyen, FPS minimum, frame time, temps de changement de vue |
| Navigation | pan, zoom, zoom maximal, déplacements répétés |
| Interaction | latence de sélection, hit-test, inspection |
| Tuiles | nombre de tuiles actives, temps d'arrivée, cache hit/miss |
| Stabilité | durée de session, chargements successifs, changement de source |

Les scénarios doivent inclure au minimum :

- vue globale de l'Algérie ;
- zoom wilaya ;
- zoom daïra ;
- zoom commune ;
- niveau de détail maximal ;
- déplacement rapide ;
- zoom avant/arrière répété ;
- sélection répétée ;
- chargement à froid ;
- chargement avec cache chaud.

Le benchmark est un **test de capacité du moteur**, et non une validation de GeoJSON comme format final.

---

# 32. Ordre de développement corrigé

## Étape 0 — Socle existant

Conserver et stabiliser :

- projection ;
- caméra ;
- sources existantes ;
- index spatial ;
- clipping ;
- simplification ;
- tessellation ;
- Canvas2D ;
- WebGL1 ;
- WebGL2 ;
- tests actuels.

## Étape 1 — Certification GeoJSON

Objectif :

```text
Algérie
1541 communes
niveau de détail maximal
fichier unique
jusqu'à ~100 Mo
```

Mesurer :

- chargement ;
- parsing ;
- mémoire ;
- index ;
- premier rendu ;
- FPS ;
- navigation ;
- sélection ;
- zoom maximal ;
- stabilité.

## Étape 2 — Analyse

Implémenter les primitives `analysis/`.

## Étape 3 — Inspection

Implémenter :

- picker ;
- selection state ;
- inspector ;
- métriques.

## Étape 4 — Tuilage universel

Stabiliser définitivement :

- TileManager ;
- TileSource ;
- TileCache ;
- lifecycle ;
- cancellation ;
- scheduling ;
- decoder interface.

## Étape 5 — Formats supplémentaires

Ajouter uniquement les formats dont l'interopérabilité apporte une vraie valeur.

GPX/KML/TopoJSON peuvent être ajoutés ici.

## Étape 6 — Certification multi-source

Tester le moteur en utilisant :

```text
GeoJSON
MVT
PMTiles
```

sans modifier le cœur du renderer.

## Étape 7 — Analyse des goulots

Identifier précisément :

- parsing ;
- mémoire ;
- index ;
- projection ;
- tessellation ;
- transfert GPU ;
- rendu ;
- interaction.

## Étape 8 — Conception du format propriétaire

Le format est conçu **uniquement à partir des mesures précédentes**.

Avant de figer le schéma, produire un tableau de décisions :

```text
coût mesuré → problème → technique envisagée → gain mesuré
```

Chaque choix (quantification, delta, dictionnaire, compression, topologie, index, codec) doit être justifié par un besoin observé ou un objectif d'architecture clairement identifié.

## Étape 9 — Intégration du format propriétaire

Le nouveau decoder alimente le même pivot.

## Étape 10 — Optimisation finale

Seulement ensuite :

- R-tree si nécessaire ;
- WebGPU si nécessaire ;
- clustering ;
- cache avancé ;
- simplification topologique ;
- compression spécifique ;
- labels/anti-collision.

---

# 33. Ce qui est explicitement hors scope avant certification

Ne pas commencer prématurément :

- un format propriétaire complet ;
- un protocole réseau complexe ;
- un système topologique complet ;
- un éditeur géométrique ;
- WebGPU complet ;
- un langage de style complexe ;
- un moteur de labels avancé ;
- une compatibilité totale avec une API tierce.

Ces éléments risquent de faire grossir le système avant que ses vrais goulets d'étranglement soient connus.

---

# 34. Phase 2 — édition

Toujours reportée.

Elle pourra traiter :

- déplacement de nœuds ;
- ajout/suppression ;
- snapping ;
- topologie partagée ;
- undo/redo ;
- transactions ;
- conflits ;
- synchronisation ;
- journal d'opérations.

Cette partie doit recevoir un ADR séparé.

---

# 35. Attribution et provenance des données

Les données de test et les données publiées doivent conserver leur provenance et leurs obligations de licence.

La couche applicative doit pouvoir associer à une source :

```text
source id
provider
license
attribution
version
date
checksum
```

Cela devient particulièrement important lorsque le même moteur accepte plusieurs sources internationales.

L'attribution est une propriété de la **source de données**, pas du renderer.

---

# 36. Versionnement

Toutes les couches à long terme doivent pouvoir être versionnées :

```text
Engine API version
Format adapter version
Tile schema version
Proprietary format version
Data version
```

En particulier :

```text
Format propriétaire v1
≠
Format propriétaire v2
```

Le moteur doit pouvoir détecter explicitement une version incompatible plutôt que tenter un décodage incertain.

---

# 37. Observabilité

Le moteur doit disposer d'un mode diagnostic permettant d'exposer :

```text
backend actif
qualité active
FPS
CPU timings
memory estimates
source active
tiles chargées
cache hit/miss
features visibles
features indexées
temps de picking
temps de rendu
```

Le mode diagnostic est essentiel pour transformer les tests de performance en décisions d'architecture.

---

# 38. Definition of Done — certification du moteur

La Phase de certification est réussie lorsque :

- les 1541 communes peuvent être affichées ;
- les limites administratives restent visuellement cohérentes ;
- le moteur supporte un dataset GeoJSON unique pouvant atteindre environ 100 Mo dans l'environnement de test défini ;
- la navigation reste exploitable ;
- le zoom jusqu'au niveau de détail disponible est fonctionnel ;
- les temps de parsing/indexation/rendu sont mesurés ;
- l'utilisation mémoire est documentée ;
- le hit-test fonctionne ;
- l'inspection fonctionne ;
- Canvas2D reste un fallback fonctionnel ;
- WebGL2 est utilisé lorsque disponible ;
- WebGL1 reste une voie de compatibilité ;
- aucun format particulier n'est indispensable au renderer ;
- le même pipeline logique peut recevoir au moins deux sources/formats ;
- les limites des performances sont connues et mesurées.

---

# 39. Definition of Done — format propriétaire

Le format propriétaire ne sera accepté qu'après démonstration qu'il améliore réellement au moins une combinaison significative de :

```text
taille disque
taille réseau
temps de parsing
mémoire
temps d'accès aux tuiles
temps d'affichage
```

Tout gain doit être comparé à :

```text
GeoJSON
MVT
PMTiles
```

sur le même dataset et à charge équivalente.

---

# 40. Décision finale

La stratégie du projet est donc :

```text
          1541 COMMUNES ALGÉRIE
                    │
                    ↓
          GeoJSON de test massif
             jusqu'à ~100 Mo
                    │
                    ↓
             CERTIFICATION
               DU MOTEUR
                    │
                    ↓
          mesure des vrais coûts
                    │
        ┌───────────┼───────────┐
        ↓           ↓           ↓
      moteur      tuilage      analyse
        │
        ↓
  conception raisonnée
  du format propriétaire
        │
        ↓
  format vectoriel compact
  + système de tuiles universel
        │
        ↓
 compatibilité internationale
  via GeoJSON / MVT / PMTiles
```

La décision la plus importante est donc :

> **On ne cherche pas maintenant à créer le meilleur format. On cherche d'abord à prouver ce que le moteur est capable de faire.**

GeoJSON est volontairement utilisé comme **adversaire de test** : suffisamment standard, suffisamment volumineux et suffisamment peu optimisé pour révéler les limites du moteur.

Une fois ces limites connues, le format propriétaire pourra être construit pour éliminer précisément les coûts mesurés — au lieu de reproduire une optimisation théorique.

---

# 41. ADR associés à prévoir

Après cette décision, les prochains ADR devraient être séparés :

```text
ADR-002 — Contrat définitif du TileManager
ADR-003 — Modèle de pivot géospatial et stockage compact
ADR-004 — Politique de cache mémoire/disque
ADR-005 — Architecture du format vectoriel propriétaire
ADR-006 — Encodage / compression / quantification
ADR-007 — Conteneur ATLAS et index des tuiles
ADR-008 — Topologie partagée
ADR-008 — Édition géométrique
ADR-009 — Système de styles
ADR-010 — Labels et anti-collision
```

L'architecture générale peut rester stable pendant que chacun de ces sous-systèmes évolue indépendamment.


# 10. Extension 3D — PolyhedralSurface / TIN

Le pivot interne accepte désormais deux types de surface 3D issus des extensions géospatiales :

```text
PolyhedralSurface
TIN
```

Les coordonnées XYZ sont conservées. Le `TIN` impose une face triangulaire fermée. Le `PolyhedralSurface` conserve une collection de faces polygonales fermées ; le renderer 3D triangule chaque contour externe avant l'envoi GPU.

Le mode de visualisation `AUTO` ne modifie pas la représentation des données : il sélectionne simplement le backend visuel adapté. Une source 3D bascule vers le renderer WebGL2 3D ; une source classique reste sur le pipeline 2D.

# 11. Observabilité du pipeline

Le runtime dispose d'un journal technique structuré par étapes :

```text
BOOT → READ → DECODE → PARSE → PROJECT/INDEX → RENDER → FPS → HEAP
```

Les événements importants sont horodatés avec leur durée, les statistiques de géométrie, les avertissements et, quand le navigateur l'autorise, l'empreinte du tas JavaScript. L'export `atlas-dz-tech-log/v1` est conçu comme un artefact de diagnostic transmissible à un agent IA.

Le Worker en mode compact ne renvoie plus le GeoJSON source complet lorsque le cache projeté suffit, afin d'éviter une duplication inutile de la représentation texte et du pivot sur les gros imports.
