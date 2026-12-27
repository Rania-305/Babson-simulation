// Third-person orbit camera with pointer-lock mouse look and wall avoidance.
import * as THREE from 'three';
import { closestOnSegment } from '../map/geom.js';

const { clamp } = THREE.MathUtils;
const GROUND_GAP = 0.4; // height the lens keeps above the ground
const HEADROOM = 0.25; // the lens stays this far below a ceiling
const GROUND_SLACK = 0.15; // part of that gap that is eased, so kerbs and treads under the lens don't jolt it
const CLEARANCE = 0.65; // free space around the lens: the near plane's corners plus sills and trim that stick out of a wall

// Dissolves trees or lamps standing between the camera and the player: leaves and trunks inside a narrowing
// cone around the line of sight (and right at the lens) are cut away with a chunky dither.
// Shadows are untouched. `reach` holds the current camera distance.
export function seeThrough(object, reach) {
  const seen = new Set();
  const patch = (root) => root.traverse((o) => {
    const m = o.material;
    if (!m || seen.has(m)) return;
    seen.add(m);
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = (s, renderer) => {
      compile.call(m, s, renderer);
      if (!s.fragmentShader.includes('lights_lambert_pars_fragment')) return; // it declares vViewPosition
      s.uniforms.uReach = reach;
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uReach;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{
  vec2 cell = mod(floor(gl_FragCoord.xy), 2.0);
  float dither = (mod(2.0 * cell.x + 3.0 * cell.y, 4.0) + 0.5) / 4.0;
  float deep = vViewPosition.z / uReach; // 0 at the lens, 1 at the player
  float cone = mix(0.9, 1.5, clamp(deep, 0.0, 1.0));
  float open = (1.0 - smoothstep(cone, cone * 1.5, length(vViewPosition.xy))) * (1.0 - smoothstep(0.86, 0.97, deep));
  open = max(open, 1.0 - smoothstep(1.2, 2.4, length(vViewPosition)));
  if (open > dither) discard;
}`);
    };
    m.customProgramCacheKey = () => `${key}|see-through`;
    m.needsUpdate = true;
  });
  if (!object) return;
  patch(object);
  object.addEventListener('childadded', (e) => patch(e.child)); // models that finish loading later
}

export class ThirdPersonCamera {
  constructor(camera, dom, collision) {
    this.camera = camera;
    this.dom = dom;
    this.collision = collision;
    this.yaw = 0;          // camera sits at target + (sin yaw, ·, cos yaw) * dist
    this.pitch = 0.24;
    this.dist = 8;
    this.wantDist = 8;
    this.sensitivity = 0.0024;
    this.orbitDelta = new THREE.Vector2();
    this.target = new THREE.Vector3();
    this.smoothed = new THREE.Vector3();
    this.curDist = 8;
    this.enabled = true;
    this.dragging = false;
    this.lift = 0; // extra height that keeps hills from coming between the camera and the player
    this.room = 0; // extra distance, for a car
    this.idle = 0; // seconds since the mouse last turned the camera
    this.tilt = 0; // extra downward angle when a wall crowds the camera
    this.reach = { value: 8 }; // current distance, shared with seeThrough()

    dom.addEventListener('click', () => {
      if (this.enabled && document.pointerLockElement !== dom) dom.requestPointerLock?.()?.catch?.(() => {});
    });
    dom.addEventListener('mousedown', (e) => { if (e.button === 2) this.dragging = true; });
    window.addEventListener('mouseup', () => { this.dragging = false; });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== dom && !this.dragging) return;
      this.idle = 0;
      this.orbitDelta.x -= e.movementX * this.sensitivity;
      this.orbitDelta.y += e.movementY * this.sensitivity;
    });
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wantDist = THREE.MathUtils.clamp(this.wantDist * (1 + Math.sign(e.deltaY) * 0.12), 3, 26);
    }, { passive: false });
  }

  get locked() { return document.pointerLockElement === this.dom; }

  snapBehind(yaw) {
    this.yaw = yaw + Math.PI;
  }

  // Behind the wheel the camera swings round behind the car, unless the player has just looked around with the mouse.
  chase(dt, player) {
    const driving = !!player.ride?.spec.car;
    this.room = driving ? 1.5 : 0;
    this.idle += dt;
    if (!driving || this.idle < 1.5) return;
    const d = player.yaw + Math.PI - this.yaw;
    this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-3.5 * Math.min(1, player.moved / 6) * dt));
  }

  // Start from a composed shot. bearing: compass direction the camera looks toward.
  frame({ bearing, pitch, dist }) {
    this.yaw = -THREE.MathUtils.degToRad(bearing);
    this.pitch = pitch;
    this.dist = this.wantDist = dist;
  }

  // Fraction of the way from the player's head to the wanted camera position that is free of
  // walls and large round obstacles (the Globe). Trunks and posts are too thin to pull the camera in.
  freeFraction(focus, ex, ey, ez) {
    const x0 = focus.x, y0 = -focus.z, x1 = ex, y1 = -ez;
    let best = this.collision.raycast(x0, y0, focus.y, x1, y1, ey);
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) return best;
    for (const it of this.collision.query(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1))) {
      if (it.type !== 'circle' || it.r < 1.5) continue;
      const c = closestOnSegment(it.x, it.y, x0, y0, x1, y1);
      const near = Math.hypot(c.x - it.x, c.y - it.y);
      if (near >= it.r) continue;
      // step back from the closest point to where the line enters the circle
      const t = Math.max(0, (Math.hypot(c.x - x0, c.y - y0) - Math.sqrt(it.r * it.r - near * near)) / len);
      if (t < best && focus.y + (ey - focus.y) * t < it.height) best = t;
    }
    return best;
  }

  // Lowest lens height at map (x, y) from which no hill hides the player's head, measured along the line between them.
  sightHeight(focus, x, y) {
    const x0 = focus.x, y0 = -focus.z;
    const n = clamp(Math.ceil(Math.hypot(x - x0, y - y0) * 2), 1, 40); // every half meter, so no crest slips between two samples
    let low = -Infinity;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const clear = this.collision.groundAt(x0 + (x - x0) * t, y0 + (y - y0) * t) + GROUND_GAP * t;
      low = Math.max(low, focus.y + (clear - focus.y) / t);
    }
    return low;
  }

  update(dt, focus, instant = false) {
    // Ease only pointer input, before computing clearance and the movement heading.
    if (instant) this.orbitDelta.set(0, 0);
    const turn = 1 - Math.exp(-32 * dt);
    this.yaw += this.orbitDelta.x * turn;
    this.pitch = clamp(this.pitch + this.orbitDelta.y * turn, -0.15, 1.35);
    this.orbitDelta.multiplyScalar(1 - turn);
    if (this.orbitDelta.lengthSq() < 1e-10) this.orbitDelta.set(0, 0);
    this.target.copy(focus);
    if (instant) this.smoothed.copy(this.target);
    else this.smoothed.lerp(this.target, 1 - Math.exp(-8 * dt)); // gentle lag behind the player
    this.dist += (this.wantDist + this.room - this.dist) * (1 - Math.exp(-10 * dt));

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dx = Math.sin(this.yaw) * cp, dz = Math.cos(this.yaw) * cp;
    // keep the camera out of walls: test from the player's real head
    // position, since the lagging point can cut a corner and pass through a wall
    const t = this.smoothed;
    const ex = t.x + dx * this.dist, ey = t.y + sp * this.dist, ez = t.z + dz * this.dist;
    const hit = this.freeFraction(focus, ex, ey, ez);
    const allowed = Math.max(0.3, this.dist * hit - CLEARANCE);
    const before = this.curDist;
    this.curDist = allowed < this.curDist ? allowed : this.curDist + (allowed - this.curDist) * (1 - Math.exp(-4 * dt));
    if (instant) this.curDist = allowed;
    let d, tight, y, p, lift;
    for (let tries = 0; ; tries++) {
      d = this.curDist;
      // with no room behind the player, rise and look down over their shoulder instead
      tight = 1 - THREE.MathUtils.smoothstep(d, 0.3, 2.6);
      y = t.y + sp * d + 1.3 * tight;
      // rise over the ground: quickly when a hill gets in the way, gently back down after it
      const low = this.sightHeight(focus, t.x + dx * d, -(t.z + dz * d)), need = Math.max(0, low - y);
      lift = instant ? need : this.lift + (need - this.lift) * (1 - Math.exp(-(need > this.lift ? 14 : 5) * dt));
      y = Math.max(y + lift, low - GROUND_SLACK);
      // nudge sideways off anything closer than the lens needs: walls seen at a glancing angle, trunks, posts
      p = this.collision.resolve(t.x + dx * d, -(t.z + dz * d), CLEARANCE - 0.2 * tight, y);
      y = Math.min(y, this.collision.ceilingAt(p.x, p.y, y) - HEADROOM);
      // in tight corners the nudge can lose sight of the player: come closer until the line is clear
      const inside = this.collision.isInsideBuilding(p.x, p.y);
      if (tries === 8 || !((inside && inside.height > y) || this.freeFraction(focus, p.x, y, -p.y) < 1)) break;
      // first undo this frame's easing outward, so a blocked camera rests instead of trembling
      this.curDist = before < d ? before : Math.max(0.3, d * 0.8);
    }
    this.lift = lift;
    y = Math.max(y, this.sightHeight(focus, p.x, p.y) - GROUND_SLACK); // the sideways nudge may have moved it uphill
    y = Math.min(y, this.collision.ceilingAt(p.x, p.y, y) - HEADROOM);
    this.camera.position.set(p.x, y, -p.y);
    this.reach.value = this.camera.position.distanceTo(t);
    // Only the tilt follows the head; the heading stays the player's own, because up close the lens can be
    // right above the head, where aiming straight at it would spin the view. There, tilt a little less, to see ahead.
    const c = this.camera.position, fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const want = Math.min(1.35, Math.atan2(y - t.y, (t.x - c.x) * fx + (t.z - c.z) * fz) - 0.2 * tight) - this.pitch;
    this.tilt = instant ? want : this.tilt + (want - this.tilt) * (1 - Math.exp(-14 * dt));
    const down = this.pitch + this.tilt, ahead = Math.cos(down);
    this.camera.lookAt(c.x + fx * ahead, y - Math.sin(down), c.z + fz * ahead);
  }
}
