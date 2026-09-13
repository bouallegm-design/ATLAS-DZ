import { RendererError } from '../../core/errors.js';
import { tessellateScene } from '../tessellate.js';

const VERTEX_SHADER = `
attribute vec2 a_position;
uniform vec2 u_viewport;
uniform float u_quantization;
uniform float u_pointSize;
uniform float u_fillRatio;
void main(){
  vec2 pixel=a_position/u_quantization;
  vec2 clip=vec2(pixel.x/u_viewport.x*2.0-1.0,1.0-pixel.y/u_viewport.y*2.0);
  gl_Position=vec4(clip,0.0,1.0); gl_PointSize=u_pointSize;
}`;
const FRAGMENT_SHADER = `
precision mediump float;
uniform vec4 u_color;
uniform vec4 u_strokeColor;
uniform float u_circle;
uniform float u_fillRatio;
void main(){
  if(u_circle>0.5){
    float d=length(gl_PointCoord*2.0-1.0);
    float outerAlpha=1.0-smoothstep(0.92,1.0,d);
    if(outerAlpha<=0.0)discard;
    float fillMix=1.0-smoothstep(max(0.0,u_fillRatio-0.08),u_fillRatio,d);
    vec4 pointColor=mix(u_strokeColor,u_color,fillMix);
    gl_FragColor=vec4(pointColor.rgb,pointColor.a*outerAlpha); return;
  }
  gl_FragColor=u_color;
}`;

function color(input, opacity = 1) {
  const value = input || '#ffffff';
  const hex = value.startsWith('#') ? value.slice(1) : 'ffffff';
  const full = hex.length === 3 ? [...hex].map((part) => part + part).join('') : hex;
  return [parseInt(full.slice(0, 2), 16) / 255, parseInt(full.slice(2, 4), 16) / 255, parseInt(full.slice(4, 6), 16) / 255, opacity];
}

export class WebGL1Renderer {
  constructor(options = {}) { this.contextKind = options.contextKind ?? 'webgl'; this.onContextLost = options.onContextLost ?? (() => {}); }

  initialize(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext(this.contextKind, { failIfMajorPerformanceCaveat: true, alpha: false, antialias: true });
    if (!this.gl) throw new RendererError(`${this.contextKind} indisponible`);
    this.uint32 = this.gl.getExtension('OES_element_index_uint');
    this.program = this.createProgram(this.vertexShader(), this.fragmentShader());
    this.locations = {
      position: this.gl.getAttribLocation(this.program, 'a_position'), viewport: this.gl.getUniformLocation(this.program, 'u_viewport'),
      quantization: this.gl.getUniformLocation(this.program, 'u_quantization'), pointSize: this.gl.getUniformLocation(this.program, 'u_pointSize'),
      fillRatio: this.gl.getUniformLocation(this.program, 'u_fillRatio'), color: this.gl.getUniformLocation(this.program, 'u_color'),
      strokeColor: this.gl.getUniformLocation(this.program, 'u_strokeColor'), circle: this.gl.getUniformLocation(this.program, 'u_circle'),
    };
    this.vertexBuffer = this.gl.createBuffer(); this.indexBuffer = this.gl.createBuffer(); this.lost = false;
    this.contextLostHandler = (event) => { event.preventDefault(); this.lost = true; this.onContextLost(); };
    canvas.addEventListener('webglcontextlost', this.contextLostHandler, false);
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'renderer-label-overlay'; this.overlay.setAttribute('aria-hidden', 'true');
    canvas.insertAdjacentElement('afterend', this.overlay); this.overlayContext = this.overlay.getContext('2d');
  }

  vertexShader() { return VERTEX_SHADER; }
  fragmentShader() { return FRAGMENT_SHADER; }

  createShader(type, source) {
    const shader = this.gl.createShader(type); this.gl.shaderSource(shader, source); this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) throw new RendererError('Compilation shader impossible', { log: this.gl.getShaderInfoLog(shader) });
    return shader;
  }

  createProgram(vertexSource, fragmentSource) {
    const program = this.gl.createProgram(); this.gl.attachShader(program, this.createShader(this.gl.VERTEX_SHADER, vertexSource)); this.gl.attachShader(program, this.createShader(this.gl.FRAGMENT_SHADER, fragmentSource)); this.gl.linkProgram(program);
    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) throw new RendererError('Liaison shader impossible', { log: this.gl.getProgramInfoLog(program) });
    return program;
  }

  resize(width, height, dpr = 1) {
    this.width = width; this.height = height; this.dpr = Math.max(1, dpr);
    this.canvas.width = Math.round(width * this.dpr); this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`; this.canvas.style.height = `${height}px`;
    this.overlay.width = Math.round(width * this.dpr); this.overlay.height = Math.round(height * this.dpr);
    this.overlay.style.width = `${width}px`; this.overlay.style.height = `${height}px`;
  }

  render(scene) {
    if (this.lost) return;
    if (scene.primitives.some((item) => item.type === 'polygon' && item.paths.length > 1)) {
      this.onContextLost();
      return;
    }
    const gl = this.gl; const background = color(scene.background);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(...background); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(this.locations.viewport, scene.width, scene.height);
    for (const batch of tessellateScene(scene)) this.drawBatch(batch);
    this.drawLabels(scene);
  }

  drawLabels(scene) {
    const ctx = this.overlayContext;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, scene.width, scene.height);
    ctx.font = '500 11px monospace'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(231,245,239,.88)';
    const labels = scene.primitives.filter((item) => item.type === 'circle' && item.label);
    const step = Math.max(1, Math.ceil(1 / (scene.labelDensity ?? 1)));
    let index = 0;
    labels.forEach((item) => item.paths.forEach((path) => { const point = path[0]; if (point && index++ % step === 0) ctx.fillText(item.label, point.x + 9, point.y); }));
  }

  drawBatch(batch) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer); gl.bufferData(gl.ARRAY_BUFFER, batch.vertices, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.locations.position); gl.vertexAttribPointer(this.locations.position, 2, gl.SHORT, false, 0, 0);
    gl.uniform1f(this.locations.quantization, batch.quantization);
    gl.uniform1f(this.locations.pointSize, batch.outerRadius * 2 * this.dpr);
    gl.uniform1f(this.locations.fillRatio, batch.outerRadius ? batch.fillRadius / batch.outerRadius : 1);
    gl.uniform1f(this.locations.circle, batch.type === 'circle' ? 1 : 0);
    const fill = batch.type === 'line' ? batch.style.stroke : batch.style.fill;
    gl.uniform4fv(this.locations.color, color(fill, batch.type === 'line' ? batch.style.strokeOpacity : batch.style.fillOpacity));
    gl.uniform4fv(this.locations.strokeColor, color(batch.style.stroke ?? fill, batch.style.fillOpacity));
    if (batch.type === 'circle') { gl.drawArrays(gl.POINTS, 0, batch.vertices.length / 2); return; }
    if (!batch.indices.length) return;
    if (batch.indices instanceof Uint32Array && !this.uint32 && this.contextKind === 'webgl') throw new RendererError('Index Uint32 non supporte par ce GPU');
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, batch.indices, gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, batch.indices.length, batch.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
  }

  destroy() {
    if (!this.gl) return;
    this.canvas.removeEventListener('webglcontextlost', this.contextLostHandler);
    this.overlay?.remove(); this.overlay = null; this.overlayContext = null;
    this.gl.deleteBuffer(this.vertexBuffer); this.gl.deleteBuffer(this.indexBuffer); this.gl.deleteProgram(this.program);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.gl = null;
  }
}