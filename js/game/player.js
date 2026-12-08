// The player: a low-poly student model plus movement physics.
import * as THREE from 'three';
import { PALETTE, PLAYER } from '../config.js';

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
  return { root, body, legL, legR, armL, armR };
}

export class Player {
  constructor(collision, bounds) {
    this.collision = collision;
    this.bounds = bounds;
    this.model = createStudentModel();
    this.pos = new THREE.Vector3();   // scene space (y = feet height)
    this.vel = new THREE.Vector3();
    this.yaw = 0;                     // model facing; direction = (sin yaw, cos yaw) in XZ
    this.grounded = true;
    this.coyote = 0;
    this.phase = 0;
    this.speed = 0;
    this.sprinting = false;
  }

  // map-space helpers (x east, y north)
  get mapX() { return this.pos.x; }
  get mapY() { return -this.pos.z; }
  get heading() { return (((180 - THREE.MathUtils.radToDeg(this.yaw)) % 360) + 360) % 360; }

  place(x, y, headingDeg = 0) {
    const r = this.collision.resolve(x, y, PLAYER.radius, 0);
    this.pos.set(r.x, 0, -r.y);
    this.yaw = Math.PI - THREE.MathUtils.degToRad(headingDeg);
    this.vel.set(0, 0, 0);
    this.syncModel(0);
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
    this.vel.y -= PLAYER.gravity * dt;
    this.pos.y += this.vel.y * dt;
    if (this.pos.y <= 0) { this.pos.y = 0; this.vel.y = 0; this.grounded = true; } else this.grounded = false;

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
    this.pos.x = nx; this.pos.z = nz;
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.syncModel(dt);
  }

  syncModel(dt) {
    const m = this.model;
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.yaw;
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
