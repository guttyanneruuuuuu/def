// ===== Simple, lightweight AI for Bumpaa! =====
// AI charges and launches itself toward the best target, with difficulty tuning.

import { PLAYER } from './engine.js';

const DIFF = {
  easy:   { react: 1.1, power: 0.55, aimErr: 0.55, edgeFear: 0.6 },
  normal: { react: 0.7, power: 0.75, aimErr: 0.30, edgeFear: 0.85 },
  hard:   { react: 0.42, power: 0.92, aimErr: 0.13, edgeFear: 1.0 },
};

export function updateAI(engine, e, dt, difficulty='normal'){
  if(!e.isAI || !e.alive) return;
  const cfg = DIFF[difficulty] || DIFF.normal;
  e.ai.cd -= dt;
  if(e.ai.cd > 0) return;

  // pick nearest valid target (enemy)
  let best=null, bestD=Infinity;
  for(const o of engine.list()){
    if(o.id===e.id || !o.alive) continue;
    if(e.team!=null && o.team===e.team) continue; // don't hit teammates
    const d = Math.hypot(o.x-e.x, o.z-e.z);
    if(d < bestD){ bestD=d; best=o; }
  }

  const myDistFromCenter = Math.hypot(e.x, e.z);
  const nearEdge = myDistFromCenter > engine.arenaRadius*0.62;

  // If near the edge, prioritize recovering toward center
  if(nearEdge && Math.random() < cfg.edgeFear){
    const cx = -e.x, cz = -e.z;
    const len = Math.hypot(cx,cz) || 1;
    engine.launch(e.id, cx/len, cz/len, cfg.power*0.7);
    e.ai.cd = cfg.react + Math.random()*0.3;
    e.charging = false;
    return;
  }

  if(!best){ e.ai.cd = 0.5; return; }

  // aim toward target, lead a little based on target velocity
  const lead = 0.25;
  const tx = best.x + best.vx*lead;
  const tz = best.z + best.vz*lead;
  let dx = tx - e.x, dz = tz - e.z;
  const len = Math.hypot(dx,dz) || 1;
  dx/=len; dz/=len;
  // aim error
  const err = (Math.random()*2-1) * cfg.aimErr;
  const ca = Math.cos(err), sa = Math.sin(err);
  const adx = dx*ca - dz*sa;
  const adz = dx*sa + dz*ca;

  // don't launch if it would send us off the edge badly
  const futureDist = Math.hypot(e.x + adx*3, e.z + adz*3);
  let power = cfg.power * (0.7 + Math.random()*0.3);
  if(futureDist > engine.arenaRadius*0.9){ power *= 0.5; }

  engine.launch(e.id, adx, adz, power);
  e.charging = false;
  e.ai.cd = cfg.react + Math.random()*0.4;
}
