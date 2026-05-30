// ===== Smarter, lightweight AI for Bumpaa! (v2) =====
// Behaviour:
//  - Recovers toward center when near edge.
//  - Grabs nearby power-ups when convenient.
//  - Targets the enemy closest to an edge (easy kill) with velocity lead.
//  - Respects dash cooldown; charges power based on distance.

import { PLAYER, POWERUPS } from './engine.js';

const DIFF = {
  easy:   { react: 0.95, power: 0.6,  aimErr: 0.5,  edgeFear: 0.55, greed: 0.25, lead: 0.18, predict: 1 },
  normal: { react: 0.58, power: 0.8,  aimErr: 0.26, edgeFear: 0.85, greed: 0.5,  lead: 0.3,  predict: 2 },
  hard:   { react: 0.34, power: 0.95, aimErr: 0.1,  edgeFear: 1.0,  greed: 0.75, lead: 0.42, predict: 3 },
};

export function updateAI(engine, e, dt, difficulty='normal'){
  if(!e.isAI || !e.alive) return;
  const cfg = DIFF[difficulty] || DIFF.normal;
  e.ai.cd -= dt;
  if(e.ai.cd > 0) return;
  if(engine.time < e.dashReadyAt){ e.ai.cd = 0.08; return; } // wait for dash

  const R = engine.arenaRadius;
  const myDistFromCenter = Math.hypot(e.x, e.z);
  const nearEdge = myDistFromCenter > R*0.6;

  // 1) Emergency recovery toward center if near edge or sliding outward fast
  const outwardSpeed = (e.x*e.vx + e.z*e.vz)/(myDistFromCenter||1);
  if((nearEdge && Math.random() < cfg.edgeFear) || (myDistFromCenter > R*0.78 && outwardSpeed > 2)){
    const cx = -e.x, cz = -e.z;
    const len = Math.hypot(cx,cz) || 1;
    engine.launch(e.id, cx/len, cz/len, cfg.power*0.85);
    e.ai.cd = cfg.react + Math.random()*0.25;
    return;
  }

  // 2) Grab a power-up if one is close & safe
  if(engine.pickups && engine.pickups.length && Math.random() < cfg.greed){
    let bestP=null, bestPD=Infinity;
    for(const pu of engine.pickups){
      const d = Math.hypot(pu.x-e.x, pu.z-e.z);
      const safe = Math.hypot(pu.x,pu.z) < R*0.72;
      if(safe && d < bestPD){ bestPD=d; bestP=pu; }
    }
    if(bestP && bestPD < R*0.85){
      let dx = bestP.x - e.x, dz = bestP.z - e.z;
      const len = Math.hypot(dx,dz)||1; dx/=len; dz/=len;
      const power = Math.min(0.85, 0.45 + bestPD*0.06);
      engine.launch(e.id, dx, dz, power);
      e.ai.cd = cfg.react + Math.random()*0.3;
      return;
    }
  }

  // 3) Pick best target: prefer enemy closest to falling off (near edge)
  let best=null, bestScore=-Infinity;
  for(const o of engine.list()){
    if(o.id===e.id || !o.alive) continue;
    if(e.team!=null && o.team===e.team) continue;
    const d = Math.hypot(o.x-e.x, o.z-e.z);
    const oEdge = Math.hypot(o.x,o.z)/R;             // 0 center .. 1 edge
    // higher = more attractive: near edge + close
    const score = oEdge*3.2 - d*0.35 + (o.power==='shield'? -1.2 : 0);
    if(score > bestScore){ bestScore=score; best=o; }
  }
  if(!best){ e.ai.cd = 0.4; return; }

  // 4) Aim with multi-step velocity lead (predict where target will be)
  const lead = cfg.lead;
  const tx = best.x + best.vx*lead;
  const tz = best.z + best.vz*lead;
  let dx = tx - e.x, dz = tz - e.z;
  const len = Math.hypot(dx,dz) || 1;
  dx/=len; dz/=len;
  // aim error (smaller when target near edge — go for the kill)
  const targetEdge = Math.hypot(best.x,best.z)/R;
  const err = (Math.random()*2-1) * cfg.aimErr * (1 - targetEdge*0.5);
  const ca = Math.cos(err), sa = Math.sin(err);
  const adx = dx*ca - dz*sa;
  const adz = dx*sa + dz*ca;

  // 5) Power scaling: stronger when target is near the edge, moderate otherwise
  let power = cfg.power * (0.7 + targetEdge*0.3);
  // avoid self-destruction
  const futureDist = Math.hypot(e.x + adx*3.2, e.z + adz*3.2);
  if(futureDist > R*0.92){ power *= 0.45; }

  engine.launch(e.id, adx, adz, power);
  e.ai.cd = cfg.react + Math.random()*0.35;
}
