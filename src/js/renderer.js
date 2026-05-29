// ===== Three.js renderer for Bumpaa! (bright, low-poly, lightweight) =====
import * as THREE from '../lib/three.module.js';
import { ARENA } from './engine.js';

export class Renderer {
  constructor(canvas){
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:false, powerPreference:'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xbfe3ff); // bright sky blue
    this.scene.fog = new THREE.Fog(0xbfe3ff, 26, 48);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 120);
    this.camCfg = { dist: 17, height: 16, follow:false };

    this.meshes = new Map();   // id -> mesh group
    this.markers = [];         // transient particle effects
    this.tmp = new THREE.Vector3();

    this._buildLights();
    this._buildArena();
    this.resize();
    window.addEventListener('resize', ()=>this.resize());
  }

  _buildLights(){
    const amb = new THREE.AmbientLight(0xffffff, 0.72);
    this.scene.add(amb);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x88aa66, 0.55);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff3df, 1.05);
    sun.position.set(8, 22, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024,1024);
    const s = 16;
    sun.shadow.camera.left=-s; sun.shadow.camera.right=s;
    sun.shadow.camera.top=s; sun.shadow.camera.bottom=-s;
    sun.shadow.camera.near=1; sun.shadow.camera.far=60;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);
  }

  _buildArena(){
    const R = ARENA.radius;
    // floating disc platform
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R*0.92, 1.2, 64),
      new THREE.MeshStandardMaterial({ color:0xffffff, roughness:0.85, metalness:0.0 })
    );
    disc.position.y = -0.6;
    disc.receiveShadow = true;
    this.scene.add(disc);

    // top surface with subtle ring pattern
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(R, 64),
      new THREE.MeshStandardMaterial({ color:0xeaf4ff, roughness:0.95 })
    );
    top.rotation.x = -Math.PI/2;
    top.position.y = 0.001;
    top.receiveShadow = true;
    this.scene.add(top);

    // concentric rings
    for(let i=1;i<=3;i++){
      const rr = R * (i/3.4);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(rr-0.06, rr+0.06, 64),
        new THREE.MeshBasicMaterial({ color:0xcfe2f5, transparent:true, opacity:0.7, side:THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI/2; ring.position.y=0.01;
      this.scene.add(ring);
    }
    // edge rim
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(R, 0.16, 12, 80),
      new THREE.MeshStandardMaterial({ color:0xff9a4d, roughness:0.5 })
    );
    rim.rotation.x = Math.PI/2; rim.position.y=0.05;
    this.scene.add(rim);

    // decorative floating clouds (cheap)
    this.clouds = new THREE.Group();
    for(let i=0;i<6;i++){
      const c = new THREE.Mesh(
        new THREE.SphereGeometry(1.4+Math.random()*1.2, 8, 6),
        new THREE.MeshStandardMaterial({ color:0xffffff, roughness:1, transparent:true, opacity:0.85 })
      );
      const a = Math.random()*Math.PI*2; const rad=16+Math.random()*10;
      c.position.set(Math.cos(a)*rad, -3-Math.random()*4, Math.sin(a)*rad);
      c.scale.y = 0.6;
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);
  }

  _makeBall(entity){
    const g = new THREE.Group();
    const col = new THREE.Color(entity.color);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(entity.radius, 24, 18),
      new THREE.MeshStandardMaterial({ color:col, roughness:0.35, metalness:0.05 })
    );
    body.castShadow = true; body.receiveShadow = true;
    body.position.y = entity.radius;
    g.add(body);
    g.userData.body = body;

    // little face direction marker (front cap)
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(entity.radius*0.55, 16, 12),
      new THREE.MeshStandardMaterial({ color:col.clone().offsetHSL(0,-0.1,0.18), roughness:0.4 })
    );
    cap.position.set(0, entity.radius*1.35, 0);
    g.add(cap);

    // eyes (always face camera-ish: simple)
    const eyeMat = new THREE.MeshBasicMaterial({ color:0x23344d });
    const eL = new THREE.Mesh(new THREE.SphereGeometry(entity.radius*0.13,8,8), eyeMat);
    const eR = eL.clone();
    eL.position.set(-0.18, entity.radius+0.18, entity.radius*0.78);
    eR.position.set(0.18, entity.radius+0.18, entity.radius*0.78);
    g.add(eL); g.add(eR);
    g.userData.eyes = [eL,eR];

    // charge ring (shown while charging)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(entity.radius*1.3, entity.radius*1.55, 32),
      new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:0.0, side:THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI/2; ring.position.y = 0.06;
    g.add(ring);
    g.userData.ring = ring;

    this.scene.add(g);
    return g;
  }

  sync(entity){
    let m = this.meshes.get(entity.id);
    if(!m){ m = this._makeBall(entity); this.meshes.set(entity.id, m); }
    if(!entity.alive){ m.visible = false; return; }
    m.visible = true;
    m.position.x = entity.x;
    m.position.z = entity.z;
    // squash a bit by speed
    const spd = Math.hypot(entity.vx, entity.vz);
    const sq = 1 + Math.min(0.25, spd*0.012);
    m.userData.body.scale.set(1/Math.sqrt(sq), sq, 1/Math.sqrt(sq));
    // invuln blink
    const inv = entity._blinkInv;
    m.userData.body.material.opacity = inv ? 0.5 : 1;
    m.userData.body.material.transparent = !!inv;
  }

  setCharge(id, active, power){
    const m = this.meshes.get(id); if(!m) return;
    const ring = m.userData.ring;
    ring.material.opacity = active ? 0.6 : 0.0;
    if(active){
      const sc = 1 + power*0.6;
      ring.scale.set(sc,sc,sc);
      ring.material.color.setHSL(0.12 - power*0.12, 0.9, 0.55);
    }
  }

  removeMesh(id){
    const m = this.meshes.get(id);
    if(m){ this.scene.remove(m); this.meshes.delete(id); }
  }

  burst(x,z,color,count=10,strength=1){
    const c = new THREE.Color(color||0xffffff);
    for(let i=0;i<count;i++){
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.12+Math.random()*0.12, 6, 6),
        new THREE.MeshBasicMaterial({ color:c })
      );
      p.position.set(x, 0.6, z);
      const a = Math.random()*Math.PI*2;
      const sp = (1.5+Math.random()*3)*strength;
      p.userData.v = new THREE.Vector3(Math.cos(a)*sp, 2+Math.random()*3, Math.sin(a)*sp);
      p.userData.life = 0.6;
      this.scene.add(p);
      this.markers.push(p);
    }
  }

  updateMarkers(dt){
    for(let i=this.markers.length-1;i>=0;i--){
      const p = this.markers[i];
      p.userData.life -= dt;
      if(p.userData.life<=0){ this.scene.remove(p); this.markers.splice(i,1); continue; }
      p.userData.v.y -= 9*dt;
      p.position.addScaledVector(p.userData.v, dt);
      const s = Math.max(0.01, p.userData.life/0.6);
      p.scale.setScalar(s);
    }
  }

  setCameraFollow(entity){
    // smooth follow but keep a wide top-down-ish angle so whole arena visible
    const cx = entity ? entity.x*0.25 : 0;
    const cz = entity ? entity.z*0.25 : 0;
    this.camera.position.set(cx, this.camCfg.height, cz + this.camCfg.dist);
    this.camera.lookAt(cx, 0, cz);
  }

  resize(){
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w/h;
    // widen view on portrait phones so arena fits
    const portrait = h > w;
    this.camCfg.dist = portrait ? 20 : 16;
    this.camCfg.height = portrait ? 19 : 15;
    this.camera.fov = portrait ? 60 : 52;
    this.camera.updateProjectionMatrix();
  }

  render(dt){
    if(this.clouds) this.clouds.rotation.y += dt*0.02;
    this.updateMarkers(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // project world XZ -> screen pixel (for aim UI)
  worldToScreen(x,z){
    this.tmp.set(x, 0.6, z);
    this.tmp.project(this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x:(this.tmp.x*0.5+0.5)*w, y:(-this.tmp.y*0.5+0.5)*h };
  }
  // screen pixel -> world XZ on ground plane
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
