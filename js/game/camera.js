// Third-person orbit camera with pointer-lock mouse look and wall avoidance.
import * as THREE from 'three';

export class ThirdPersonCamera {
  constructor(camera, dom, collision) {
    this.camera = camera;
    this.dom = dom;
    this.collision = collision;
    this.yaw = 0;          // camera sits at target + (sin yaw, ·, cos yaw) * dist
    this.pitch = 0.38;
    this.dist = 8;
    this.wantDist = 8;
    this.sensitivity = 0.0024;
    this.target = new THREE.Vector3();
    this.smoothed = new THREE.Vector3();
    this.curDist = 8;
    this.enabled = true;
    this.dragging = false;

    dom.addEventListener('click', () => {
      if (this.enabled && document.pointerLockElement !== dom) dom.requestPointerLock?.()?.catch?.(() => {});
    });
    dom.addEventListener('mousedown', (e) => { if (e.button === 2) this.dragging = true; });
    window.addEventListener('mouseup', () => { this.dragging = false; });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== dom && !this.dragging) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * this.sensitivity, -0.15, 1.35);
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

  update(dt, focus, instant = false) {
    this.target.copy(focus);
    if (instant) this.smoothed.copy(this.target);
    else this.smoothed.lerp(this.target, 1 - Math.exp(-14 * dt));
    this.dist += (this.wantDist - this.dist) * (1 - Math.exp(-10 * dt));

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dx = Math.sin(this.yaw) * cp, dz = Math.cos(this.yaw) * cp;
    // keep the camera out of walls: test from the head toward the desired spot
    const t = this.smoothed;
    const ex = t.x + dx * this.dist, ey = t.y + sp * this.dist, ez = t.z + dz * this.dist;
    const hit = this.collision.raycast(t.x, -t.z, t.y, ex, -ez, ey);
    const allowed = Math.max(1.2, this.dist * hit - 0.4);
    this.curDist = allowed < this.curDist ? allowed : this.curDist + (allowed - this.curDist) * (1 - Math.exp(-4 * dt));
    if (instant) this.curDist = allowed;
    const d = this.curDist;
    this.camera.position.set(t.x + dx * d, Math.max(0.4, t.y + sp * d), t.z + dz * d);
    this.camera.lookAt(t);
  }
}
