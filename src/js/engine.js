// ===== Bumpaa! core engine =====
// Pure logic simulation on the XZ plane (top-down physics). No rendering here.
// Deterministic-ish stepping so it can be driven locally or by a host in netplay.

export const ARENA = {
  radius: 9.0,        // playable disc radius (fall off the edge = out)
  edgeSoft: 0.0,      // (reserved)
};

export const PLAYER = {
  radius: 0.7,
  mass: 1.0,
  maxChargeDist: 2.6,   // screen-drag normalized -> impulse scaling handled outside
  launchPower: 17.0,    // impulse multiplier
  friction: 1.6,        // velocity damping per second (ground drag)
  restitution: 0.92,    // bounciness on collisions
  respawnTime: 1.4,     // seconds before respawn after falling
  spawnInvuln: 0.7,
};

let _id = 0;
export function nextId(){ return ++_id; }

export class Entity {
  constructor(opts){
    this.id = opts.id ?? nextId();
    this.name = opts.name || 'P';
    this.color = opts.color || '#ff8a3d';
    this.team = opts.team ?? null;   // null = free-for-all
    this.isAI = !!opts.isAI;
    this.isLocal = !!opts.isLocal;   // controlled by this client
    this.x = opts.x || 0; this.z = opts.z || 0;
    this.vx = 0; this.vz = 0;
    this.radius = PLAYER.radius;
    this.mass = PLAYER.mass;
    this.score = 0;
    this.alive = true;
    this.respawnAt = 0;        // sim time to respawn
    this.invulnUntil = 0;
    this.lastHitBy = null;     // id of last attacker (for kill credit)
    this.charging = false;
    // AI state
    this.ai = { cd: 0, targetId: null };
  }
}

export class Engine {
  constructor(opts={}){
    this.time = 0;
    this.entities = new Map();
    this.mode = opts.mode || 'ffa1';   // ffa1 | ffa6 | team33
    this.onScore = opts.onScore || (()=>{});
    this.onFall = opts.onFall || (()=>{});
    this.onHit = opts.onHit || (()=>{});   // (a,b, strength)
    this.events = [];   // transient events for renderer (sparks etc.)
    this.arenaRadius = ARENA.radius;
  }

  add(entity){ this.entities.set(entity.id, entity); return entity; }
  get(id){ return this.entities.get(id); }
  list(){ return [...this.entities.values()]; }

  // apply a launch impulse to entity (dirx,dirz normalized; power 0..1)
  launch(id, dirx, dirz, power){
    const e = this.entities.get(id);
    if(!e || !e.alive) return;
    const p = Math.max(0, Math.min(1, power));
    const imp = PLAYER.launchPower * p;
    e.vx += dirx * imp;
    e.vz += dirz * imp;
    e.charging = false;
  }

  spawnPosition(idx, total, team){
    // distribute spawn points around a ring
    const ang = (idx / Math.max(1,total)) * Math.PI*2 + (team===1?0.2:team===0?-0.2:0);
    const r = this.arenaRadius * 0.55;
    return { x: Math.cos(ang)*r, z: Math.sin(ang)*r };
  }

  respawn(e, idx, total){
    const p = this.spawnPosition(idx, total, e.team);
    e.x = p.x; e.z = p.z; e.vx = 0; e.vz = 0;
    e.alive = true;
    e.invulnUntil = this.time + PLAYER.spawnInvuln;
  }

  step(dt){
    this.time += dt;
    const ents = this.list();

    // integrate + friction
    for(const e of ents){
      if(!e.alive){
        if(this.time >= e.respawnAt){
          const idx = ents.indexOf(e);
          this.respawn(e, idx, ents.length);
        }
        continue;
      }
      // ground friction
      const fr = Math.max(0, 1 - PLAYER.friction*dt);
      e.vx *= fr; e.vz *= fr;
      // integrate
      e.x += e.vx*dt; e.z += e.vz*dt;
    }

    // collisions (pairwise)
    for(let i=0;i<ents.length;i++){
      const a = ents[i]; if(!a.alive) continue;
      for(let j=i+1;j<ents.length;j++){
        const b = ents[j]; if(!b.alive) continue;
        this.resolveCollision(a,b);
      }
    }

    // fall detection
    for(const e of ents){
      if(!e.alive) continue;
      const dist = Math.hypot(e.x, e.z);
      if(dist > this.arenaRadius + e.radius*0.4){
        // fell off
        e.alive = false;
        e.respawnAt = this.time + PLAYER.respawnTime;
        e.charging = false;
        this.events.push({type:'fall', x:e.x, z:e.z, color:e.color});
        this.onFall(e);
        // award point to last attacker (if different team / not self)
        const attacker = e.lastHitBy!=null ? this.entities.get(e.lastHitBy) : null;
        if(attacker && attacker.id!==e.id && attacker.alive!==undefined){
          const sameTeam = (e.team!=null && attacker.team===e.team);
          if(!sameTeam){
            attacker.score += 1;
            this.onScore(attacker, e);
          }
        }
        e.lastHitBy = null;
      }
    }
  }

  resolveCollision(a,b){
    const dx = b.x - a.x, dz = b.z - a.z;
    const distSq = dx*dx + dz*dz;
    const minD = a.radius + b.radius;
    if(distSq >= minD*minD || distSq === 0) return;
    const dist = Math.sqrt(distSq);
    const nx = dx/dist, nz = dz/dist;
    const overlap = minD - dist;
    // separate
    a.x -= nx*overlap*0.5; a.z -= nz*overlap*0.5;
    b.x += nx*overlap*0.5; b.z += nz*overlap*0.5;
    // relative velocity along normal
    const rvx = b.vx - a.vx, rvz = b.vz - a.vz;
    const velN = rvx*nx + rvz*nz;
    if(velN > 0) return; // separating
    const e = PLAYER.restitution;
    const jImp = -(1+e)*velN / (1/a.mass + 1/b.mass);
    const ix = jImp*nx, iz = jImp*nz;
    a.vx -= ix/a.mass; a.vz -= iz/a.mass;
    b.vx += ix/b.mass; b.vz += iz/b.mass;
    const strength = Math.abs(velN);
    // credit: whoever is moving faster is the attacker
    const aSpd = Math.hypot(a.vx,a.vz), bSpd=Math.hypot(b.vx,b.vz);
    if(aSpd > bSpd){ b.lastHitBy = a.id; } else { a.lastHitBy = b.id; }
    if(strength > 2){
      this.events.push({type:'hit', x:(a.x+b.x)/2, z:(a.z+b.z)/2, strength});
      this.onHit(a,b,strength);
    }
  }

  drainEvents(){ const ev = this.events; this.events = []; return ev; }
}
