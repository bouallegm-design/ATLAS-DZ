import { ProjectionError } from './errors.js';

export const EARTH_RADIUS = 6378137;
export const MAX_MERCATOR_LATITUDE = 85.0511287798066;
export const WORLD_SIZE = 2 * Math.PI * EARTH_RADIUS;

const radians = (degrees) => degrees * Math.PI / 180;
const degrees = (value) => value * 180 / Math.PI;

export class WebMercatorProjection {
  forward(lon, lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new ProjectionError('Coordonnees non finies', { lon, lat });
    const safeLat = Math.max(-MAX_MERCATOR_LATITUDE, Math.min(MAX_MERCATOR_LATITUDE, lat));
    return {
      x: EARTH_RADIUS * radians(lon),
      y: EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + radians(safeLat) / 2)),
    };
  }

  inverse(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ProjectionError('Coordonnees projetees non finies', { x, y });
    return { lon: degrees(x / EARTH_RADIUS), lat: degrees(2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) };
  }
}