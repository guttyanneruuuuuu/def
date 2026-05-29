// ===== HUD: timer, scoreboard, aim indicator, toasts =====
export class HUD {
  constructor(){
    this.el = document.getElementById('hud');
    this.timerEl = document.getElementById('timer');
    this.scoreEl = document.getElementById('scoreboard');
    this.hintEl = document.getElementById('hud-hint');
    this.aim = document.getElementById('aim-layer');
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

  updateTimer(t){
    const m = Math.floor(t/60);
    const s = Math.floor(t%60);
    this.timerEl.textContent = `${m}:${s.toString().padStart(2,'0')}`;
    this.timerEl.classList.toggle('warn', t <= 15);
  }

  updateScoreboard(rows){
    // diff-based render to avoid layout thrash
    const html = rows.map(r=>`
      <div class="score-pill ${r.me?'me':''}">
        <span class="dot" style="background:${r.color}"></span>
        <span class="nm">${escapeHtml(r.name)}</span>
        <span class="sc">${r.score}</span>
      </div>`).join('');
    if(this.scoreEl._cache !== html){ this.scoreEl.innerHTML = html; this.scoreEl._cache = html; }
  }

  drawAim(input, renderer, local){
    if(!input.active){ if(this.aim._has){ this.aim.innerHTML=''; this.aim._has=false; } return; }
    const base = renderer.worldToScreen(local.x, local.z);
    const dx = input.curX - input.startX;
    const dy = input.curY - input.startY;
    const len = Math.hypot(dx,dy);
    const power = input.chargePower();
    // launch dir = opposite of drag; arrow from ball toward launch
    const ax = base.x - dx, ay = base.y - dy;
    const hue = 40 - power*40;
    const col = `hsl(${hue},90%,55%)`;
    this.aim.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
    this.aim.setAttribute('width', window.innerWidth);
    this.aim.setAttribute('height', window.innerHeight);
    this.aim.innerHTML = `
      <line x1="${base.x}" y1="${base.y}" x2="${ax}" y2="${ay}" stroke="${col}" stroke-width="${6+power*8}" stroke-linecap="round" opacity="0.85"/>
      <circle cx="${ax}" cy="${ay}" r="${10+power*14}" fill="${col}" opacity="0.9"/>
      <circle cx="${input.curX}" cy="${input.curY}" r="20" fill="none" stroke="#23344d" stroke-width="3" opacity="0.4"/>
      <circle cx="${base.x}" cy="${base.y}" r="${28+power*30}" fill="none" stroke="${col}" stroke-width="3" stroke-dasharray="6 8" opacity="0.5"/>
    `;
    this.aim._has = true;
  }

  toast(msg){
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.getElementById('app').appendChild(t);
    setTimeout(()=>{ t.style.opacity='0'; t.style.transition='opacity .4s'; }, 1100);
    setTimeout(()=>t.remove(), 1600);
  }
}

function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
