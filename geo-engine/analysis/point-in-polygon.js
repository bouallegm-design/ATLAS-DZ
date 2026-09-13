// P2 — Point-in-polygone PUBLIC (re-exposition du test interne de ring-topology.js).
import { pointInRing } from '../geometry/ring-topology.js';

/**
 * Test d'appartenance a un polygone (anneaux [exterieur, trous...]).
 * True si le point est dans l'exterieur ET hors de tous les trous.
 * Un point sur un segment est considere dans l'anneau (comportement
 * interne existant, conserve pour la coherence du hit-test).
 */
export function pointInPolygon(point, rings) {
  if (!Array.isArray(rings) || !rings.length) return false;
  if (!pointInRing(point, rings[0])) return false;
  return !rings.slice(1).some((hole) => pointInRing(point, hole));
}

/**
 * Test d'appartenance a une geometrie GeoJSON (lon/lat).
 * Point/LineString retournent toujours false (pas de surface).
 */
export function pointInGeometry(point, geometry) {
  if (!geometry) return false;
  switch (geometry.type) {
    case 'Polygon':
      return pointInPolygon(point, geometry.coordinates);
    case 'MultiPolygon':
      return geometry.coordinates.some((rings) => pointInPolygon(point, rings));
    case 'GeometryCollection':
      return geometry.geometries.some((child) => pointInGeometry(point, child));
    default:
      return false;
  }
}
