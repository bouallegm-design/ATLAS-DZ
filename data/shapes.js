// Catalogue local 2D charge par defaut au demarrage.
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
  ],
};
