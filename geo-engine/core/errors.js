export class GeoEngineError extends Error {
  constructor(message, context = {}) {
    super(message);
    this.name = new.target.name;
    this.context = context;
  }
}

export class GeoJSONParseError extends GeoEngineError {}
export class GeoJSONValidationError extends GeoEngineError {}
export class ProjectionError extends GeoEngineError {}
export class RendererError extends GeoEngineError {}