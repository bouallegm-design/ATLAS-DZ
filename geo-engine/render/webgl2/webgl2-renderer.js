import { WebGL1Renderer } from '../webgl1/webgl1-renderer.js';

export class WebGL2Renderer extends WebGL1Renderer {
  constructor(options = {}) { super({ ...options, contextKind: 'webgl2' }); }

  vertexShader() {
    return `#version 300 es
    in vec2 a_position; uniform vec2 u_viewport; uniform float u_quantization; uniform float u_pointSize; uniform float u_fillRatio;
    void main(){vec2 p=a_position/u_quantization;gl_Position=vec4(p.x/u_viewport.x*2.0-1.0,1.0-p.y/u_viewport.y*2.0,0.,1.);gl_PointSize=u_pointSize;}`;
  }

  fragmentShader() {
    return `#version 300 es
    precision mediump float; uniform vec4 u_color; uniform vec4 u_strokeColor; uniform float u_circle; uniform float u_fillRatio; out vec4 outputColor;
    void main(){if(u_circle>.5){float d=length(gl_PointCoord*2.0-1.0);float a=1.0-smoothstep(.92,1.0,d);if(a<=0.0)discard;float f=1.0-smoothstep(max(0.0,u_fillRatio-.08),u_fillRatio,d);vec4 c=mix(u_strokeColor,u_color,f);outputColor=vec4(c.rgb,c.a*a);return;}outputColor=u_color;}`;
  }
}