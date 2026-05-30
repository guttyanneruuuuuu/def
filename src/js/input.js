// ===== Touch/Pointer input: drag from anywhere, release to launch (slingshot) =====
// v2: anywhere-drag (not just on the ball), dead-zone, power clamp, ready-gating.
export class InputController {
  constructor(canvas, renderer){
    this.canvas = canvas;
    this.renderer = renderer;
    this.active = false;
    this.startX = 0; this.startY = 0;
    this.curX = 0; this.curY = 0;
    this.localEntity = null;
    this.enabled = false;
    this.maxDragPx = 160;   // px drag for full power (computed on resize)
    this.minDragPx = 14;    // dead zone
    this.onLaunch = ()=>{};
    this.onChargeStart = ()=>{};
    this.onChargeMove = ()=>{};
    this.canLaunch = ()=>true;   // gating callback (cooldown etc.)

    this._bind();
    this._recalc();
    window.addEventListener('resize', ()=>this._recalc());
  }

  _recalc(){
    const w = window.innerWidth, h = window.innerHeight;
    this.maxDragPx = Math.min(w,h) * 0.34;
  }

  setLocal(entity){ this.localEntity = entity; }
  enable(v){ this.enabled = v; if(!v) this.active=false; }

  _pos(e){
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX, y: t.clientY };
  }

  _bind(){
    const down = (e)=>{
      if(!this.enabled || !this.localEntity || !this.localEntity.alive) return;
      const p = this._pos(e);
      this.active = true;
      this.startX = p.x; this.startY = p.y;
      this.curX = p.x; this.curY = p.y;
      this.localEntity.charging = true;
      this.onChargeStart();
      e.preventDefault();
    };
    const move = (e)=>{
      if(!this.active) return;
      const p = this._pos(e);
      this.curX = p.x; this.curY = p.y;
      this.onChargeMove(this.chargePower());
      e.preventDefault();
    };
    const up = (e)=>{
      if(!this.active) return;
      this.active = false;
      const dx = this.curX - this.startX;
      const dy = this.curY - this.startY;
      const len = Math.hypot(dx,dy);
      if(this.localEntity){ this.localEntity.charging = false; }
      if(len < this.minDragPx){ return; }            // tap = no launch
      const power = Math.min(1, (len-this.minDragPx) / (this.maxDragPx-this.minDragPx));
      const dir = this._screenDirToWorld(-dx, -dy);   // opposite of drag (slingshot)
      this.onLaunch(dir.x, dir.z, Math.max(0.12, power));
      if(e.preventDefault) e.preventDefault();
    };

    this.canvas.addEventListener('touchstart', down, {passive:false});
    this.canvas.addEventListener('touchmove', move, {passive:false});
    this.canvas.addEventListener('touchend', up, {passive:false});
    this.canvas.addEventListener('touchcancel', up, {passive:false});
    this.canvas.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  // map a screen-space direction (dx,dy in px) to world XZ direction
  _screenDirToWorld(dx, dy){
    const e = this.localEntity;
    const base = this.renderer.worldToScreen(e.x, e.z);
    const w1 = this.renderer.screenToWorld(base.x + dx, base.y + dy);
    let wx = w1.x - e.x, wz = w1.z - e.z;
    const len = Math.hypot(wx,wz) || 1;
    return { x: wx/len, z: wz/len };
  }

  // current launch direction in world space (normalized) — for trajectory preview
  launchDirWorld(){
    const dx = this.curX - this.startX, dy = this.curY - this.startY;
    return this._screenDirToWorld(-dx, -dy);
  }

  chargePower(){
    if(!this.active) return 0;
    const len = Math.hypot(this.curX-this.startX, this.curY-this.startY);
    return Math.min(1, Math.max(0,(len-this.minDragPx)/(this.maxDragPx-this.minDragPx)));
  }
}
