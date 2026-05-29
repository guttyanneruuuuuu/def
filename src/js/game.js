// ===== Game orchestration: loop, timer, scoring, win/lose =====
import { Engine, Entity, nextId } from './engine.js';
import { Renderer } from './renderer.js';
import { InputController } from './input.js';
import { updateAI } from './ai.js';

export const MODES = {
  ffa1:  { label:'1 vs 1',   players:2, teams:false, duration:120 },
  ffa6:  { label:'6人バトル', players:6, teams:false, duration:120 },
  team33:{ label:'3 vs 3',   players:6, teams:true,  duration:120 },
};

export const COLORS = ['#ff6b6b','#4dabf7','#51cf66','#ffd43b','#cc5de8','#ff922b','#22b8cf','#f06595'];

export class Game {
  constructor({ canvas, hud }){
    this.canvas = canvas;
    this.hud = hud;
    this.renderer = new Renderer(canvas);
    this.input = new InputController(canvas, this.renderer);
    this.engine = null;
    this.localId = null;
    this.running = false;
    this.mode = 'ffa1';
    this.difficulty = 'normal';
    this.timeLeft = 120;
    this._last = 0;
    this._raf = null;
    this.net = null;           // netplay adapter (set externally)
    this.isHost = true;        // local/host authoritative
    this.onEnd = ()=>{};

    this.input.onLaunch = (dx,dz,power)=>this._localLaunch(dx,dz,power);
  }

  // players: [{name,color,isAI,isLocal,team}]
  setup(mode, players, difficulty='normal'){
    this.mode = mode; this.difficulty = difficulty;
    const cfg = MODES[mode];
    this.timeLeft = cfg.duration;
    this.engine = new Engine({
      mode,
      onScore:(att,vic)=>this._onScore(att,vic),
      onHit:(a,b,s)=>this._onHit(a,b,s),
      onFall:(e)=>this._onFall(e),
    });

    // clear old meshes
    for(const id of [...this.renderer.meshes.keys()]) this.renderer.removeMesh(id);

    const n = players.length;
    players.forEach((p,i)=>{
      const ent = new Entity({
        id: p.id ?? nextId(),
        name:p.name, color:p.color, isAI:p.isAI, isLocal:p.isLocal,
        team: cfg.teams ? (p.team ?? (i<n/2?0:1)) : null,
      });
      const sp = this.engine.spawnPosition(i, n, ent.team);
      ent.x = sp.x; ent.z = sp.z;
      this.engine.add(ent);
      if(p.isLocal){ this.localId = ent.id; this.input.setLocal(ent); }
    });

    this.input.enable(true);
    this._renderAll();
    this._buildScoreboard();
  }

  _localLaunch(dx,dz,power){
    if(this.net && !this.isHost){
      // client sends intent to host
      this.net.sendLaunch(this.localId, dx, dz, power);
    } else {
      this.engine.launch(this.localId, dx, dz, power);
    }
    this.renderer.burst(this.engine.get(this.localId).x, this.engine.get(this.localId).z, this.engine.get(this.localId).color, 6, 0.6);
  }

  // host applies a remote client's launch
  applyRemoteLaunch(id,dx,dz,power){
    if(this.engine) this.engine.launch(id,dx,dz,power);
  }

  start(){
    this.running = true;
    this._last = performance.now();
    this.hud.show(true);
    cancelAnimationFrame(this._raf);
    this._loop();
  }

  stop(){
    this.running = false;
    cancelAnimationFrame(this._raf);
    this.input.enable(false);
    this.hud.show(false);
  }

  _loop(){
    this._raf = requestAnimationFrame(()=>this._loop());
    const now = performance.now();
    let dt = (now - this._last)/1000;
    this._last = now;
    if(dt > 0.05) dt = 0.05; // clamp
    this.update(dt);
    this.render(dt);
  }

  update(dt){
    if(!this.running) return;
    // timer (host authoritative; client receives state)
    if(this.isHost){
      this.timeLeft -= dt;
      if(this.timeLeft <= 0){ this.timeLeft = 0; this._end(); return; }

      // AI
      for(const e of this.engine.list()){
        if(e.isAI) updateAI(this.engine, e, dt, this.difficulty);
      }
      this.engine.step(dt);

      // broadcast state to clients
      if(this.net && this.net.broadcastState){
        this.net.broadcastState(this.snapshot());
      }
    }
    this.hud.updateTimer(this.timeLeft);
    this._buildScoreboard();
  }

  render(dt){
    // invuln blink flag
    for(const e of this.engine.list()){
      e._blinkInv = e.invulnUntil > this.engine.time && Math.floor(this.engine.time*10)%2===0;
      this.renderer.sync(e);
    }
    const local = this.engine.get(this.localId);
    // charge ring + aim UI
    if(local){
      const power = this.input.chargePower();
      this.renderer.setCharge(this.localId, this.input.active, power);
      this.hud.drawAim(this.input, this.renderer, local);
    }
    // spawn particle effects from sim events
    for(const ev of this.engine.drainEvents()){
      if(ev.type==='hit') this.renderer.burst(ev.x,ev.z,0xffffff, Math.min(18, 6+ev.strength), Math.min(2,ev.strength*0.2));
      else if(ev.type==='fall') this.renderer.burst(ev.x,ev.z, ev.color, 22, 1.6);
    }
    this.renderer.setCameraFollow(local && local.alive ? local : null);
    this.renderer.render(dt);
  }

  _renderAll(){ for(const e of this.engine.list()) this.renderer.sync(e); }

  _onScore(att,vic){ this.hud.toast(`${att.name} が ${vic.name} を落とした！`); }
  _onHit(a,b,s){ if(navigator.vibrate && s>6 && (a.isLocal||b.isLocal)) navigator.vibrate(15); }
  _onFall(e){ if(e.isLocal && navigator.vibrate) navigator.vibrate([30,40,30]); }

  _buildScoreboard(){
    if(!this.engine) return;
    const cfg = MODES[this.mode];
    let data;
    if(cfg.teams){
      const t0 = this.engine.list().filter(e=>e.team===0).reduce((a,e)=>a+e.score,0);
      const t1 = this.engine.list().filter(e=>e.team===1).reduce((a,e)=>a+e.score,0);
      data = [
        { name:'青チーム', color:'#4dabf7', score:t0, me:this.engine.get(this.localId)?.team===0 },
        { name:'赤チーム', color:'#ff6b6b', score:t1, me:this.engine.get(this.localId)?.team===1 },
      ];
    } else {
      data = this.engine.list().map(e=>({ name:e.name, color:e.color, score:e.score, me:e.id===this.localId }))
        .sort((a,b)=>b.score-a.score).slice(0,4);
    }
    this.hud.updateScoreboard(data);
  }

  snapshot(){
    return {
      t: this.timeLeft,
      ents: this.engine.list().map(e=>({ id:e.id, x:+e.x.toFixed(3), z:+e.z.toFixed(3), vx:+e.vx.toFixed(2), vz:+e.vz.toFixed(2), s:e.score, a:e.alive?1:0 }))
    };
  }

  // client applies host snapshot
  applySnapshot(snap){
    if(!this.engine) return;
    this.timeLeft = snap.t;
    for(const es of snap.ents){
      const e = this.engine.get(es.id);
      if(!e) continue;
      // smooth a touch toward target to reduce jitter
      e.x += (es.x - e.x)*0.5; e.z += (es.z - e.z)*0.5;
      e.vx = es.vx; e.vz = es.vz;
      e.score = es.s; e.alive = !!es.a;
    }
  }

  _end(){
    this.running = false;
    cancelAnimationFrame(this._raf);
    this.input.enable(false);
    const cfg = MODES[this.mode];
    let board;
    if(cfg.teams){
      const t0 = this.engine.list().filter(e=>e.team===0).reduce((a,e)=>a+e.score,0);
      const t1 = this.engine.list().filter(e=>e.team===1).reduce((a,e)=>a+e.score,0);
      board = [
        { name:'青チーム', color:'#4dabf7', score:t0 },
        { name:'赤チーム', color:'#ff6b6b', score:t1 },
      ].sort((a,b)=>b.score-a.score);
    } else {
      board = this.engine.list().map(e=>({ name:e.name, color:e.color, score:e.score, me:e.id===this.localId }))
        .sort((a,b)=>b.score-a.score);
    }
    this.hud.show(false);
    if(this.net && this.net.broadcastEnd && this.isHost) this.net.broadcastEnd(board);
    this.onEnd(board);
  }
}
