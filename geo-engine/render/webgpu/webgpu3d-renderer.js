import { RendererError } from '../../core/errors.js';
import { triangulateRing } from '../../geometry/triangulate.js';

const shaderSource = `
struct Uniforms {
  projection : mat4x4<f32>,
  view : mat4x4<f32>,
};
@group(0) @binding(0) var<uniform> uniforms : Uniforms;

struct VertexOut {
  @builtin(position) position : vec4<f32>,
  @location(0) normal : vec3<f32>,
};

@vertex
fn vs_main(@location(0) position : vec3<f32>, @location(1) normal : vec3<f32>) -> VertexOut {
  var out : VertexOut;
  out.position = uniforms.projection * uniforms.view * vec4<f32>(position, 1.0);
  out.normal = normal;
  return out;
}

@fragment
fn fs_main(@location(0) normal : vec3<f32>) -> @location(0) vec4<f32> {
  let n = normalize(normal);
  let light = 0.45 + 0.55 * max(dot(n, normalize(vec3<f32>(-0.35, 0.55, 0.75))), 0.0);
  let base = vec3<f32>(0.13, 0.55, 0.48);
  return vec4<f32>(base * (0.55 + 0.45 * light), 0.95);
}
`;

// Same plain-JS matrix/mesh math as WebGL3DRenderer - the graphics API
// differs, the geometry pipeline (triangulate PolyhedralSurface/TIN faces,
// center + scale, compute flat normals) does not.
function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, (2 * far * near) * nf, 0];
}
function normalizeVec(v) { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; }
function lookAt(eye, target, up) {
  const z = normalizeVec([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalizeVec([up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]), -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]), -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1];
}
function faceNormal(a, b, c) {
  return normalizeVec([(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])]);
}

export class WebGPU3DRenderer {
  async initialize(canvas) {
    if (!navigator.gpu) throw new RendererError('WebGPU indisponible pour le mode 3D');
    this.canvas = canvas;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new RendererError('Aucun adaptateur WebGPU disponible');
    const device = await adapter.requestDevice();
    this.device = device;
    device.lost?.then?.((info) => { this.deviceLost = info; });
    this.context = canvas.getContext('webgpu');
    if (!this.context) throw new RendererError('Contexte WebGPU indisponible');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format: this.format, alphaMode: 'opaque' });
    const module = device.createShaderModule({ code: shaderSource });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module, entryPoint: 'vs_main',
        buffers: [
          { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
          { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
        ],
      },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.uniformBuffer = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bindGroup = device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }] });
    this.dpr = 1;
    this.resize(1, 1, 1);
  }

  resize(width, height, dpr = 1) {
    this.dpr = Math.max(1, dpr);
    const w = Math.max(1, Math.round(width * this.dpr));
    const h = Math.max(1, Math.round(height * this.dpr));
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    if (this.device) {
      this.depthTexture?.destroy?.();
      this.depthTexture = this.device.createTexture({ size: [w, h], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
  }

  // Identical mesh construction to WebGL3DRenderer.buildMesh - only the
  // buffer upload/draw call differs between the two backends.
  buildMesh(scene) {
    const triangles = [];
    for (const item of scene.features) {
      const geometry = item.geometry; if (!geometry) continue;
      const faces = geometry.type === 'TIN' || geometry.type === 'PolyhedralSurface' ? geometry.coordinates : [];
      for (const face of faces) {
        const ring = face?.[0]; if (!ring) continue;
        const local = geometry.type === 'TIN' ? [ring.slice(0, -1)] : triangulateRing(ring);
        for (const tri of local) { if (tri.length === 3) triangles.push(tri); }
      }
    }
    const all = triangles.flat();
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const p of all) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); minZ = Math.min(minZ, p[2] ?? 0); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); maxZ = Math.max(maxZ, p[2] ?? 0); }
    if (!Number.isFinite(minX)) return { positions: new Float32Array(), normals: new Float32Array(), triangles: 0 };
    const sx = maxX - minX || 1, sy = maxY - minY || 1, sz = maxZ - minZ || 1; const scale = 2 / Math.max(sx, sy);
    const zScale = (scene.elevationExaggeration ?? .18) * Math.max(sx, sy) / Math.max(sz, 1);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
    const positions = []; const normals = [];
    for (const tri of triangles) {
      const a = [(tri[0][0] - cx) * scale, (tri[0][1] - cy) * scale, ((tri[0][2] ?? 0) - cz) * scale * zScale];
      const b = [(tri[1][0] - cx) * scale, (tri[1][1] - cy) * scale, ((tri[1][2] ?? 0) - cz) * scale * zScale];
      const c = [(tri[2][0] - cx) * scale, (tri[2][1] - cy) * scale, ((tri[2][2] ?? 0) - cz) * scale * zScale];
      const n = faceNormal(a, b, c);
      positions.push(...a, ...b, ...c); normals.push(...n, ...n, ...n);
    }
    return { positions: new Float32Array(positions), normals: new Float32Array(normals), triangles: triangles.length };
  }

  uploadMesh(mesh) {
    this.positionBuffer?.destroy?.();
    this.normalBuffer?.destroy?.();
    this.positionBuffer = undefined;
    this.normalBuffer = undefined;
    if (!mesh.positions.length) return;
    this.positionBuffer = this.device.createBuffer({ size: mesh.positions.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.positionBuffer, 0, mesh.positions);
    this.normalBuffer = this.device.createBuffer({ size: mesh.normals.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.normalBuffer, 0, mesh.normals);
  }

  render(scene) {
    if (!this.device || !this.context) return;
    if (!this.lastMesh || this.meshVersion !== scene.version) {
      this.lastMesh = this.buildMesh(scene);
      if (scene.grid?.positions?.length) {
        this.lastMesh.positions = new Float32Array([...this.lastMesh.positions, ...scene.grid.positions]);
        this.lastMesh.normals = new Float32Array([...this.lastMesh.normals, ...scene.grid.normals]);
        this.lastMesh.triangles += scene.grid.triangles;
      }
      this.meshVersion = scene.version;
      this.uploadMesh(this.lastMesh);
    }
    const mesh = this.lastMesh;
    if (!mesh || !mesh.positions.length || !this.positionBuffer) return;

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const camera = scene.camera3d;
    const eye = [
      Math.sin(camera.azimuth) * Math.cos(camera.elevation) * camera.distance,
      Math.sin(camera.elevation) * camera.distance,
      Math.cos(camera.azimuth) * Math.cos(camera.elevation) * camera.distance,
    ];
    const view = lookAt(eye, [0, 0, 0], [0, 0, 1]);
    const projection = perspective(Math.PI / 4, aspect, 0.02, 100);
    const uniformData = new Float32Array(32);
    uniformData.set(projection, 0);
    uniformData.set(view, 16);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniformData);

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0.025, g: 0.095, b: 0.11, a: 1 },
        loadOp: 'clear', storeOp: 'store',
      }],
      depthStencilAttachment: { view: this.depthTexture.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.setVertexBuffer(0, this.positionBuffer);
    pass.setVertexBuffer(1, this.normalBuffer);
    pass.draw(mesh.positions.length / 3);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    scene.stats = { ...scene.stats, triangles: mesh.triangles, vertices: mesh.positions.length / 3 };
  }

  destroy() {
    this.positionBuffer?.destroy?.();
    this.normalBuffer?.destroy?.();
    this.uniformBuffer?.destroy?.();
    this.depthTexture?.destroy?.();
    this.canvas = null;
    this.device = null;
    this.context = null;
  }
}
