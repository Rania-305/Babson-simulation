// One-off pieces: the Roger Babson and beaver statues, markers, and what stands on the playing fields.
import * as THREE from 'three';
import { pointInPolygon } from '../map/geom.js';
import { box, drum, layTerraces, model, onTerrace, terraceLift } from './seating.js';
import { groundField } from './ground.js';

const BRONZE = 0x514a45, HIGH = 0x625a53, GRANITE = 0x4c4546, PALE = 0xc9c3ba; // 16/08, a shade lighter so the folds read
const ball = (rx, ry, rz, x, y, z, turn = 0) => new THREE.SphereGeometry(1, 14, 10).scale(rx, ry, rz).rotateX(turn).translate(x, y, z);
// Rounded limb from a to b, thinning from r0 to r1.
function limb(a, b, r0, r1) {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), L = d.length();
  return new THREE.CylinderGeometry(r1, r0, L, 9).translate(0, L / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...a);
}

function roger() { // 16/08: a bearded man in a long open coat, arms slightly out, on an octagonal plinth
  const oct = (r0, r1, h, y) => drum(r0, r1, h, 0, y, 0, 8).toNonIndexed().rotateY(Math.PI / 8), y = 0.9, parts = [];
  for (const g of [oct(0.72, 0.72, 0.5, 0.05), oct(0.6, 0.7, 0.08, 0.34), oct(0.56, 0.58, 0.36, 0.55), oct(0.5, 0.58, 0.07, 0.76)]) { g.computeVertexNormals(); parts.push([g, GRANITE]); }
  parts.push([drum(0.38, 0.42, 0.12, 0, 0.85, 0, 18), BRONZE]);
  for (const s of [-1, 1]) {
    parts.push([ball(0.065, 0.05, 0.15, s * 0.13, y + 0.05, 0.06), BRONZE], [limb([s * 0.13, y + 0.05, 0], [s * 0.09, y + 0.92, 0], 0.085, 0.115), BRONZE]);
    // coat skirts, one on each side of the opening
    parts.push([new THREE.CylinderGeometry(0.2, 0.29, 0.72, 14, 1, false, s > 0 ? 0.32 : Math.PI, Math.PI - 0.32).scale(1, 1, 0.78).translate(0, y + 0.72, 0), HIGH]);
    parts.push([limb([s * 0.2, y + 1.46, 0], [s * 0.34, y + 1.16, 0.02], 0.085, 0.07), HIGH], [limb([s * 0.34, y + 1.16, 0.02], [s * 0.5, y + 0.98, 0.2], 0.07, 0.055), HIGH], [ball(0.075, 0.03, 0.095, s * 0.54, y + 0.95, 0.27), BRONZE]);
    parts.push([limb([s * 0.03, y + 1.05, 0.165], [s * 0.1, y + 1.52, 0.1], 0.035, 0.03), BRONZE]); // lapels
  }
  parts.push([ball(0.235, 0.36, 0.17, 0, y + 1.24, 0), HIGH], [ball(0.24, 0.1, 0.13, 0, y + 1.47, 0), HIGH], [drum(0.06, 0.07, 0.12, 0, y + 1.58, 0), BRONZE]);
  parts.push([ball(0.095, 0.135, 0.11, 0, y + 1.74, 0), HIGH], [ball(0.1, 0.09, 0.11, 0, y + 1.8, -0.02), BRONZE], [ball(0.06, 0.09, 0.05, 0, y + 1.64, 0.085), BRONZE], [ball(0.018, 0.03, 0.025, 0, y + 1.74, 0.115), HIGH]);
  return model(parts);
}

// A roughly squared block: a box with uneven, chamfered edges.
function hewn(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / w * 2, y = p.getY(i) / h * 2, z = p.getZ(i) / d * 2, edges = (Math.abs(x) > 0.9) + (Math.abs(y) > 0.9) + (Math.abs(z) > 0.9);
    const k = 1 - 0.07 * Math.max(0, edges - 1) + 0.03 * Math.sin(x * 5 + y * 7 + z * 3);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function beaver() { // general/20: in profile, looking along +x, front of the pedestal to +z
  const fur = 0x544a42, dark = 0x3d352f, rock = 0xa08f88, parts = [];
  parts.push([drum(0.9, 0.9, 0.6, 0, 0, 0, 28), 0x8b8682], [box(0.78, 0.95, 0.6, -0.05, 0.77, -0.15), 0xa29a97], [box(0.5, 0.07, 0.01, -0.05, 1.12, 0.155), GRANITE]);
  parts.push([hewn(0.52, 0.8, 0.42).rotateY(0.12).translate(-0.34, 0.62, 0.38), rock], [hewn(0.72, 1, 0.42).rotateY(-0.1).translate(0.3, 0.76, 0.36), 0xab9a92]);
  parts.push([new THREE.CylinderGeometry(0.11, 0.13, 0.98, 10).rotateZ(Math.PI / 2 - 0.05).translate(0, 1.32, -0.12), dark]); // log
  parts.push([ball(0.33, 0.3, 0.25, -0.13, 1.66, -0.14), fur], [ball(0.24, 0.24, 0.2, 0.1, 1.73, -0.14), fur], [ball(0.17, 0.145, 0.14, 0.32, 1.86, -0.14), fur], [ball(0.09, 0.075, 0.085, 0.45, 1.83, -0.14), dark]);
  for (const z of [-0.24, -0.04]) parts.push([ball(0.035, 0.045, 0.02, 0.24, 2, z), dark], [limb([0.18, 1.62, z], [0.32, 1.43, z], 0.06, 0.045), fur], [ball(0.13, 0.06, 0.06, -0.02, 1.44, z), dark]);
  parts.push([ball(0.1, 0.36, 0.035, 0, 0, 0).rotateY(Math.PI / 2).rotateZ(-0.12).translate(-0.47, 1.25, -0.12), dark]); // flat tail over the edge
  return model(parts);
}

const marker = () => model([[box(0.5, 1.3, 0.42, 0, 0.25, 0), PALE], [box(0.52, 0.06, 0.5, 0, 0.95, 0, 0.35), 0x6b5038]]);

function hydrant() {
  const red = 0xb3261e, cap = 0xe8e4dc;
  return model([[drum(0.12, 0.13, 0.75, 0, 0.2, 0, 12), red], [drum(0.17, 0.17, 0.05, 0, 0.05, 0, 12), red], [drum(0.16, 0.16, 0.05, 0, 0.55, 0, 12), red],
    [new THREE.SphereGeometry(0.135, 12, 6, 0, 7, 0, Math.PI / 2).translate(0, 0.575, 0), cap], [drum(0.03, 0.035, 0.08, 0, 0.74, 0, 6), cap],
    [new THREE.CylinderGeometry(0.055, 0.055, 0.42, 8).rotateZ(Math.PI / 2).translate(0, 0.42, 0), cap], [new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8).rotateX(Math.PI / 2).translate(0, 0.38, 0.13), cap]]);
}

function goal() { // 7.3 x 2.4 m, mouth to +z
  const w = 3.66, white = 0xe9e9e6, net = 0xb9bfbd, parts = [[box(w * 2 + 0.12, 0.12, 0.12, 0, 2.44, 0), white]];
  for (const x of [-w, w]) parts.push([box(0.12, 2.7, 0.12, x, 1.1, 0), white], [limb([x, 2.4, 0], [x, 2.2, -0.9], 0.04, 0.04), white], [limb([x, 2.2, -0.9], [x, 0, -1.9], 0.04, 0.04), white]);
  parts.push([box(w * 2, 0.07, 0.07, 0, 0.05, -1.9), white]);
  for (let i = 1; i < 12; i++) parts.push([limb([-w + i * 0.61, 2.2, -0.9], [-w + i * 0.61, 0, -1.9], 0.013, 0.013), net]);
  for (let i = 1; i < 6; i++) parts.push([box(w * 2, 0.022, 0.022, 0, 2.2 - i * 0.37, -0.9 - i * 0.167), net]);
  return model(parts);
}

function scoreboard() { // general/26
  const parts = [[box(6, 2.4, 0.25, 0, 3.7, 0), 0x3f8f7a], [box(6.1, 0.08, 0.3, 0, 4.92, 0), 0xe4e6e2], [box(3.2, 0.34, 0.02, 0, 4.55, 0.13), 0xe4e6e2]];
  for (const x of [-1.8, 1.8]) parts.push([box(0.26, 5.4, 0.26, x, 2.1, -0.2), DARK], [box(1.5, 0.62, 0.02, x * 1.05, 3.7, 0.13), DARK], [box(0.9, 0.4, 0.02, x * 1.05, 2.95, 0.13), DARK]);
  parts.push([box(1.5, 0.7, 0.02, 0, 3.7, 0.13), DARK]);
  for (const x of [-2.2, -1.6, -0.35, 0.35, 1.6, 2.2]) parts.push([box(0.24, 0.42, 0.02, x, 3.7, 0.145), 0xd9a13a, 0.4]);
  return model(parts);
}
const DARK = 0x1d2221;

const tennisNet = () => model([[box(10.6, 0.8, 0.03, 0, 0.5, 0), 0x2f3a38], [box(10.6, 0.09, 0.05, 0, 0.95, 0), 0xecebe6], ...[-5.35, 5.35].map((x) => [box(0.09, 1.5, 0.09, x, 0.32, 0), DARK])]);
// open side to +z
const dugout = () => model([[box(7, 0.16, 2.6, 0, 2.35, 0, 0.06), 0x2b5a4b], [box(7, 2.9, 0.15, 0, 0.9, -1.2), 0x74787a], [box(6.4, 0.08, 0.4, 0, 0.45, -0.85), 0x8d6a4c], ...[-3.42, 3.42].map((x) => [box(0.15, 2.9, 2.4, x, 0.9, 0), 0x74787a]), [box(0.1, 2.9, 0.1, 0, 0.9, 1.15), DARK]]);
const base = () => model([[box(0.42, 0.1, 0.42, 0, 0.05, 0), 0xf0eeea]]);

// Kinds in this order come after the ones of furniture.js.
export const landmarkKinds = () => [
  { geos: [roger()], max: 260 }, { geos: [beaver()], max: 260 }, { geos: [marker()], max: 200 }, { geos: [hydrant()], max: 180 },
  { geos: [goal()], max: 500 }, { geos: [scoreboard()], max: 700 }, { geos: [tennisNet()], max: 400 }, { geos: [dugout()], max: 500 }, { geos: [base()], max: 200 },
];

// site.stand(kind, x, y, fx, fy, base) draws one; kinds are numbered from 0 here.
export function placeLandmarks(campus, collision, site) {
  const { settle, stand, solid } = site, field = groundField(campus), { heightAt } = campus.terrain, count = { statues: 0, hydrants: 0 };
  const [ROGER, BEAVER, MARKER, HYDRANT, GOAL, SCORES, NET, DUGOUT, BASE] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

  if (campus.globe) {
    // The aerial shows him at (198.4, 227.8), but the game starts at (199, 229): there he would block the opening
    // view of the Globe, so he stands 1.7 m to the southeast, beside the camera's line. His back is to the Globe.
    const x = 199.8, y = 226.8;
    stand(ROGER, x, y, -0.25, -1, collision.groundAt(x, y));
    collision.addCircle(x, y, 0.72, 2.8); count.statues++;
    for (const [mx, my] of [[193.6, 226.4], [203, 226]]) {
      const p = settle(mx, my, -0.25, -1, 0.6, 0.6, { reach: 4, tilt: 0.3, globe: true });
      if (p) { stand(MARKER, p.x, p.y, -0.25, -1); solid(p, -0.25, -1, 0.5, 0.45, 1); }
    }
  }
  const den = settle(-188.4, 344.9, 0, -1, 1.7, 1.7, { reach: 3, on: (x, y) => onTerrace(field, x, y), tilt: 0.3 });
  if (den) { stand(BEAVER, den.x, den.y, 0, -1); collision.addCircle(den.x, den.y, 0.92, 2.1); count.statues++; }

  const hydrants = (campus.survey?.other ?? []).filter((o) => /fire hydrant/.test(o.what)).map((o) => [o.x, o.y, 4]);
  // photos 2/02, 54/06 and Google Maps name the lawn or bed, not the exact spot: Forest Hall, Park Manor Central, Map Hill Drive
  hydrants.push([437, 212, 9], [183, 283, 12], [292, 62, 12]);
  for (const [hx, hy, reach] of hydrants) {
    const p = settle(hx, hy, 0, -1, 0.7, 0.7, { reach, tilt: 0.4, outside: true });
    if (p) { stand(HYDRANT, p.x, p.y, 0.4, -1); collision.addCircle(p.x, p.y, 0.2, 0.8); count.hydrants++; }
  }

  // playing fields: directions come from the map's outlines
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  for (const a of campus.areas) {
    if (a.kind !== 'pitch' || a.pts.length !== 4) continue;
    const p = a.pts, edge = [0, 1].map((i) => Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y)), k = edge[0] < edge[1] ? 0 : 1; // edge k is a short side
    const near = mid(p[k], p[k + 1]), far = mid(p[(k + 2) % 4], p[(k + 3) % 4]), L = Math.hypot(far.x - near.x, far.y - near.y), dx = (far.x - near.x) / L, dy = (far.y - near.y) / L;
    if (a.sport === 'tennis') {
      const c = mid(near, far);
      stand(NET, c.x, c.y, dx, dy); solid(c, dx, dy, 10.8, 0.1, 1);
    } else if (/Hartwell/.test(a.name ?? '')) {
      for (const [e, s] of [[near, 1], [far, -1]]) {
        stand(GOAL, e.x, e.y, dx * s, dy * s);
        const back = { x: e.x - dx * s * 0.95, y: e.y - dy * s * 0.95 };
        for (const o of [-3.66, 3.66]) solid({ x: back.x - dy * o, y: back.y + dx * o }, dx, dy, 0.15, 1.9, 2.4);
        solid({ x: e.x - dx * s * 1.8, y: e.y - dy * s * 1.8 }, dx, dy, 7.3, 0.15, 2);
      }
      // general/26: behind the southeast goal, to the southwest of it
      const se = near.x > far.x ? near : far, s = se === near ? -1 : 1, q = settle(se.x + dx * s * 7 - 0.67 * 19, se.y + dy * s * 7 - 0.74 * 19, -dx * s, -dy * s, 6, 1, { reach: 8, tilt: 0.8 });
      if (q) { stand(SCORES, q.x, q.y, -dx * s, -dy * s); for (const o of [-1.8, 1.8]) collision.addCircle(q.x + dy * s * o, q.y - dx * s * o, 0.2, 5); }
    }
  }
  const infield = layTerraces(campus).find((t) => t.name === 'infield'), plate = { x: -56, y: -24.5 }; // softball, aerial/15
  if (infield) {
    for (const [deg, r] of [[0, 0], [49.6, 18.3], [94.6, 25.9], [139.6, 18.3]]) {
      const x = plate.x + Math.cos(deg * Math.PI / 180) * r, y = plate.y + Math.sin(deg * Math.PI / 180) * r;
      if (pointInPolygon(x, y, infield.pts)) stand(BASE, x, y, 0.65, 0.76, heightAt(x, y) + terraceLift);
    }
    for (const [wx, wy, fx, fy] of [[-73, -23.5, 0.5, 0.86], [-41, -22, -0.7, 0.71]]) { // where the map leaves room between the infield and the service road
      const p = settle(wx, wy, fx, fy, 7, 2.6, { reach: 7, tilt: 0.6, room: -1.5 });
      if (p) { stand(DUGOUT, p.x, p.y, fx, fy); solid(p, fx, fy, 7, 2.4, 2.5); }
    }
  }
  return count;
}
