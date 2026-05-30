// ===== Game orchestration: loop, timer, scoring, win/lose (v2) =====
import { Engine, Entity, nextId, resetIds, POWERUPS } from './engine.js';
import { Renderer } from './renderer.js';
import { InputController } from './input.js';
import { updateAI } from './ai.js';
import { sound } from './audio.js';

export const MODES = {
  ffa1:  { label:'1 vs 1',   players:2, teams:false, duration:90  },
  ffa6:  { label:'6人バトル', players:6, teams:false, duration:100 },
  team33:{ label:'3 vs 3',   players:6, teams:true,  duration:110 },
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
    this.countdown = 0;        // pre-match countdown timer
    this.mode = 'ffa1';
    this.difficulty = 'normal';
    this.timeLeft = 90;
    this._last = 0;
    this._raf = null;
    this.net = null;
    this.isHost = true;
    this.onEnd = ()=>{};
    this._chargeSndCd = 0;

    this.input.onLaunch = (dx,dz,power)=>this._localLaunch(dx,dz,power);
    this.input.onChargeStart = ()=>{ sound.resume(); };
    this.input.canLaunch = ()=> this.engine ? this.engine.dashReady(this.localId)>=0.999 : false;
  }

  setup(mode, players, difficulty='normal'){
    this.mode = mode; this.difficulty = difficulty;
    const cfg = MODES[mode];
    this.timeLeft = cfg.duration;
    resetIds();
    this.engine = new Engine({
      mode,
      matchDuration: cfg.duration,
      pickups: true,
      onScore:(att,vic,gained,combo)=>this._onScore(att,vic,gained,combo),
      onHit:(a,b,s)=>this._onHit(a,b,s),
      onFall:(e)=>this._onFall(e),
      onPickup:(e,kind)=>this._onPickup(e,kind),
    });

    for(const id of [...this.renderer.meshes.keys()]) this.renderer.removeMesh(id);
    this.renderer.clearPickups();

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

    this.input.enable(false);   // enabled after countdown
    this._renderAll();
    this._buildScoreboard();
  }

  _localLaunch(dx,dz,power){
    const ok = this.net && !this.isHost
      ? (this.net.sendLaunch(this.localId, dx, dz, power), this.engine.dashReady(this.localId)>=0.999)
      : this.engine.launch(this.localId, dx, dz, power);
    if(ok){
      sound.launch(power);
      const me = this.engine.get(this.localId);
      if(me) this.renderer.dashTrail(me.x, me.z, me.color, dx, dz);
    }
  }

  applyRemoteLaunch(id,dx,dz,power){
    if(this.engine) this.engine.launch(id,dx,dz,power);
  }

  start(){
    this.running = true;
    this.countdown = 3.2;     // "3,2,1,GO!"
    this._last = performance.now();
    this.hud.show(true);
    this.hud.showCountdown(3);
    sound.resume();
    sound.startMusic();
    cancelAnimationFrame(this._raf);
    this._loop();
  }

  stop(){
    this.running = false;
    cancelAnimationFrame(this._raf);
    this.input.enable(false);
    this.hud.show(false);
    sound.stopMusic();
  }

  _loop(){
    this._raf = requestAnimationFrame(()=>this._loop());
    const now = performance.now();
    let dt = (now - this._last)/1000;
    this._last = now;
    if(dt > 0.05) dt = 0.05;
    this.update(dt);
    this.render(dt);
  }

  update(dt){
    if(!this.running) return;

    // pre-match countdown
    if(this.countdown > 0){
      const prev = Math.ceil(this.countdown);
      this.countdown -= dt;
      const cur = Math.ceil(this.countdown);
      if(cur !== prev){
        if(cur >= 1){ this.hud.showCountdown(cur); sound.countdown(false); }
      }
      if(this.countdown <= 0){
        this.hud.showCountdown('GO!');
        sound.countdown(true);
        this.input.enable(true);
        setTimeout(()=>this.hud.hideCountdown(), 600);
      }
      this.hud.updateTimer(this.timeLeft);
      this._buildScoreboard();
      return;
    }

    if(this.isHost){
      this.timeLeft -= dt;
      if(this.timeLeft <= 0){ this.timeLeft = 0; this._end(); return; }
      for(const e of this.engine.list()){
        if(e.isAI) updateAI(this.engine, e, dt, this.difficulty);
      }
      this.engine.step(dt);
      if(this.net && this.net.broadcastState){
        this.net.broadcastState(this.snapshot());
      }
    }
    this.hud.updateTimer(this.timeLeft);
    this._buildScoreboard();
  }

  render(dt){
    const eng = this.engine;
    // sync arena visual
    this.renderer.setArenaRadius(eng.arenaRadius);

    for(const e of eng.list()){
      e._blinkInv = e.invulnUntil > eng.time && Math.floor(eng.time*10)%2===0;
      e._dashReady = eng.dashReady(e.id);
      this.renderer.sync(e);
    }
    this.renderer.syncPickups(eng.pickups);

    const local = eng.get(this.localId);
    if(local){
      const power = this.input.chargePower();
      this.renderer.setCharge(this.localId, this.input.active, power);
      const ready = eng.dashReady(this.localId);
      this.hud.drawAim(this.input, this.renderer, local, ready, this.engine);
      this.hud.updatePower(local.power, local.powerUntil - eng.time, ready, local.combo);
    }

    // sim events -> effects
    for(const ev of eng.drainEvents()){
      switch(ev.type){
        case 'hit': {
          this.renderer.burst(ev.x,ev.z,0xffffff, Math.min(20, 6+ev.strength), Math.min(2,ev.strength*0.22));
          this.renderer.shockwave(ev.x,ev.z,0xffffff, Math.min(4, 1.5+ev.strength*0.18), 0.4);
          this.renderer.addShake(Math.min(0.5, ev.strength*0.04));
          break;
        }
        case 'fall':
          this.renderer.burst(ev.x,ev.z, ev.color, 26, 1.8);
          this.renderer.shockwave(ev.x,ev.z, ev.color, 4.5, 0.55);
          break;
        case 'dash':
          this.renderer.shockwave(ev.x,ev.z, ev.color, 1.6, 0.3);
          break;
        case 'spawn':
          this.renderer.shockwave(ev.x,ev.z, ev.color, 2, 0.4);
          break;
        case 'pickup-get':
          this.renderer.burst(ev.x,ev.z, (POWERUPS[ev.kind]?.color)||'#fff', 16, 1.2);
          break;
      }
    }

    this.renderer.setCameraFollow(local && local.alive ? local : null);
    this.renderer.render(dt);
  }

  _renderAll(){ for(const e of this.engine.list()) this.renderer.sync(e); }

  _onScore(att,vic,gained,combo){
    if(combo>=2){
      this.hud.toast(`${att.name} ${combo}コンボ！ +${gained}`, 'combo');
      if(att.isLocal) sound.combo(combo);
    } else {
      this.hud.toast(`${att.name} が ${vic.name} を落とした！`);
    }
    if(att.isLocal || vic.isLocal) sound.knockout();
    if(vic.isLocal) this.renderer.addShake(0.6);
  }
  _onHit(a,b,s){
    if((a.isLocal||b.isLocal)){
      if(navigator.vibrate && s>6) navigator.vibrate(Math.min(40, s*3));
      sound.hit(s);
    }
  }
  _onFall(e){ if(e.isLocal && navigator.vibrate) navigator.vibrate([30,40,30]); }
  _onPickup(e,kind){
    if(e.isLocal){ sound.pickup(); this.hud.toast(`${POWERUPS[kind].icon} ${POWERUPS[kind].label} GET!`, 'power'); }
  }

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

  applySnapshot(snap){
    if(!this.engine) return;
    this.timeLeft = snap.t;
    for(const es of snap.ents){
      const e = this.engine.get(es.id);
      if(!e) continue;
      e.x += (es.x - e.x)*0.5; e.z += (es.z - e.z)*0.5;
      e.vx = es.vx; e.vz = es.vz;
      e.score = es.s; e.alive = !!es.a;
    }
  }

  _end(){
    this.running = false;
    cancelAnimationFrame(this._raf);
    this.input.enable(false);
    sound.stopMusic();
    const cfg = MODES[this.mode];
    let board;
    if(cfg.teams){
      const t0 = this.engine.list().filter(e=>e.team===0).reduce((a,e)=>a+e.score,0);
      const t1 = this.engine.list().filter(e=>e.team===1).reduce((a,e)=>a+e.score,0);
      board = [
        { name:'青チーム', color:'#4dabf7', score:t0, me:this.engine.get(this.localId)?.team===0 },
        { name:'赤チーム', color:'#ff6b6b', score:t1, me:this.engine.get(this.localId)?.team===1 },
      ].sort((a,b)=>b.score-a.score);
    } else {
      board = this.engine.list().map(e=>({ name:e.name, color:e.color, score:e.score, me:e.id===this.localId }))
        .sort((a,b)=>b.score-a.score);
    }
    this.hud.show(false);
    // win/lose jingle
    const me = board.find(b=>b.me);
    if(me && board.indexOf(me)===0) sound.win(); else sound.lose();
    if(this.net && this.net.broadcastEnd && this.isHost) this.net.broadcastEnd(board);
    this.onEnd(board);
  }
}
