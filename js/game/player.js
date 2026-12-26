// The player: a rigged student (assets/characters/student.glb, made by build_student.py) plus movement physics.
// A simple block figure stands in until the file has loaded, and stays if it can't be.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE, PLAYER } from '../config.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const SNAP = 0.3; // feet stay down over drops up to this high (a kerb, a stair tread)…
const SNAP_SLOPE = 1.5; // …plus this much per meter walked, for steep slopes
const EASE_REACH = 0.6; // the shown height averages the ground this far ahead and behind: almost two treads each way
let studentFile; // one download shared by every student

function loadStudent() {
  studentFile ??= new GLTFLoader().loadAsync(new URL('../../assets/characters/student.glb', import.meta.url).href);
  return studentFile;
}

// Clothing, hair and backpack are separate meshes in the file. They are painted (slot color x baked grey)
// and joined here, so a dressed student costs one draw call. To change an outfit, leave parts out or swap them first.
function dressStudent(gltf, colors) {
  const rig = cloneRig(gltf.scene);
  const parts = [];
  rig.traverse((o) => { if (o.isSkinnedMesh) parts.push(o); });
  const { skeleton, bindMatrix, parent } = parts[0];
  const paint = new THREE.Color();
  const geometry = mergeGeometries(parts.map((part) => {
    const g = part.geometry.clone(), shade = g.attributes.color, rgb = new Float32Array(shade.count * 3);
    paint.set(colors[part.material.name] ?? PALETTE.white);
    for (let i = 0; i < shade.count; i++) {
      const k = shade.getX(i);
      rgb.set([paint.r * k, paint.g * k, paint.b * k], i * 3);
    }
    return g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  }));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'student';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false; // the rest pose bounds don't follow the animation
  (parent.isBone ? rig : parent).add(mesh);
  mesh.bind(skeleton, bindMatrix);
  for (const part of parts) part.removeFromParent();
  return rig;
}

// Plays idle, walk, sprint and jump. Clips are posed by hand each frame: the stride follows the distance
// covered, so planted feet stay put, and the jump follows the vertical speed, so it always fits the arc.
class StudentAnimator {
  constructor(rig, clips) {
    this.mixer = new THREE.AnimationMixer(rig);
    this.actions = {};
    for (const clip of clips) {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.paused = true; // times are set directly in update()
      this.actions[clip.name] = a;
    }
    this.eyes = rig.getObjectByName('eyes');
    this.phase = 0; this.idleTime = 0;
    this.moving = 0; this.run = 0; // smoothed blend amounts
    this.air = 0; this.jumpTime = 0; this.wasGrounded = true;
    this.blink = 2;
  }

  update(dt, speed, grounded, velY) {
    const { idle, walk, sprint, jump } = this.actions;
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    this.moving += (smoothstep(speed, 0.15, 1.6) - this.moving) * ease(16);
    this.run += (clamp((speed - PLAYER.walkSpeed) / (PLAYER.sprintSpeed - PLAYER.walkSpeed), 0, 1) - this.run) * ease(12);

    // walk and sprint share one phase (left foot lands at 0); a cycle covers speed x duration meters
    const stride = lerp(PLAYER.walkSpeed * walk.getClip().duration, PLAYER.sprintSpeed * sprint.getClip().duration, this.run);
    this.phase = (this.phase + (speed * dt) / stride) % 1;
    this.idleTime = (this.idleTime + dt) % idle.getClip().duration;

    const airtime = (2 * PLAYER.jumpVelocity) / PLAYER.gravity;
    if (!grounded) {
      this.jumpTime = clamp((PLAYER.jumpVelocity - velY) / PLAYER.gravity, 0, airtime);
      this.air = Math.min(1, this.air + dt / 0.06);
    } else {
      if (!this.wasGrounded) this.jumpTime = airtime;
      this.jumpTime = Math.min(jump.getClip().duration, this.jumpTime + dt);
      // standing still plays the whole landing; on the move the stride takes over at once
      const fade = this.moving > 0.4 ? 0.14 : this.jumpTime > airtime + 0.16 ? 0.2 : Infinity;
      this.air = Math.max(0, this.air - dt / fade);
    }
    this.wasGrounded = grounded;

    idle.time = this.idleTime;
    walk.time = this.phase * walk.getClip().duration;
    sprint.time = this.phase * sprint.getClip().duration;
    jump.time = this.jumpTime;
    const ground = 1 - this.air;
    jump.setEffectiveWeight(this.air);
    idle.setEffectiveWeight(ground * (1 - this.moving));
    walk.setEffectiveWeight(ground * this.moving * (1 - this.run));
    sprint.setEffectiveWeight(ground * this.moving * this.run);
    this.mixer.update(0);

    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 3 + Math.random() * 3;
    if (this.eyes) this.eyes.scale.y = this.blink < 0 ? 0.12 : 1;
  }
}

function box(w, h, d, color, y = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, y, 0);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true }));
  m.castShadow = true;
  return m;
}

function limb(w, h, d, color, pivotY, extra) {
  const pivot = new THREE.Group();
  pivot.position.y = pivotY;
  const m = box(w, h, d, color, -h / 2);
  pivot.add(m);
  if (extra) pivot.add(extra);
  return pivot;
}

// Returns the stand-in figure at once. `ready` resolves to true when the rigged student has replaced it
// (`animator` is then set), or to false if the file could not be used.
export function createStudentModel({ hoodie = PALETTE.babsonGreen, pants = 0x2f3b52, skin = 0xd9a57e, hair = 0x3b2a1e } = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const shoe = (x) => { const s = box(0.2, 0.1, 0.3, 0xf2f2f2, -0.82); s.position.z = 0.04; return s; };
  const legL = limb(0.2, 0.82, 0.22, pants, 0.9, shoe()); legL.position.x = -0.12;
  const legR = limb(0.2, 0.82, 0.22, pants, 0.9, shoe()); legR.position.x = 0.12;
  const torso = box(0.52, 0.62, 0.3, hoodie, 1.2);
  const pocket = box(0.3, 0.12, 0.02, new THREE.Color(hoodie).multiplyScalar(0.8).getHex(), 1.02); pocket.position.z = 0.16;
  const hand = (side) => { const h = box(0.11, 0.11, 0.11, skin, -0.62); return h; };
  const armL = limb(0.15, 0.56, 0.17, hoodie, 1.47, hand()); armL.position.x = -0.34;
  const armR = limb(0.15, 0.56, 0.17, hoodie, 1.47, hand()); armR.position.x = 0.34;
  const neck = box(0.12, 0.08, 0.12, skin, 1.55);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), new THREE.MeshStandardMaterial({ color: skin, roughness: 0.7, flatShading: true }));
  head.position.y = 1.74; head.castShadow = true;
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.215, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.1), new THREE.MeshStandardMaterial({ color: hair, roughness: 0.9, flatShading: true }));
  hairCap.position.y = 1.76; hairCap.rotation.x = -0.25; hairCap.castShadow = true;
  const eyes = new THREE.Group();
  for (const x of [-0.07, 0.07]) { const e = box(0.04, 0.05, 0.02, 0x1d1d1d); e.position.set(x, 1.76, 0.185); eyes.add(e); }
  const hood = box(0.42, 0.14, 0.22, new THREE.Color(hoodie).multiplyScalar(0.85).getHex(), 1.55); hood.position.z = -0.12;
  const pack = box(0.38, 0.46, 0.18, 0xc7a46b, 1.2); pack.position.z = -0.24;
  const strapC = 0x8a6c3e;
  for (const x of [-0.16, 0.16]) { const s = box(0.05, 0.5, 0.33, strapC, 1.24); s.position.x = x; s.position.z = -0.02; body.add(s); }
  body.add(legL, legR, torso, pocket, armL, armR, neck, head, hairCap, eyes, hood, pack);
  const model = { root, body, legL, legR, armL, armR, animator: null };
  model.ready = loadStudent().then((gltf) => {
    const rig = dressStudent(gltf, { hoodie, trousers: pants, skin, hair, shoes: 0xf2f2f2, pack: 0xc7a46b, strap: 0x8a6c3e, eyes: 0x1d1d1d });
    model.animator = new StudentAnimator(rig, gltf.animations);
    model.animator.update(0, 0, true, 0);
    root.remove(body);
    root.add(rig);
    return true;
  }).catch((e) => {
    console.warn('student.glb not loaded, keeping the simple student.', e);
    return false;
  });
  return model;
}

export class Player {
  constructor(collision, bounds) {
    this.collision = collision;
    this.bounds = bounds;
    this.model = createStudentModel();
    this.pos = new THREE.Vector3();   // scene space (y = feet height)
    this.shownY = 0;                  // feet height as drawn: pos.y with kerbs and treads eased into a ramp
    this.easing = 0;                  // how much of that easing applies, 0 standing to 1 walking
    this.ramp = 0;
    this.vel = new THREE.Vector3();
    this.yaw = 0;                     // model facing; direction = (sin yaw, cos yaw) in XZ
    this.grounded = true;
    this.coyote = 0;
    this.phase = 0;
    this.speed = 0;
    this.moved = 0;
    this.sprinting = false;
  }

  // map-space helpers (x east, y north)
  get mapX() { return this.pos.x; }
  get mapY() { return -this.pos.z; }
  get heading() { return (((180 - THREE.MathUtils.radToDeg(this.yaw)) % 360) + 360) % 360; }

  place(x, y, headingDeg = 0) {
    const r = this.collision.resolve(x, y, PLAYER.radius);
    this.pos.set(r.x, this.collision.groundAt(r.x, r.y), -r.y);
    this.yaw = Math.PI - THREE.MathUtils.degToRad(headingDeg);
    this.vel.set(0, 0, 0);
    this.grounded = true;
    this.shownY = this.pos.y;
    this.easing = this.ramp = 0;
    this.syncModel(0);
  }

  // Physics takes each stair tread in one hop. Shown that way the student and camera would shake, so while
  // walking they follow the average height of the ground just ahead and behind, which turns stairs into a ramp.
  easeHeight(dt) {
    const v = Math.hypot(this.vel.x, this.vel.z);
    const want = this.grounded ? smoothstep(this.moved, 0.2, 1.5) : 0;
    this.easing += (want - this.easing) * (1 - Math.exp(-14 * dt));
    if (this.grounded && v > 0.05) {
      const ux = this.vel.x / v, uy = -this.vel.z / v, N = 5;
      let sum = 0, total = 0;
      for (let i = -N; i <= N; i++) {
        const s = (i / N) * EASE_REACH, w = N + 1 - Math.abs(i); // nearest counts most
        total += w;
        sum += w * this.collision.groundAt(this.mapX + ux * s, this.mapY + uy * s);
      }
      this.ramp = sum / total - this.pos.y;
    }
    this.shownY = this.pos.y + this.ramp * this.easing;
  }

  update(dt, input, cameraYaw) {
    const { f, r } = input.axis();
    // camera forward on the ground plane
    const fx = -Math.sin(cameraYaw), fz = -Math.cos(cameraYaw);
    let mx = fx * f + -fz * r, mz = fz * f + fx * r;
    const len = Math.hypot(mx, mz);
    this.sprinting = input.isDown('ShiftLeft', 'ShiftRight') && len > 0;
    const target = this.sprinting ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
    if (len > 0) { mx /= len; mz /= len; }
    const accel = this.grounded ? 14 : 4;
    const k = 1 - Math.exp(-accel * dt);
    this.vel.x += (mx * target * (len > 0 ? 1 : 0) - this.vel.x) * k;
    this.vel.z += (mz * target * (len > 0 ? 1 : 0) - this.vel.z) * k;

    if (len > 0) {
      const want = Math.atan2(mx, mz);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, PLAYER.turnRate * dt);
    }

    // vertical
    this.coyote = this.grounded ? 0.12 : Math.max(0, this.coyote - dt);
    if (input.wasPressed('Space') && (this.grounded || this.coyote > 0)) {
      this.vel.y = PLAYER.jumpVelocity; this.grounded = false; this.coyote = 0;
    }
    if (!this.grounded) {
      this.vel.y -= PLAYER.gravity * dt;
      this.pos.y += this.vel.y * dt;
    }

    // horizontal move with collision, sub-stepped so sprinting never tunnels
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * dt) / (PLAYER.radius * 0.8)));
    let x = this.mapX, y = this.mapY;
    for (let i = 0; i < steps; i++) {
      x += (this.vel.x * dt) / steps; y += (-this.vel.z * dt) / steps;
      const res = this.collision.resolve(x, y, PLAYER.radius, this.pos.y);
      x = res.x; y = res.y;
    }
    const b = this.bounds;
    x = Math.min(b.maxX, Math.max(b.minX, x)); y = Math.min(b.maxY, Math.max(b.minY, y));
    // feed collision response back into velocity (sliding along walls)
    const nx = x, nz = -y;
    if (dt > 0) { this.vel.x = (nx - this.pos.x) / dt * 0.5 + this.vel.x * 0.5; this.vel.z = (nz - this.pos.z) / dt * 0.5 + this.vel.z * 0.5; }
    this.moved = dt > 0 ? Math.hypot(nx - this.pos.x, nz - this.pos.z) / dt : 0; // real ground speed: 0 when blocked by a wall
    this.pos.x = nx; this.pos.z = nz;

    // feet on the ground: walking follows it up and down, a jump ends where the arc meets it
    const ground = this.collision.groundAt(x, y);
    if (this.grounded) {
      if (this.pos.y - ground <= SNAP + SNAP_SLOPE * this.moved * dt) this.pos.y = ground;
      else this.grounded = false; // walked off something high
    } else if (this.pos.y <= ground) {
      this.pos.y = ground; // jumping uphill: the slope may catch up while still rising
      if (this.vel.y <= 0) { this.vel.y = 0; this.grounded = true; }
    }
    this.easeHeight(dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.syncModel(dt);
  }

  syncModel(dt) {
    const m = this.model;
    m.root.position.set(this.pos.x, this.shownY, this.pos.z);
    m.root.rotation.y = this.yaw;
    if (m.animator) { m.animator.update(dt, this.moved, this.grounded, this.vel.y); return; }
    const s = this.speed;
    this.phase += dt * (s > 0.2 ? 2.2 + s * 0.95 : 0);
    const amp = Math.min(1, s / PLAYER.sprintSpeed) * (this.sprinting ? 1.1 : 0.85);
    if (this.grounded) {
      const sw = Math.sin(this.phase) * amp;
      m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
      m.armL.rotation.x = -sw * 0.9; m.armR.rotation.x = sw * 0.9;
      m.armL.rotation.z = 0.06; m.armR.rotation.z = -0.06;
      m.body.position.y = Math.abs(Math.cos(this.phase)) * 0.06 * amp;
      m.body.rotation.x = this.sprinting ? 0.14 * amp : 0.04 * amp;
    } else {
      m.legL.rotation.x = 0.5; m.legR.rotation.x = -0.25;
      m.armL.rotation.x = -2.4; m.armR.rotation.x = -2.4;
      m.armL.rotation.z = 0.25; m.armR.rotation.z = -0.25;
      m.body.position.y = 0;
      m.body.rotation.x = 0;
    }
    if (s < 0.2 && this.grounded) {
      // idle breathing
      const t = performance.now() / 1000;
      m.body.position.y = Math.sin(t * 2) * 0.01;
      m.armL.rotation.x *= 0.8; m.armR.rotation.x *= 0.8;
    }
  }
}
