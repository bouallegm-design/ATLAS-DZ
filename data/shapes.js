// Catalogue local 2D charge par defaut au demarrage.
// Les quatre dernieres features forment un mini reseau routier volontairement
// partage : elles servent a verifier les jonctions, les points d'attache du
// giratoire et le deplacement de sommets avant d'importer une source reelle.
export const SHAPES = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Point', kind: 'shape', shape: 'Point' }, geometry: { type: 'Point', coordinates: [3, 36] } },
    { type: 'Feature', properties: { name: 'MultiPoint', kind: 'city', shape: 'MultiPoint' }, geometry: { type: 'MultiPoint', coordinates: [[-7, 40], [-3, 41], [1, 40], [5, 41], [9, 40]] } },
    { type: 'Feature', properties: { name: 'LineString', kind: 'route', shape: 'LineString', routeClass: 'route-nationale' }, geometry: { type: 'LineString', coordinates: [[-10, 33], [-6, 35], [-2, 34], [2, 36], [6, 34], [10, 35]] } },
    { type: 'Feature', properties: { name: 'MultiLineString', kind: 'route', shape: 'MultiLineString', routeClass: 'route-wilaya' }, geometry: { type: 'MultiLineString', coordinates: [[[-10, 29], [-6, 31], [-2, 30], [2, 31]], [[2, 31], [6, 29], [10, 31]], [[-8, 27], [-4, 25], [0, 27], [4, 25], [8, 27]]] } },
    { type: 'Feature', properties: { name: 'Polygon avec trou', kind: 'country', shape: 'Polygon' }, geometry: { type: 'Polygon', coordinates: [[[-10, 22], [-1, 22], [-1, 28], [-10, 28], [-10, 22]], [[-8, 24], [-8, 26], [-3, 26], [-3, 24], [-8, 24]]] } },
    { type: 'Feature', properties: { name: 'MultiPolygon', kind: 'country', shape: 'MultiPolygon' }, geometry: { type: 'MultiPolygon', coordinates: [[[[-8, 36], [-4, 36], [-4, 40], [-8, 40], [-8, 36]]], [[[1, 38], [5, 38], [5, 42], [1, 42], [1, 38]]], [[[7, 33], [11, 33], [11, 37], [7, 37], [7, 33]]]] } },
    { type: 'Feature', properties: { name: 'GeometryCollection', kind: 'shape', shape: 'GeometryCollection' }, geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [0, 29] }, { type: 'LineString', coordinates: [[-1, 30], [0, 32], [1, 30]] }, { type: 'Polygon', coordinates: [[[2, 22], [8, 22], [8, 26], [2, 26], [2, 22]]] }] } },
    { type: 'Feature', properties: { name: 'Carrefour test — axe est/ouest', kind: 'route', source: 'demo', routeClass: 'primary', highway: 'primary' }, geometry: { type: 'LineString', coordinates: [[-2, 34], [2.55, 34], [3.45, 34], [8, 34]] } },
    { type: 'Feature', properties: { name: 'Carrefour test — axe nord/sud', kind: 'route', source: 'demo', routeClass: 'secondary', highway: 'secondary' }, geometry: { type: 'LineString', coordinates: [[3, 29], [3, 33.5], [3, 34.5], [3, 40]] } },
    { type: 'Feature', properties: { name: 'Accès diagonal au giratoire', kind: 'route', source: 'demo', routeClass: 'route', highway: 'tertiary' }, geometry: { type: 'LineString', coordinates: [[-1, 31], [0.8, 32], [2.682, 33.682]] } },
    { type: 'Feature', properties: { name: 'Rond-point de démonstration', kind: 'route', source: 'demo', routeClass: 'route', highway: 'primary', junction: 'roundabout', roundabout: true }, geometry: { type: 'LineString', coordinates: [[3, 34.5], [3.318, 34.318], [3.45, 34], [3.318, 33.682], [3, 33.5], [2.682, 33.682], [2.55, 34], [2.682, 34.318], [3, 34.5]] } },
  ],
};
