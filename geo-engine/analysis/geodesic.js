// P2 — Analyse geodesique minimale (distance, longueur, aire, centroide).
//
// Independant de Web Mercator : tous les calculs s'effectuent en lon/lat
// sur une sphere de rayon moyen WGS84 (ADR S19 : la mesure du moteur est
// une estimation geodesique, pas une certification cadastrale).
const SEMI_MAJOR = 6378137;
const SEMI_MINOR = 6356752.3142451793;
export const MEAN_EARTH_RADIUS = (2 * SEMI_MAJOR + SEMI_MINOR) / 3; // 6371008.7714244095 m

const rad = (degrees) => degrees * Math.PI / 180;
const deg = (radians) => radians * 180 / Math.PI;

/** Distance de grand cercle (formule de Haversine), en metres. */
export function haversineDistance(lon1, lat1, lon2, lat2) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * MEAN_EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Longueur d'une ligne (tableau de positions [lon, lat]), en metres. */
export function lineLengthMeters(positions) {
  let total = 0;
  for (let i = 1; i < positions.length; i += 1) {
    total += haversineDistance(positions[i - 1][0], positions[i - 1][1], positions[i][0], positions[i][1]);
  }
  return total;
}

/** Longueur d'un MultiLineString, en metres. */
export function multiLineLengthMeters(positions) {
  return positions.reduce((sum, line) => sum + lineLengthMeters(line), 0);
}

/**
 * Aire spherique SIGNEE d'un anneau (formule shoelace geodesique), en m².
 * Positive si l'anneau est CCW (convention GeoJSON apres normalizeGeometryWinding),
 * negative si CW. Precision pratique : bonne a quelques milliemes pres pour
 * des surfaces inferieures a ~10 000 km² (plus au-dela, la sphere devient
 * l'hypothese limitante, pas le calcul).
 */
export function signedSphericalAreaM2(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const r2 = MEAN_EARTH_RADIUS ** 2;
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    sum += rad(lon2 - lon1) * (2 + Math.sin(rad(lat1)) + Math.sin(rad(lat2)));
  }
  return -(r2 * sum) / 2;
}

/**
 * Aire d'un polygone (tableau d'anneaux [exterieur CCW, trous CW...]), en m².
 * Precondition : winding normalise (GeoJSONSource normalizeWinding).
 */
export function polygonAreaM2(rings) {
  return Math.abs(rings.reduce((sum, ring) => sum + signedSphericalAreaM2(ring), 0));
}

/** Aire d'un MultiPolygon, en m². */
export function multiPolygonAreaM2(polygons) {
  return polygons.reduce((sum, rings) => sum + polygonAreaM2(rings), 0);
}

/**
 * Centroide d'un anneau (lon/lat), approximation equirectangulaire —
 * exacte a la precision flottante pour les triangles, exacte en pratique
 * pour des surfaces de taille administrative (<< ~1000 km de cote).
 */
export function polygonCentroid(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let meanLat = 0;
  for (const [, lat] of ring) meanLat += lat;
  meanLat /= ring.length;
  const kx = Math.cos(rad(meanLat));
  let x = 0; let y = 0; let area2 = 0;
  const n = ring.length;
  for (let i = 0; i < n; i += 1) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % n];
    const x1 = rad(lon1) * kx; const y1 = rad(lat1);
    const x2 = rad(lon2) * kx; const y2 = rad(lat2);
    const cross = x1 * y2 - x2 * y1;
    x += (x1 + x2) * cross;
    y += (y1 + y2) * cross;
    area2 += cross;
  }
  if (Math.abs(area2) < 1e-15) {
    let cx = 0; let cy = 0;
    for (const [lon, lat] of ring) { cx += lon; cy += lat; }
    return { lon: cx / n, lat: cy / n };
  }
  return { lon: deg(x / (3 * area2)) / kx, lat: deg(y / (3 * area2)) };
}

/**
 * Analyse geometrique d'une geometrie GeoJSON (lon/lat) :
 * { lengthM?, perimeterM?, areaM2?, centroid? } selon le type.
 * Retourne null si rien n'est applicable.
 */
export function geometryAnalysis(geometry) {
  if (!geometry) return null;
  switch (geometry.type) {
    case 'LineString':
      return { lengthM: lineLengthMeters(geometry.coordinates) };
    case 'MultiLineString':
      return { lengthM: multiLineLengthMeters(geometry.coordinates) };
    case 'Polygon': {
      const rings = geometry.coordinates;
      if (!rings?.length) return null;
      return {
        areaM2: polygonAreaM2(rings),
        perimeterM: lineLengthMeters(rings[0]),
        centroid: polygonCentroid(rings[0]),
      };
    }
    case 'MultiPolygon': {
      const polygons = geometry.coordinates;
      if (!polygons?.length) return null;
      let area = 0; let perimeter = 0;
      let cx = 0; let cy = 0; let weight = 0;
      for (const rings of polygons) {
        const a = polygonAreaM2(rings);
        area += a;
        perimeter += lineLengthMeters(rings[0]);
        const centroid = polygonCentroid(rings[0]);
        if (centroid) { cx += centroid.lon * a; cy += centroid.lat * a; weight += a; }
      }
      return { areaM2: area, perimeterM: perimeter, centroid: weight > 0 ? { lon: cx / weight, lat: cy / weight } : null };
    }
    case 'GeometryCollection': {
      const parts = geometry.geometries.map(geometryAnalysis).filter(Boolean);
      if (!parts.length) return null;
      const merge = {};
      for (const part of parts) {
        for (const key of Object.keys(part)) {
          if (key === 'centroid') continue;
          merge[key] = (merge[key] ?? 0) + part[key];
        }
      }
      return merge;
    }
    default:
      return null;
  }
}
