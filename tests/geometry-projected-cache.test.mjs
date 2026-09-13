// P0-2 — geometry/projected-cache.js (projection + index + serialisation)
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectedFeatureCache } from '../geo-engine/geometry/projected-cache.js';
import { WebMercatorProjection } from '../geo-engine/core/web-mercator.js';

const projection = new WebMercatorProjection();

function sampleCollection() {
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: 'o', properties: { name: 'origine' }, geometry: { type: 'Point', coordinates: [0, 0] } },
      { type: 'Feature', id: 'c', properties: { name: 'carre' }, geometry: { type: 'Polygon', coordinates: [[[10, 10], [20, 10], [20, 20], [10, 20], [10, 10]]] } },
      { type: 'Feature', id: 'n', properties: null, geometry: null },
    ],
  };
}

test('load : features, bounds projetes, geometrie sans null', () => {
  const cache = new ProjectedFeatureCache(projection).load(sampleCollection());
  assert.equal(cache.features.length, 3);
  assert.ok(Number.isFinite(cache.bounds.minX) && Number.isFinite(cache.bounds.maxX), 'bounds depuis les geometries non nulles');
  const origin = projection.forward(0, 0);
  assert.ok(Math.abs(cache.bounds.minX - origin.x) < 1e-6, 'xmin = origine (point le plus ouest/sud)');
  const farCorner = projection.forward(20, 20);
  assert.ok(Math.abs(cache.bounds.maxX - farCorner.x) < 1e-6);
  assert.equal(cache.features.find((f) => f.id === 'n').geometry, null);
  const carre = cache.features.find((f) => f.id === 'c');
  assert.ok(carre.geometry.coordinates.every((ring) => ring.every(([x]) => Number.isFinite(x))), 'coordonnees projetees finies');
});

test('search : viewport projete trouve les bonnes features', () => {
  const cache = new ProjectedFeatureCache(projection).load(sampleCollection());
  const p = projection.forward(15, 15);
  const hits = cache.search({ minX: p.x - 1000, minY: p.y - 1000, maxX: p.x + 1000, maxY: p.y + 1000 });
  assert.deepEqual(hits.map((h) => h.id), ['c']);
  const origin = projection.forward(0, 0);
  const hitsOrigin = cache.search({ minX: origin.x - 1, minY: origin.y - 1, maxX: origin.x + 1, maxY: origin.y + 1 });
  assert.deepEqual(hitsOrigin.map((h) => h.id), ['o']);
  assert.equal(cache.search({ minX: 1e9, minY: 1e9, maxX: 1e9 + 1, maxY: 1e9 + 1 }).length, 0);
});

test('serializeIndex/hydrate : l\'index rehydrate donne les memes resultats', () => {
  const cache = new ProjectedFeatureCache(projection).load(sampleCollection());
  const snapshot = cache.serializeIndex();
  const revived = new ProjectedFeatureCache(projection);
  revived.hydrate(cache.features, snapshot);
  assert.equal(revived.features.length, 3);
  const p = projection.forward(15, 15);
  assert.deepEqual(revived.search({ minX: p.x - 1000, minY: p.y - 1000, maxX: p.x + 1000, maxY: p.y + 1000 }).map((h) => h.id), ['c']);
  assert.ok(Number.isFinite(revived.bounds.minX));
});

test('retainSourceGeometry: false conserve properties/id sans geometrie', () => {
  const cache = new ProjectedFeatureCache(projection).load(sampleCollection(), { retainSourceGeometry: false });
  const carre = cache.features.find((f) => f.id === 'c');
  assert.equal(carre.feature.geometry, null);
  assert.equal(carre.feature.properties.name, 'carre');
  assert.equal(carre.geometry.coordinates.length, 1, 'la geometrie projetee reste dispo');
});

test('load reinitialise et incremente la version', () => {
  const cache = new ProjectedFeatureCache(projection);
  const v0 = cache.version;
  cache.load(sampleCollection());
  assert.equal(cache.version, v0 + 1);
  cache.load(sampleCollection());
  assert.equal(cache.version, v0 + 2);
  assert.equal(cache.features.length, 3);
});
