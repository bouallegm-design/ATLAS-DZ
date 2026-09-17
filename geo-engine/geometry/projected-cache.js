import { createBBox, expandBBox, mergeBBox } from '../core/bbox.js';
import { geometryPositionGroups } from '../core/geometry.js';
import { GridSpatialIndex } from '../spatial/grid-index.js';

function mapPositions(value, depth, projection, bounds) {
  if (depth === 0) {
    const point = projection.forward(value[0], value[1]);
    expandBBox(bounds, point.x, point.y);
    return value.length > 2 ? [point.x, point.y, ...value.slice(2)] : [point.x, point.y];
  }
  return value.map((item) => mapPositions(item, depth - 1, projection, bounds));
}

const DEPTH = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3, PolyhedralSurface: 3, TIN: 3 };

function projectGeometry(geometry, projection, bounds) {
  if (geometry.type === 'GeometryCollection') {
    return { type: geometry.type, geometries: geometry.geometries.map((child) => projectGeometry(child, projection, bounds)) };
  }
  return { type: geometry.type, coordinates: mapPositions(geometry.coordinates, DEPTH[geometry.type], projection, bounds) };
}

export class ProjectedFeatureCache {
  constructor(projection, options = {}) {
    this.projection = projection;
    this.cellSize = options.cellSize ?? 250000;
    this.version = 0;
    this.clear();
  }

  load(collection, options = {}) {
    this.clear();
    const retainSourceGeometry = options.retainSourceGeometry !== false;
    this.features = collection.features.map((feature, index) => {
      const bbox = createBBox();
      const geometry = feature.geometry ? projectGeometry(feature.geometry, this.projection, bbox) : null;
      const sourceFeature = retainSourceGeometry ? feature : { type: 'Feature', ...(feature.id !== undefined ? { id: feature.id } : {}), properties: feature.properties ?? null, geometry: null };
      const item = { id: feature.id ?? index, feature: sourceFeature, geometry, bbox };
      if (geometry && Number.isFinite(bbox.minX)) {
        mergeBBox(this.bounds, bbox);
        this.index.insert(item);
      }
      return item;
    });
    this.version += 1;
    return this;
  }

  search(bounds) { return this.index.search(bounds); }
  serializeIndex() { return this.index.serialize(this.features); }
  hydrate(features, serializedIndex) {
    this.bounds = createBBox();
    this.features = features;
    features.forEach((item) => {
      if (item.geometry && Number.isFinite(item.bbox?.minX)) mergeBBox(this.bounds, item.bbox);
    });
    this.index = GridSpatialIndex.hydrate(serializedIndex, features);
    this.version += 1;
    return this;
  }

  /** Recompute bounds and the spatial index after an in-place vertex edit. */
  reindex() {
    this.bounds = createBBox();
    this.index = new GridSpatialIndex({ cellSize: this.cellSize });
    this.features.forEach((item) => {
      if (!item.geometry) return;
      const bbox = createBBox();
      for (const group of geometryPositionGroups(item.geometry)) {
        for (const path of group) {
          for (const point of path) {
            if (point && Number.isFinite(point[0]) && Number.isFinite(point[1])) expandBBox(bbox, point[0], point[1]);
          }
        }
      }
      item.bbox = bbox;
      if (Number.isFinite(bbox.minX)) {
        mergeBBox(this.bounds, bbox);
        this.index.insert(item);
      }
    });
    this.version += 1;
    return this;
  }

  clear() {
    this.features = [];
    this.bounds = createBBox();
    this.index = new GridSpatialIndex({ cellSize: this.cellSize });
  }
}