import { RendererError } from '../../core/errors.js';
import { triangulateRing } from '../../geometry/triangulate.js';

const vsSource = `#version 300 es
precision highp float;
uniform mat4 uProjection;
uniform mat4 uView;
in vec3 aPosition;
in vec3 aNormal;
flat out vec3 vNormal;
void main(){ vNormal=aNormal; gl_Position=uProjection*uView*vec4(aPosition,1.0); }
`;
const fsSource = `#version 300 es
precision highp float;
flat in vec3 vNormal;
out vec4 outColor;
void main(){ vec3 n=normalize(vNormal); float light=0.45+0.55*max(dot(n,normalize(vec3(-0.35,0.55,0.75))),0.0); vec3 base=vec3(0.13,0.55,0.48); outColor=vec4(base*(0.55+0.45*light),0.95); }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { const message = gl.getShaderInfoLog(shader); gl.deleteShader(shader); throw new RendererError(`Shader 3D invalide: ${message}`); }
  return shader;
}
function program(gl) {
  const p = gl.createProgram(); gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSource)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSource)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new RendererError(`Programme 3D invalide: ${gl.getProgramInfoLog(p)}`);
  return p;
}
function identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
function perspective(fov, aspect, near, far) {
  const f=1/Math.tan(fov/2), nf=1/(near-far);
  return [f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,(2*far*near)*nf,0];
}
function multiply(a,b){const out=new Array(16).fill(0);for(let c=0;c<4;c+=1)for(let r=0;r<4;r+=1)for(let k=0;k<4;k+=1)out[c*4+r]+=a[k*4+r]*b[c*4+k];return out;}
function normalize(v){const n=Math.hypot(v[0],v[1],v[2])||1;return [v[0]/n,v[1]/n,v[2]/n];}
function lookAt(eye,target,up){const z=normalize([eye[0]-target[0],eye[1]-target[1],eye[2]-target[2]]);const x=normalize([up[1]*z[2]-up[2]*z[1],up[2]*z[0]-up[0]*z[2],up[0]*z[1]-up[1]*z[0]]);const y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-(x[0]*eye[0]+x[1]*eye[1]+x[2]*eye[2]),-(y[0]*eye[0]+y[1]*eye[1]+y[2]*eye[2]),-(z[0]*eye[0]+z[1]*eye[1]+z[2]*eye[2]),1];}
function normal(a,b,c){return normalize([(b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1]),(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]),(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])]);}

export class WebGL3DRenderer {
  initialize(canvas) {
    this.canvas=canvas; this.gl=canvas.getContext('webgl2',{antialias:true,alpha:false}); if(!this.gl) throw new RendererError('WebGL2 indisponible pour le mode 3D');
    const gl=this.gl; this.program=program(gl); this.positionBuffer=gl.createBuffer(); this.normalBuffer=gl.createBuffer();
    this.attributes={position:gl.getAttribLocation(this.program,'aPosition'),normal:gl.getAttribLocation(this.program,'aNormal')}; this.uniforms={projection:gl.getUniformLocation(this.program,'uProjection'),view:gl.getUniformLocation(this.program,'uView')};
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.clearColor(0.025,0.095,0.11,1);
    this.resize(1,1,1);
  }
  resize(width,height,dpr=1){this.dpr=Math.max(1,dpr);this.canvas.width=Math.round(width*this.dpr);this.canvas.height=Math.round(height*this.dpr);this.canvas.style.width=`${width}px`;this.canvas.style.height=`${height}px`;}
  buildMesh(scene){
    const triangles=[]; const lines=[];
    for(const item of scene.features){
      const geometry=item.geometry; if(!geometry) continue;
      const faces=geometry.type==='TIN'||geometry.type==='PolyhedralSurface'?geometry.coordinates:[];
      for(const face of faces){
        const ring=face?.[0]; if(!ring) continue;
        const local=geometry.type==='TIN'?[ring.slice(0,-1)]:triangulateRing(ring);
        for(const tri of local){if(tri.length===3){triangles.push(tri);}}
        for(let i=1;i<ring.length;i+=1){lines.push([ring[i-1],ring[i]]);}
      }
    }
    const all=triangles.flat(); let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
    for(const p of all){minX=Math.min(minX,p[0]);minY=Math.min(minY,p[1]);minZ=Math.min(minZ,p[2]??0);maxX=Math.max(maxX,p[0]);maxY=Math.max(maxY,p[1]);maxZ=Math.max(maxZ,p[2]??0);}
    if(!Number.isFinite(minX)) return {positions:new Float32Array(),normals:new Float32Array(),center:[0,0,0],radius:1,triangles:0};
    const sx=maxX-minX||1, sy=maxY-minY||1, sz=maxZ-minZ||1; const scale=2/Math.max(sx,sy);
    const zScale=(scene.elevationExaggeration ?? .18) * Math.max(sx,sy) / Math.max(sz,1);
    const cx=(minX+maxX)/2,cy=(minY+maxY)/2,cz=(minZ+maxZ)/2;
    const positions=[];const normals=[];
    for(const tri of triangles){const a=[(tri[0][0]-cx)*scale,(tri[0][1]-cy)*scale,((tri[0][2]??0)-cz)*scale*zScale];const b=[(tri[1][0]-cx)*scale,(tri[1][1]-cy)*scale,((tri[1][2]??0)-cz)*scale*zScale];const c=[(tri[2][0]-cx)*scale,(tri[2][1]-cy)*scale,((tri[2][2]??0)-cz)*scale*zScale];const n=normal(a,b,c);positions.push(...a,...b,...c);normals.push(...n,...n,...n);}
    return {positions:new Float32Array(positions),normals:new Float32Array(normals),center:[cx,cy,cz],radius:Math.max(1,Math.hypot(sx*scale,sy*scale)*0.65),triangles:triangles.length};
  }
  render(scene){
    const gl=this.gl; gl.viewport(0,0,this.canvas.width,this.canvas.height); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT); if(!this.lastMesh || this.meshVersion !== scene.version){ this.lastMesh=this.buildMesh(scene); if(scene.grid?.positions?.length){ this.lastMesh.positions=new Float32Array([...this.lastMesh.positions,...scene.grid.positions]); this.lastMesh.normals=new Float32Array([...this.lastMesh.normals,...scene.grid.normals]); this.lastMesh.triangles+=scene.grid.triangles; } this.meshVersion=scene.version; } const mesh=this.lastMesh; if(!mesh.positions.length)return;
    gl.useProgram(this.program); gl.bindBuffer(gl.ARRAY_BUFFER,this.positionBuffer); gl.bufferData(gl.ARRAY_BUFFER,mesh.positions,gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(this.attributes.position); gl.vertexAttribPointer(this.attributes.position,3,gl.FLOAT,false,0,0); gl.bindBuffer(gl.ARRAY_BUFFER,this.normalBuffer); gl.bufferData(gl.ARRAY_BUFFER,mesh.normals,gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(this.attributes.normal); gl.vertexAttribPointer(this.attributes.normal,3,gl.FLOAT,false,0,0);
    const aspect=this.canvas.width/Math.max(1,this.canvas.height); const camera=scene.camera3d; const eye=[Math.sin(camera.azimuth)*Math.cos(camera.elevation)*camera.distance,Math.sin(camera.elevation)*camera.distance,Math.cos(camera.azimuth)*Math.cos(camera.elevation)*camera.distance]; const view=lookAt(eye,[0,0,0],[0,0,1]); const projection=perspective(Math.PI/4,aspect,0.02,100); gl.uniformMatrix4fv(this.uniforms.view,false,new Float32Array(view));gl.uniformMatrix4fv(this.uniforms.projection,false,new Float32Array(projection)); gl.drawArrays(gl.TRIANGLES,0,mesh.positions.length/3); scene.stats={...scene.stats,triangles:mesh.triangles,vertices:mesh.positions.length/3};
  }
  destroy(){if(this.gl){this.gl.deleteProgram(this.program);this.gl.deleteBuffer(this.positionBuffer);this.gl.deleteBuffer(this.normalBuffer);}this.canvas=null;this.gl=null;}
}
