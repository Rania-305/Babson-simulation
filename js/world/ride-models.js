// The e-scooter and the bike: models built in code, with wheels, handlebar and pedals that move.
// Axes: +z forward, y up, +x to the rider's left (the same as the student). The origin is on the ground between the wheels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DARK = 0x1f2224, RUBBER = 0x17181a, STEEL = 0xa9aeb2, LAMP = 0xe4e6e2, TAIL = 0x9c1f1c, SADDLE = 0x2a211c;
const UP = new THREE.Vector3(0, 1, 0);
const material = new THREE.MeshLambertMaterial({ vertexColors: true });

// parts: [geometry, color]
function paint(parts) {
  const c = new THREE.Color();
  const geometry = mergeGeometries(parts.map(([geo, color]) => {
    const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, rgb = new Float32Array(n * 3);
    c.set(color);
    for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3);
    g.deleteAttribute('uv');
    return g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  }));
  return geometry;
}
const box = (w, h, d, x, y, z, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z);
// round bar from a to b
function tube(a, b, r, sides = 8) {
  const from = new THREE.Vector3(...a), along = new THREE.Vector3(...b).sub(from), length = along.length();
  return new THREE.CylinderGeometry(r, r, length, sides).translate(0, length / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize())).translate(from.x, from.y, from.z);
}
const tyre = (radius, thick) => new THREE.TorusGeometry(radius - thick, thick, 8, 28).rotateY(Math.PI / 2);

function scooterParts(color) {
  const R = 0.11;
  return {
    body: paint([
      [box(0.17, 0.055, 0.74, 0, 0.15, -0.07), color], [box(0.15, 0.008, 0.62, 0, 0.181, -0.09), DARK],
      [tube([0, 0.15, 0.27], [0, 0.32, 0.455], 0.03), color], // neck
      [box(0.03, 0.03, 0.2, 0.055, 0.13, -0.44), DARK], [box(0.03, 0.03, 0.2, -0.055, 0.13, -0.44), DARK],
      [box(0.09, 0.012, 0.2, 0, 0.245, -0.47, -0.15), DARK], [box(0.06, 0.03, 0.015, 0, 0.21, -0.575), TAIL],
    ]),
    // the handlebar column stands on the front axle
    steer: paint([
      [tube([0, 0.13, 0], [0, 0.98, 0], 0.022), color], [tube([-0.27, 0.98, 0], [0.27, 0.98, 0], 0.014), DARK],
      [tube([0.16, 0.98, 0], [0.28, 0.98, 0], 0.02), RUBBER], [tube([-0.16, 0.98, 0], [-0.28, 0.98, 0], 0.02), RUBBER],
      [box(0.09, 0.025, 0.07, 0, 1, 0), DARK], [box(0.06, 0.05, 0.05, 0, 0.89, 0.035), DARK], [box(0.045, 0.035, 0.01, 0, 0.89, 0.063), LAMP],
      [box(0.02, 0.17, 0.035, 0.05, 0.06, 0), DARK], [box(0.02, 0.17, 0.035, -0.05, 0.06, 0), DARK], [box(0.12, 0.02, 0.12, 0, 0.14, 0), DARK],
    ]),
    wheel: paint([[tyre(R, 0.03), RUBBER], [new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12).rotateZ(Math.PI / 2), STEEL], [box(0.056, 0.1, 0.018, 0, 0, 0), DARK]]),
    stand: paint([[tube([0.07, 0.14, 0.05], [0.17, 0.01, 0.09], 0.01, 5), STEEL]]),
  };
}

function bikeParts(color) {
  const R = 0.345, bottom = [0, 0.29, -0.06], seat = [0, 0.76, -0.225], rear = -0.5, spokes = [];
  for (let i = 0; i < 9; i++) {
    const t = (i / 9) * Math.PI * 2;
    spokes.push([tube([0, 0, 0], [0, Math.cos(t) * (R - 0.04), Math.sin(t) * (R - 0.04)], 0.004, 4), STEEL]);
  }
  const body = [
    [tube(bottom, [0, 0.72, 0.41], 0.021), color], [tube(seat, [0, 0.82, 0.38], 0.018), color], [tube(bottom, seat, 0.019), color],
    [tube([0, 0.69, 0.42], [0, 0.86, 0.367], 0.024), color], // head tube
    [tube(seat, [0, 0.86, -0.26], 0.014), STEEL],
    [box(0.13, 0.05, 0.13, 0, 0.88, -0.32), SADDLE], [box(0.06, 0.045, 0.17, 0, 0.88, -0.18), SADDLE],
    [tube([-0.05, 0.29, -0.06], [-0.05, R, rear], 0.006, 4), DARK], // chain
    [box(0.04, 0.03, 0.015, 0, 0.72, -0.25), TAIL],
  ];
  for (const x of [0.055, -0.055]) body.push([tube([x * 0.5, 0.29, -0.06], [x, R, rear], 0.011, 6), color], [tube([x * 0.4, 0.76, -0.225], [x, R, rear], 0.009, 6), color]);
  const steer = [
    [tube([0, 0.38, 0], [0, 0.65, 0], 0.015), DARK], [box(0.13, 0.03, 0.04, 0, 0.385, 0), color],
    [tube([-0.2, 0.67, 0.02], [0.2, 0.67, 0.02], 0.013), DARK], [tube([0, 0.64, 0], [0, 0.67, 0.02], 0.016), DARK], [box(0.05, 0.05, 0.04, 0, 0.6, 0.03), LAMP],
  ];
  for (const s of [1, -1]) steer.push([tube([s * 0.055, 0.39, 0], [s * 0.055, 0, 0], 0.012, 6), color], [tube([s * 0.19, 0.67, 0.02], [s * 0.31, 0.67, -0.06], 0.019), RUBBER]);
  return {
    body: paint(body), steer: paint(steer),
    wheel: paint([[tyre(R, 0.02), RUBBER], [new THREE.TorusGeometry(R - 0.045, 0.008, 4, 28).rotateY(Math.PI / 2), STEEL], [new THREE.CylinderGeometry(0.025, 0.025, 0.09, 8).rotateZ(Math.PI / 2), STEEL], ...spokes]),
    stand: paint([[tube([0.05, 0.29, -0.12], [0.2, 0.01, -0.16], 0.01, 5), STEEL]]),
    crank: paint([
      [new THREE.CylinderGeometry(0.085, 0.085, 0.008, 18).rotateZ(Math.PI / 2).translate(-0.05, 0, 0), STEEL], [tube([-0.08, 0, 0], [0.08, 0, 0], 0.018), STEEL],
      [tube([0.08, 0, 0], [0.08, 0.165, 0], 0.01, 6), STEEL], [tube([-0.08, 0, 0], [-0.08, -0.165, 0], 0.01, 6), STEEL],
    ]),
    pedal: paint([[box(0.1, 0.022, 0.08, 0, 0, 0), DARK]]),
  };
}

// Where the moving parts sit and how the rider holds on (meters, radians). `grip` is in the turning handlebar's own axes.
const SHAPE = {
  scooter: {
    make: scooterParts, radius: 0.11, rear: -0.47, front: 0.5, rake: 0.17,
    rider: { hips: [0, 1.03, -0.06], lean: 0.12, grip: [0.225, 0.98, 0], feet: [[0.045, 0.185, 0.02], [-0.045, 0.185, -0.27]] }, // heels of the left and right foot
  },
  bike: {
    make: bikeParts, radius: 0.345, rear: -0.5, front: 0.53, rake: 0.3,
    crank: { y: 0.29, z: -0.06, arm: 0.165, x: 0.13 },
    rider: { hips: [0, 0.985, -0.26], lean: 0.42, grip: [0.26, 0.67, -0.03] },
  },
};

const cache = new Map(); // vehicles of one kind and color share their geometry

// Returns { group, roll(meters), turn(angle), pedal(phase), parked(on), shape, wheelbase }.
export function createRideModel(kind, color) {
  const key = `${kind}:${color}`, shape = SHAPE[kind];
  if (!cache.has(key)) cache.set(key, shape.make(color));
  const parts = cache.get(key), group = new THREE.Group();
  const mesh = (geometry, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  mesh(parts.body, group);
  const stand = mesh(parts.stand, group);
  const steer = new THREE.Group();
  steer.position.set(0, shape.radius, shape.front);
  steer.rotation.x = -shape.rake;
  group.add(steer);
  mesh(parts.steer, steer);
  const wheels = [mesh(parts.wheel, group, 0, shape.radius, shape.rear), mesh(parts.wheel, steer)];
  let crank = null, pedals = [];
  if (shape.crank) {
    const c = shape.crank;
    crank = mesh(parts.crank, group, 0, c.y, c.z);
    pedals = [1, -1].map((s) => mesh(parts.pedal, crank, s * c.x, s * c.arm, 0));
  }
  return {
    group, steer, shape, wheelbase: shape.front - shape.rear,
    roll(meters) { for (const w of wheels) w.rotation.x = (w.rotation.x + meters / shape.radius) % (Math.PI * 2); },
    turn(angle) { steer.rotation.y = angle; },
    pedal(phase) { if (!crank) return; crank.rotation.x = phase; for (const p of pedals) p.rotation.x = -phase; }, // pedals stay level
    parked(on) { stand.visible = on; },
  };
}
