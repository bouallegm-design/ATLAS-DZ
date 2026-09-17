import { Camera, GeoEngineError, ProjectedFeatureCache, WebMercatorProjection } from '../../geo-engine/core/index.js?v=20260917-atlas';
import { GeoJSONSource } from '../../plugins/geojson/geojson-source.js?v=20260917-atlas';
import { GeoJSONWorkerClient } from '../../plugins/geojson/geojson-worker-client.js?v=20260917-atlas';
import { CanvasRenderer } from '../../plugins/canvas/canvas-renderer.js';
import { PointerNavigation } from '../../plugins/interaction/pointer-navigation.js';
import { OrbitNavigation3D } from '../../plugins/interaction/orbit-navigation-3d.js';
import { RenderScheduler } from '../../geo-engine/render/render-scheduler.js';
import { WebGL1Renderer } from '../../geo-engine/render/webgl1/webgl1-renderer.js';
import { WebGL2Renderer } from '../../geo-engine/render/webgl2/webgl2-renderer.js';
import { WebGL3DRenderer } from '../../geo-engine/render/webgl2/webgl3d-renderer.js';
import { WebGPU3DRenderer } from '../../geo-engine/render/webgpu/webgpu3d-renderer.js';
import { detectCapabilities } from '../../geo-engine/capabilities/detect.js';
import { backendCandidates } from '../../geo-engine/capabilities/select-backend.js';
import { changeQualityTier, initialQualityProfile } from '../../geo-engine/capabilities/quality-profile.js';
import { FpsMonitor } from '../../geo-engine/capabilities/fps-monitor.js';
import { geometryPositionGroups } from '../../geo-engine/core/geometry.js';
import { collectionGeometrySummary } from '../../geo-engine/geometry/inspect.js';
import { collectEditableVertices } from '../../geo-engine/geometry/linework.js';
import { SHAPES } from '../../data/shapes.js';
import { MODEL_3D } from '../../data/model3d.js';
import { build3DScene, buildScene } from './scene.js';
import { TechnicalTelemetry } from './telemetry.js';

const telemetry = new TechnicalTelemetry({ version: '1.3.0', runtime: navigator.userAgent, memoryApi: Boolean(performance.memory) });
const elements = {
  map: document.querySelector('#map'), canvas: document.querySelector('#map-canvas'), zoom: document.querySelector('#zoom-value'),
  lon: document.querySelector('#cursor-lon'), lat: document.querySelector('#cursor-lat'), file: document.querySelector('#geojson-file'),
  message: document.querySelector('#source-message'), details: document.querySelector('#source-details'), status: document.querySelector('#status-dot'),
  readout: document.querySelector('#feature-readout'), rank: document.querySelector('#feature-rank'), name: document.querySelector('#feature-name'), type: document.querySelector('#feature-type'),
  inspector: document.querySelector('#feature-inspector'), inspectorId: document.querySelector('#inspector-id'), inspectorName: document.querySelector('#inspector-name'),
  inspectorShape: document.querySelector('#inspector-shape'), inspectorGeometry: document.querySelector('#inspector-geometry'), inspectorPositions: document.querySelector('#inspector-positions'),
  inspectorBounds: document.querySelector('#inspector-bounds'), inspectorProperties: document.querySelector('#inspector-properties'), backend: document.querySelector('#backend-status'), geometryStatus: document.querySelector('#geometry-status'),
  importButton: document.querySelector('#import-button'), importLabel: document.querySelector('#import-label'), importIcon: document.querySelector('#import-icon'), progress: document.querySelector('#import-progress'), progressBar: document.querySelector('#import-progress-bar'),
  debugCount: document.querySelector('#debug-event-count'), debugStream: document.querySelector('#debug-stream'), debugLive: document.querySelector('#debug-live-dot'), saveLog: document.querySelector('#save-log-button'), clearLog: document.querySelector('#clear-log-button'),
  debugBoot: document.querySelector('#debug-boot'), debugDecode: document.querySelector('#debug-decode'), debugParse: document.querySelector('#debug-parse'), debugProject: document.querySelector('#debug-project'), debugIndex: document.querySelector('#debug-index'), debugRender: document.querySelector('#debug-render'), debugFps: document.querySelector('#debug-fps'), debugMemory: document.querySelector('#debug-memory'),
  mapTitle: document.querySelector('#map-title'), mapSubtitle: document.querySelector('#map-subtitle'), coordinateMode: document.querySelector('#coordinate-mode'),
  networkStatus: document.querySelector('#network-status'), vertexStatus: document.querySelector('#vertex-status'), footerVertexStatus: document.querySelector('#footer-vertex-status'), sourceFormat: document.querySelector('#source-format'), modelSelect: document.querySelector('#model-select'),
  isolateButton: document.querySelector('#isolate-selected'), isolateReadout: document.querySelector('#isolate-readout'), resetEdits: document.querySelector('#reset-edits'), exportButton: document.querySelector('#export-geojson'),
};
const commandButtons = [...document.querySelectorAll('[data-command]')];
const distributionMode = document.body.dataset.distribution ?? 'a';
const projection = new WebMercatorProjection();
const camera = new Camera(projection.forward(3.05, 30), 4);
const camera3d = { azimuth: 0.72, elevation: 0.62, distance: 3.8 };
const sourceOptions = { mode: 'safe', maxDepth: 32, maxPositions: 10_000_000, maxWarnings: 500, normalizeWinding: true, repairRings: true, repairPolygons: true };
const source = new GeoJSONSource(sourceOptions);
const workerSource = new GeoJSONWorkerClient(sourceOptions);
const options = {
  points: true, lines: true, surfaces: true, collections: true, cities: true, routes: true, labels: true,
  junctions: true, vertices: true, solo: false, soloId: null, selectedVertexKey: null,
  junctionTolerancePx: 7, maxJunctions: 5000, simplifyTolerancePx: 1.2, simplifyPolygons: false, clipPolygons: false, labelDensity: .8,
};
const initialCollection = source.parse(JSON.stringify(SHAPES)).data;
const projected = new ProjectedFeatureCache(projection).load(initialCollection);
let current2DProjected = { features: projected.features, index: projected.serializeIndex() };
let current2DHas3D = false;
let current2DVersion = projected.version;
let activeDataset = '2d';
let sourceFormat = 'geojson';
let selectedItem = null;
let editBaseline = new Map();
let activeVertex = null;
let editMode = false;
let fitted = false;
let renderer;
let backend = 'canvas2d';
let navigation;
let quality;
let importGeneration = 0;
let importing = false;
let viewMode = 'auto';
let has3DSource = false;
let lastRenderDebugAt = 0;
let lastFpsDebugAt = 0;

function autoLog(phase, message, data = {}) {
  telemetry.event(phase.toLowerCase(), message, data);
  refreshDebug(phase, message, data);
}
function fmtMs(value) { return Number.isFinite(value) ? `${value.toFixed(1)} ms` : '—'; }
function refreshDebug(phase, message, data = {}) {
  const phaseKey = String(phase).toUpperCase();
  const value = data.durationMs ?? data.elapsedMs;
  const mapping = { BOOT: elements.debugBoot, DECODE: elements.debugDecode, PARSE: elements.debugParse, PROJECT: elements.debugProject, INDEX: elements.debugIndex, RENDER: elements.debugRender, FPS: elements.debugFps, HEAP: elements.debugMemory };
  if (mapping[phaseKey]) mapping[phaseKey].textContent = Number.isFinite(value) ? fmtMs(value) : String(data.value ?? 'OK');
  elements.debugCount.textContent = `${telemetry.events.length} evt`;
  const line = document.createElement('div');
  const time = document.createElement('span'); time.className = 'time'; time.textContent = new Date().toLocaleTimeString('fr-FR');
  const phaseNode = document.createElement('span'); phaseNode.className = 'phase'; phaseNode.textContent = phaseKey.padEnd(8, ' ');
  line.append(time, document.createTextNode(' '), phaseNode, document.createTextNode(` ${message}${Number.isFinite(value) ? ` · ${fmtMs(value)}` : ''}`));
  elements.debugStream.appendChild(line);
  while (elements.debugStream.children.length > 70) elements.debugStream.firstElementChild.remove();
  elements.debugStream.scrollTop = elements.debugStream.scrollHeight;
  const memory = data.memory?.usedJSHeapSize ?? performance.memory?.usedJSHeapSize;
  if (Number.isFinite(memory)) elements.debugMemory.textContent = `${(memory / 1024 / 1024).toFixed(1)} MB`;
  elements.debugLive.classList.remove('warning');
}
function rendererFor(name, onContextLost) { if (name === 'webgl2') return new WebGL2Renderer({ onContextLost }); if (name === 'webgl1') return new WebGL1Renderer({ onContextLost }); return new CanvasRenderer(); }
function replaceCanvas() { const replacement = elements.canvas.cloneNode(false); replacement.classList.toggle('is-editing', editMode); elements.canvas.replaceWith(replacement); elements.canvas = replacement; return replacement; }
function initializeCanvas2DRenderer() {
  renderer?.destroy?.();
  replaceCanvas();
  const instance = new CanvasRenderer();
  instance.initialize(elements.canvas);
  renderer = instance;
  backend = 'canvas2d';
  options.clipPolygons = false;
  elements.backend.textContent = 'CANVAS 2D';
  return instance;
}
function initializeRenderer(candidates = backendCandidates(capabilities)) {
  for (const candidate of candidates) {
    const started = performance.now();
    try {
      renderer?.destroy?.();
      replaceCanvas();
      const instance = rendererFor(candidate, fallbackToCanvas);
      instance.initialize(elements.canvas);
      renderer = instance;
      backend = candidate;
      autoLog('RENDER', `Backend 2D selectionne: ${candidate}`, { durationMs: performance.now() - started });
      return instance;
    } catch (error) {
      console.warn(`[ATLAS/DZ] backend ${candidate} refuse`, error);
      autoLog('RENDER', `Backend refuse: ${candidate}`, { durationMs: performance.now() - started, error: error.message });
      renderer = undefined;
    }
  }
  throw new Error('Aucun backend de rendu disponible');
}

const capabilities = await telemetry.measure('capabilities.detect', () => detectCapabilities());
autoLog('BOOT', 'Session demarree', { distributionMode, hardware: capabilities });
initializeRenderer();
quality = initialQualityProfile(capabilities, backend);
options.clipPolygons = backend !== 'canvas2d';
elements.backend.textContent = backend === 'canvas2d' ? 'CANVAS 2D' : backend.toUpperCase();
autoLog('PARSE', 'Catalogue de demonstration valide', { value: `${projected.features.length} entites` });

function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
function rememberEditBaseline() {
  editBaseline = new Map(projected.features.map((item) => [String(item.id), clone(item.geometry)]));
}
function formatLabel(format) { return ({ geojson: 'GeoJSON', geojsonl: 'GeoJSONL', osm: 'OSM XML', gpx: 'GPX', kml: 'KML' }[format] ?? String(format || 'source').toUpperCase()); }
function featureLabel(item, index) {
  const properties = item.feature?.properties ?? {};
  return `${properties.name || properties.ref || `${item.geometry?.type ?? 'Geometry'} ${index + 1}`} · ${item.geometry?.type ?? 'vide'}`;
}
function populateModelSelect() {
  if (!elements.modelSelect) return;
  elements.modelSelect.replaceChildren();
  const all = document.createElement('option'); all.value = ''; all.textContent = 'Toutes les entités'; elements.modelSelect.appendChild(all);
  projected.features.forEach((item, index) => {
    const option = document.createElement('option'); option.value = String(item.id); option.textContent = featureLabel(item, index); elements.modelSelect.appendChild(option);
  });
  elements.modelSelect.value = options.soloId == null ? '' : String(options.soloId);
}
function setVertexStatus(message) {
  if (elements.vertexStatus) elements.vertexStatus.textContent = message;
  if (elements.footerVertexStatus) elements.footerVertexStatus.textContent = message;
}
function syncCommands() {
  commandButtons.forEach((button) => {
    const command = button.dataset.command;
    const active = command === 'edit' ? editMode : command === 'solo' ? options.solo : Boolean(options[command]);
    button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active));
  });
  if (elements.modelSelect) elements.modelSelect.value = options.soloId == null ? '' : String(options.soloId);
  setVertexStatus(editMode ? 'Déplacement actif · saisir un sommet' : 'Lecture seule · activez EDIT');
}
function selectedFeature() { return selectedItem ?? (options.soloId == null ? null : projected.features.find((item) => String(item.id) === String(options.soloId))); }

async function choose3DRenderer() {
  if (capabilities.webgpu) {
    try {
      const instance = new WebGPU3DRenderer(); await instance.initialize(elements.canvas);
      return { instance, backend: 'webgpu-3d', label: 'WEBGPU · 3D' };
    } catch (error) { autoLog('RENDER', 'WebGPU 3D refuse, repli WebGL2', { error: error.message }); }
  }
  if (!capabilities.webgl2) throw new GeoEngineError('Le mode 3D exige WebGPU ou WebGL2 sur ce navigateur', { code: 'WEBGPU_WEBGL2_3D_REQUIRED' });
  const instance = new WebGL3DRenderer(); instance.initialize(elements.canvas);
  return { instance, backend: 'webgl2-3d', label: 'WEBGL2 · 3D' };
}
function is3DMode() { return viewMode === '3d' || (viewMode === 'auto' && has3DSource); }
function findEditableVertex(point) {
  if (!editMode || is3DMode()) return null;
  const world = camera.screenToWorld(point);
  const threshold = 13 / camera.scale;
  const radius = threshold;
  const bounds = { minX: world.x - radius, minY: world.y - radius, maxX: world.x + radius, maxY: world.y + radius };
  const candidates = options.solo ? projected.features.filter((item) => String(item.id) === String(options.soloId)) : projected.search(bounds);
  let nearest = null;
  for (const item of candidates) {
    if (!item.geometry || (options.solo && String(item.id) !== String(options.soloId))) continue;
    for (const vertex of collectEditableVertices([item])) {
      const distance = Math.hypot(vertex.point.x - world.x, vertex.point.y - world.y);
      if (distance <= threshold && (!nearest || distance < nearest.distance)) nearest = { ...vertex, item, distance };
    }
  }
  return nearest;
}
function moveVertex(vertex, point) {
  if (!vertex) return;
  const world = camera.screenToWorld(point);
  vertex.coordinate[0] = world.x; vertex.coordinate[1] = world.y;
  // OSM roundabouts and closed GeoJSON lines repeat their first coordinate at
  // the end. Move both copies to preserve a valid closed LineString.
  if (vertex.closed && vertex.index === 0) {
    const path = vertex.coordinates[vertex.coordinates.length - 1];
    if (path) { path[0] = world.x; path[1] = world.y; }
  } else if (vertex.closed && vertex.index === vertex.coordinates.length - 1) {
    const path = vertex.coordinates[0];
    if (path) { path[0] = world.x; path[1] = world.y; }
  }
  projected.reindex();
  options.selectedVertexKey = vertex.key;
  const inverse = projection.inverse(world.x, world.y);
  setVertexStatus(`Sommet ${vertex.index + 1} déplacé · ${inverse.lon.toFixed(5)} / ${inverse.lat.toFixed(5)}`);
  invalidate();
}
function beginVertexDrag(point) {
  const vertex = findEditableVertex(point);
  if (!vertex) return false;
  activeVertex = vertex;
  selectedItem = vertex.item;
  showFeature(vertex.item);
  moveVertex(vertex, point);
  return true;
}
function endVertexDrag() { activeVertex = null; }
function activateNavigation() {
  navigation?.destroy();
  if (is3DMode()) navigation = new OrbitNavigation3D(elements.canvas, camera3d, { change: invalidate });
  else navigation = new PointerNavigation(elements.canvas, camera, {
    change: invalidate, pointermove: cursor, click: pick,
    pointerdown: beginVertexDrag, editmove: (point) => moveVertex(activeVertex, point), editup: endVertexDrag,
  });
}
function load3DModel() {
  if (activeDataset === '3d') return;
  // Imported PolyhedralSurface/TIN data already lives in the 2D cache. Do
  // not replace it with the demo pyramid when AUTO/3D is selected.
  if (current2DHas3D) { activeDataset = '3d'; has3DSource = true; return; }
  projected.load(MODEL_3D); activeDataset = '3d'; has3DSource = true;
}
function restore2DSource() {
  if (activeDataset === '2d') return;
  projected.hydrate(current2DProjected.features, current2DProjected.index); activeDataset = '2d'; has3DSource = current2DHas3D;
}
function resizeRenderer() { if (renderer?.resize) renderer.resize(camera.width, camera.height, Math.min(window.devicePixelRatio || 1, quality?.devicePixelRatioCap ?? 2)); }
function sceneEpoch() {
  return JSON.stringify({
    zoom: camera.zoom, dataVersion: projected.version, points: options.points, lines: options.lines, surfaces: options.surfaces,
    collections: options.collections, cities: options.cities, routes: options.routes, labels: options.labels, junctions: options.junctions,
    vertices: options.vertices, solo: options.solo, soloId: options.soloId, selectedVertexKey: options.selectedVertexKey, labelDensity: options.labelDensity,
    simplifyTolerancePx: options.simplifyTolerancePx, simplifyPolygons: options.simplifyPolygons, clipPolygons: options.clipPolygons,
  });
}
function ensure2DRenderer() {
  if (renderer && renderer.canvas === elements.canvas && renderer.context) return renderer;
  return initializeCanvas2DRenderer();
}
function updateNetworkStatus(stats) {
  const junctions = stats?.junctions ?? 0;
  const vertices = stats?.vertices ?? 0;
  if (elements.networkStatus) elements.networkStatus.textContent = `${junctions} jonction(s) · ${vertices} sommet(s)`;
}
function render() {
  const started = performance.now();
  if (!renderer) return;
  if (activeDataset === '2d' && projected.version !== current2DVersion) {
    current2DProjected = { features: projected.features, index: projected.serializeIndex() };
    current2DHas3D = collectionGeometrySummary({ type: 'FeatureCollection', features: projected.features.map((item) => ({ geometry: item.geometry })) }).has3D;
    current2DVersion = projected.version;
  }
  if (is3DMode()) {
    const scene = build3DScene(projected); renderer.render({ ...scene, camera3d });
    elements.zoom.textContent = `${camera3d.distance.toFixed(2)}×`; elements.geometryStatus.textContent = '3D'; elements.coordinateMode.textContent = 'WGS84 / 3D'; elements.mapTitle.textContent = 'Surface Lab'; elements.mapSubtitle.textContent = 'PolyhedralSurface / TIN · altitude relative';
    const durationMs = performance.now() - started; telemetry.count('render3dFrames'); telemetry.frame({ mode: '3d', durationMs, ...scene.stats });
    if (performance.now() - lastRenderDebugAt > 500) { lastRenderDebugAt = performance.now(); refreshDebug('RENDER', 'Frame 3D rendu', { durationMs, ...scene.stats }); }
  } else {
    ensure2DRenderer();
    let stats;
    if (renderer instanceof CanvasRenderer) stats = renderer.renderScene((cam, marginRatio) => buildScene(projected, cam, options, marginRatio), camera, sceneEpoch());
    else { const scene = buildScene(projected, camera, options); renderer.render(scene); stats = scene.stats; }
    updateNetworkStatus(stats);
    elements.zoom.textContent = camera.zoom.toFixed(2); elements.geometryStatus.textContent = '2D'; elements.coordinateMode.textContent = `WGS84 / 2D · ${formatLabel(sourceFormat)}`; elements.mapTitle.textContent = options.solo ? 'Solo Debug' : 'Geo Shapes'; elements.mapSubtitle.textContent = options.solo ? 'Entité isolée · géométrie éditable' : `${formatLabel(sourceFormat)} · réseau Linestring`;
    const durationMs = performance.now() - started; telemetry.count('render2dFrames'); telemetry.frame({ mode: '2d', durationMs, ...stats });
    if (performance.now() - lastRenderDebugAt > 500) { lastRenderDebugAt = performance.now(); refreshDebug('RENDER', 'Frame 2D rendu', { durationMs, ...stats }); }
  }
}
const fps = new FpsMonitor({ onDegrade: () => setQuality(-1), onImprove: () => setQuality(1) });
const scheduler = new RenderScheduler(render, (callback) => requestAnimationFrame(callback), (frameTime) => { fps.tick(frameTime); if (frameTime > 0 && performance.now() - lastFpsDebugAt > 750) { lastFpsDebugAt = performance.now(); refreshDebug('FPS', 'Cadence moyenne observee', { value: `${(1000 / frameTime).toFixed(1)} fps` }); } });
const invalidate = () => scheduler.invalidate();
function applyQuality() { options.simplifyTolerancePx = quality.simplifyBaseTolerancePx; options.labelDensity = quality.labelDensity; if (renderer?.resize) resizeRenderer(); }
function setQuality(direction) { const next = changeQualityTier(quality, direction); if (next === quality) return; quality = next; applyQuality(); invalidate(); autoLog('FPS', `Qualite ${quality.tier}`, { value: quality.tier }); }
function fallbackToCanvas() {
  if (backend === 'canvas2d' && !(renderer instanceof WebGL3DRenderer)) return;
  navigation?.destroy(); renderer?.destroy(); replaceCanvas(); renderer = new CanvasRenderer(); renderer.initialize(elements.canvas); backend = 'canvas2d'; options.clipPolygons = false; elements.backend.textContent = 'CANVAS 2D'; quality = changeQualityTier(quality, -1); applyQuality(); activateNavigation(); invalidate(); autoLog('RENDER', 'Fallback Canvas2D', {});
}
function fitItem(item) { if (!item?.bbox || !Number.isFinite(item.bbox.minX)) return; camera.fitBounds(item.bbox, { padding: 120, maxZoom: 17 }); invalidate(); }
function fit() {
  if (is3DMode()) { camera3d.azimuth = .72; camera3d.elevation = .62; camera3d.distance = 3.8; }
  else {
    const soloItem = options.solo && options.soloId != null ? projected.features.find((item) => String(item.id) === String(options.soloId)) : null;
    const bounds = soloItem?.bbox ?? projected.bounds;
    if (bounds && Number.isFinite(bounds.minX) && Number.isFinite(bounds.maxX)) camera.fitBounds(bounds, { padding: 64, maxZoom: 14 });
  }
  hideReadout(); invalidate(); autoLog('INDEX', 'Vue recadree', {});
}
function cursor(point) { const world = camera.screenToWorld(point); const value = projection.inverse(world.x, world.y); elements.lon.textContent = `${value.lon.toFixed(4)} deg`; elements.lat.textContent = `${value.lat.toFixed(4)} deg`; }
function distanceToSegment(point, start, end) { const dx = end[0] - start[0], dy = end[1] - start[1]; if (dx === 0 && dy === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]); const ratio = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(point[0] - (start[0] + ratio * dx), point[1] - (start[1] + ratio * dy)); }
function pointInRing(point, ring) { let inside = false; for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) { const current = ring[index], prior = ring[previous]; const crosses = (current[1] > point[1]) !== (prior[1] > point[1]); if (crosses && point[0] < (prior[0] - current[0]) * (point[1] - current[1]) / (prior[1] - current[1]) + current[0]) inside = !inside; } return inside; }
function geometryHit(geometry, point) {
  if (geometry.type === 'GeometryCollection') return geometry.geometries.some((child) => geometryHit(child, point));
  const groups = geometryPositionGroups(geometry);
  if (geometry.type === 'Point' || geometry.type === 'MultiPoint') return groups.some((group) => group.some((path) => Math.hypot(path[0][0] - point[0], path[0][1] - point[1]) <= 18 / camera.scale));
  if (geometry.type === 'LineString' || geometry.type === 'MultiLineString') return groups.some((group) => group.some((path) => path.some((start, index) => index > 0 && distanceToSegment(point, path[index - 1], start) <= 12 / camera.scale)));
  return groups.some((group) => pointInRing(point, group[0]) && !group.slice(1).some((ring) => pointInRing(point, ring)));
}
function positionCount(geometry) { if (geometry.type === 'GeometryCollection') return geometry.geometries.reduce((total, child) => total + positionCount(child), 0); return geometryPositionGroups(geometry).flat(2).length; }
function showFeature(item) {
  if (!item?.geometry) return;
  selectedItem = item;
  const feature = item.feature ?? { properties: null };
  const geometry = item.geometry;
  const properties = feature.properties ?? {};
  const shape = properties.shape ?? geometry.type;
  const bounds = item.bbox;
  elements.rank.textContent = String(properties.rank ?? shape); elements.name.textContent = String(properties.name ?? 'Sans nom'); elements.type.textContent = geometry.type; elements.readout.hidden = false;
  elements.inspectorId.textContent = String(item.id ?? 'n/a'); elements.inspectorName.textContent = String(properties.name ?? 'Sans nom'); elements.inspectorShape.textContent = String(shape); elements.inspectorGeometry.textContent = geometry.type; elements.inspectorPositions.textContent = positionCount(geometry).toLocaleString('fr-FR');
  elements.inspectorBounds.textContent = [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].map((value) => value.toFixed(2)).join(' / '); elements.inspectorProperties.textContent = JSON.stringify(properties); elements.inspector.hidden = false;
  if (elements.modelSelect && !options.solo) elements.modelSelect.value = String(item.id);
  autoLog('SELECT', 'Entite inspectee', { id: item.id, type: geometry.type, positions: positionCount(geometry) });
}
function pick(point) {
  let nearest = null; const world = camera.screenToWorld(point); const radius = 18 / camera.scale;
  const candidates = projected.search({ minX: world.x - radius, minY: world.y - radius, maxX: world.x + radius, maxY: world.y + radius });
  for (const item of candidates) {
    if (options.solo && String(item.id) !== String(options.soloId)) continue;
    const type = item.geometry?.type;
    if (type === 'GeometryCollection' && options.collections === false) continue;
    if ((type === 'Point' || type === 'MultiPoint') && options.points === false) continue;
    if ((type === 'LineString' || type === 'MultiLineString') && options.lines === false) continue;
    if ((type === 'Polygon' || type === 'MultiPolygon') && options.surfaces === false) continue;
    if (item.geometry && geometryHit(item.geometry, [world.x, world.y]) && (!nearest || item.bbox.maxX - item.bbox.minX < nearest.item.bbox.maxX - nearest.item.bbox.minX)) nearest = { item };
  }
  if (!nearest) return hideReadout();
  showFeature(nearest.item);
}
function hideReadout() { elements.readout.hidden = true; elements.inspector.hidden = true; }
function enableSolo(item = selectedFeature()) {
  if (!item) { options.solo = false; syncCommands(); return; }
  options.solo = true; options.soloId = String(item.id); populateModelSelect(); syncCommands(); fitItem(item); autoLog('SELECT', 'Mode solo active', { id: item.id });
}
function disableSolo() { options.solo = false; options.soloId = null; populateModelSelect(); syncCommands(); fit(); autoLog('SELECT', 'Mode solo desactive'); }
function toggleEdit() { editMode = !editMode; activeVertex = null; syncCommands(); elements.canvas.classList.toggle('is-editing', editMode); autoLog('EDIT', editMode ? 'Edition des sommets activee' : 'Edition des sommets arretee'); invalidate(); }
function resetEdits() {
  projected.features.forEach((item) => { const baseline = editBaseline.get(String(item.id)); if (baseline) item.geometry = clone(baseline); });
  projected.reindex(); options.selectedVertexKey = null; activeVertex = null; if (selectedItem) showFeature(selectedItem); invalidate(); autoLog('EDIT', 'Geometries restaurees depuis la source');
}
function coordinateDepth(type) { return ({ Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3, PolyhedralSurface: 3, TIN: 3 }[type] ?? 0); }
function unprojectCoordinates(value, depth) {
  if (depth === 0) { const inverse = projection.inverse(value[0], value[1]); return [inverse.lon, inverse.lat, ...value.slice(2)]; }
  return value.map((item) => unprojectCoordinates(item, depth - 1));
}
function unprojectGeometry(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'GeometryCollection') return { type: geometry.type, geometries: geometry.geometries.map(unprojectGeometry) };
  return { type: geometry.type, coordinates: unprojectCoordinates(geometry.coordinates, coordinateDepth(geometry.type)) };
}
function exportGeoJSON() {
  const data = { type: 'FeatureCollection', features: projected.features.filter((item) => item.geometry).map((item) => ({ type: 'Feature', ...(item.feature?.id !== undefined ? { id: item.feature.id } : {}), properties: item.feature?.properties ?? null, geometry: unprojectGeometry(item.geometry) })) };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `atlas-${sourceFormat}-edited.geojson`; anchor.click(); URL.revokeObjectURL(url); autoLog('EXPORT', 'GeoJSON exporte apres edition', { features: data.features.length });
}
async function setViewMode(nextMode) {
  viewMode = nextMode; document.querySelectorAll('[data-view-mode]').forEach((button) => button.classList.toggle('is-active', button.dataset.viewMode === viewMode));
  if (is3DMode()) {
    try {
      load3DModel();
      if (!(renderer instanceof WebGL3DRenderer || renderer instanceof WebGPU3DRenderer)) { navigation?.destroy(); renderer?.destroy?.(); renderer = undefined; replaceCanvas(); const chosen = await choose3DRenderer(); renderer = chosen.instance; backend = chosen.backend; elements.backend.textContent = chosen.label; }
      activateNavigation(); fit(); autoLog('RENDER', 'Mode 3D active', { source3D: has3DSource });
    } catch (error) {
      renderer?.destroy?.(); renderer = undefined; autoLog('RENDER', 'Mode 3D indisponible', { error: error.message }); viewMode = '2d'; document.querySelector('[data-view-mode="2d"]').classList.add('is-active'); ensure2DRenderer(); quality = initialQualityProfile(capabilities, backend); options.clipPolygons = backend !== 'canvas2d'; activateNavigation(); fit(); autoLog('RENDER', 'Fallback 2D apres echec 3D'); return invalidate();
    }
  } else {
    restore2DSource();
    if (renderer instanceof WebGL3DRenderer || renderer instanceof WebGPU3DRenderer) { navigation?.destroy(); renderer.destroy(); renderer = undefined; initializeRenderer(); quality = initialQualityProfile(capabilities, backend); options.clipPolygons = backend !== 'canvas2d'; } else ensure2DRenderer();
    activateNavigation(); fit(); autoLog('RENDER', 'Mode 2D active');
  }
  invalidate();
}

function updateLayerButtons() {
  document.querySelectorAll('[data-layer]').forEach((button) => { const key = button.dataset.layer; const active = Boolean(options[key]); button.setAttribute('aria-pressed', String(active)); button.querySelector('i')?.classList.toggle('is-on', active); });
}
commandButtons.forEach((button) => button.addEventListener('click', () => {
  const command = button.dataset.command;
  if (command === 'edit') toggleEdit();
  else if (command === 'solo') options.solo ? disableSolo() : enableSolo();
  else { options[command] = !options[command]; syncCommands(); updateLayerButtons(); invalidate(); autoLog('RENDER', `Commande ${command}: ${options[command] ? 'ON' : 'OFF'}`); }
}));
document.querySelectorAll('[data-layer]').forEach((button) => button.addEventListener('click', () => { const key = button.dataset.layer; options[key] = !options[key]; updateLayerButtons(); syncCommands(); invalidate(); autoLog('RENDER', `Couche ${key}: ${options[key] ? 'ON' : 'OFF'}`); }));
document.querySelectorAll('[data-view-mode]').forEach((button) => button.addEventListener('click', () => setViewMode(button.dataset.viewMode)));
document.querySelector('#zoom-in').addEventListener('click', () => { if (is3DMode()) camera3d.distance = Math.max(1.2, camera3d.distance * .8); else camera.zoomAt(2, camera.width / 2, camera.height / 2); invalidate(); });
document.querySelector('#zoom-out').addEventListener('click', () => { if (is3DMode()) camera3d.distance = Math.min(12, camera3d.distance * 1.2); else camera.zoomAt(.5, camera.width / 2, camera.height / 2); invalidate(); });
document.querySelector('#fit-button').addEventListener('click', fit);
document.querySelector('#close-readout').addEventListener('click', hideReadout);
elements.isolateButton?.addEventListener('click', () => enableSolo(selectedItem));
elements.isolateReadout?.addEventListener('click', () => enableSolo(selectedItem));
elements.resetEdits?.addEventListener('click', resetEdits);
elements.exportButton?.addEventListener('click', exportGeoJSON);
elements.modelSelect?.addEventListener('change', () => { const value = elements.modelSelect.value; if (!value) disableSolo(); else { const item = projected.features.find((candidate) => String(candidate.id) === value); if (item) { selectedItem = item; enableSolo(item); showFeature(item); } } });
elements.saveLog.addEventListener('click', () => { telemetry.event('export', 'log technique exporte par utilisateur'); telemetry.download(); });
elements.clearLog.addEventListener('click', () => { telemetry.reset(); elements.debugStream.replaceChildren(); refreshDebug('BOOT', 'Session telemetry remise a zero'); });
elements.importButton.addEventListener('click', () => { if (!importing) { elements.file.click(); return; } importGeneration += 1; workerSource.cancel('Import annule par utilisateur'); importing = false; elements.importButton.setAttribute('aria-busy', 'false'); elements.importLabel.textContent = 'Importer une source vectorielle'; elements.importIcon.textContent = '+'; elements.progress.hidden = true; elements.progressBar.style.width = '0'; elements.message.textContent = 'Import annule'; elements.details.textContent = 'La source precedente reste active'; autoLog('PARSE', 'Import annule'); });
elements.file.addEventListener('change', async () => {
  const file = elements.file.files?.[0]; if (!file) return;
  const generation = ++importGeneration; const importStarted = performance.now();
  try {
    importing = true; elements.importButton.setAttribute('aria-busy', 'true'); elements.importLabel.textContent = 'Annuler l import'; elements.importIcon.textContent = 'x'; elements.message.textContent = `Analyse de ${file.name}`; elements.details.textContent = `${(file.size / 1024 / 1024).toFixed(1)} Mo · pipeline instrumente`; elements.status.classList.remove('warning'); elements.progress.hidden = false; elements.progressBar.style.width = '4%'; autoLog('BOOT', `Import demarre: ${file.name}`, { bytes: file.size, file: file.name });
    const result = await workerSource.parseFile(file, { useWorker: capabilities.worker, compact: true, onProgress: (progress) => { if (generation !== importGeneration) return; elements.message.textContent = progress.message; elements.progressBar.style.width = `${Math.round(progress.progress * 100)}%`; autoLog(progress.phase.toUpperCase(), progress.message, progress); } });
    if (generation !== importGeneration) return;
    const preferredViewMode = viewMode;
    if (result.projected && result.projectedIndex) projected.hydrate(result.projected, result.projectedIndex); else if (result.data) projected.load(result.data); else throw new GeoEngineError('Le Worker n a retourne aucun cache geometrique exploitable');
    activeDataset = '2d'; sourceFormat = result.format ?? 'geojson'; has3DSource = Boolean(result.summary?.geometry?.has3D); current2DHas3D = has3DSource; current2DProjected = { features: projected.features, index: projected.serializeIndex() }; current2DVersion = projected.version; rememberEditBaseline(); selectedItem = null; options.selectedVertexKey = null; populateModelSelect(); if (elements.sourceFormat) elements.sourceFormat.textContent = formatLabel(sourceFormat).toUpperCase();
    if (renderer instanceof WebGL3DRenderer || renderer instanceof WebGPU3DRenderer) await setViewMode('2d');
    if (preferredViewMode !== '2d') await setViewMode(preferredViewMode);
    elements.message.textContent = `${file.name} charge`; const stats = result.stats ?? {}; const repairs = (stats.repairedFeatures ?? 0) + (stats.retypedGeometries ?? 0) + (stats.repairedRings ?? 0) + (stats.normalizedRings ?? 0) + (stats.repairedPositions ?? 0) + (stats.droppedPositions ?? 0) + (stats.droppedRings ?? 0) + (stats.duplicateRings ?? 0) + (stats.promotedPolygons ?? 0); const losses = (stats.droppedPolygons ?? 0) + (stats.droppedGeometries ?? 0) + (stats.rejectedFeatures ?? 0); const accepted = stats.acceptedFeatures ?? result.summary?.featureCount ?? 0; const renderable = stats.renderableFeatures ?? accepted; elements.details.textContent = `${formatLabel(sourceFormat)} · ${renderable} rendues / ${stats.inputFeatures ?? accepted} recues · ${repairs} reparation(s) · ${losses} perte(s) · ${result.worker ? 'worker' : 'synchrone'}`;
    elements.details.title = [`${(stats.positions ?? 0).toLocaleString('fr-FR')} positions validees`, `${stats.warnings ?? result.warnings.length} avertissement(s)`, `${stats.surfaceFaces ?? 0} face(s) 3D`, `${stats.tinTriangles ?? 0} triangle(s) TIN`, `Types: ${Object.entries(result.summary?.geometry?.types ?? {}).map(([type, count]) => `${type}=${count}`).join(', ') || 'aucun'}`, ...result.warnings.slice(0, 8).map((warning) => `${warning.code}: ${warning.path}`)].join('\n');
    Object.entries(result.timings ?? {}).forEach(([name, value]) => autoLog(name.toUpperCase().includes('PROJECT') ? 'PROJECT' : name.toUpperCase().includes('PARSE') ? 'PARSE' : 'DECODE', `Mesure ${name}`, { durationMs: value })); autoLog('INDEX', 'Cache spatial hydrate', { durationMs: performance.now() - importStarted, featureCount: projected.features.length, has3D: has3DSource }); elements.status.classList.toggle('warning', (stats.warnings ?? result.warnings.length) > 0); fit();
  } catch (error) {
    if (error instanceof GeoEngineError && error.context?.code === 'IMPORT_ABORTED') return; elements.message.textContent = error instanceof GeoEngineError ? error.message : 'Lecture impossible'; elements.details.textContent = 'La source precedente reste active'; elements.status.classList.add('warning'); autoLog('PARSE', 'Import echoue', { error: error.message, code: error.context?.code });
  } finally {
    if (generation === importGeneration) { elements.file.value = ''; importing = false; elements.importButton.setAttribute('aria-busy', 'false'); elements.importLabel.textContent = 'Importer une source vectorielle'; elements.importIcon.textContent = '+'; elements.progressBar.style.width = '100%'; window.setTimeout(() => { if (generation === importGeneration) elements.progress.hidden = true; }, 250); }
  }
});

rememberEditBaseline();
populateModelSelect();
updateLayerButtons();
syncCommands();
setViewMode('auto');
new ResizeObserver(([entry]) => { const { width, height } = entry.contentRect; camera.resize(width, height); resizeRenderer(); if (!fitted && width > 10 && height > 10) { fitted = true; fit(); } else invalidate(); autoLog('INDEX', 'Viewport redimensionne', { width, height }); }).observe(elements.map);
elements.message.textContent = 'Source locale validee'; elements.details.textContent = `${projected.features.length} entites · lignes et jonctions prêtes`; if (elements.sourceFormat) elements.sourceFormat.textContent = formatLabel(sourceFormat).toUpperCase(); autoLog('PROJECT', 'Projection initiale terminee', { features: projected.features.length });
invalidate();
