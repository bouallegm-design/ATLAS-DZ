function createProbeCanvas() {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(2, 2);
  if (typeof document !== 'undefined') { const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2; return canvas; }
  return null;
}

function probeCanvas2D() {
  try {
    const canvas = createProbeCanvas(); const context = canvas?.getContext('2d');
    if (!context) return false;
    context.fillStyle = '#123456'; context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[3] === 255;
  } catch { return false; }
}

function compileProbe(gl, type, source) {
  const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
  return shader;
}

function probeWebGL(kind) {
  try {
    const canvas = createProbeCanvas();
    const gl = canvas?.getContext(kind, { failIfMajorPerformanceCaveat: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return { available: false, maxTextureSize: null };
    const vertex = compileProbe(gl, gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);gl_PointSize=1.;}');
    const fragment = compileProbe(gl, gl.FRAGMENT_SHADER, 'precision mediump float;void main(){gl_FragColor=vec4(0.,1.,0.,1.);}');
    if (!vertex || !fragment) return { available: false, maxTextureSize: null };
    const program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
    const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0]), gl.STATIC_DRAW);
    gl.useProgram(program); const location = gl.getAttribLocation(program, 'a'); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, 2, 2); gl.drawArrays(gl.POINTS, 0, 1); gl.finish();
    const pixel = new Uint8Array(4); gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const available = gl.getError() === gl.NO_ERROR && pixel[1] > 0;
    const maxTextureSize = available ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : null;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { available, maxTextureSize };
  } catch { return { available: false, maxTextureSize: null }; }
}

async function probeWebGPU() {
  if (typeof navigator === 'undefined' || !navigator.gpu) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return false;
    const device = await adapter.requestDevice();
    const buffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, new Uint32Array([1]));
    await device.queue.onSubmittedWorkDone(); buffer.destroy(); device.destroy();
    return true;
  } catch { return false; }
}

export async function detectCapabilities() {
  const webgl2 = probeWebGL('webgl2');
  const webgl1 = webgl2.available ? { available: true, maxTextureSize: webgl2.maxTextureSize } : probeWebGL('webgl');
  const nav = typeof navigator === 'undefined' ? {} : navigator;
  return Object.freeze({
    canvas2d: probeCanvas2D(), webgl1: webgl1.available, webgl2: webgl2.available, webgpu: await probeWebGPU(),
    offscreenCanvas: typeof OffscreenCanvas === 'function', worker: typeof Worker === 'function',
    deviceMemoryGB: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    hardwareConcurrency: nav.hardwareConcurrency ?? 2,
    maxTextureSize: webgl2.maxTextureSize ?? webgl1.maxTextureSize,
    devicePixelRatioCap: 2,
  });
}