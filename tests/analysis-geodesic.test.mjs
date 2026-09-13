// P2 — analysis/geodesic.js + point-in-polygon.js (valeurs or geodesiques)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEAN_EARTH_RADIUS, haversineDistance, lineLengthMeters, multiLineLengthMeters,
  signedSphericalAreaM2, polygonAreaM2, multiPolygonAreaM2, polygonCentroid, geometryAnalysis,
} from '../geo-engine/analysis/geodesic.js';
import { pointInPolygon, pointInGeometry } from '../geo-engine/analysis/point-in-polygon.js';

const REL = (a, b) => Math.abs(a - b) / Math.max(1e-12, Math.abs(b));
const ONE_DEG_ARC = (Math.PI / 180) * MEAN_EARTH_RADIUS; // longueur exacte d'un degre d'arc (sphere)

test('haversine : degre de meridien et degre d\'equateur', () => {
  assert.ok(REL(haversineDistance(0, 0, 0, 1), ONE_DEG_ARC) < 1e-9, '1 degre de latitude = arc exact');
  assert.ok(REL(haversineDistance(0, 0, 1, 0), ONE_DEG_ARC) < 1e-9, '1 degre de longitude sur l\'equateur');
  assert.equal(haversineDistance(3.05, 36.36, 3.05, 36.36), 0, 'distance nulle a soi-meme');
  assert.ok(REL(haversineDistance(0, 0, 0, 180), Math.PI * MEAN_EARTH_RADIUS) < 1e-9, 'antipode = demi-circonfERENCE');
  // signature (lon, lat) — comme GeoJSON et comme WebMercatorProjection.forward
  const ab = haversineDistance(6.6147, 36.3650, 3.0588, 36.7538); // Constantine -> Alger
  const ba = haversineDistance(3.0588, 36.7538, 6.6147, 36.3650);
  assert.equal(ab, ba, 'symetrie');
  assert.ok(ab > 310e3 && ab < 330e3, `Constantine-Alger dans [310,330] km (obtenu ${ab / 1000} km)`);
});

test('lineLength / multiLineLength', () => {
  const line = [[0, 0], [1, 0], [2, 0]];
  assert.ok(REL(lineLengthMeters(line), 2 * ONE_DEG_ARC) < 1e-9);
  assert.ok(REL(multiLineLengthMeters([line, [[0, 10], [0, 11]]]), 3 * ONE_DEG_ARC) < 1e-9);
  assert.equal(lineLengthMeters([[0, 0], [0, 0]]), 0);
});

const SQUARE_1EQUATOR = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]; // carre 1deg CCW a l'equateur
const FLAT_1DEG = MEAN_EARTH_RADIUS ** 2 * (Math.PI / 180) ** 2; // approximation plane

test('signedSphericalArea : signe CCW/CW et valeur du carre 1deg', () => {
  const ccw = signedSphericalAreaM2(SQUARE_1EQUATOR);
  const cw = signedSphericalAreaM2(SQUARE_1EQUATOR.slice().reverse());
  assert.ok(ccw > 0, 'CCW positif');
  assert.ok(cw < 0, 'CW negatif');
  assert.ok(REL(ccw, -cw) < 1e-12);
  assert.ok(REL(ccw, FLAT_1DEG) < 0.002, `carre 1deg a l'equateur ~ ${FLAT_1DEG} m² (rel < 0.2%)`);
  assert.equal(signedSphericalAreaM2([[0, 0], [1, 1]]), 0, 'moins de 3 sommets : 0');
});

test('polygonAreaM2 : exterieur + trou (winding normalise)', () => {
  const outer = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]; // 2deg x 2deg CCW
  const hole = [[0.5, 0.5], [0.5, 1.5], [1.5, 1.5], [1.5, 0.5], [0.5, 0.5]]; // 1deg x 1deg CW
  const expected = Math.abs(signedSphericalAreaM2(outer)) - Math.abs(signedSphericalAreaM2(hole));
  assert.ok(REL(polygonAreaM2([outer, hole]), expected) < 1e-12, 'aire = exterieur - trou');
  assert.ok(REL(expected, 3 * FLAT_1DEG) < 0.003, '4 degres² - 1 degre² = 3 degres² (approx plan)');
  assert.ok(REL(multiPolygonAreaM2([[outer], [[10, 10], [11, 10], [11, 11], [10, 11], [10, 10]]]),
    expected + FLAT_1DEG) < 0.003, 'MultiPolygon : somme des polygones');
});

test('polygonCentroid : carre symetrique et triangle (exact)', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const c = polygonCentroid(square);
  assert.ok(REL(c.lon, 5) < 1e-9 && REL(c.lat, 5) < 1e-9, 'centre du carre');
  const triangle = [[0, 0], [2, 0], [0, 2], [0, 0]];
  const t = polygonCentroid(triangle);
  assert.ok(REL(t.lon, 2 / 3) < 1e-9 && REL(t.lat, 2 / 3) < 1e-9, 'centroide du triangle = moyenne des sommets');
  assert.equal(polygonCentroid([[0, 0], [1, 1]]), null);
  // Centroide de Constantine (bbox 6.2-7.2E, 36.1-36.6N) : dans la bbox
  const constantine = [[6.2, 36.1], [7.2, 36.1], [7.2, 36.6], [6.2, 36.6], [6.2, 36.1]];
  const k = polygonCentroid(constantine);
  assert.ok(k.lon > 6.2 && k.lon < 7.2 && k.lat > 36.1 && k.lat < 36.6);
});

test('pointInPolygon : exterieur, trou, hors', () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [4, 6], [6, 6], [6, 4], [4, 4]]; // CW
  assert.ok(pointInPolygon([2, 2], [outer, hole]), 'dans le polygone (hors du trou)');
  assert.ok(!pointInPolygon([5, 5], [outer, hole]), 'point a l\'interieur du trou -> false');
  assert.ok(!pointInPolygon([20, 5], [outer, hole]), 'hors polygone -> false');
  assert.ok(pointInPolygon([5, 5], [outer]), 'sans le trou -> true');
  assert.ok(pointInPolygon([0.5, 0.5], [outer]), 'pres d\'un sommet -> true');
  assert.ok(!pointInPolygon([5, 5], []), 'aucun anneau -> false');
});

test('pointInGeometry : dispatch par type', () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [4, 6], [6, 6], [6, 4], [4, 4]];
  assert.ok(pointInGeometry([2, 2], { type: 'Polygon', coordinates: [outer, hole] }));
  assert.ok(!pointInGeometry([20, 5], { type: 'Polygon', coordinates: [outer] }));
  assert.ok(pointInGeometry([5, 5], { type: 'MultiPolygon', coordinates: [[outer]] }));
  assert.ok(!pointInGeometry([5, 5], { type: 'MultiPolygon', coordinates: [[[100, 100], [110, 100], [110, 110], [100, 110], [100, 100]]] }));
  assert.ok(pointInGeometry([5, 5], { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [1, 1] }, { type: 'Polygon', coordinates: [outer] }] }));
  assert.ok(!pointInGeometry([5, 5], { type: 'Point', coordinates: [5, 5] }), 'un Point n a pas de surface');
  assert.ok(!pointInGeometry([5, 5], { type: 'LineString', coordinates: [[0, 0], [10, 0]] }));
  assert.ok(!pointInGeometry([5, 5], null));
});

test('geometryAnalysis : dispatch complet', () => {
  const a = geometryAnalysis({ type: 'LineString', coordinates: [[0, 0], [1, 0]] });
  assert.ok(REL(a.lengthM, ONE_DEG_ARC) < 1e-9 && a.areaM2 === undefined);
  const p = geometryAnalysis({ type: 'Polygon', coordinates: [SQUARE_1EQUATOR] });
  assert.ok(REL(p.areaM2, FLAT_1DEG) < 0.002);
  assert.ok(REL(p.perimeterM, 4 * ONE_DEG_ARC) < 0.002, 'perimetre du carre (4 cotes, le cote nord est legerement plus court)');
  assert.ok(p.centroid && REL(p.centroid.lon, 0.5) < 1e-9 && REL(p.centroid.lat, 0.5) < 1e-9);
  // MultiPolygon = [ polygon, ... ] ; polygon = [ anneau, ... ] ; anneau = [ positions, ... ]
  const ringEst = [[10, 0], [11, 0], [11, 1], [10, 1], [10, 0]];
  const mp = geometryAnalysis({ type: 'MultiPolygon', coordinates: [[SQUARE_1EQUATOR], [ringEst]] });
  assert.ok(REL(mp.areaM2, 2 * FLAT_1DEG) < 0.003);
  assert.ok(mp.centroid && mp.centroid.lon > 5, 'centroide masse de 2 polygones equidistantes ~ 5.5');
  assert.equal(geometryAnalysis({ type: 'Point', coordinates: [0, 0] }), null);
  assert.equal(geometryAnalysis(null), null);
});
