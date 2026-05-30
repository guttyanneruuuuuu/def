// ===== HUD: timer, scoreboard, aim+trajectory, powerup, combo, countdown, toasts (v2) =====
import { PLAYER, POWERUPS, ARENA } from './engine.js';

export class HUD {
  constructor(){
    this.el = document.getElementById('hud');
    this.timerEl = document.getElementById('timer');
    this.scoreEl = document.getElementById('scoreboard');
    this.hintEl = document.getElementById('hud-hint');
    this.aim = document.getElementById('aim-layer');
    this.countEl = document.getElementById('countdown');
    this.powerEl = document.getElementById('power-status');
    this._hintTimer = null;
  }

  show(v){
    this.el.classList.toggle('hidden', !v);
    this.aim.classList.toggle('hidden', !v);
    if(v){
      this.hintEl.style.opacity = '1';
      clearTimeout(this._hintTimer);
      this._hintTimer = setTimeout(()=>{ this.hintEl.style.opacity='0'; }, 5000);
    }
  }

  showCountdown(v){
    if(!this.countEl) return;
    this.countEl.classList.remove('hidden','go');
    this.countEl.textContent = v;
    if(v==='GO!') this.countEl.classList.add('go');
    // retrigger animation
    this.countEl.style.animation='none';
    void this.countEl.offsetWidth;
    this.countEl.style.animation='';
  }
  hideCountdown(){ if(this.countEl) this.countEl.classList.add('hidden'); }

  updateTimer(t){
    const m = Math.floor(t/60);
    const s = Math.floor(t%60);
    this.timerEl.textContent = `${m}:${s.toString().padStart(2,'0')}`;
    this.timerEl.classList.toggle('warn', t <= 15);
  }

  updateScoreboard(rows){
    const html = rows.map(r=>`
      <div class="score-pill ${r.me?'me':''}">
        <span class="dot" style="background:${r.color}"></span>
        <span class="nm">${escapeHtml(r.name)}</span>
        <span class="sc">${r.score}</span>
      </div>`).join('');
    if(this.scoreEl._cache !== html){ this.scoreEl.innerHTML = html; this.scoreEl._cache = html; }
  }

  // active power-up chip + combo badge
  updatePower(power, remain, ready, combo){
    if(!this.powerEl) return;
    let html='';
    if(power && remain>0){
      const def = POWERUPS[power];
      const pct = Math.max(0, Math.min(1, remain/def.dur));
      html += `<div class="pw-chip" style="--c:${def.color}">
        <span class="pw-ic">${def.icon}</span><span class="pw-lb">${def.label}</span>
        <span class="pw-bar"><i style="width:${pct*100}%"></i></span>
      </div>`;
    }
    if(combo>=2){
      html += `<div class="combo-badge">🔥 ${combo} コンボ</div>`;
    }
    if(this.powerEl._cache !== html){ this.powerEl.innerHTML = html; this.powerEl._cache = html; }
  }

  // draw slingshot aim + predicted trajectory + cooldown gate
  drawAim(input, renderer, local, ready, engine){
    if(!input.active){ if(this.aim._has){ this.aim.innerHTML=''; this.aim._has=false; } return; }
    const base = renderer.worldToScreen(local.x, local.z);
    const dx = input.curX - input.startX;
    const dy = input.curY - input.startY;
    const power = input.chargePower();

    const W = window.innerWidth, H = window.innerHeight;
    this.aim.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.aim.setAttribute('width', W);
    this.aim.setAttribute('height', H);

    const gated = ready < 0.999;
    const hue = gated ? 0 : (130 - power*130);  // green->red as power rises (gray-red if gated)
    const sat = gated ? 0 : 90;
    const lum = gated ? 55 : 55;
    const col = `hsl(${hue},${sat}%,${lum}%)`;

    // ---- predicted trajectory (simulate launch physics quickly) ----
    let pathPts = '';
    if(!gated && power>0.05){
      const dir = input.launchDirWorld();
      let px=local.x, pz=local.z;
      let mult = PLAYER.launchPower;
      if(local.hasPower && local.hasPower('power')) mult*=1.45;
      if(local.hasPower && local.hasPower('heavy')) mult*=0.82;
      let vx = dir.x*mult*power, vz = dir.z*mult*power;
      const dt=0.05, R = engine?engine.arenaRadius:ARENA.radius;
      const pts=[];
      for(let i=0;i<28;i++){
        const fr = Math.max(0,1-PLAYER.friction*dt);
        vx*=fr; vz*=fr; px+=vx*dt; pz+=vz*dt;
        const sc = renderer.worldToScreen(px,pz);
        pts.push(`${sc.x.toFixed(1)},${sc.y.toFixed(1)}`);
        if(Math.hypot(px,pz) > R) break;        // would fall off — stop
        if(Math.hypot(vx,vz) < 1.2) break;       // came to rest
      }
      pathPts = pts.join(' ');
    }

    const cur = { x: input.curX, y: input.curY };
    // pull-back handle position (where finger is)
    const r1 = 26 + power*18;

    let inner = '';
    // trajectory dots
    if(pathPts){
      inner += `<polyline points="${base.x},${base.y} ${pathPts}" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round" stroke-dasharray="2 12" opacity="0.85"/>`;
    }
    // charge ring at ball
    inner += `<circle cx="${base.x}" cy="${base.y}" r="${30+power*34}" fill="none" stroke="${col}" stroke-width="4" stroke-dasharray="7 9" opacity="0.6"/>`;
    // power arc (fills with charge)
    const circ = 2*Math.PI*(30+power*34);
    inner += `<circle cx="${base.x}" cy="${base.y}" r="${30+power*34}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"
      stroke-dasharray="${circ}" stroke-dashoffset="${circ*(1-power)}" transform="rotate(-90 ${base.x} ${base.y})" opacity="0.95"/>`;
    // finger handle
    inner += `<circle cx="${cur.x}" cy="${cur.y}" r="${r1}" fill="${col}" opacity="0.22"/>`;
    inner += `<circle cx="${cur.x}" cy="${cur.y}" r="${r1*0.5}" fill="${col}" opacity="0.5"/>`;
    // line from ball to finger (the band being pulled)
    inner += `<line x1="${base.x}" y1="${base.y}" x2="${cur.x}" y2="${cur.y}" stroke="${col}" stroke-width="3" opacity="0.4" stroke-dasharray="4 6"/>`;

    if(gated){
      inner += `<text x="${base.x}" y="${base.y-46}" text-anchor="middle" fill="#fff" font-size="15" font-weight="800" opacity="0.9">チャージ中…</text>`;
    }

    this.aim.innerHTML = inner;
    this.aim._has = true;
  }

  toast(msg, kind=''){
    const t = document.createElement('div');
    t.className = 'toast' + (kind?' toast-'+kind:''); t.textContent = msg;
    document.getElementById('app').appendChild(t);
    setTimeout(()=>{ t.style.opacity='0'; t.style.transition='opacity .4s'; }, 1100);
    setTimeout(()=>t.remove(), 1600);
  }
}

function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
