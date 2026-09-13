// P0-1 — Non-regression test: GeoJSONSource re-typing (Polygon <-> MultiPolygon).
//
// Le dossier tests/ est hors runtime: il n'est jamais charge par index.php
// (regle R8 de la feuille de route). Execution: `node --test tests/`
// depuis la racine du depot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GeoJSONSource } from '../plugins/geojson/geojson-source.js';

// Anneaux fermes, aires non nulles, disjoints par bbox.
const RING_A = [[-2, 0], [-1, 0], [-1, 1], [-2, 1], [-2, 0]];
const RING_B = [[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]];
const RING_C = [[-1, 0], [0, 0], [0, 1], [-1, 1], [-1, 0]];

// Meme configuration que l'application (assets/js/app.js, sourceOptions).
const makeSource = () => new GeoJSONSource({
  mode: 'safe', maxDepth: 32, maxPositions: 10_000_000, maxWarnings: 500,
  normalizeWinding: true, repairRings: true, repairPolygons: true,
});

test('P0-1: un Polygon aux coordonnees profondeur 4 devient un MultiPolygon typé', () => {
  const input = {
    type: 'FeatureCollection',
    features: [
      // Profondeur 4 = forme de MultiPolygon declaree a tort comme Polygon.
      { type: 'Feature', properties: { name: 'retype' }, geometry: { type: 'Polygon', coordinates: [[RING_A], [RING_B]] } },
    ],
  };
  const parsed = makeSource().parse(JSON.stringify(input));
  const geometry = parsed.data.features[0].geometry;
  assert.equal(geometry.type, 'MultiPolygon', 'le type retape doit etre MultiPolygon (bug P0-1: il etait undefined)');
  assert.equal(geometry.coordinates.length, 2, 'les deux polygones disjoints sont conserves');
  assert.deepEqual(geometry.coordinates[0], [RING_A]);
  assert.deepEqual(geometry.coordinates[1], [RING_B]);
  assert.equal(parsed.stats.retypedGeometries, 1);
  assert.ok(parsed.warnings.some((w) => w.code === 'GEOMETRY_TYPE_REPAIRED'), 'l\'avertissement explicite est emis');
});

test('inverse: un MultiPolygon aux coordonnees profondeur 3 devient un Polygon typé', () => {
  const input = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: null, geometry: { type: 'MultiPolygon', coordinates: [RING_C] } },
    ],
  };
  const parsed = makeSource().parse(JSON.stringify(input));
  const geometry = parsed.data.features[0].geometry;
  assert.equal(geometry.type, 'Polygon');
  assert.equal(geometry.coordinates.length, 1, 'un seul anneau conserve');
  assert.equal(parsed.stats.retypedGeometries, 1);
});

test('les geometries correctement typées passent sans re-typage', () => {
  const input = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: null, geometry: { type: 'Polygon', coordinates: [RING_A] } },
      { type: 'Feature', properties: null, geometry: { type: 'MultiPolygon', coordinates: [[RING_A], [RING_B]] } },
    ],
  };
  const parsed = makeSource().parse(JSON.stringify(input));
  assert.equal(parsed.data.features[0].geometry.type, 'Polygon');
  assert.equal(parsed.data.features[1].geometry.type, 'MultiPolygon');
  assert.equal(parsed.data.features[1].geometry.coordinates.length, 2);
  assert.equal(parsed.stats.retypedGeometries, 0, 'aucun re-typage attendu');
  assert.ok(!parsed.warnings.some((w) => w.code === 'GEOMETRY_TYPE_REPAIRED'));
});

test('le resultat retape est dispatchable par le moteur de rendu (type connu)', () => {
  // Contrat en aval: scene.js#primitiveType() ne rend que Point/MultiPoint/
  // LineString/MultiLineString/Polygon/MultiPolygon. Le type retape doit y figurer.
  const primitiveType = (type) => {
    if (type === 'Point' || type === 'MultiPoint') return 'circle';
    if (type === 'LineString' || type === 'MultiLineString') return 'line';
    if (type === 'Polygon' || type === 'MultiPolygon') return 'polygon';
    return null;
  };
  const input = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: null, geometry: { type: 'Polygon', coordinates: [[RING_A], [RING_B]] } },
    ],
  };
  const parsed = makeSource().parse(JSON.stringify(input));
  assert.equal(primitiveType(parsed.data.features[0].geometry.type), 'polygon',
    'sans ce correctif, type undefined -> primitiveType null -> feature silencieusement perdue');
});
