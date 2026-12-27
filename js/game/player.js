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
const COAST = 4, BRAKE = 16; // how fast a ride slows down without input and against it, in m/s²
const STEER = 0.58; // furthest a car's front wheels turn, in radians
const HANDBRAKE = 7; // m/s²
const RIDE_RADIUS = 0.35, RIDE_REACH = 0.5; // a ride collides as two circles, this far ahead of and behind its middle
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

// Poses a riding student: hips over the ride, hands on the grips, feet on the deck or pedals. Limbs are solved from
// their end points (two-bone IK) in the rig's own space: +z forward, y up, +x left.
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), NO_TURN = new THREE.Quaternion();
class RiderPose {
  constructor(rig) {
    this.bones = {};
    rig.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    // the pose in the file, standing with the arms down: every ride pose starts from it
    this.rest = Object.values(this.bones).map((b) => [b, b.position.clone(), b.quaternion.clone()]);
    this.before = null;
    const { thighL, shinL, footL, thighR, shinR, footR } = this.bones;
    this.sole = { L: thighL.quaternion.clone().multiply(shinL.quaternion).multiply(footL.quaternion), R: thighR.quaternion.clone().multiply(shinR.quaternion).multiply(footR.quaternion) };
    this.ankle = this.bones.hips.position.y + thighL.position.y - shinL.position.y - footL.position.y; // height above the sole
    this.end = new THREE.Vector3(); this.pole = new THREE.Vector3();
  }

  // Turns a bone so that it points along `dir`; parent and the result are rotations in rig space.
  aim(bone, parent, dir) {
    const now = parent.clone().multiply(bone.quaternion);
    const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS.clone().applyQuaternion(now), dir).multiply(now);
    bone.quaternion.copy(parent.clone().invert().multiply(q));
    return q;
  }

  // Bends upper and lower so that the joint after them lands on this.end, with the knee or elbow toward this.pole.
  limb(upper, lower, tip, start, parent) {
    const a = lower.position.length(), b = tip.position.length(), to = this.end.clone().sub(start);
    const d = Math.min(to.length(), a + b - 0.002), n = to.normalize();
    const along = (a * a - b * b + d * d) / (2 * d), out = Math.sqrt(Math.max(0, a * a - along * along));
    const bend = this.pole.clone().addScaledVector(n, -this.pole.dot(n)).normalize();
    const joint = n.clone().multiplyScalar(along).addScaledVector(bend, out);
    const q = this.aim(upper, parent, joint.clone().normalize());
    return this.aim(lower, q, n.multiplyScalar(d).sub(joint).normalize());
  }

  apply({ shape, steer }, phase) {
    const B = this.bones, { hips, lean, grip, feet } = shape.rider;
    // the mixer only rewrites bones whose value changes, so remember what it left and put that back afterwards
    this.before ??= this.rest.map(([b]) => [b, b.position.clone(), b.quaternion.clone()]);
    for (const [b, p, q] of this.rest) { b.position.copy(p); b.quaternion.copy(q); }
    B.hips.position.fromArray(hips);
    const seat = shape.rider.seat ?? 0; // the rig is moved aside to the driver's seat, the steering wheel is not
    const back = new THREE.Quaternion().setFromAxisAngle(X_AXIS, lean);
    B.spine.quaternion.copy(back);
    B.neck.quaternion.premultiply(back.clone().invert()); // eyes stay on the road
    const chest = B.chest.position.clone().applyQuaternion(back).add(B.spine.position).add(B.hips.position);

    steer.updateMatrix();
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const shoulder = B['arm' + side].position.clone().applyQuaternion(back).add(chest);
      this.end.set(grip[0] * s, grip[1], grip[2]).applyMatrix4(steer.matrix);
      this.end.x -= seat;
      this.end.y += 0.04; this.end.z -= 0.075; // from the grip back to the wrist
      this.pole.set(s * 0.7, -1, -0.4);
      this.limb(B['arm' + side], B['forearm' + side], B['hand' + side], shoulder, back);

      const c = shape.crank, i = s > 0 ? 0 : 1;
      if (c) this.end.set(s * c.x, c.y + s * c.arm * Math.cos(phase) + 0.011, c.z + s * c.arm * Math.sin(phase) - 0.12); // ball of the foot on the pedal
      else this.end.fromArray(feet[i]);
      this.end.y += this.ankle;
      this.pole.set(s * 0.12, 0, 1);
      const hip = B['thigh' + side].position.clone().add(B.hips.position);
      const shin = this.limb(B['thigh' + side], B['shin' + side], B['foot' + side], hip, NO_TURN);
      B['foot' + side].quaternion.copy(shin.invert().multiply(this.sole[side])); // soles level
    }
  }

  clear() {
    for (const [b, p, q] of this.before ?? []) { b.position.copy(p); b.quaternion.copy(q); }
    this.before = null;
  }
}

// Plays idle, walk, sprint and jump. Clips are posed by hand each frame: the stride follows the distance
// covered, so planted feet stay put, and the jump follows the vertical speed, so it always fits the arc.
class StudentAnimator {
  constructor(rig, clips) {
    this.rider = new RiderPose(rig); // before the mixer moves anything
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
    this.blinkEyes(dt);
  }

  ride(dt, model, phase) {
    this.rider.apply(model, phase);
    this.blinkEyes(dt);
  }

  // Back to walking after a ride.
  stopRiding() {
    this.rider.clear();
    this.moving = this.run = this.air = 0;
    this.wasGrounded = true;
  }

  blinkEyes(dt) {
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
    // set these to hear about the feet: onStep(foot, run), onJump(), onLand(impact 0..1)
    this.onStep = this.onJump = this.onLand = null;
    this.half = 0;                    // which half of the stride we are in; a foot lands as each one starts
    this.landed = 1;                  // seconds since the last landing
    this.ride = null;                 // the Ride being ridden (rides.js)
    this.drive = 0;                   // of the ride: 1 under power or pedalling, 0 coasting, -1 braking
    this.lean = this.pitch = this.bar = 0; // of the ride: into the turn, with the slope, handlebar angle
    this.rolling = 0;                 // speed of a car along its heading, negative in reverse
    this.skid = 0;                    // how much a car's tyres slide, 0 to 1
    this.tip = { pitch: 0, roll: 0 }; // how a car's body leans on its springs
    this.model.root.rotation.order = 'YXZ';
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

  mount(ride) {
    this.ride = ride;
    this.pos.set(ride.x, this.collision.groundAt(ride.x, ride.y), -ride.y);
    this.yaw = ride.yaw;
    this.vel.set(0, 0, 0);
    this.bar = this.drive = this.rolling = this.skid = 0;
    this.lean = ride.spec.car ? ride.model.group.rotation.z : 0;
    this.pitch = ride.model.group.rotation.x;
    this.shownY = ride.base;
    this.ramp = this.shownY - this.pos.y;
    this.easing = 1;
    const g = ride.model.group; // it moves with the student from here on
    g.position.set(0, 0, 0); g.rotation.set(0, 0, 0);
    g.visible = true;
    this.model.root.add(g);
    this.syncModel(0);
  }

  // Leaves the ride's model for the caller to park.
  dismount() {
    this.ride = null;
    for (const part of this.model.root.children) { part.visible = true; part.position.x = 0; }
    this.model.animator?.stopRiding();
    this.model.body.position.y = 0;
    this.stepTo(this.mapX, this.mapY);
  }

  // Stand at map (x, y), facing the same way.
  stepTo(x, y) {
    this.pos.set(x, this.collision.groundAt(x, y), -y);
    this.shownY = this.pos.y;
    this.vel.set(0, 0, 0);
    this.easing = this.ramp = this.lean = this.pitch = this.speed = this.moved = this.skid = 0;
    this.syncModel(0);
  }

  // Riding: (mx, mz) is the wanted direction, as on foot, but a ride only rolls where it points and turns gradually.
  // Steering back against the direction of travel brakes first.
  steer(dt, mx, mz, wanted) {
    const { spec } = this.ride, ux = Math.sin(this.yaw), uz = Math.cos(this.yaw);
    let v = Math.max(0, this.vel.x * ux + this.vel.z * uz), rate = 0; // taken from the velocity, so walls slow it down
    this.drive = 0;
    if (this.grounded) {
      let target = 0, slow = COAST;
      if (wanted) {
        const d = Math.atan2(mx * uz - mz * ux, mx * ux + mz * uz); // from the heading to the wanted direction
        if (Math.abs(d) > 2.2 && v > 2) slow = BRAKE;
        else {
          target = (this.sprinting ? spec.boost : spec.cruise) * Math.max(0.3, Math.cos(d)); // ease off in sharp turns
          slow = 8;
          const most = spec.turn / (1 + v / 20);
          rate = THREE.MathUtils.clamp(d * 6, -most, most);
          this.yaw += dt > 0 ? THREE.MathUtils.clamp(rate * dt, -Math.abs(d), Math.abs(d)) : 0;
        }
      }
      this.drive = target ? 1 : slow === BRAKE ? -1 : 0;
      v = v < target ? Math.min(target, v + spec.accel * dt) : Math.max(target, v - slow * dt);
      this.vel.x = Math.sin(this.yaw) * v; this.vel.z = Math.cos(this.yaw) * v;
      if (wanted && target) this.ride.phase = (this.ride.phase + (v * dt) / 2.2) % (Math.PI * 2); // feet rest while coasting
    }
    const ease = 1 - Math.exp(-9 * dt);
    this.lean += (THREE.MathUtils.clamp(-rate * v * 0.02, -0.38, 0.38) - this.lean) * ease;
    this.bar += (THREE.MathUtils.clamp((rate * 0.9) / (1 + v * 0.4), -0.6, 0.6) - this.bar) * ease;
  }

  // Driving a car: W is the gas, S brakes and then backs up, A and D turn the front wheels, Space pulls the handbrake.
  // It goes where it points, not where the camera looks, apart from some sliding sideways.
  driveCar(dt, input) {
    const { spec, model } = this.ride, { f, r } = input.axis(), base = model.wheelbase, hand = input.isDown('Space');
    this.sprinting = false;
    this.drive = 0;
    if (!this.grounded) return;
    let v = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw); // taken from the velocity, so walls slow it down
    // the faster it goes, the less the wheels turn: just enough for the tyres to hold the bend
    const most = Math.min(STEER, Math.atan((spec.grip * base) / Math.max(1, v * v))) * (hand ? 1.5 : 1);
    this.bar += (-r * most - this.bar) * (1 - Math.exp(-(r ? 7 : 11) * dt));
    const rate = (v * Math.tan(this.bar)) / base;
    this.yaw += rate * dt;

    const ux = Math.sin(this.yaw), uz = Math.cos(this.yaw);
    v = this.vel.x * ux + this.vel.z * uz;
    let side = this.vel.x * uz - this.vel.z * ux; // to the left
    const toward = (to, by) => { v = v < to ? Math.min(to, v + by * dt) : Math.max(to, v - by * dt); };
    if (hand) { toward(0, HANDBRAKE); if (Math.abs(v) > 0.3) this.drive = -1; }
    else if (f && v * f < -0.3) { toward(0, spec.brake); this.drive = -1; }
    else if (f > 0) { v += spec.accel * (1 - (v / spec.top) ** 2) * dt; this.drive = 1; } // drag eats the pull near top speed
    else if (f < 0) { toward(-spec.reverse, spec.accel * 0.5); this.drive = 1; }
    else toward(0, 1.5 + Math.abs(v) * 0.08);
    // the middle of the car swings out around the rear axle; anything beyond that is sliding, which the tyres stop
    const swing = (rate * base) / 2, slide = (side - swing) * Math.exp(-(hand ? 1.6 : 9) * dt);
    side = swing + slide;
    this.vel.x = ux * v + uz * side; this.vel.z = uz * v - ux * side;
    this.rolling = v;
    this.skid = clamp((Math.abs(slide) - 1.8) / 4 + (hand && Math.abs(v) > 3 ? 0.4 : 0), 0, 1);
    this.tip = { pitch: -this.drive * 0.012 * Math.sign(v), roll: clamp(rate * v * 0.003, -0.035, 0.035) }; // the body leans out of the bend
  }

  // Collision for a ride: its nose and tail are pushed out of things and take the middle along.
  resolveRide(x, y) {
    const { r, reach } = this.ride.hull ?? { r: RIDE_RADIUS, reach: RIDE_REACH };
    const ux = Math.sin(this.yaw) * reach, uy = -Math.cos(this.yaw) * reach;
    for (const s of [1, -1, 0]) {
      const px = x + ux * s, py = y + uy * s, q = this.collision.resolve(px, py, r, this.pos.y);
      x += q.x - px; y += q.y - py;
    }
    return { x, y };
  }

  // Physics takes each stair tread in one hop. Shown that way the student and camera would shake, so while
  // walking they follow the average height of the ground just ahead and behind, which turns stairs into a ramp.
  easeHeight(dt) {
    if (this.ride?.spec.car) { this.settle(dt); return; }
    const v = Math.hypot(this.vel.x, this.vel.z);
    const want = this.grounded ? (this.ride ? 1 : smoothstep(this.moved, 0.2, 1.5)) : 0; // wheels always bridge the treads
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
    if (this.ride) {
      const half = this.ride.model.wheelbase / 2, ux = Math.sin(this.yaw) * half, uy = -Math.cos(this.yaw) * half;
      const rise = this.grounded ? this.collision.groundAt(this.mapX + ux, this.mapY + uy) - this.collision.groundAt(this.mapX - ux, this.mapY - uy) : 0;
      this.pitch += (-Math.atan2(rise, half * 2) - this.pitch) * (1 - Math.exp(-12 * dt)); // nose up when the front wheel is higher
    }
    this.shownY = this.pos.y + this.ramp * this.easing;
  }

  // A car stands on its four wheels.
  settle(dt) {
    const { base, pitch, roll } = this.ride.stance(this.collision, this.mapX, this.mapY, this.yaw), ease = 1 - Math.exp(-14 * dt), { tip } = this;
    this.easing += ((this.grounded ? 1 : 0) - this.easing) * ease;
    if (this.grounded) {
      this.ramp = base - this.pos.y;
      this.pitch += (pitch + tip.pitch - this.pitch) * ease;
      this.lean += (roll + tip.roll - this.lean) * ease;
    }
    this.shownY = this.pos.y + this.ramp * this.easing;
  }

  update(dt, input, cameraYaw) {
    if (this.ride?.spec.car) { this.driveCar(dt, input); this.move(dt, input); return; }
    const { f, r } = input.axis();
    // camera forward on the ground plane
    const fx = -Math.sin(cameraYaw), fz = -Math.cos(cameraYaw);
    let mx = fx * f + -fz * r, mz = fz * f + fx * r;
    const len = Math.hypot(mx, mz);
    this.sprinting = input.isDown('ShiftLeft', 'ShiftRight') && len > 0;
    if (len > 0) { mx /= len; mz /= len; }
    if (this.ride) this.steer(dt, mx, mz, len > 0); else this.stride(dt, mx, mz, len);
    this.move(dt, input);
  }

  // On foot: turn toward the wanted direction and pick up speed.
  stride(dt, mx, mz, len) {
    const target = this.sprinting ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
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
  }

  move(dt, input) {
    // vertical
    this.coyote = this.grounded ? 0.12 : Math.max(0, this.coyote - dt);
    if (input.wasPressed('Space') && !this.ride && (this.grounded || this.coyote > 0)) {
      this.vel.y = PLAYER.jumpVelocity; this.grounded = false; this.coyote = 0;
      this.onJump?.();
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
      const res = this.ride ? this.resolveRide(x, y) : this.collision.resolve(x, y, PLAYER.radius, this.pos.y);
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
      if (this.vel.y <= 0) {
        const fall = -this.vel.y;
        this.vel.y = 0; this.grounded = true;
        if (fall > 1.5) { this.landed = 0; this.onLand?.(clamp(fall / (PLAYER.jumpVelocity * 1.6), 0, 1)); } // not for a drop off a kerb
      }
    }
    this.easeHeight(dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.syncModel(dt);
    if (!this.ride) this.footfalls(dt);
  }

  // Follows the drawn stride, so a step is heard when the shoe is seen to land. Walking into a wall stops both.
  footfalls(dt) {
    this.landed += dt;
    const { animator } = this.model;
    // the animator's left foot lands at phase 0; the stand-in's legs reach furthest a quarter turn later
    const half = Math.floor((animator ? animator.phase : this.phase / (2 * Math.PI) + 0.25) * 2) % 2;
    if (half === this.half) return;
    this.half = half;
    if (this.grounded && this.moved > 0.5 && this.landed > 0.12) this.onStep?.(half, this.moved > (PLAYER.walkSpeed + PLAYER.sprintSpeed) / 2);
  }

  syncModel(dt) {
    const m = this.model;
    m.root.position.set(this.pos.x, this.shownY, this.pos.z);
    m.root.rotation.set(this.pitch, this.yaw, this.lean);
    if (this.ride) {
      const { model, phase, spec } = this.ride, { rider } = model.shape;
      model.roll((spec.car ? Math.sign(this.rolling) : 1) * this.moved * dt);
      model.brake?.(this.drive < 0);
      model.turn(this.bar);
      model.pedal(phase);
      // nobody is seen behind the dark glass of a closed car
      for (const part of m.root.children) if (part !== model.group) { part.visible = !!rider; part.position.x = rider?.seat ?? 0; }
      if (!rider) return;
      if (m.animator) { m.animator.ride(dt, model, phase); return; }
      // the stand-in figure just stands on it
      m.body.position.y = rider.hips[1] - 0.9;
      m.body.rotation.x = 0;
      m.legL.rotation.x = m.legR.rotation.x = 0;
      m.armL.rotation.x = m.armR.rotation.x = -1;
      return;
    }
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
