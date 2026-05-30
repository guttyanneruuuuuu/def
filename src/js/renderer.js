// ===== Three.js renderer for Bumpaa! (v2 — vibrant, juicy, lightweight) =====
import * as THREE from '../lib/three.module.js';
import { ARENA, POWERUPS } from './engine.js';

const PU_HEX = { power:0xff5252, shield:0x4dd2ff, heavy:0xb07bff, speed:0xffd84d };

export class Renderer {
  constructor(canvas){
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:false, powerPreference:'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7ec8ff);
    this.scene.fog = new THREE.Fog(0x9ad4ff, 30, 62);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 160);
    this.camCfg = { dist: 17, height: 16, follow:false, shake:0 };
    this._camPos = new THREE.Vector3(0,16,17);

    this.meshes = new Map();   // id -> mesh group
    this.pickupMeshes = new Map(); // pickup id -> mesh
    this.markers = [];         // transient particle effects
    this.rings = [];           // expanding shockwave rings
    this.tmp = new THREE.Vector3();
    this._t = 0;
    this._arenaR = ARENA.radius;

    this._buildLights();
    this._buildSky();
    this._buildArena();
    this.resize();
    window.addEventListener('resize', ()=>this.resize());
  }

  _buildLights(){
    const amb = new THREE.AmbientLight(0xffffff, 0.55);
    this.scene.add(amb);
    const hemi = new THREE.HemisphereLight(0xbfe9ff, 0x6fae6a, 0.7);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1d8, 1.35);
    sun.position.set(10, 26, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048,2048);
    const s = 16;
    sun.shadow.camera.left=-s; sun.shadow.camera.right=s;
    sun.shadow.camera.top=s; sun.shadow.camera.bottom=-s;
    sun.shadow.camera.near=1; sun.shadow.camera.far=70;
    sun.shadow.bias = -0.0006;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    // warm rim light from opposite side
    const rim = new THREE.DirectionalLight(0xffcf9e, 0.4);
    rim.position.set(-12, 8, -10);
    this.scene.add(rim);
    this.sun = sun;
  }

  _buildSky(){
    // gradient sky dome (vertex-colored)
    const geo = new THREE.SphereGeometry(90, 24, 16);
    const top = new THREE.Color(0x3a8fe0), bot = new THREE.Color(0xcdeeff);
    const colors = [];
    const pos = geo.attributes.position;
    const c = new THREE.Color();
    for(let i=0;i<pos.count;i++){
      const y = pos.getY(i)/90; // -1..1
      c.copy(bot).lerp(top, THREE.MathUtils.clamp((y+1)/2,0,1));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors:true, side:THREE.BackSide, fog:false }));
    this.scene.add(sky);
  }

  _buildArena(){
    const R = ARENA.radius;
    this.arenaGroup = new THREE.Group();
    this.scene.add(this.arenaGroup);

    // floating disc platform (tapered, chunky)
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R*0.78, 1.8, 72),
      new THREE.MeshStandardMaterial({ color:0xf3f8ff, roughness:0.9, metalness:0.0 })
    );
    disc.position.y = -0.9;
    disc.receiveShadow = true;
    this.arenaGroup.add(disc);
    this.discMesh = disc;

    // colorful underside band
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(R*1.01, R*0.95, 0.5, 72, 1, true),
      new THREE.MeshStandardMaterial({ color:0x4dabf7, roughness:0.6, side:THREE.DoubleSide })
    );
    band.position.y = -0.2;
    this.arenaGroup.add(band);
    this.bandMesh = band;

    // top surface
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(R, 72),
      new THREE.MeshStandardMaterial({ color:0xf6fbff, roughness:0.95 })
    );
    top.rotation.x = -Math.PI/2;
    top.position.y = 0.002;
    top.receiveShadow = true;
    this.arenaGroup.add(top);
    this.topMesh = top;

    // concentric target rings (alternating tint, like a sumo dohyo)
    this.ringMeshes = [];
    for(let i=1;i<=4;i++){
      const rr = R * (i/4.4);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(rr-0.05, rr+0.05, 80),
        new THREE.MeshBasicMaterial({ color: i%2? 0xbcd9f5 : 0xe4f0fb, transparent:true, opacity:0.8, side:THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI/2; ring.position.y=0.012;
      this.arenaGroup.add(ring);
    }
    // center logo dot
    const center = new THREE.Mesh(
      new THREE.CircleGeometry(R*0.16, 40),
      new THREE.MeshBasicMaterial({ color:0xff9a4d, transparent:true, opacity:0.45 })
    );
    center.rotation.x=-Math.PI/2; center.position.y=0.014;
    this.arenaGroup.add(center);

    // glowing danger edge rim
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(R, 0.22, 16, 96),
      new THREE.MeshStandardMaterial({ color:0xff7a3d, emissive:0xff5a1a, emissiveIntensity:0.5, roughness:0.4 })
    );
    rim.rotation.x = Math.PI/2; rim.position.y=0.08;
    this.arenaGroup.add(rim);
    this.rimMesh = rim;

    // shrink-zone indicator ring (where the arena will shrink to)
    const shrinkR = ARENA.minRadius;
    const sring = new THREE.Mesh(
      new THREE.RingGeometry(shrinkR-0.07, shrinkR+0.07, 80),
      new THREE.MeshBasicMaterial({ color:0xff4d4d, transparent:true, opacity:0.0, side:THREE.DoubleSide })
    );
    sring.rotation.x=-Math.PI/2; sring.position.y=0.02;
    this.arenaGroup.add(sring);
    this.shrinkRing = sring;

    // floating clouds
    this.clouds = new THREE.Group();
    for(let i=0;i<8;i++){
      const c = new THREE.Mesh(
        new THREE.SphereGeometry(1.6+Math.random()*1.6, 8, 6),
        new THREE.MeshStandardMaterial({ color:0xffffff, roughness:1, transparent:true, opacity:0.9, fog:false })
      );
      const a = Math.random()*Math.PI*2; const rad=18+Math.random()*16;
      c.position.set(Math.cos(a)*rad, -2-Math.random()*6, Math.sin(a)*rad);
      c.scale.y = 0.55; c.scale.x = 1.3+Math.random();
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);

    // floating island bits under the arena for depth
    const islGeo = new THREE.ConeGeometry(R*0.7, 6, 24);
    const island = new THREE.Mesh(islGeo, new THREE.MeshStandardMaterial({ color:0x9fd17a, roughness:1 }));
    island.position.y = -4.5; island.rotation.x = Math.PI;
    this.arenaGroup.add(island);
  }

  // update arena visual radius (called each frame from game)
  setArenaRadius(r){
    if(Math.abs(r - this._arenaR) < 0.001) return;
    this._arenaR = r;
    const k = r / ARENA.radius;
    this.arenaGroup.scale.set(k, 1, k);
    // emphasise danger as it shrinks
    const t = 1 - (r - ARENA.minRadius)/(ARENA.radius - ARENA.minRadius);
    this.rimMesh.material.emissiveIntensity = 0.5 + t*1.2;
    this.shrinkRing.material.opacity = t>0.02 ? 0.25 + t*0.35*(0.6+0.4*Math.sin(this._t*6)) : 0;
  }

  _makeBall(entity){
    const g = new THREE.Group();
    const col = new THREE.Color(entity.color);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(entity.radius, 28, 20),
      new THREE.MeshStandardMaterial({ color:col, roughness:0.3, metalness:0.08, emissive:col.clone().multiplyScalar(0.12) })
    );
    body.castShadow = true; body.receiveShadow = true;
    body.position.y = entity.radius;
    g.add(body);
    g.userData.body = body;
    g.userData.baseColor = col.clone();

    // glossy highlight cap
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(entity.radius*0.5, 16, 12),
      new THREE.MeshStandardMaterial({ color:0xffffff, transparent:true, opacity:0.35, roughness:0.1 })
    );
    cap.position.set(-entity.radius*0.25, entity.radius*1.5, entity.radius*0.25);
    g.add(cap);

    // eyes
    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color:0xffffff });
    const pupilMat = new THREE.MeshBasicMaterial({ color:0x23344d });
    const mkEye = (sx)=>{
      const e = new THREE.Group();
      const w = new THREE.Mesh(new THREE.SphereGeometry(entity.radius*0.2,10,10), eyeWhiteMat);
      const p = new THREE.Mesh(new THREE.SphereGeometry(entity.radius*0.1,8,8), pupilMat);
      p.position.z = entity.radius*0.12;
      e.add(w); e.add(p);
      e.position.set(sx, entity.radius+0.22, entity.radius*0.74);
      e.userData.pupil = p;
      return e;
    };
    const eL = mkEye(-0.2), eR = mkEye(0.2);
    g.add(eL); g.add(eR);
    g.userData.eyes = [eL,eR];

    // charge ring (shown while charging)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(entity.radius*1.25, entity.radius*1.5, 40),
      new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:0.0, side:THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI/2; ring.position.y = 0.05;
    g.add(ring);
    g.userData.ring = ring;

    // dash-ready halo (pulses when ready)
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(entity.radius*1.55, entity.radius*1.7, 40),
      new THREE.MeshBasicMaterial({ color:col, transparent:true, opacity:0.0, side:THREE.DoubleSide })
    );
    halo.rotation.x = -Math.PI/2; halo.position.y = 0.04;
    g.add(halo);
    g.userData.halo = halo;

    // power-up aura sphere (hidden by default)
    const aura = new THREE.Mesh(
      new THREE.SphereGeometry(entity.radius*1.35, 20, 14),
      new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:0.0, side:THREE.BackSide })
    );
    aura.position.y = entity.radius;
    g.add(aura);
    g.userData.aura = aura;

    // shadow blob (cheap, in addition to real shadow for clarity)
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(entity.radius*0.95, 24),
      new THREE.MeshBasicMaterial({ color:0x23344d, transparent:true, opacity:0.18 })
    );
    blob.rotation.x=-Math.PI/2; blob.position.y=0.02;
    g.add(blob);
    g.userData.blob = blob;

    this.scene.add(g);
    return g;
  }

  sync(entity){
    let m = this.meshes.get(entity.id);
    if(!m){ m = this._makeBall(entity); this.meshes.set(entity.id, m); }
    if(!entity.alive){
      // play a brief shrink-out then hide
      m.visible = false; return;
    }
    m.visible = true;
    m.position.x = entity.x;
    m.position.z = entity.z;

    // dynamic radius (heavy power changes radius)
    const baseR = entity.radius;
    const spd = Math.hypot(entity.vx, entity.vz);
    // squash & stretch along velocity
    const sq = 1 + Math.min(0.35, spd*0.014);
    const rScale = baseR / 0.7; // 0.7 = default radius
    m.userData.body.scale.set(rScale/Math.sqrt(sq), rScale*sq, rScale/Math.sqrt(sq));
    m.userData.body.position.y = baseR*sq;
    m.userData.blob.scale.setScalar(rScale*(1+spd*0.01));

    // tilt toward movement (lean into the dash)
    const lean = Math.min(0.4, spd*0.02);
    m.rotation.x = -entity.vz*0.03*lean*5;
    m.rotation.z = entity.vx*0.03*lean*5;

    // eyes look toward velocity / facing
    const ang = spd>1 ? Math.atan2(entity.vz, entity.vx) : entity.facing;
    for(const eye of m.userData.eyes){
      eye.position.z = baseR*0.74;
      if(eye.userData.pupil){
        eye.userData.pupil.position.x = Math.cos(ang)*baseR*0.06;
        eye.userData.pupil.position.y = -Math.sin(ang)*baseR*0.06 - 0.02;
      }
    }

    // invuln blink
    const inv = entity._blinkInv;
    m.userData.body.material.opacity = inv ? 0.45 : 1;
    m.userData.body.material.transparent = !!inv;

    // dash-ready halo pulse
    const halo = m.userData.halo;
    if(entity._dashReady>=0.999){
      const pulse = 0.25 + 0.2*Math.sin(this._t*7);
      halo.material.opacity = pulse;
      halo.scale.setScalar(1 + 0.06*Math.sin(this._t*7));
    } else {
      // sweep to show cooldown progress
      halo.material.opacity = 0.0;
    }

    // power-up aura
    const aura = m.userData.aura;
    if(entity.power){
      const hex = PU_HEX[entity.power] || 0xffffff;
      aura.material.color.setHex(hex);
      aura.material.opacity = 0.28 + 0.12*Math.sin(this._t*5);
      aura.scale.setScalar(1 + 0.05*Math.sin(this._t*5));
      // tint emissive of body slightly
      m.userData.body.material.emissive.setHex(hex).multiplyScalar(0.18);
    } else {
      aura.material.opacity = 0.0;
      m.userData.body.material.emissive.copy(m.userData.baseColor).multiplyScalar(0.12);
    }
  }

  setCharge(id, active, power){
    const m = this.meshes.get(id); if(!m) return;
    const ring = m.userData.ring;
    ring.material.opacity = active ? 0.75 : 0.0;
    if(active){
      const sc = 1 + power*0.7;
      ring.scale.set(sc,sc,sc);
      ring.material.color.setHSL(0.14 - power*0.14, 0.95, 0.55);
    }
  }

  // ---- pickups ----
  syncPickups(pickups){
    const present = new Set();
    for(const pu of pickups){
      present.add(pu.id);
      let m = this.pickupMeshes.get(pu.id);
      if(!m){ m = this._makePickup(pu); this.pickupMeshes.set(pu.id, m); }
      pu.bob += 0.05;
      m.position.set(pu.x, 0.9 + Math.sin(this._t*2.5 + pu.bob)*0.22, pu.z);
      m.rotation.y += 0.03;
      m.children[1] && (m.children[1].material.opacity = 0.4 + 0.2*Math.sin(this._t*4));
    }
    // remove collected
    for(const [id,m] of this.pickupMeshes){
      if(!present.has(id)){ this.scene.remove(m); this.pickupMeshes.delete(id); }
    }
  }

  _makePickup(pu){
    const hex = PU_HEX[pu.kind] || 0xffffff;
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.5, 0),
      new THREE.MeshStandardMaterial({ color:hex, emissive:hex, emissiveIntensity:0.6, roughness:0.25, metalness:0.3 })
    );
    core.castShadow = true;
    g.add(core);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 16, 12),
      new THREE.MeshBasicMaterial({ color:hex, transparent:true, opacity:0.4, side:THREE.BackSide })
    );
    g.add(glow);
    this.scene.add(g);
    return g;
  }

  removeMesh(id){
    const m = this.meshes.get(id);
    if(m){ this.scene.remove(m); this.meshes.delete(id); }
  }

  clearPickups(){
    for(const [,m] of this.pickupMeshes) this.scene.remove(m);
    this.pickupMeshes.clear();
  }

  burst(x,z,color,count=10,strength=1){
    const c = new THREE.Color(color||0xffffff);
    for(let i=0;i<count;i++){
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.1+Math.random()*0.14, 6, 6),
        new THREE.MeshBasicMaterial({ color:c })
      );
      p.position.set(x, 0.6, z);
      const a = Math.random()*Math.PI*2;
      const sp = (1.8+Math.random()*3.5)*strength;
      p.userData.v = new THREE.Vector3(Math.cos(a)*sp, 2.5+Math.random()*3.5, Math.sin(a)*sp);
      p.userData.life = 0.6; p.userData.maxLife = 0.6;
      this.scene.add(p);
      this.markers.push(p);
    }
  }

  // expanding shockwave ring on the ground
  shockwave(x,z,color,maxR=3,dur=0.45){
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.4, 40),
      new THREE.MeshBasicMaterial({ color:color||0xffffff, transparent:true, opacity:0.8, side:THREE.DoubleSide })
    );
    ring.rotation.x=-Math.PI/2; ring.position.set(x,0.08,z);
    ring.userData = { life:dur, maxLife:dur, maxR };
    this.scene.add(ring);
    this.rings.push(ring);
  }

  // directional dash trail puff
  dashTrail(x,z,color,dirx,dirz){
    const c = new THREE.Color(color||0xffffff);
    for(let i=0;i<6;i++){
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.16+Math.random()*0.1, 6, 6),
        new THREE.MeshBasicMaterial({ color:c, transparent:true, opacity:0.8 })
      );
      p.position.set(x - dirx*0.5, 0.5, z - dirz*0.5);
      const spread = (Math.random()-0.5)*1.5;
      p.userData.v = new THREE.Vector3(-dirx*3 + spread, 1.5+Math.random()*1.5, -dirz*3 + spread);
      p.userData.life = 0.4; p.userData.maxLife = 0.4;
      this.scene.add(p);
      this.markers.push(p);
    }
  }

  updateMarkers(dt){
    for(let i=this.markers.length-1;i>=0;i--){
      const p = this.markers[i];
      p.userData.life -= dt;
      if(p.userData.life<=0){ this.scene.remove(p); this.markers.splice(i,1); continue; }
      p.userData.v.y -= 9.5*dt;
      p.position.addScaledVector(p.userData.v, dt);
      const s = Math.max(0.01, p.userData.life/p.userData.maxLife);
      p.scale.setScalar(s);
      if(p.material.transparent) p.material.opacity = s;
    }
    for(let i=this.rings.length-1;i>=0;i--){
      const r = this.rings[i];
      r.userData.life -= dt;
      if(r.userData.life<=0){ this.scene.remove(r); this.rings.splice(i,1); continue; }
      const t = 1 - r.userData.life/r.userData.maxLife;
      const rad = 0.3 + t*r.userData.maxR;
      r.scale.set(rad,rad,rad);
      r.material.opacity = 0.8*(1-t);
    }
  }

  addShake(amount){ this.camCfg.shake = Math.min(1.2, this.camCfg.shake + amount); }

  setCameraFollow(entity){
    const tx = entity ? entity.x*0.32 : 0;
    const tz = entity ? entity.z*0.32 : 0;
    const target = new THREE.Vector3(tx, this.camCfg.height, tz + this.camCfg.dist);
    // smooth follow
    this._camPos.lerp(target, 0.12);
    // camera shake
    let sx=0, sz=0, sy=0;
    if(this.camCfg.shake>0.001){
      const s = this.camCfg.shake;
      sx = (Math.random()-0.5)*s*0.9;
      sy = (Math.random()-0.5)*s*0.6;
      sz = (Math.random()-0.5)*s*0.9;
      this.camCfg.shake *= 0.82;
    }
    this.camera.position.set(this._camPos.x+sx, this._camPos.y+sy, this._camPos.z+sz);
    this.camera.lookAt(tx, 0, tz);
  }

  resize(){
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w/h;
    const portrait = h > w;
    this.camCfg.dist = portrait ? 20 : 16;
    this.camCfg.height = portrait ? 19 : 15;
    this.camera.fov = portrait ? 60 : 52;
    this.camera.updateProjectionMatrix();
  }

  render(dt){
    this._t += dt;
    if(this.clouds) this.clouds.rotation.y += dt*0.015;
    this.updateMarkers(dt);
    this.renderer.render(this.scene, this.camera);
  }

  worldToScreen(x,z){
    this.tmp.set(x, 0.6, z);
    this.tmp.project(this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x:(this.tmp.x*0.5+0.5)*w, y:(-this.tmp.y*0.5+0.5)*h };
  }
  screenToWorld(px,py){
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const ndc = new THREE.Vector2((px/w)*2-1, -((py/h)*2-1));
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0,1,0), 0);
    const pt = new THREE.Vector3();
    ray.ray.intersectPlane(plane, pt);
    return pt ? { x:pt.x, z:pt.z } : { x:0, z:0 };
  }
}
