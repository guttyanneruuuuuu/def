// ===== Bumpaa! core engine (v2 — enhanced gameplay) =====
// Pure logic simulation on the XZ plane (top-down physics). No rendering here.
// Deterministic-ish stepping so it can be driven locally or by a host in netplay.

export const ARENA = {
  radius: 9.0,          // starting playable disc radius (fall off the edge = out)
  minRadius: 5.2,       // arena shrinks to this in sudden-death style finish
  shrinkStart: 0.55,    // shrink begins after this fraction of match time elapsed
};

export const PLAYER = {
  radius: 0.7,
  mass: 1.0,
  launchPower: 18.5,    // impulse multiplier
  friction: 1.55,       // velocity damping per second (ground drag)
  restitution: 0.96,    // bounciness on collisions
  respawnTime: 1.3,     // seconds before respawn after falling
  spawnInvuln: 0.9,
  dashCooldown: 0.55,   // min seconds between launches (skill + readable UI)
  maxSpeed: 26,         // hard speed cap to keep things controllable
};

// Power-up definitions
export const POWERUPS = {
  power:  { color:'#ff5252', icon:'⚡', dur:7,  label:'パワー' },   // stronger launches
  shield: { color:'#4dd2ff', icon:'🛡', dur:6,  label:'シールド' }, // bounce-back, can't be knocked far
  heavy:  { color:'#b07bff', icon:'⚓', dur:7,  label:'ヘビー' },    // more mass, harder to push
  speed:  { color:'#ffd84d', icon:'💨', dur:7,  label:'スピード' },  // faster cooldown + speed cap
};

let _id = 0;
export function nextId(){ return ++_id; }
export function resetIds(){ _id = 0; }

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
    this.lastHitAt = -99;      // sim time of last being-hit (for credit timeout)
    this.charging = false;
    this.dashReadyAt = 0;      // sim time when dash is available again
    this.facing = 0;           // last launch heading (radians) for visuals
    // combo: consecutive knockouts by this entity
    this.combo = 0;
    this.comboExpire = 0;
    // power-up state
    this.power = null;         // active powerup key
    this.powerUntil = 0;
    // AI state
    this.ai = { cd: 0, targetId: null };
  }

  hasPower(key){ return this.power === key; }
}

// Pickup item on the arena
export class Pickup {
  constructor(kind, x, z){
    this.id = nextId();
    this.kind = kind;
    this.x = x; this.z = z;
    this.radius = 0.6;
    this.bob = Math.random()*Math.PI*2;
  }
}

export class Engine {
  constructor(opts={}){
    this.time = 0;
    this.matchDuration = opts.matchDuration || 120;
    this.entities = new Map();
    this.pickups = [];
    this.mode = opts.mode || 'ffa1';   // ffa1 | ffa6 | team33
    this.onScore = opts.onScore || (()=>{});
    this.onFall = opts.onFall || (()=>{});
    this.onHit = opts.onHit || (()=>{});      // (a,b, strength)
    this.onPickup = opts.onPickup || (()=>{}); // (entity, kind)
    this.events = [];   // transient events for renderer (sparks etc.)
    this.arenaRadius = ARENA.radius;
    this._pickupTimer = 3.5;   // first item appears quickly
    this._enablePickups = opts.pickups !== false;
  }

  add(entity){ this.entities.set(entity.id, entity); return entity; }
  get(id){ return this.entities.get(id); }
  list(){ return [...this.entities.values()]; }

  // apply a launch impulse to entity (dirx,dirz normalized; power 0..1)
  launch(id, dirx, dirz, power){
    const e = this.entities.get(id);
    if(!e || !e.alive) return false;
    if(this.time < e.dashReadyAt) return false;     // still on cooldown
    const p = Math.max(0, Math.min(1, power));
    let mult = PLAYER.launchPower;
    if(e.hasPower('power')) mult *= 1.45;
    if(e.hasPower('heavy')) mult *= 0.82;   // heavy launches a bit weaker but tanky
    const imp = mult * p;
    e.vx += dirx * imp;
    e.vz += dirz * imp;
    e.charging = false;
    e.facing = Math.atan2(dirz, dirx);
    // cooldown (speed power-up reduces it)
    let cd = PLAYER.dashCooldown;
    if(e.hasPower('speed')) cd *= 0.55;
    e.dashReadyAt = this.time + cd;
    this.events.push({type:'dash', x:e.x, z:e.z, color:e.color, dirx, dirz, power:p});
    return true;
  }

  dashReady(id){
    const e = this.entities.get(id);
    if(!e) return 1;
    const cd = e.hasPower('speed') ? PLAYER.dashCooldown*0.55 : PLAYER.dashCooldown;
    if(this.time >= e.dashReadyAt) return 1;
    return 1 - (e.dashReadyAt - this.time)/cd;
  }

  spawnPosition(idx, total, team){
    const ang = (idx / Math.max(1,total)) * Math.PI*2 + (team===1?0.2:team===0?-0.2:0);
    const r = this.arenaRadius * 0.5;
    return { x: Math.cos(ang)*r, z: Math.sin(ang)*r };
  }

  respawn(e, idx, total){
    const p = this.spawnPosition(idx, total, e.team);
    e.x = p.x; e.z = p.z; e.vx = 0; e.vz = 0;
    e.alive = true;
    e.invulnUntil = this.time + PLAYER.spawnInvuln;
    e.dashReadyAt = this.time + 0.25;
    e.power = null; e.powerUntil = 0;
    e.mass = PLAYER.mass; e.radius = PLAYER.radius;
    this.events.push({type:'spawn', x:e.x, z:e.z, color:e.color});
  }

  // arena radius shrinks over time to force action near the end
  _currentArenaRadius(){
    const frac = this.matchDuration>0 ? this.time/this.matchDuration : 0;
    if(frac < ARENA.shrinkStart) return ARENA.radius;
    const t = Math.min(1, (frac - ARENA.shrinkStart)/(1-ARENA.shrinkStart));
    // ease in-out
    const e = t<0.5 ? 2*t*t : 1-Math.pow(-2*t+2,2)/2;
    return ARENA.radius - (ARENA.radius - ARENA.minRadius)*e;
  }

  _spawnPickup(){
    const kinds = Object.keys(POWERUPS);
    const kind = kinds[Math.floor(Math.random()*kinds.length)];
    const ang = Math.random()*Math.PI*2;
    const r = this.arenaRadius * (0.15 + Math.random()*0.5);
    const p = new Pickup(kind, Math.cos(ang)*r, Math.sin(ang)*r);
    this.pickups.push(p);
    this.events.push({type:'pickup-spawn', x:p.x, z:p.z, kind, id:p.id});
  }

  step(dt){
    this.time += dt;
    this.arenaRadius = this._currentArenaRadius();
    const ents = this.list();

    // expire power-ups & combos
    for(const e of ents){
      if(e.power && this.time >= e.powerUntil){
        e.power = null; e.mass = PLAYER.mass; e.radius = PLAYER.radius;
      }
      if(e.combo>0 && this.time >= e.comboExpire) e.combo = 0;
    }

    // pickup spawning
    if(this._enablePickups){
      this._pickupTimer -= dt;
      if(this._pickupTimer <= 0 && this.pickups.length < 3){
        this._spawnPickup();
        this._pickupTimer = 6 + Math.random()*5;
      }
    }

    // integrate + friction + speed cap
    for(const e of ents){
      if(!e.alive){
        if(this.time >= e.respawnAt){
          const idx = ents.indexOf(e);
          this.respawn(e, idx, ents.length);
        }
        continue;
      }
      const fr = Math.max(0, 1 - PLAYER.friction*dt);
      e.vx *= fr; e.vz *= fr;
      // speed cap
      const cap = e.hasPower('speed') ? PLAYER.maxSpeed*1.2 : PLAYER.maxSpeed;
      const sp = Math.hypot(e.vx, e.vz);
      if(sp > cap){ const k = cap/sp; e.vx*=k; e.vz*=k; }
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

    // pickup collection
    if(this._enablePickups && this.pickups.length){
      for(const e of ents){
        if(!e.alive) continue;
        for(let k=this.pickups.length-1;k>=0;k--){
          const pu = this.pickups[k];
          const d = Math.hypot(pu.x-e.x, pu.z-e.z);
          if(d < e.radius + pu.radius){
            this._applyPickup(e, pu.kind);
            this.events.push({type:'pickup-get', x:pu.x, z:pu.z, kind:pu.kind, color:e.color, id:pu.id});
            this.pickups.splice(k,1);
            this.onPickup(e, pu.kind);
          }
        }
      }
    }

    // fall detection
    for(const e of ents){
      if(!e.alive) continue;
      const dist = Math.hypot(e.x, e.z);
      if(dist > this.arenaRadius + e.radius*0.35){
        e.alive = false;
        e.respawnAt = this.time + PLAYER.respawnTime;
        e.charging = false;
        this.events.push({type:'fall', x:e.x, z:e.z, color:e.color});
        this.onFall(e);
        // award point to last attacker (recent hit only)
        const recent = (this.time - e.lastHitAt) < 2.5;
        const attacker = (recent && e.lastHitBy!=null) ? this.entities.get(e.lastHitBy) : null;
        if(attacker && attacker.id!==e.id && attacker.alive!==undefined){
          const sameTeam = (e.team!=null && attacker.team===e.team);
          if(!sameTeam){
            // combo bonus: each chain within 4s adds escalating points
            const now = this.time;
            if(now < attacker.comboExpire) attacker.combo += 1; else attacker.combo = 1;
            attacker.comboExpire = now + 4.0;
            const bonus = Math.max(0, attacker.combo-1);  // 1st=0 bonus,2nd=+1...
            const gained = 1 + bonus;
            attacker.score += gained;
            this.events.push({type:'score', x:attacker.x, z:attacker.z, color:attacker.color, combo:attacker.combo, gained});
            this.onScore(attacker, e, gained, attacker.combo);
          }
        }
        e.lastHitBy = null;
      }
    }
  }

  _applyPickup(e, kind){
    const def = POWERUPS[kind];
    e.power = kind;
    e.powerUntil = this.time + def.dur;
    if(kind==='heavy'){ e.mass = PLAYER.mass*2.4; e.radius = PLAYER.radius*1.25; }
    else { e.mass = PLAYER.mass; e.radius = PLAYER.radius; }
  }

  resolveCollision(a,b){
    const dx = b.x - a.x, dz = b.z - a.z;
    const distSq = dx*dx + dz*dz;
    const minD = a.radius + b.radius;
    if(distSq >= minD*minD || distSq === 0) return;
    const dist = Math.sqrt(distSq);
    const nx = dx/dist, nz = dz/dist;
    const overlap = minD - dist;
    // separate weighted by inverse mass so heavy pushes light
    const totInv = 1/a.mass + 1/b.mass;
    a.x -= nx*overlap*(1/a.mass)/totInv; a.z -= nz*overlap*(1/a.mass)/totInv;
    b.x += nx*overlap*(1/b.mass)/totInv; b.z += nz*overlap*(1/b.mass)/totInv;
    // relative velocity along normal
    const rvx = b.vx - a.vx, rvz = b.vz - a.vz;
    const velN = rvx*nx + rvz*nz;
    if(velN > 0) return; // separating
    let e = PLAYER.restitution;
    // shield = extra bounce
    if(a.hasPower('shield') || b.hasPower('shield')) e = Math.min(1.25, e+0.2);
    const jImp = -(1+e)*velN / totInv;
    let ix = jImp*nx, iz = jImp*nz;
    a.vx -= ix/a.mass; a.vz -= iz/a.mass;
    b.vx += ix/b.mass; b.vz += iz/b.mass;
    const strength = Math.abs(velN);
    // credit: whoever is moving faster is the attacker
    const aSpd = Math.hypot(a.vx,a.vz), bSpd=Math.hypot(b.vx,b.vz);
    if(aSpd > bSpd){ b.lastHitBy = a.id; b.lastHitAt = this.time; }
    else { a.lastHitBy = b.id; a.lastHitAt = this.time; }
    if(strength > 2){
      this.events.push({type:'hit', x:(a.x+b.x)/2, z:(a.z+b.z)/2, strength, nx, nz});
      this.onHit(a,b,strength);
    }
  }

  drainEvents(){ const ev = this.events; this.events = []; return ev; }
}
