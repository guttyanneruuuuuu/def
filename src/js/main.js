// ===== Entry point: menu navigation + game launch =====
import { Game, MODES, COLORS } from './game.js';
import { HUD } from './hud.js';
import { sound } from './audio.js';

const canvas = document.getElementById('game-canvas');
const hud = new HUD();
const game = new Game({ canvas, hud });

// ---------- sound toggle ----------
const soundBtn = document.getElementById('sound-toggle');
let soundOn = true;
soundBtn?.addEventListener('click', ()=>{
  soundOn = !soundOn;
  sound.setMuted(!soundOn);
  soundBtn.textContent = soundOn ? '🔊' : '🔇';
  if(soundOn) sound.resume();
});
// resume audio on first interaction
const resumeAudio = ()=>{ sound.resume(); window.removeEventListener('pointerdown', resumeAudio); };
window.addEventListener('pointerdown', resumeAudio);

// idle render so background looks alive
let idleRAF;
function idleLoop(){
  idleRAF = requestAnimationFrame(idleLoop);
  game.renderer.setCameraFollow(null);
  game.renderer.render(0.016);
}
idleLoop();

// ---------- screen navigation ----------
const screens = {};
document.querySelectorAll('.screen').forEach(s=>screens[s.id.replace('screen-','')]=s);
function goto(name){
  Object.values(screens).forEach(s=>s.classList.remove('active'));
  if(screens[name]) screens[name].classList.add('active');
}
document.querySelectorAll('[data-go]').forEach(b=>{
  b.addEventListener('click', ()=>{ sound.resume(); sound.uiTap(); goto(b.dataset.go); });
});

// ---------- segmented controls ----------
function bindSeg(id, onChange){
  const seg = document.getElementById(id);
  if(!seg) return;
  seg.addEventListener('click', e=>{
    const btn = e.target.closest('.seg-btn'); if(!btn) return;
    sound.uiTap();
    seg.querySelectorAll('.seg-btn').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    onChange && onChange(btn.dataset);
  });
}
let soloMode='ffa1', soloDiff='normal', soloColor=COLORS[0];
bindSeg('solo-mode', d=>soloMode=d.mode);
bindSeg('solo-diff', d=>soloDiff=d.diff);

// ---------- color pickers ----------
function buildColorPicker(id, onPick, initial){
  const wrap = document.getElementById(id);
  if(!wrap) return;
  wrap.innerHTML='';
  COLORS.forEach((c,i)=>{
    const sw = document.createElement('div');
    sw.className='color-swatch'+(c===initial?' active':'');
    sw.style.background=c;
    sw.addEventListener('click', ()=>{
      wrap.querySelectorAll('.color-swatch').forEach(s=>s.classList.remove('active'));
      sw.classList.add('active');
      onPick(c);
    });
    wrap.appendChild(sw);
  });
}
buildColorPicker('solo-color', c=>soloColor=c, COLORS[0]);

// ---------- solo start ----------
document.getElementById('solo-start').addEventListener('click', ()=>{
  startSolo(soloMode, soloDiff, soloColor);
});

function aiName(i){ const names=['ボット','コマ丸','ずんぐり','まるお','ぽよ','ごろー','たまき','くるみ']; return names[i%names.length]; }

function buildPlayers(mode, myColor, myName='あなた'){
  const cfg = MODES[mode];
  const n = cfg.players;
  const used = new Set([myColor]);
  const players = [];
  // local human
  players.push({ name:myName, color:myColor, isAI:false, isLocal:true, team: cfg.teams?0:null });
  for(let i=1;i<n;i++){
    let c = COLORS.find(c=>!used.has(c)) || COLORS[i%COLORS.length];
    used.add(c);
    players.push({ name:aiName(i-1), color:c, isAI:true, isLocal:false, team: cfg.teams?(i<n/2?0:1):null });
  }
  return players;
}

function startSolo(mode, diff, color){
  const players = buildPlayers(mode, color);
  goto('__none__');
  cancelAnimationFrame(idleRAF);
  game.isHost = true; game.net = null;
  game.setup(mode, players, diff);
  game.onEnd = showResult;
  game.start();
}

// ---------- result ----------
function showResult(board){
  const isTeam = MODES[game.mode].teams;
  const title = document.getElementById('result-title');
  const win = board[0];
  if(isTeam){ title.textContent = board[0].score===board[1].score ? '引き分け！' : `${win.name}の勝ち！`; }
  else {
    const me = board.find(b=>b.me);
    const myRank = board.indexOf(me)+1;
    title.textContent = me ? (myRank===1?'🏆 あなたの勝ち！':`${myRank}位 / ${board.length}人`) : 'リザルト';
  }
  const el = document.getElementById('result-board');
  el.innerHTML = board.map((r,i)=>`
    <div class="result-row ${i===0?'winner':''}" style="animation-delay:${i*0.08}s">
      <span class="rank">${['🥇','🥈','🥉'][i]||(i+1)}</span>
      <span class="dot" style="background:${r.color}"></span>
      <span class="nm">${escapeHtml(r.name)}${r.me?' (あなた)':''}</span>
      <span class="sc">${r.score}点</span>
    </div>`).join('');
  goto('result');
  idleLoop();
}

// rematch
document.getElementById('rematch').addEventListener('click', ()=>{
  if(lastOnlineRematch){ lastOnlineRematch(); return; }
  startSolo(game.mode, game.difficulty, soloColor);
});
document.getElementById('back-title').addEventListener('click', ()=>goto('title'));
let lastOnlineRematch = null;

// ---------- online (wired up fully in PDCA2) ----------
let onlineColor = COLORS[1];
buildColorPicker('online-color', c=>onlineColor=c, COLORS[1]);

import('./online.js').then(m=>{
  m.initOnline({ game, goto, startGameWith, setRematch:(f)=>lastOnlineRematch=f, COLORS, onlineColorGetter:()=>onlineColor });
}).catch(e=>{
  console.warn('online module load failed', e);
});

// helper used by online module
function startGameWith(mode, players, opts={}){
  goto('__none__');
  cancelAnimationFrame(idleRAF);
  game.isHost = opts.isHost ?? true;
  game.net = opts.net || null;
  game.setup(mode, players, 'normal');
  game.onEnd = (board)=>{ if(opts.onEnd) opts.onEnd(board); showResult(board); };
  game.start();
}

function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

// expose for debugging
window.__bumpaa = { game, goto };
