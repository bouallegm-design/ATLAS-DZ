// P0-2 — core/web-mercator.js (standard EPSG:3857)
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebMercatorProjection, EARTH_RADIUS, MAX_MERCATOR_LATITUDE, WORLD_SIZE } from '../geo-engine/core/web-mercator.js';
import { ProjectionError } from '../geo-engine/core/errors.js';

const EPS = 1e-9;

test('valeurs reference EPSG:3857', () => {
  const p = new WebMercatorProjection();
  assert.equal(EARTH_RADIUS, 6378137);
  assert.ok(Math.abs(WORLD_SIZE - 40075016.685578489) < 1e-3);
  const origin = p.forward(0, 0);
  assert.ok(Math.abs(origin.x) < EPS && Math.abs(origin.y) < EPS, 'l\'origine est (0,0)');
  const east = p.forward(180, 0);
  assert.ok(Math.abs(east.x - 20037508.342789244) < 1e-3, 'x(180) = demi-monde');
  assert.ok(Math.abs(east.y) < EPS);
  const west = p.forward(-180, 0);
  assert.ok(Math.abs(west.x + 20037508.342789244) < 1e-3);
});

test('clamp a MAX_MERCATOR_LATITUDE : y(90) = y(85.0511...) = demi-monde', () => {
  const p = new WebMercatorProjection();
  const yMax = p.forward(0, MAX_MERCATOR_LATITUDE).y;
  assert.ok(Math.abs(yMax - 20037508.342789244) < 1e-3, `y max attendu 20037508.34, obtenu ${yMax}`);
  assert.equal(p.forward(0, 90).y, yMax, 'latitude hors clamp plafonnee');
  assert.ok(Math.abs(p.forward(0, -90).y + yMax) < 1e-6, 'latitude sud plafonnee symetriquement');
});

test('roundtrip forward/inverse', () => {
  const p = new WebMercatorProjection();
  for (const [lon, lat] of [[3.05, 36.36], [-8.75, 36.77], [1.62, 36.75], [9.55, 36.32], [0, 0], [179.99, 45]]) {
    const f = p.forward(lon, lat);
    const r = p.inverse(f.x, f.y);
    assert.ok(Math.abs(r.lon - lon) < 1e-9, `lon ${lon}`);
    assert.ok(Math.abs(r.lat - lat) < 1e-9, `lat ${lat}`);
  }
});

test('Coordonnees non finies -> ProjectionError', () => {
  const p = new WebMercatorProjection();
  assert.throws(() => p.forward(NaN, 0), ProjectionError);
  assert.throws(() => p.forward(0, Infinity), ProjectionError);
  assert.throws(() => p.inverse(NaN, 0), ProjectionError);
});
