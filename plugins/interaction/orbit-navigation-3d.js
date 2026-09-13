export class OrbitNavigation3D {
  constructor(canvas, state, { change } = {}) {
    this.canvas = canvas; this.state = state; this.change = change ?? (() => {}); this.active = null;
    this.onPointerDown = (event) => { this.active = { x: event.clientX, y: event.clientY }; this.canvas.setPointerCapture?.(event.pointerId); };
    this.onPointerMove = (event) => { if (!this.active) return; const dx=event.clientX-this.active.x; const dy=event.clientY-this.active.y; this.active={x:event.clientX,y:event.clientY}; this.state.azimuth += dx*0.008; this.state.elevation=Math.max(-1.35,Math.min(1.35,this.state.elevation+dy*0.008)); this.change({reason:'orbit'}); };
    this.onPointerUp = () => { this.active=null; };
    this.onWheel = (event) => { event.preventDefault(); const factor=Math.exp(event.deltaY*0.001); this.state.distance=Math.max(1.2,Math.min(12,this.state.distance*factor)); this.change({reason:'zoom-3d'}); };
    canvas.addEventListener('pointerdown',this.onPointerDown);canvas.addEventListener('pointermove',this.onPointerMove);canvas.addEventListener('pointerup',this.onPointerUp);canvas.addEventListener('pointercancel',this.onPointerUp);canvas.addEventListener('wheel',this.onWheel,{passive:false});
  }
  destroy(){this.canvas?.removeEventListener('pointerdown',this.onPointerDown);this.canvas?.removeEventListener('pointermove',this.onPointerMove);this.canvas?.removeEventListener('pointerup',this.onPointerUp);this.canvas?.removeEventListener('pointercancel',this.onPointerUp);this.canvas?.removeEventListener('wheel',this.onWheel);this.canvas=null;}
}
