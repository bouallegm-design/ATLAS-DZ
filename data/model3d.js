// Modele local de test 3D charge uniquement lors du passage en mode 3D.
export const MODEL_3D = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: { name: 'Pyramide 3D', kind: 'surface3d', shape: 'PolyhedralSurface', elevation: 'relative' },
    geometry: {
      type: 'PolyhedralSurface',
      coordinates: [
        [[[1, 34, 0], [3, 34, 0], [3, 36, 0], [1, 36, 0], [1, 34, 0]]],
        [[[1, 34, 0], [3, 34, 0], [2, 35, 2.6], [1, 34, 0]]],
        [[[3, 34, 0], [3, 36, 0], [2, 35, 2.6], [3, 34, 0]]],
        [[[3, 36, 0], [1, 36, 0], [2, 35, 2.6], [3, 36, 0]]],
        [[[1, 36, 0], [1, 34, 0], [2, 35, 2.6], [1, 36, 0]]],
      ],
    },
  }],
};
