// Hand-placed surroundings of the landmarks people know best: Trim Dining Hall with Roger's Pub, Glavin Chapel, the
// Herring Village (HELV), Park Manor West and Mandell Family Hall. Outlines come from Building-refs/photos/aerial/02, 03 and 17, shapes from photos/7, 27 and 33b
// (numbers in the comments).
import * as THREE from 'three';
import { PALETTE, WALK_TOP } from '../config.js';
import { bbox, distToPolygon, distToSegment, ensureCCW, mulberry32, pointInPolygon } from '../map/geom.js';
import { Drape, Surface, edged } from './drape.js';
import { FIELD_GLSL, GRASS_GLSL, groundField, smoothLine } from './ground.js';
import { KERB_WIDTH, ROAD_LIFT, centerLine } from './pavement.js';
import { KIND, OWN, WEATHERED, box, drum, facing, model, seatKinds, tone } from './seating.js';
import { InstanceLod, instancedMaterial } from './trees.js';

// Surface patterns of the static meshes, see siteMaterial(). LAWN + a share up to 1 fades from grass to mulch.
const PLAIN = 0, FLAGS = 1, SLABS = 2, RUBBLE = 3, BRICK = 4, BLOCKS = 5, LAWN = 6, HEXES = 8;
const BLUESTONE = 0x99968f, EDGE = 0xb3b3ae, TREAD = 0x8f908a, FIELDSTONE = 0x9a8d78, GRANITE = 0xa19c97, PIER = 0xb9b5ae; // 27/01, 27/03, 7/04
const MULCH = 0x4a372a, STEEL = 0xc9c8c2, IRON = 0x24211f, PALE = 0xb4b1a9, BRICKS = 0x8a4633;
const PAVED = WALK_TOP + 0.015; // draped paving stands a hair above the walks of the map
const UP = new THREE.Vector3(0, 1, 0);

const P = ([x, y]) => ({ x, y });
const clamp01 = (v) => Math.min(1, Math.max(0, v)), smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const circle = (x, y, r, n, from = 0, to = Math.PI * 2) => Array.from({ length: n }, (_, i) => { const a = from + ((to - from) * i) / (to - from > 6.28 ? n : n - 1); return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }; });

export function buildSites(campus, collision) {
  const group = new THREE.Group();
  group.name = 'sites';
  const field = groundField(campus), site = new Site(campus, collision, field);
  const chapel = campus.buildings.find((b) => b.num === '27'), trim = campus.buildings.find((b) => b.num === '7'), herring = campus.buildings.find((b) => b.num === '33'), manor = campus.buildings.find((b) => b.num === '82'), mandell = campus.buildings.find((b) => b.num === '81');
  if (chapel) buildChapel(site, chapel);
  if (trim) buildTrim(site, trim);
  if (herring) buildHerring(site, herring);
  if (manor) buildManorWest(site);
  if (mandell) buildMandell(site, mandell);
  if (campus.buildings.some((b) => b.num === '11')) buildKeith(site);
  if (campus.buildings.some((b) => b.num === '12')) buildPutney(site);
  if (campus.buildings.some((b) => b.num === '59')) buildCruickshank(site);
  if (campus.buildings.some((b) => b.num === '2')) buildForest(site);
  if (campus.buildings.some((b) => b.num === '28')) buildHorn(site);
  const material = siteMaterial(field);
  for (const m of [site.ground.mesh(material, 'site-paving', false), site.solid.mesh(material, 'site-walls', true), site.tufts.mesh(material, 'site-grass', false)]) if (m) group.add(m);
  if (site.items.length) group.add(new InstanceLod('site-things', site.kinds, site.items, thingMaterial(field)).group);
  return { group, count: site.items.length };
}

// ---- helpers ----

// Triangles with a color and a pattern. Points are [x east, y north, height].
class Mass {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.look = []; this.c = new THREE.Color(); }
  corner(p, n, uv, kind) { this.pos.push(p[0], p[2], -p[1]); this.nrm.push(n.x, n.y, n.z); this.col.push(this.c.r, this.c.g, this.c.b); this.look.push(uv[0], uv[1], kind); }
  tri(a, b, c, hex, kind = PLAIN, uv = [a, b, c], kinds = null) {
    const n = new THREE.Vector3(b[0] - a[0], b[2] - a[2], a[1] - b[1]).cross(new THREE.Vector3(c[0] - a[0], c[2] - a[2], a[1] - c[1])).normalize();
    this.c.set(hex);
    [a, b, c].forEach((p, i) => this.corner(p, n, uv[i], kinds ? kinds[i] : kind));
  }
  quad(a, b, c, d, hex, kind = PLAIN, uv = [a, b, c, d]) { this.tri(a, b, c, hex, kind, [uv[0], uv[1], uv[2]]); this.tri(a, c, d, hex, kind, [uv[0], uv[2], uv[3]]); }
  // Vertical face looking to the right of p -> q
  face(p, q, f0, f1, t0, t1, hex, kind = PLAIN, s = 0) {
    const L = Math.hypot(q.x - p.x, q.y - p.y);
    if (L > 1e-4) this.quad([p.x, p.y, f0], [q.x, q.y, f1], [q.x, q.y, t1], [p.x, p.y, t0], hex, kind, [[s, f0], [s + L, f1], [s + L, t1], [s, t0]]);
  }
  flat(pts, h, hex, kind = PLAIN, holes = []) {
    const v = (ring) => ring.map((p) => new THREE.Vector2(p.x, p.y)), all = [...pts, ...holes.flat()];
    for (const t of THREE.ShapeUtils.triangulateShape(v(pts), holes.map(v))) {
      const [a, b, c] = t.map((i) => [all[i].x, all[i].y, h]), up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      this.tri(a, up ? b : c, up ? c : b, hex, kind);
    }
  }
  geometry(g, hex, matrix) { // a three.js geometry in scene axes
    if (matrix) g.applyMatrix4(matrix);
    if (g.index) g = g.toNonIndexed();
    const p = g.attributes.position, n = g.attributes.normal;
    this.c.set(hex);
    for (let i = 0; i < p.count; i++) this.corner([p.getX(i), -p.getZ(i), p.getY(i)], { x: n.getX(i), y: n.getY(i), z: n.getZ(i) }, [0, 0], PLAIN);
  }
  // Block w along its own x, d deep, standing on h, turned by the map angle rot
  block(x, y, h, w, d, tall, rot, hex) { this.geometry(new THREE.BoxGeometry(w, tall, d).rotateY(rot).translate(x, h + tall / 2, -y), hex); }
  bar(a, b, thick, hex) {
    const p = new THREE.Vector3(a[0], a[2], -a[1]), q = new THREE.Vector3(b[0], b[2], -b[1]), dir = q.clone().sub(p), L = dir.length();
    this.geometry(new THREE.CylinderGeometry(thick / 2, thick / 2, L + thick * 0.5, 6), hex, new THREE.Matrix4().compose(p.add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()), new THREE.Vector3(1, 1, 1)));
  }
  mesh(material, name, casts) {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    for (const [key, list] of [['position', this.pos], ['normal', this.nrm], ['color', this.col], ['aSite', this.look]]) g.setAttribute(key, new THREE.Float32BufferAttribute(list, 3));
    const m = new THREE.Mesh(g, material);
    m.name = name; m.receiveShadow = true; m.castShadow = casts;
    return m;
  }
}

class Site {
  constructor(campus, collision, field) {
    Object.assign(this, { campus, collision, field, soil: campus.terrain.heightAt, drape: new Drape(campus.terrain), ground: new Mass(), solid: new Mass(), tufts: new Mass(), items: [], floors: [] });
    const seats = seatKinds(260);
    this.kinds = [seats[KIND.garden], seats[KIND.chair], seats[KIND.umbrella], seats[KIND.table], ...thingKinds()];
    // New floors only ever raise the ground, and only inside their own outline.
    const below = collision.groundAt, { floors } = this;
    collision.groundAt = (x, y) => {
      let h = below(x, y);
      for (const f of floors) if (x > f.minX && x < f.maxX && y > f.minY && y < f.maxY) h = Math.max(h, f.at(x, y));
      return h;
    };
  }
  // `hole` is a lawn inside the floor; field.floors tells footsteps (surfaces.js) where there is paving
  floor(pts, at, hole) { (this.field.floors ??= []).push({ ...bbox(pts), pts, hole }); this.floors.push({ ...bbox(pts), at: (x, y) => (pointInPolygon(x, y, pts) ? at(x, y) : -Infinity) }); }

  // No grass, lamps, trees or furniture here
  clear(pts, grow = 0.25) {
    const tex = this.field.uniforms.uGMask.value, { data, width: w, height: h } = tex.image, r = this.field.uniforms.uGRect.value, b = bbox(pts), i = (x) => (x - r.x) * w / r.z, j = (y) => (y - r.y) * h / r.w;
    for (let v = Math.floor(j(b.minY)) - 1; v <= j(b.maxY) + 1; v++) for (let u = Math.floor(i(b.minX)) - 1; u <= i(b.maxX) + 1; u++)
      if (distToPolygon(r.x + (u + 0.5) * r.z / w, r.y + (v + 0.5) * r.w / h, pts) < grow) data[v * w + u] = 0;
    tex.needsUpdate = true;
  }
  // Walls that end far below the ground stop nobody, but the planting along buildings keeps clear of them.
  reserve(pts) { this.collision.addPolygon(ensureCCW(pts), 0, -100); }

  // Paving that follows the ground
  pave(pts, hex, kind, lift = PAVED, walk = true) {
    pts = ensureCCW(pts);
    const s = new Surface(this.drape, { lift });
    s.shape(pts);
    if (lift > 0.05) pts.forEach((p, i) => s.wall(p, pts[(i + 1) % pts.length]));
    for (const b of s.tiles.values()) for (const [list, k] of [[b.top, kind], [b.side, PLAIN]]) {
      this.ground.c.set(hex);
      for (const i of list) { const q = [b.pos[i * 3], -b.pos[i * 3 + 2], b.pos[i * 3 + 1]]; this.ground.corner(q, { x: b.nrm[i * 4] / 32767, y: b.nrm[i * 4 + 1] / 32767, z: b.nrm[i * 4 + 2] / 32767 }, q, k); }
    }
    this.clear(pts);
    if (walk) this.floor(pts, (x, y) => this.soil(x, y) + lift);
  }

  // A wall along a line, following a top height given by top(x, y), with an optional cap stone
  wall(line, w, top, foot, hex, kind, cap = null) {
    const e = edged(line), hw = w / 2, lip = 0.05, thick = cap ? 0.08 : 0;
    const strip = (o, lo, hi, color, k) => {
      const at = (p, d) => ({ x: p.x + p.nx * d, y: p.y + p.ny * d }), last = e.length - 1;
      for (let i = 1; i <= last; i++) {
        const a = e[i - 1], b = e[i], [l0, l1, t0, t1] = [lo(a), lo(b), hi(a), hi(b)];
        this.solid.face(at(a, -o), at(b, -o), l0, l1, t0, t1, color, k, a.s); this.solid.face(at(b, o), at(a, o), l1, l0, t1, t0, color, k, a.s + 7);
        const [p, q, r, s] = [at(a, -o), at(b, -o), at(b, o), at(a, o)];
        this.solid.quad([p.x, p.y, t0], [q.x, q.y, t1], [r.x, r.y, t1], [s.x, s.y, t0], color, cap && color === cap ? PLAIN : k === RUBBLE ? PLAIN : k);
      }
      this.solid.face(at(e[0], o), at(e[0], -o), lo(e[0]), lo(e[0]), hi(e[0]), hi(e[0]), color, k); this.solid.face(at(e[last], -o), at(e[last], o), lo(e[last]), lo(e[last]), hi(e[last]), hi(e[last]), color, k);
    };
    const t = (p) => top(p.x, p.y);
    strip(hw, (p) => foot(p.x, p.y), (p) => t(p) - thick, hex, kind);
    if (cap) strip(hw + lip, (p) => t(p) - thick, t, cap, PLAIN);
    for (let i = 1; i < line.length; i++) this.barrier(line[i - 1], line[i], w, Math.max(t(line[i - 1]), t(line[i])));
  }
  // Solid strip from a to b up to a height; standing higher than that, one can step over it
  barrier(a, b, w, top) {
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (-(b.y - a.y) / L) * w / 2, ny = ((b.x - a.x) / L) * w / 2, base = Math.min(this.soil(a.x, a.y), top - 0.1);
    this.collision.addPolygon(ensureCCW([{ x: a.x - nx, y: a.y - ny }, { x: b.x - nx, y: b.y - ny }, { x: b.x + nx, y: b.y + ny }, { x: a.x + nx, y: a.y + ny }]), top - base, base);
  }

  // Is there room on open grass?
  open(x, y, r) {
    if (this.campus.boundary && !pointInPolygon(x, y, this.campus.boundary)) return false;
    for (let k = 0; k < 8; k++) if (this.field.grassAt(x + Math.cos(k * 0.785) * r, y + Math.sin(k * 0.785) * r) < 0.5) return false;
    for (const it of this.collision.query(x - r, y - r, x + r, y + r)) if (it.height > -50 && (it.type === 'circle' ? Math.hypot(it.x - x, it.y - y) < it.r + r : it.type === 'poly' && distToPolygon(x, y, it.pts) < r)) return false;
    return true;
  }
  // kind is an index into this.kinds; (fx, fy) is where the front looks
  put(kind, x, y, { fx = 0, fy = -1, s = 1, color = 0, tall = 1, base = this.collision.groundAt(x, y) } = {}) {
    const look = tone(color); look[3] = tall;
    this.items.push({ kind, x, y, base, s, rot: facing(fx, fy), look });
  }
  circle(x, y, r, height) { this.collision.addCircle(x, y, r, height); }
}

// ---- small things: x across, +z in front, y up ----

const GARDEN = 0, CHAIR = 1, UMBRELLA = 2, TABLE = 3, BUSH = 4, LILY = 5, LAMP = 6, HEATER = 7, PUB_TABLE = 8, URN = 9, PLANTER = 10, SCONCE = 11, PATIO_TABLE = 12, BULB = 13, FLOWER = 14;
const TINT = -1; // glow value of parts whose own shade multiplies the instance's color

// A mound of leaves about 1 m in radius: a dark core and a skin of small leaves that catch the light
function bush(leaves, size) {
  const rand = mulberry32(5), parts = [[new THREE.IcosahedronGeometry(0.86, 1).scale(1, 0.95, 1).translate(0, 0.62, 0), 0x6a6a6a, TINT]];
  for (let i = 0; i < leaves; i++) {
    const y = 1 - (i / leaves) * 1.6, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996, out = 0.9 + rand() * 0.2, n = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const g = new THREE.CircleGeometry(size * (0.8 + rand() * 0.5), 4).rotateZ(rand() * 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().add(new THREE.Vector3(rand() - 0.5, rand() * 0.6, rand() - 0.5)).normalize())).translate(n.x * out, 0.62 + n.y * out * 0.95, n.z * out);
    for (let k = 0; k < g.attributes.normal.count; k++) g.attributes.normal.setXYZ(k, n.x, n.y, n.z);
    const v = Math.round(255 * Math.min(1, 0.66 + 0.2 * y + rand() * 0.25));
    parts.push([g, (v << 16) | (v << 8) | Math.round(v * 0.9), TINT]);
  }
  return model(parts);
}

function lily() { // a clump of arching blades, 27/01
  const parts = [], rand = mulberry32(8);
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, w = 0.05, h = 0.42 + rand() * 0.2, r = 0.32 + rand() * 0.14, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0.04, w, 0, 0.04, w, h, r * 0.5, -w, 0, 0.04, w, h, r * 0.5, -w, h, r * 0.5, -w, h, r * 0.5, w, h, r * 0.5, 0, h * 0.75, r], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 9 }, () => [0, 0.9, 0.4]).flat(), 3));
    parts.push([g.rotateY(a), i % 3 ? 0xe0e0c0 : 0xb0b090, TINT]);
  }
  return model(parts);
}

const lamp = (n) => model([ // 27/06: black post, flat round cap over a small lantern, pale footing
  [drum(0.055, 0.075, 3.4, 0, 1.9, 0, n), IRON], [drum(0.09, 0.13, 0.4, 0, 0.45, 0, n), IRON], [drum(0.2, 0.09, 0.3, 0, 3.72, 0, n), 0xd8c9a4, 1],
  [drum(0.12, 0.44, 0.13, 0, 3.94, 0, n + 4), IRON], [drum(0.03, 0.1, 0.1, 0, 4.05, 0, n), IRON], [drum(0.26, 0.28, 0.5, 0, 0, 0, n + 4), 0xb9b6ad]]);

const heater = (n) => model([ // 7/04: mushroom heater
  [drum(0.22, 0.24, 0.62, 0, 0.35, 0, n), STEEL], [drum(0.27, 0.27, 0.05, 0, 0.03, 0, n), 0x55585a], [drum(0.035, 0.035, 1.2, 0, 1.2, 0, 6), STEEL],
  [drum(0.13, 0.11, 0.34, 0, 1.93, 0, n), 0x3a3634], [drum(0.09, 0.46, 0.13, 0, 2.17, 0, n + 4), STEEL]]);

function pubTable(far, wood = 0xa8623a, slat = 0x9b5833, dark = 0x35322f) { // 7/05: dark frames, orange-brown slats, four chairs
  const parts = [[box(1.4, 0.05, 0.8, 0, 0.72, 0), dark]];
  if (far) parts.push([box(1.28, 0.05, 0.68, 0, 0.735, 0), wood]);
  else for (let i = 0; i < 8; i++) parts.push([box(0.14, 0.03, 0.68, (i - 3.5) * 0.16, 0.745, 0), i % 2 ? wood : slat]);
  for (const x of [-0.65, 0.65]) for (const z of [-0.35, 0.35]) parts.push([box(0.06, 0.7, 0.06, x, 0.35, z), dark]);
  for (const x of [-0.35, 0.35]) for (const f of [1, -1]) {
    const seat = [[box(0.44, 0.04, 0.42, x, 0.45, 0.62), wood]];
    if (far) seat.push([box(0.44, 0.34, 0.04, x, 0.72, 0.84, 0.15), wood]);
    else {
      for (const y of [0.6, 0.71, 0.82]) seat.push([box(0.42, 0.09, 0.025, x, y, 0.8 + (y - 0.6) * 0.16, 0.15), wood]);
      for (const o of [-0.22, 0.22]) seat.push([box(0.035, 0.45, 0.035, x + o, 0.22, 0.44), dark], [box(0.035, 0.9, 0.04, x + o, 0.44, 0.81, 0.06), dark]);
    }
    for (const [g, c] of seat) parts.push([f < 0 ? g.rotateY(Math.PI) : g, c]);
  }
  return model(parts);
}

function urn(far) { // 7/02, 7/13: black pot, flowers, three clipped balls on a stem
  const n = far ? 8 : 14, ball = (r, y, hex) => [new THREE.IcosahedronGeometry(r, far ? 1 : 2).translate(0, y, 0), hex], rand = mulberry32(3);
  const parts = [[drum(0.42, 0.28, 0.85, 0, 0.44, 0, n), 0x201f20], [drum(0.44, 0.44, 0.06, 0, 0.86, 0, n), 0x2c2b2c], [drum(0.025, 0.025, 1.3, 0, 1.5, 0, 5), 0x4a3a2a], ball(0.3, 1.32, 0x2f5a2c), ball(0.27, 1.8, 0x35632f), ball(0.23, 2.22, 0x2f5a2c)];
  for (let i = 0; i < (far ? 8 : 22); i++) { const a = i * 2.4, r = 0.24 + rand() * 0.2; parts.push([new THREE.IcosahedronGeometry(far ? 0.14 : 0.1, 0).translate(Math.cos(a) * r, 0.92 + rand() * 0.12, Math.sin(a) * r), [0xf0eee6, 0xa6c63c, 0xd8452b, 0x6a2433][i % 4]]); }
  return model(parts);
}

function planter() { // 27/01: long grey boxes with red flowers beside the lower door
  const parts = [[box(1.25, 0.5, 0.5, 0, 0.27, 0), 0x565b60], [box(1.15, 0.04, 0.4, 0, 0.52, 0), MULCH]], rand = mulberry32(4);
  for (let i = 0; i < 20; i++) parts.push([new THREE.IcosahedronGeometry(0.1, 0).translate(rand() * 1.1 - 0.55, 0.57 + rand() * 0.12, rand() * 0.36 - 0.18), i % 3 ? 0x4b7a34 : 0xc53026]);
  return model(parts);
}

const sconce = () => model([ // 7/04, 7/11: gooseneck wall lamp; y = 0 is the wall plate
  [new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0, 0.12, 0.2], [0, 0.42, 0.42], [0, 0.4, 0.72], [0, 0.18, 0.8]].map((p) => new THREE.Vector3(...p))), 10, 0.025, 5), IRON],
  [new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8).rotateX(Math.PI / 2), IRON], [drum(0.07, 0.24, 0.2, 0, 0.08, 0.8, 10), IRON], [drum(0.1, 0.17, 0.05, 0, -0.03, 0.8, 8), 0xffe2b0, 1]]);

function flower(n) { // 33a/01: a bedding plant about 0.4 m wide; the blossoms have the instance's color
  const parts = [[new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.7, 1).translate(0, 0.1, 0), 0x3f6b2e]];
  for (let i = 0; i < n; i++) { const a = i * 2.4, r = 0.19 * Math.sqrt((i + 0.5) / n); parts.push([new THREE.IcosahedronGeometry(n > 5 ? 0.065 : 0.1, 0).translate(Math.cos(a) * r, 0.27 - r * 0.5, Math.sin(a) * r), OWN]); }
  return model(parts);
}

const TAUPE = [0x8b8175, 0x81776b, 0x6b6259]; // 33b/04: the patio's tables and chairs

const thingKinds = () => [
  { geos: [bush(230, 0.15), bush(70, 0.27)], max: 420 }, { geos: [lily()], max: 130 }, { geos: [lamp(8), lamp(5)], reach: 1.4 }, { geos: [heater(12), heater(6)], max: 260 },
  { geos: [pubTable(false), pubTable(true)], max: 260 }, { geos: [urn(false), urn(true)], max: 320 }, { geos: [planter()], max: 220 }, { geos: [sconce()], max: 260 },
  { geos: [pubTable(false, ...TAUPE), pubTable(true, ...TAUPE)], max: 260 }, { geos: [model([[new THREE.IcosahedronGeometry(0.07, 1), 0xf3e6cc, 1]])], max: 160 },
  { geos: [flower(9), flower(4)], max: 150 },
];
const thingMaterial = (field) => instancedMaterial(field, {
  pars: 'attribute vec4 _paint;',
  vertGLSL: `vTint = _paint.a < 0.0 ? iLook.xyz * _paint.rgb : _paint.r < 0.0 ? iLook.xyz : _paint.rgb;
    vGlow = lampLight(vTint, pool) + max(_paint.a, 0.0) * (uLampColor + 0.35) * 1.5 * uLampGlow;`,
});

// ---- the shared material of paving, walls and banks ----

function siteMaterial(field) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -0.6, polygonOffsetUnits: -24 }), c = new THREE.Color(MULCH);
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSite; varying vec3 vSite; varying vec2 vMap;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSite = aSite; vMap = vec2(position.x, -position.z);');
    // Rows of stones: size is one stone in meters. Joints melt away before they get narrower than a pixel.
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vSite; varying vec2 vMap;\n${FIELD_GLSL}\n${GRASS_GLSL}
      vec4 stones(vec2 p, vec2 size, float loose, float gap) { // xyz: three numbers per stone, w: 1 in a joint
        float row = floor(p.y / size.y), len = size.x * (1.0 - 0.45 * loose * gHash(vec2(row, 8.0)));
        vec2 q = vec2(p.x / len + mix(0.5 * mod(row, 2.0), gHash(vec2(row, 3.0)), loose), p.y / size.y), cell = floor(q), f = (0.5 - abs(fract(q) - 0.5)) * vec2(len, size.y);
        float px = max(max(fwidth(p.x), fwidth(p.y)), 0.001);
        return vec4(gHash(cell + 0.5), gHash(cell + 31.7), gHash(cell + 77.1), (1.0 - step(gap, min(f.x, f.y))) * (1.0 - smoothstep(gap * 1.2, gap * 5.0, px)));
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 paint = diffuseColor.rgb; float k = vSite.z, near = 1.0 - smoothstep(25.0, 80.0, length(vViewPosition));
        if (k > 7.5) { // hexagonal slabs 0.5 m across: the nearer center of two offset grids
          vec2 p = vSite.xy / 0.5, r = vec2(1.0, 1.7321), u = mod(p, r) - 0.5 * r, v = mod(p - 0.5 * r, r) - 0.5 * r, g = dot(u, u) < dot(v, v) ? u : v;
          float rim = 0.5 - max(abs(g.x), dot(abs(g), vec2(0.5, 0.8660))), px = max(fwidth(p.x), fwidth(p.y));
          paint *= 0.94 + 0.1 * mix(0.5, gHash(floor((p - g) * 2.0 + 0.5)), near) + 0.1 * (gNoise(vMap * 3.0) - 0.5) - 0.3 * (1.0 - smoothstep(0.02, 0.035 + px, rim)) * (1.0 - smoothstep(0.08, 0.35, px));
        } else if (k > 5.99) paint = mix(grassColor(vMap, gLand(vMap)), vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}) * (0.75 + 0.5 * gNoise(vMap * 7.0)), smoothstep(0.35, 0.65, k - 6.0 + 0.2 * (gNoise(vMap * 2.5) - 0.5)));
        else if (k > 4.5) { vec4 b = stones(vSite.xy, vec2(1.2, 0.45), 0.6, 0.02); paint *= 0.9 + 0.18 * b.x - 0.25 * b.w + 0.12 * near * (gNoise(vSite.xy * 9.0) - 0.5); }
        else if (k > 3.5) { vec4 b = stones(vSite.xy, vec2(0.24, 0.08), 0.0, 0.007); paint = mix(paint * (0.8 + 0.4 * b.x), vec3(0.42, 0.36, 0.31), 0.5 * b.w); }
        else if (k > 2.5) { vec4 b = stones(vSite.xy, vec2(0.46, 0.115), 1.0, 0.012); paint *= mix(vec3(0.72, 0.74, 0.76), vec3(1.3, 1.17, 1.0), b.x) * (1.0 - 0.6 * b.w); }
        else if (k > 1.5) { vec4 b = stones(vSite.xy, vec2(0.9, 0.6), 0.0, 0.018); paint *= 0.93 + 0.12 * mix(0.5, b.x, near) - 0.28 * b.w; }
        else if (k > 0.5) { // 27/03: blue, violet and tan flags in random lengths
          vec4 b = stones(vec2(vSite.x + vSite.y, vSite.y - vSite.x) * 0.7071, vec2(0.95, 0.42), 1.0, 0.014);
          vec3 hue = b.y < 0.5 ? vec3(0.97, 1.0, 1.04) : b.y < 0.75 ? vec3(1.02, 0.9, 0.92) : vec3(1.12, 1.03, 0.88);
          paint *= mix(vec3(1.0), hue * (0.82 + 0.34 * b.x), 0.35 + 0.65 * near) * (1.0 - 0.3 * b.w);
        } else paint *= 0.95 + 0.1 * gNoise(vMap * 2.1);
        diffuseColor.rgb = paint;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight(diffuseColor.rgb, gLand(vMap).b);');
  };
  return mat;
}

// ---- Glavin Chapel ----

// The game levels the ground around every building, but the chapel is dug into a hill: its glass west side opens onto
// a patio one storey above the drive. This is the surveyed ground (USGS LiDAR 2021, public domain) in decimeters of
// scene height, every 2 m from (78, 160) going east, then north; under the building it is made up.
const HILL = { x0: 78, y0: 160, step: 2, rows: [
  [407, 404, 400, 397, 394, 391, 388, 385, 380, 378, 374, 373, 371, 363, 360, 356],
  [406, 403, 399, 396, 393, 389, 388, 383, 380, 376, 374, 372, 369, 366, 357, 354],
  [404, 402, 397, 394, 391, 388, 385, 382, 378, 376, 372, 370, 367, 361, 354, 350],
  [404, 399, 396, 393, 389, 389, 383, 380, 376, 374, 372, 369, 365, 358, 352, 348],
  [404, 401, 394, 392, 387, 385, 383, 381, 376, 374, 369, 369, 360, 354, 349, 345],
  [403, 399, 396, 390, 387, 384, 381, 378, 374, 370, 366, 359, 353, 348, 345, 343],
  [398, 394, 392, 390, 386, 384, 383, 377, 370, 364, 359, 353, 347, 343, 340, 340],
  [396, 393, 392, 389, 386, 382, 381, 372, 367, 361, 355, 349, 344, 339, 337, 337],
  [394, 391, 391, 388, 384, 379, 372, 369, 369, 357, 354, 349, 343, 338, 337, 337],
  [392, 390, 388, 386, 381, 375, 372, 372, 370, 357, 354, 349, 343, 338, 337, 336],
  [392, 389, 386, 383, 380, 374, 372, 372, 372, 364, 354, 349, 343, 337, 336, 336],
  [391, 387, 385, 382, 378, 373, 372, 372, 372, 372, 363, 349, 340, 337, 337, 337],
  [388, 384, 382, 381, 379, 372, 372, 372, 372, 372, 372, 352, 336, 336, 336, 336],
  [386, 383, 380, 380, 377, 373, 372, 372, 372, 372, 372, 354, 336, 336, 336, 336],
  [384, 381, 378, 373, 372, 372, 372, 372, 372, 372, 372, 354, 337, 337, 336, 336],
  [382, 379, 373, 372, 372, 372, 372, 372, 372, 372, 372, 354, 337, 337, 337, 337],
  [380, 374, 373, 372, 372, 371, 372, 372, 372, 372, 372, 355, 337, 337, 337, 337],
  [379, 374, 373, 373, 372, 372, 372, 372, 372, 372, 366, 357, 343, 337, 337, 337],
  [379, 374, 373, 373, 372, 372, 372, 372, 372, 368, 360, 357, 350, 344, 339, 337],
  [378, 373, 372, 372, 372, 372, 372, 372, 371, 365, 360, 357, 350, 349, 341, 337],
  [377, 376, 372, 372, 372, 372, 372, 372, 369, 364, 359, 355, 350, 345, 340, 336],
  [375, 375, 374, 371, 371, 371, 371, 372, 367, 363, 356, 352, 347, 343, 339, 336],
  [373, 373, 370, 369, 369, 368, 367, 368, 362, 356, 353, 350, 346, 342, 339, 336],
  [372, 370, 369, 368, 368, 367, 365, 361, 356, 353, 350, 347, 344, 341, 338, 337],
  [371, 369, 368, 368, 368, 360, 358, 355, 353, 351, 349, 347, 344, 341, 339, 338],
  [372, 370, 367, 365, 359, 355, 355, 352, 350, 349, 348, 346, 345, 342, 340, 339],
  [366, 368, 364, 363, 358, 351, 351, 349, 348, 348, 347, 346, 344, 342, 341, 340],
  [367, 364, 360, 358, 353, 351, 349, 348, 348, 348, 347, 346, 345, 344, 342, 342],
] };
const PATIO = 37.42; // the survey says 37.2; the game's ground on the west edge is a little higher
const LAWN_RING = { x: 86.2, y: 196.2, lawn: 2.9, out: 4.8 };
const STAIR = [[105.3, 197.25], [101, 198.35], [97.6, 198.25], [95.45, 197.95]]; // along the walk of the map; 27/01 and aerial/03

function buildChapel(site, b) {
  const { ground, solid, soil, collision } = site, rand = mulberry32(27), base = b.base;

  // the stair: three flights with two landings (27/01). Left of the way up is the building's side.
  const line = edged(smoothLine(STAIR.map(P), 4)), hw = 1.4, total = line.at(-1).s;
  const foot = collision.groundAt(STAIR[0][0] + 0.3, STAIR[0][1] - 0.15), n = Math.max(3, Math.round((PATIO - foot) / 0.165)), rise = (PATIO - foot) / n, run = 0.36;
  const rest = [Math.round(n / 3), Math.round((2 * n) / 3)], landing = (total - 0.1 - (n - 3) * run) / 2;
  const treads = []; // { from, to, z }
  for (let i = 1, s = 0.05; i <= n; i++) { const to = i === n ? total : s + (rest.includes(i) ? landing : run); treads.push({ from: s, to, z: foot + rise * i, landing: rest.includes(i) }); s = to; }
  const on = (s, o) => {
    let k = 1; while (k < line.length - 1 && line[k].s < s) k++;
    const p = line[k - 1], q = line[k], t = clamp01((s - p.s) / (q.s - p.s)), m = (key) => p[key] + (q[key] - p[key]) * t;
    return { x: m('x') + m('nx') * o, y: m('y') + m('ny') * o };
  };
  const locate = (x, y) => { // nearest place on the center line
    let best = null;
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1], q = line[i], L = q.s - p.s, dx = (q.x - p.x) / L, dy = (q.y - p.y) / L, t = Math.min(L, Math.max(0, (x - p.x) * dx + (y - p.y) * dy)), ex = x - p.x - dx * t, ey = y - p.y - dy * t, d = Math.hypot(ex, ey);
      if (!best || d < best.d) best = { d, s: p.s + t, o: d * Math.sign(dx * ey - dy * ex) };
    }
    return best;
  };
  const treadAt = (s) => treads.find((t) => s < t.to) ?? treads.at(-1);
  const slope = (s) => { const t = treadAt(s); return t.landing || s < treads[0].from ? (s < treads[0].from ? foot : t.z) : t.z - rise * (1 - clamp01((s - t.from) / (t.to - t.from))); };

  // the patio with its round lawn
  const { x: cx, y: cy, lawn, out } = LAWN_RING, top0 = on(total, hw), top1 = on(total, -hw);
  const patio = [...[[94.85, 178.2], [95.3, 191], [96.3, 191], [96.3, 196.4]].map(P), top0, top1, ...[[94.2, 201.6], [92.2, 202.7], [90.2, 202.6], [88.9, 201.7]].map(P),
    ...circle(cx, cy, out, 26, 1.22, 5.2), ...[[89.6, 192.6], [90.5, 191], [91.3, 187], [91.9, 182], [92.3, 177.4]].map(P)];
  const hole = circle(cx, cy, lawn, 36), band = circle(cx, cy, lawn + 0.35, 36), inPatio = (x, y) => pointInPolygon(x, y, patio);
  ground.flat(patio, PATIO, BLUESTONE, FLAGS, [band]);
  ground.flat(band, PATIO, EDGE, PLAIN, [hole]);
  site.floor(patio, () => PATIO, hole);

  // the hill: a 1 m grid that shares the diagonals of the terrain, so it meets the ground cleanly
  const grid = { x0: 76, y0: 160, w: 34, h: 56 }, high = new Float32Array((grid.w + 1) * (grid.h + 1)), mulch = new Float32Array(high.length), id = (i, j) => j * (grid.w + 1) + i;
  const survey = (x, y) => {
    const u = Math.min(14.999, Math.max(0, (x - HILL.x0) / HILL.step)), v = Math.min(HILL.rows.length - 1.001, (y - HILL.y0) / HILL.step), i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, r = HILL.rows;
    return ((r[j][i] * (1 - fx) + r[j][i + 1] * fx) * (1 - fy) + (r[j + 1][i] * (1 - fx) + r[j + 1][i + 1] * fx) * fy) / 10;
  };
  for (let j = 0; j <= grid.h; j++) for (let i = 0; i <= grid.w; i++) {
    const x = grid.x0 + i, y = grid.y0 + j, k = id(i, j), t = soil(x, y), w = smooth((x - 76) / 5) * smooth((y - 161) / 9) * smooth((214 - y) / 8);
    const at = locate(x, y), alongside = at.s > 0.01 && at.s < total - 0.01;
    let h = t + (Math.max(t, survey(x, y)) - t) * w;
    if (inPatio(x, y)) h = PATIO - (Math.hypot(x - cx, y - cy) < lawn + 0.2 ? 0.02 : 0.07);
    else {
      h += (PATIO - 0.04 - h) * (1 - smooth((distToPolygon(x, y, patio) - 0.8) / 2.6)) * (x < 95 || y < 180 || at.o < 0 ? 1 : 0);
      if (alongside && at.o < hw) { // the bank climbs with the stair and is planted next to it
        h = at.o > -hw ? slope(at.s) - 0.32 : h + (slope(at.s) - 0.06 - h) * (1 - smooth((-at.o - hw - 0.5) / 3.2));
        mulch[k] = 1 - smooth((-at.o - hw - 1.1) / 0.9);
      } else if (at.s <= 0.01 && x > 104) h = Math.min(h, t + Math.max(0, h - t) * smooth((at.d - hw) / 3));
      if (x > 95.05 && y > 190.6 && (at.o >= hw || y < 196) && at.o > 0) h = NaN; // the lobby stands here
      if (x > 96.2 && y > 178.6 && y < 190.6) h = NaN;
    }
    high[k] = h <= t + 0.005 ? t - 0.12 : h;
  }
  // planting behind the seat wall, 27/03
  for (let j = 0; j <= grid.h; j++) for (let i = 0; i <= grid.w; i++) { const x = grid.x0 + i, y = grid.y0 + j; if (Math.hypot(x - 85.6, y - 189.2) < 2 || Math.hypot(x - 80, y - 193) < 1.6) mulch[id(i, j)] = 1; }
  const hill = (x, y) => {
    const u = x - grid.x0, v = y - grid.y0, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
    if (i < 0 || j < 0 || i >= grid.w || j >= grid.h) return -Infinity;
    const h = high[id(i, j)] * (1 - Math.max(fx, fy)) + high[fx >= fy ? id(i + 1, j) : id(i, j + 1)] * Math.abs(fx - fy) + high[id(i + 1, j + 1)] * Math.min(fx, fy);
    return h === h ? h : -Infinity;
  };
  site.floors.push({ minX: grid.x0, maxX: grid.x0 + grid.w, minY: grid.y0, maxY: grid.y0 + grid.h, at: hill });
  const from = ground.pos.length / 3;
  for (let j = 0; j < grid.h; j++) for (let i = 0; i < grid.w; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(([p, q]) => [grid.x0 + p, grid.y0 + q, high[id(p, q)]]), m = c.map(([p, q]) => LAWN + mulch[id(p, q)]);
    for (const t of [[0, 1, 2], [0, 2, 3]]) {
      if (t.some((q) => v[q][2] !== v[q][2]) || t.every((q) => v[q][2] < soil(v[q][0], v[q][1]))) continue;
      ground.tri(v[t[0]], v[t[1]], v[t[2]], 0xffffff, LAWN, undefined, t.map((q) => m[q]));
    }
  }
  // smooth shading: normals from the grid
  for (let k = from; k < ground.pos.length / 3; k++) {
    const x = ground.pos[k * 3], y = -ground.pos[k * 3 + 2], g = (p, q) => { const h = high[id(Math.min(grid.w, Math.max(0, p - grid.x0)), Math.min(grid.h, Math.max(0, q - grid.y0)))], t = soil(p, q); return h === h ? Math.max(h, t) : ground.pos[k * 3 + 1]; };
    const nx = (g(x - 1, y) - g(x + 1, y)) / 2, ny = (g(x, y - 1) - g(x, y + 1)) / 2, L = Math.hypot(nx, 1, ny);
    ground.nrm[k * 3] = nx / L; ground.nrm[k * 3 + 1] = 1 / L; ground.nrm[k * 3 + 2] = -ny / L;
  }
  for (let i = 0; i < 9000; i++) { // short tufts, because the game's own grass grows on the terrain below
    const x = grid.x0 + rand() * grid.w, y = grid.y0 + rand() * grid.h, h = hill(x, y), a = rand() * 6.28, s = 0.1 + rand() * 0.12;
    if (h < soil(x, y) + 0.08 || (inPatio(x, y) && Math.hypot(x - cx, y - cy) > lawn - 0.1) || mulch[id(Math.round(x - grid.x0), Math.round(y - grid.y0))] > 0.3) continue;
    const at = locate(x, y);
    if (at.d < hw + 0.2 || pointInPolygon(x, y, b.pts)) continue;
    for (const o of [0, 2.1, 4.2]) site.tufts.tri([x + Math.cos(a + o) * 0.05, y + Math.sin(a + o) * 0.05, h - 0.02], [x - Math.cos(a + o) * 0.05, y - Math.sin(a + o) * 0.05, h - 0.02], [x + Math.cos(a) * 0.05, y + Math.sin(a + o) * 0.06, h + s], 0xffffff, LAWN);
  }
  for (let k = 0; k < site.tufts.nrm.length; k += 3) { site.tufts.nrm[k] = 0; site.tufts.nrm[k + 1] = 1; site.tufts.nrm[k + 2] = 0; }

  // treads and risers
  treads.forEach((t, i) => {
    const m = Math.max(1, Math.ceil((t.to - t.from) / 0.5)), z0 = i ? treads[i - 1].z : foot - 0.2;
    solid.face(on(t.from, hw), on(t.from, -hw), z0, z0, t.z, t.z, 0x6f7674);
    for (let k = 0; k < m; k++) {
      const s0 = t.from + ((t.to - t.from) * k) / m, s1 = t.from + ((t.to - t.from) * (k + 1)) / m, [p, q, r, s] = [on(s0, -hw), on(s1, -hw), on(s1, hw), on(s0, hw)];
      ground.quad([p.x, p.y, t.z], [q.x, q.y, t.z], [r.x, r.y, t.z], [s.x, s.y, t.z], TREAD, t.landing ? SLABS : PLAIN);
      solid.face(p, q, t.z - 0.7, t.z - 0.7, t.z, t.z, TREAD);
    }
  });
  const stair = [...Array.from({ length: 21 }, (_, i) => on((total * i) / 20, -hw)), ...Array.from({ length: 21 }, (_, i) => on((total * (20 - i)) / 20, hw))];
  site.floor(ensureCCW([...stair]), (x, y) => treadAt(locate(x, y).s).z);

  // the rail runs down the stair on the lobby's side (27/01)
  const rail = (points, posts) => { // points [x, y, floor height]
    for (let i = 1; i < points.length; i++) { const [p, q] = [points[i - 1], points[i]]; solid.bar([p[0], p[1], p[2] + 0.92], [q[0], q[1], q[2] + 0.92], 0.055, STEEL); }
    for (const p of posts) solid.bar([p[0], p[1], p[2] - 0.05], [p[0], p[1], p[2] + 0.92], 0.045, STEEL);
  };
  const beside = (s) => { const p = on(s, hw - 0.12); return [p.x, p.y, slope(s)]; }, stops = Array.from({ length: Math.ceil(total / 0.35) + 1 }, (_, i, a = null) => beside(Math.min(total, i * 0.35)));
  rail(stops, stops.filter((_, i) => i % 4 === 0));
  for (let s = 0.3; s < total; s += 0.6) site.barrier(on(s, hw - 0.1), on(Math.min(total, s + 0.6), hw - 0.1), 0.16, treadAt(Math.min(total, s + 0.6)).z + 1);

  // from the walk to the lower door in the lobby's east end, with the two planters of 27/01 beside it
  site.pave([[103.75, 191.05], [108.9, 190.9], [111.6, 192.6], [110.2, 195], [106.7, 195.6], [105.45, 194.4], [103.8, 192.95]].map(P), BLUESTONE, FLAGS);
  site.clear(patio); site.clear(stair, 1.6);
  site.reserve([[90, 175.8], [103.5, 175.4], [103.5, 177], [94.6, 177.3], [94.9, 191.3], [108, 190.9], [108, 194], [90, 194]].map(P));
  for (const x of [105.9, 107.3]) { site.put(PLANTER, x, 191.35, { fy: 1 }); collision.addPolygon(ensureCCW([[x - 0.6, 191.1], [x + 0.6, 191.1], [x + 0.6, 191.6], [x - 0.6, 191.6]].map(P)), 0.7); }

  // daylilies down the outer side of the stair, 27/01
  for (let s = 0.4; s < total - 0.3; s += 0.42) for (const o of [0.45, 0.95, 1.5]) { const p = on(s + rand() * 0.2, -hw - o - rand() * 0.2); site.put(LILY, p.x, p.y, { fx: rand() - 0.5, fy: rand() - 0.5, s: 0.85 + rand() * 0.4, color: rand() < 0.12 ? 0xb9ab3c : 0x55803a, base: hill(p.x, p.y) - 0.02 }); }

  // dry-stone seat wall round the west side of the ring, 27/03
  const wall = circle(cx, cy, out + 0.2, 22, 2.35, 5.05);
  site.wall(wall, 0.45, () => PATIO + 0.52, (x, y) => Math.min(PATIO, soil(x, y)) - 0.3, FIELDSTONE, RUBBLE, 0x9aa1a5);
  site.put(CHAIR, 91.7, 195.2, { fx: -0.35, fy: 1, color: 0xe6e4df, base: PATIO }); // white in 27/02
  site.circle(91.7, 195.2, 0.42, 0.9);
  for (const [x, y, s, c] of [[86.4, 189.7, 0.85, 0x5f9440], [84.7, 189, 1.05, 0x5f9440], [87.6, 188.6, 0.6, 0x527f3a], [80, 192.6, 0.8, 0x3f6e34], [79.6, 194.2, 0.65, 0x5f9440], [88.6, 184.5, 1.25, 0x2f5a30], [87.2, 181.6, 1.45, 0x2f5a30], [89, 179.4, 1.1, 0x37652f]]) {
    if (site.collision.query(x - 1, y - 1, x + 1, y + 1).size && [...site.collision.query(x - 1, y - 1, x + 1, y + 1)].some((o) => o.type === 'circle' && Math.hypot(o.x - x, o.y - y) < o.r + s * 0.6)) continue;
    site.put(BUSH, x, y, { fx: rand(), fy: rand(), s, color: c, tall: 0.82, base: hill(x, y) - 0.1 }); site.circle(x, y, s * 0.8, 1.2);
  }
  // boulders past the end of the patio, 27/02 and 27/05
  for (const [x, y, s] of [[90.9, 176.4, 0.55], [90, 177, 0.62], [91.7, 175.7, 0.5], [90.7, 175.4, 0.6], [89.3, 176, 0.45]]) {
    const g = new THREE.IcosahedronGeometry(s, 1), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) { const k = 0.9 + 0.2 * Math.sin(v.getX(i) * 9 + v.getY(i) * 7 + x * 5); v.setXYZ(i, v.getX(i) * k * 1.2, v.getY(i) * k * 0.72, v.getZ(i) * k); }
    g.computeVertexNormals();
    solid.geometry(g.rotateY(x * 7).translate(x, hill(x, y) + s * 0.25, -y), [0x9a978d, 0x8b887f, 0xa39f94][Math.round(s * 100) % 3]);
    site.circle(x, y, s, s);
  }

  // window wells with pale rims on the south slope, 27/06, and the narrow stone path from the south-east corner, 27/04
  for (const x of [97.4, 101.2]) {
    const y = 176.75, z = Math.max(hill(x - 1, y - 0.6), hill(x - 1, y), soil(x, y)) + 0.08;
    solid.block(x, y, z - 1.2, 2.1, 1.05, 1.2, -0.03, 0xc4c1b9); solid.block(x, y + 0.05, z - 0.01, 1.7, 0.7, 0.03, -0.03, 0x4c5054);
    collision.addPolygon(ensureCCW([[x - 1.05, y - 0.52], [x + 1.05, y - 0.52], [x + 1.05, y + 0.52], [x - 1.05, y + 0.52]].map(P)), z - soil(x, y), soil(x, y));
  }
  site.pave([[104.3, 175.4], [110.4, 175.9], [112, 176.4], [111.7, 177.5], [109.4, 176.9], [104.3, 176.7]].map(P), PALE, SLABS);

  for (const [x, y] of [[110.35, 183.4], [104.6, 171.6]]) if (site.open(x, y, 0.3)) { // 27/06
    site.put(LAMP, x, y); site.circle(x, y, 0.2, 4); site.field.addPool(x, y, 10);
  }
}

// ---- Herring Family Entrepreneurial Leadership Village (HELV) ----

// The patio before the glazed front, 33b/01 to 33b/04 and aerial/17. The building itself is conference() in halls.py.
function buildHerring(site, b) {
  const { ground, solid, soil, collision } = site, base = b.base, floor = base + 0.07, WHITE = 0xe8e8e4;

  // concrete from the porch, under the pavilion and along the glass; level, so its west end stands a little above the lawn
  const lawn = smoothLine([[-262.6, 147.6], [-265.2, 145.4], [-268.6, 142.7], [-272, 141.4], [-276, 141.1], [-284.6, 141.1]].map(P), 3);
  const patio = [...[[-247.8, 144.2], [-249.6, 149.4], [-259, 148.6]].map(P), ...lawn, ...[[-286.4, 141.1], [-286.4, 134.2], [-266.5, 134.2], [-263.4, 137.4], [-258.5, 142.3], [-252, 142.3], [-250.4, 140.6]].map(P)];
  ground.flat(patio, floor, 0xb4b2ac, SLABS);
  patio.forEach((p, i) => { const q = patio[(i + 1) % patio.length]; for (const [u, v] of [[p, q], [q, p]]) solid.face(u, v, Math.min(soil(u.x, u.y), floor) - 0.3, Math.min(soil(v.x, v.y), floor) - 0.3, floor - 0.005, floor - 0.005, PIER); });
  site.clear(patio); site.floor(patio, () => floor);
  // no trees or beds on the patio or the open lawn before it
  site.reserve(patio.map((p) => ({ ...p })));
  site.reserve([[-289, 139], [-268, 141], [-266, 146.5], [-272, 150], [-289, 150]].map(P));

  // fieldstone wall that holds the lawn above the drive, 33b/01
  const wall = smoothLine([[-264.6, 147.2], [-268.7, 148.8], [-272.4, 151.9], [-275.4, 156]].map(P), 4);
  site.clear(wall.concat(wall.slice().reverse().map((p) => ({ x: p.x - 0.05, y: p.y - 0.05 }))), 0.3);
  site.wall(wall, 0.45, (x, y) => Math.max(soil(x, y), soil(x - 0.7, y - 0.7), base) + 0.45, (x, y) => soil(x, y) - 0.4, FIELDSTONE, RUBBLE, 0x9aa1a5);

  // three white poles with spotlights at the lawn's edge, bulbs strung from pole to pole and to the canopy, 33b/03
  const poles = [-272.6, -278.2, -283.8].map((x) => ({ x, y: 140.6 })), high = floor + 5.5, canopy = { y: 135.75, h: base + 5.45 };
  for (const p of poles) {
    solid.bar([p.x, p.y, floor], [p.x, p.y, floor + 7.4], 0.17, WHITE);
    for (const [e, h] of [[0.22, 7.2], [-0.22, 6.5]]) solid.bar([p.x + e * 0.4, p.y, floor + h + 0.1], [p.x + e * 1.6, p.y - 0.25, floor + h - 0.3], 0.17, WHITE);
    site.circle(p.x, p.y, 0.14, 7);
    site.field.addPool(p.x, p.y - 2.5, 8);
  }
  const string = (a, c, sag) => { // a parabola passes for a hanging cable
    const n = Math.max(6, Math.round(Math.hypot(c[0] - a[0], c[1] - a[1]) / 0.5)), at = (i) => { const t = i / n; return [0, 1, 2].map((k) => a[k] + (c[k] - a[k]) * t - (k === 2 ? 4 * sag * t * (1 - t) : 0)); };
    for (let i = 0; i < n; i++) {
      const p = at(i), q = at(i + 1);
      solid.bar(p, q, 0.025, IRON);
      if (i) site.put(BULB, p[0], p[1], { base: p[2] - 0.08 });
    }
  };
  poles.forEach((p, i) => {
    for (const x of [p.x - 2.6, p.x + 2.6]) string([p.x, p.y, high], [Math.max(-285.6, Math.min(-271, x)), canopy.y, canopy.h], 0.9);
    if (i) string([poles[i - 1].x, p.y, high], [p.x, p.y, high], 0.8);
  });

  // tables: long ones before the glass, a round one under the pavilion and one by the door, 33b/03
  for (const [x, y] of [[-274.3, 138.3], [-278, 138.6], [-281.6, 138.3], [-276, 136.4]]) {
    site.put(PATIO_TABLE, x, y, { base: floor });
    collision.addPolygon(ensureCCW([[-0.7, -0.75], [0.7, -0.75], [0.7, 0.75], [-0.7, 0.75]].map(([s, t]) => ({ x: x + s, y: y + t }))), 0.9, floor);
  }
  for (const [x, y] of [[-264.1, 140.6], [-269.6, 137.8]]) { site.put(TABLE, x, y, { fx: 0.4, color: 0x8b8175, base: floor }); collision.addCircle(x, y, 1.05, 0.8, floor); }

  // cable rail at the west end, where the ground drops, 33b/04
  const rail = [[-286.2, 134.9], [-286.2, 140.9]].map(P);
  for (let i = 0; i <= 4; i++) { const y = rail[0].y + ((rail[1].y - rail[0].y) * i) / 4; solid.bar([rail[0].x, y, floor], [rail[0].x, y, floor + 1.05], 0.05, IRON); }
  for (let k = 1; k <= 6; k++) solid.bar([rail[0].x, rail[0].y, floor + k * 0.175], [rail[1].x, rail[1].y, floor + k * 0.175], k === 6 ? 0.05 : 0.014, IRON);
  site.barrier(rail[0], rail[1], 0.1, floor + 1.05);

  // ribbed steel bin beside the porch, 33b/02
  solid.geometry(new THREE.CylinderGeometry(0.24, 0.24, 0.85, 14).translate(-259.6, floor + 0.43, -146.6), STEEL);
  site.circle(-259.6, 146.6, 0.26, 0.9);

  // flower beds: beside the porch and on the tip of the drive's island, 33a/01. The third bed of that photo is patio now.
  const bed = (pts, colors) => {
    pts = ensureCCW(pts.map(P));
    site.pave(pts, 0xffffff, LAWN + 1, 0.04, false);
    site.reserve(pts);
    const b = bbox(pts), rand = mulberry32(33);
    for (let x = b.minX; x < b.maxX; x += 0.42) for (let y = b.minY; y < b.maxY; y += 0.42) {
      const px = x + rand() * 0.2, py = y + rand() * 0.2, n = rand(), s = 0.9 + rand() * 0.4;
      if (!pointInPolygon(px, py, pts) || pts.some((p, i) => { const q = pts[(i + 1) % pts.length]; return distToSegment(px, py, p.x, p.y, q.x, q.y) < 0.25; })) continue;
      site.put(FLOWER, px, py, { fx: Math.cos(n * 6), fy: Math.sin(n * 6), s, color: colors(px, py, n), base: soil(px, py) + 0.03 });
    }
  };
  bed([[-247.3, 145], [-244, 148.2], [-245.7, 149.9], [-246.7, 150.8], [-248, 150.2], [-249, 149.1], [-247.8, 145]], (x, y, n) => [0xc8262c, 0xe0502a, 0xf0b32e, 0xeeeae0][Math.floor(n * 4)]);
  bed([[-263.6, 158.8], [-261.6, 157.9], [-259, 157.5], [-256.4, 157.8], [-254.2, 158.8], [-256.4, 159.5], [-259, 159.3], [-261.6, 159.6]], (x, y) => (y < 158.5 ? 0x5b3fa8 : 0xeeeae0));

  dropOff(site);
}

// White strokes of the letters painted on the drive, each a polyline in a box 0.62 wide and 1 high
const PAINTED = {
  D: [[0, 0], [0, 1], [0.35, 1], [0.6, 0.75], [0.6, 0.25], [0.35, 0], [0, 0]], R: [[0, 0], [0, 1], [0.6, 1], [0.6, 0.5], [0, 0.5], [0.25, 0.5], [0.6, 0]], O: [[0, 0], [0, 1], [0.6, 1], [0.6, 0], [0, 0]],
  P: [[0, 0], [0, 1], [0.6, 1], [0.6, 0.48], [0, 0.48]], F: [[0, 0], [0, 0.52], [0.45, 0.52], [0, 0.52], [0, 1], [0.6, 1]], N: [[0, 0], [0, 1], [0.6, 0], [0.6, 1]], L: [[0, 1], [0, 0], [0.6, 0]], Y: [[0.3, 0], [0.3, 0.5], [0, 1], [0.3, 0.5], [0.6, 1]],
};

// The drop-off zone round the end of the drive: ticks along the kerb, DROP OFF ONLY twice, and a yellow kerb by the patio.
function dropOff(site) {
  const { solid, collision } = site, PAINT = 0xe9e7e0, YELLOW = 0xd8a83c, tip = { x: -257, y: 153.7 };
  const drive = site.campus.roads.find((r) => r.kind === 'road' && r.pts.some((p) => Math.hypot(p.x - tip.x, p.y - tip.y) < 1.5));
  if (!drive) return;
  // the map draws the loop from west to east, so the kerb is on the right; the zone is its southern half
  let line = edged(centerLine(drive));
  const near = line.reduce((a, p) => (Math.hypot(p.x - tip.x, p.y - tip.y) < Math.hypot(a.x - tip.x, a.y - tip.y) ? p : a));
  if (near.ny < 0) line = edged(centerLine(drive).reverse());
  const mid = line.reduce((a, p) => (Math.hypot(p.x - tip.x, p.y - tip.y) < Math.hypot(a.x - tip.x, a.y - tip.y) ? p : a)).s, hw = drive.width / 2;
  // the point s meters along from the tip and v meters in from the kerb
  const at = (s, v) => {
    let i = 1;
    while (i < line.length - 1 && line[i].s < mid + s) i++;
    const a = line[i - 1], b = line[i], t = (mid + s - a.s) / (b.s - a.s || 1), o = v - hw;
    return { x: a.x + (b.x - a.x) * t + (a.nx + (b.nx - a.nx) * t) * o, y: a.y + (b.y - a.y) * t + (a.ny + (b.ny - a.ny) * t) * o };
  };
  const stroke = (p, q, w) => { // p and q are [s, v]
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ds = ((q[0] - p[0]) / L) * w / 2, dv = ((q[1] - p[1]) / L) * w / 2;
    site.pave([[p[0] - ds + dv, p[1] - dv - ds], [q[0] + ds + dv, q[1] + dv - ds], [q[0] + ds - dv, q[1] + dv + ds], [p[0] - ds - dv, p[1] - dv + ds]].map(([s, v]) => at(s, v)), PAINT, PLAIN, ROAD_LIFT + 0.008, false);
  };
  const from = -13, to = 13;
  for (let s = from; s < to; s += 0.95) stroke([s, 0.15], [s + 0.35, 1.6], 0.12);
  const text = 'DROP OFF ONLY', tall = 0.75, step = 0.56;
  for (const start of [from + 0.5, to - 0.5 - text.length * step]) [...text].forEach((ch, i) => {
    const pts = PAINTED[ch]?.map(([u, v]) => [start + i * step + u * tall * 0.85, 1.8 + v * tall]);
    for (let k = 1; k < pts?.length; k++) stroke(pts[k - 1], pts[k], 0.09);
  });
  // paint on the kerb's top and face; groundAt follows the kerb down where a walk crosses it
  const top = (p) => collision.groundAt(p.x, p.y) + 0.006, low = (p) => site.soil(p.x, p.y) + ROAD_LIFT;
  for (let s = from; s < -3; s += 0.4) {
    const [a, b] = [at(s, 0.015), at(s + 0.4, 0.015)], [c, d] = [at(s + 0.4, -KERB_WIDTH), at(s, -KERB_WIDTH)], [m, n] = [at(s, -KERB_WIDTH / 2), at(s + 0.4, -KERB_WIDTH / 2)], [t, u] = [top(m), top(n)];
    solid.quad([a.x, a.y, t], [d.x, d.y, t], [c.x, c.y, u], [b.x, b.y, u], YELLOW);
    solid.face(b, a, low(b), low(a), u, t, YELLOW);
  }
}

// ---- Trim Dining Hall and Roger's Pub ----

function buildTrim(site, b) {
  const { ground, solid, soil, collision } = site, base = b.base;

  // -- pub terrace, 7/03 to 7/09: along the north wall from the white entrance to the glazed bay --
  const A = P([344.9, 163.8]), ux = 0.9975, uy = 0.0717; // u runs along the wall from its west end, v out from it
  const at = (u, v) => ({ x: A.x + ux * u - uy * v, y: A.y + uy * u + ux * v }), wide = [0.9, 13.35], deep = 4.5, floor = base + 0.3;
  const ring = [[wide[0], -0.05], [wide[1], -0.05], [wide[1], deep], [wide[0], deep]].map(([u, v]) => at(u, v)), turn = Math.atan2(uy, ux);
  ground.flat(ring, floor, 0x9b9a95, SLABS);
  for (const [i, j] of [[1, 2], [2, 3], [3, 0]]) {
    const p = ring[i], q = ring[j];
    solid.face(p, q, soil(p.x, p.y) - 0.4, soil(q.x, q.y) - 0.4, floor - 0.14, floor - 0.14, BRICKS, BRICK); solid.face(p, q, floor - 0.14, floor - 0.14, floor, floor, PIER);
  }
  site.clear(ring); site.floor(ring, () => floor);
  // granite piers with pale caps and a black picket rail between them; the way in is at the west end, by the entrance
  const piers = [[wide[0] + 0.25, 1.75], [wide[0] + 0.25, deep - 0.25], [wide[0] + 3.2, deep - 0.25], [wide[0] + 6.2, deep - 0.25], [wide[0] + 9.2, deep - 0.25], [wide[1] - 0.25, deep - 0.25]], rails = [...piers, [wide[1] - 0.25, 3.35]];
  for (const [u, v] of piers) { const p = at(u, v); solid.block(p.x, p.y, floor, 0.5, 0.5, 1.12, turn, PIER); solid.block(p.x, p.y, floor + 1.12, 0.56, 0.56, 0.07, turn, 0xc9c5bd); }
  for (let i = 1; i < rails.length; i++) {
    const p = at(...rails[i - 1]), q = at(...rails[i]), L = Math.hypot(q.x - p.x, q.y - p.y), n = Math.round(L / 0.13), dir = Math.atan2(q.y - p.y, q.x - p.x), mid = (h) => [(p.x + q.x) / 2, (p.y + q.y) / 2, floor + h];
    for (const h of [0.1, 0.86, 0.97]) solid.block(...mid(h), L, 0.04, 0.04, dir, IRON);
    for (let k = 1; k < n; k++) { const t = k / n; solid.block(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, floor + 0.1, 0.022, 0.022, 0.8, dir, IRON); }
    site.barrier(p, q, 0.3, floor + 1.15);
  }
  for (const v of [0.85, 3.3]) for (const u of [3.3, 5.6, 7.9, 10.2]) {
    if (u > 10 && v > 2) continue; // room at the bay's door
    const p = at(u, v); site.put(PUB_TABLE, p.x, p.y, { fx: -uy, fy: ux, base: floor });
    collision.addPolygon(ensureCCW([[-0.7, -0.72], [0.7, -0.72], [0.7, 0.72], [-0.7, 0.72]].map(([s, t]) => at(u + s, v + t))), 0.9, floor);
  }
  for (const u of [4.45, 6.75, 9.05]) { const p = at(u, 3.95); site.put(HEATER, p.x, p.y, { base: floor }); collision.addCircle(p.x, p.y, 0.25, 2.2, floor); }
  for (const u of [4.35, 8.05, 11.7]) { const p = at(u, 0.06); site.put(SCONCE, p.x, p.y, { fx: -uy, fy: ux, base: base + 3.3 }); site.field.addPool(p.x - uy * 1.5, p.y + ux * 1.5, 7); }
  // the paved entrance with its two urns, 7/02
  site.pave([[342.05, 159.4], [341.85, 163.45], [345.8, 163.75], [345.75, 165.5], [344.6, 166.45], [338.6, 166.45], [337.6, 163.5], [338.6, 160.2]].map(P), 0x9b9a95, SLABS);
  for (const [x, y] of [[343.4, 164.2], [341.1, 163.05]]) { const p = { x, y }; site.put(URN, p.x, p.y); site.circle(p.x, p.y, 0.45, 2.4); }
  // mulch and round shrubs below the terrace and round the bay, 7/03
  const bay = P([360.9, 164.2]);
  const mulch = [at(0.95, 4.6), at(2.2, 6.4), at(8.5, 7.3), at(13, 7.2), ...circle(bay.x, bay.y, 5.7, 10, 1.45, -0.9), ...circle(bay.x, bay.y, 3.3, 8, -0.75, 1.7), at(12.9, 4.45)];
  site.pave(mulch, 0xffffff, LAWN + 1, 0.04, false);
  const row = (n, place, s, color, step) => { for (let i = 0; i < n; i++) { const p = place(i), k = s * (0.88 + 0.24 * ((i * step) % 1)); site.put(BUSH, p.x, p.y, { fx: Math.cos(i * 2), fy: Math.sin(i * 2), s: k, color, tall: 0.95 }); site.circle(p.x, p.y, k * 0.75, 0.9); } };
  row(8, (i) => at(2.3 + i * 1.5, 5.25), 0.46, 0x5f8c3a, 0.37); row(6, (i) => at(4 + i * 1.7, 6.35), 0.34, 0x74973f, 0.61);
  row(7, (i) => circle(bay.x, bay.y, 4.25, 7, 1.35, -0.6)[i], 0.66, 0x47773a, 0.43); row(6, (i) => circle(bay.x, bay.y, 5.2, 6, 1.25, -0.5)[i], 0.42, 0x719542, 0.71);
  site.reserve([at(-1.2, 0.3), at(4.6, 0.3), at(13, 0.3), at(13, 7), at(-1.2, 5)]);

  // -- terrace of the main doors, aerial/02 and street view: an L along the hall and a small plaza inside the curved wall.
  // It lies a storey above the pub, so it is built up over the ground that the map levels along the walls. --
  const deck = base + 2.35; // HALL_FLOOR in assets/blender/assemble_modern.py
  const curve = smoothLine([[331, 157.7], [333.3, 154.8], [334.7, 152.1], [335.4, 149.3]].map(P), 3), nook = smoothLine([[328.7, 155.6], [328.75, 154.5], [328, 153.6], [326.5, 153.2]].map(P), 3);
  const terrace = ensureCCW([...curve, ...[[335.5, 148.9], [340.65, 149.05], [340.65, 148.7], [346.3, 149.2], [346.7, 143.5], [326.5, 142]].map(P), ...nook.slice().reverse()]);
  const shell = (p, q, top = deck, hex = PIER, kind = BLOCKS) => solid.face(p, q, Math.min(soil(p.x, p.y), base) - 0.3, Math.min(soil(q.x, q.y), base) - 0.3, top, top, hex, kind);
  ground.flat(terrace, deck, 0x9a9b98, HEXES);
  terrace.forEach((p, i) => shell(p, terrace[(i + 1) % terrace.length]));
  site.clear(terrace, 0.6); site.floor(terrace, () => deck);
  const parapet = (line) => { site.wall(line, 0.4, () => deck + 0.45, (x, y) => soil(x, y) - 0.3, PIER, BLOCKS, 0xc2beb5); for (const p of line) site.circle(p.x, p.y, 0.2, 0.5); }; // lamp posts keep clear of circles
  parapet(curve); parapet([[335.4, 149.1], [340.6, 149]].map(P)); parapet(nook);
  const fence = (a, b, za, zb) => { // black rail between two points of the given floor heights
    const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / 1.3)), on = (t, h) => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, za + (zb - za) * t + h];
    for (const h of [0.5, 0.95]) solid.bar(on(0, h), on(1, h), 0.05, IRON);
    for (let k = 0; k <= n; k++) solid.bar(on(k / n, -0.05), on(k / n, 0.95), 0.05, IRON);
    site.barrier(a, b, 0.16, Math.max(za, zb) + 1);
  };
  fence(P([326.6, 142.2]), P([326.6, 148.9]), deck, deck);
  // Steps from the path that comes from the north-west, with a rail on either side
  const foot = P([328.95, 157.65]), head = P([329.85, 156.65]), run = Math.hypot(head.x - foot.x, head.y - foot.y), dx = (head.x - foot.x) / run, dy = (head.y - foot.y) / run, half = 1.35;
  const step = (s, o) => ({ x: foot.x + dx * s - dy * o, y: foot.y + dy * s + dx * o }), low = soil(foot.x, foot.y) + PAVED, risers = Math.max(2, Math.round((deck - low) / 0.16)), tread = 0.36, start = run - (risers - 1) * tread - 0.04; // the top riser stands just clear of the plaza wall
  for (let k = 0; k < risers; k++) { // the last tread reaches under the edge of the plaza
    const s0 = start + k * tread, s1 = k === risers - 1 ? run + 0.9 : s0 + tread, z = low + ((deck - low) * (k + 1)) / risers - (k === risers - 1 ? 0.004 : 0), z0 = k ? z - (deck - low) / risers - 0.01 : low - 0.4;
    const [p, q, r, s] = [step(s0, -half), step(s1, -half), step(s1, half), step(s0, half)];
    solid.face(s, p, z0, z0, z, z, 0x8a6a58); ground.quad([p.x, p.y, z], [q.x, q.y, z], [r.x, r.y, z], [s.x, s.y, z], TREAD);
    solid.face(p, q, low - 0.6, low - 0.6, z, z, PIER); solid.face(r, s, low - 0.6, low - 0.6, z, z, PIER);
    site.floor(ensureCCW([p, q, r, s]), () => z);
  }
  site.clear([step(start - 0.4, -half), step(run + 1, -half), step(run + 1, half), step(start - 0.4, half)]);
  for (const o of [-half + 0.06, half - 0.06]) fence(step(start, o), step(run + 0.1, o), low + 0.1, deck);
  // The walk from the west is level in reality; here it climbs to the plaza from the ground the map lowers
  const R0 = P([320.9, 150.12]), R1 = P([326.6, 150.95]), rl = Math.hypot(R1.x - R0.x, R1.y - R0.y), rx = (R1.x - R0.x) / rl, ry = (R1.y - R0.y) / rl, r0 = soil(R0.x, R0.y) + PAVED;
  const ramp = (s, o) => ({ x: R0.x + rx * s - ry * o, y: R0.y + ry * s + rx * o }), climb = (s) => r0 + (deck - r0) * clamp01(s / rl), rw = 1.35;
  const slab = [ramp(0, -rw), ramp(rl, -rw), ramp(rl, rw), ramp(0, rw)], [a0, a1, b1, b0] = slab;
  ground.quad([a0.x, a0.y, r0], [a1.x, a1.y, deck], [b1.x, b1.y, deck], [b0.x, b0.y, r0], 0x9b9a95, SLABS);
  solid.face(a0, a1, r0 - 0.6, base - 0.3, r0, deck, PIER, BLOCKS); solid.face(b1, b0, base - 0.3, r0 - 0.6, deck, r0, PIER, BLOCKS);
  site.clear(slab); site.floor(slab, (x, y) => climb((x - R0.x) * rx + (y - R0.y) * ry));
  for (const o of [-rw + 0.08, rw - 0.08]) fence(ramp(0.3, o), ramp(rl, o), climb(0.3), deck);
  site.reserve(terrace); site.reserve(slab);
  [[344.3, 147], [340.7, 146.7], [329, 144.6], [343.9, 144.9]].forEach(([x, y], i) => { const p = i < 3 ? UMBRELLA : TABLE; site.put(p, x, y, { fx: Math.cos(i), fy: Math.sin(i), color: 0x24282a }); site.circle(x, y, 1.05, 0.8); });

  // landing of the arts entrance between its concrete walls, 7/14: s runs south along the wall from the block's corner, v out from it
  const porch = (s, v) => { const a = 0.07435, e = -v, n = 14 - s; return { x: 324 + e * Math.cos(a) - n * Math.sin(a), y: 108.2 + e * Math.sin(a) + n * Math.cos(a) }; };
  site.pave([porch(-2.3, -0.05), porch(7, -0.05), porch(7, 1.6), porch(3.6, 1.6), porch(3.2, 2.6), porch(-0.1, 2.6), porch(-0.1, 1.6), porch(-2.3, 1.6)], 0xb0aea7, SLABS, PAVED + 0.01);
  site.reserve([porch(-2.6, 0), porch(7.4, 0), porch(7.4, 3.2), porch(-2.6, 3.2)]);
  // the bed between the curved wall and the low wing
  site.pave([...curve.filter((_, i) => i % 2 === 0).map((p) => ({ x: p.x + 0.25, y: p.y + 0.1 })), ...[[336, 149.3], [340.45, 149.3], [339.8, 159.1]].map(P)], 0xffffff, LAWN + 1, 0.04, false);
  [[334.3, 158.2, 0.9, 0x35612f], [336.2, 157.2, 1.15, 0x2f5a30], [338.2, 157.9, 1, 0x47773a], [336, 154.7, 0.75, 0x5f8c3a], [337.7, 154.3, 1, 0x2f5a30], [339.1, 155.9, 0.6, 0x5f8c3a], [336.9, 151.9, 0.8, 0x47773a], [338.9, 152.2, 0.8, 0x35612f], [337.7, 149.9, 0.55, 0x74973f]]
    .forEach(([x, y, s, color], i) => { site.put(BUSH, x, y, { fx: Math.cos(i), fy: Math.sin(i), s, color, tall: 0.9 }); site.circle(x, y, s * 0.75, 1); });

  // -- west front: two weathered benches where the path leaves the street, and big rhododendrons (7/14 shows them) --
  for (const [x, y, fx, fy] of [[300.2, 160.6, -0.17, -1], [299.4, 155.9, 0.17, 1]]) if (site.open(x, y, 0.8)) { site.put(GARDEN, x, y, { fx, fy, color: WEATHERED }); collision.addPolygon(ensureCCW([[-0.9, -0.35], [0.9, -0.35], [0.9, 0.35], [-0.9, 0.35]].map(([p, q]) => ({ x: x - fy * p + fx * q, y: y + fx * p + fy * q }))), 0.85); for (const e of [-0.6, 0.6]) site.circle(x - fy * e, y + fx * e, 0.3, 0.85); }
  for (const [x, y, s] of [[298.4, 153.6, 1.35], [300.7, 152.6, 1.5], [303.2, 153.3, 1.3], [304.2, 162.4, 1.4], [306.6, 161, 1.2], [313.6, 152.9, 1.3], [315.9, 153.4, 1.1], [314.4, 112.6, 1.5], [315.2, 115.6, 1.3], [317.4, 113.8, 1.2]]) {
    if (!site.open(x, y, s * 0.8)) continue;
    site.put(BUSH, x, y, { fx: Math.cos(x), fy: Math.sin(x), s, color: 0x355f31, tall: 0.9, base: soil(x, y) - 0.1 }); site.circle(x, y, s * 0.8, 1.6);
  }

  // -- service yard on the south side, aerial/02 --
  const place = (x, y, w, d, tall, hex, h = collision.groundAt(x, y)) => {
    solid.block(x, y, h, w, d, tall, 0, hex);
    collision.addPolygon(ensureCCW([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => ({ x: x + (p * w) / 2, y: y + (q * d) / 2 }))), tall, h);
    return h;
  };
  for (const y of [97.6, 94.8]) { // white containers with ribbed sides
    const h = place(350, y, 5.7, 2.4, 2.5, 0xd9dad6, soil(350, y) + 0.1);
    for (let i = 0; i < 14; i++) for (const e of [-1, 1]) solid.block(347.5 + i * 0.385, y + e * 1.21, h + 0.15, 0.12, 0.05, 2.2, 0, 0xc3c5c2);
    solid.block(350, y, h + 2.5, 5.8, 2.5, 0.06, 0, 0xe6e6e2); solid.block(347.12, y, h + 0.15, 0.04, 0.05, 2.2, 0, 0x8d908f);
  }
  for (const [x, hex] of [[339.4, 0x2f6b48], [341.9, 0x2f6b48], [346.8, 0x2f558c]]) { // dumpsters with sloping lids
    const y = 86.3, h = place(x, y, 1.95, 1.3, 1.05, hex), l = x - 0.97, r = x + 0.97, f = y - 0.65, k = y + 0.65;
    solid.quad([l, k, h + 1.05], [r, k, h + 1.05], [r, k, h + 1.1], [l, k, h + 1.1], hex); solid.quad([l, f, h + 1.4], [r, f, h + 1.4], [r, k, h + 1.1], [l, k, h + 1.1], 0x26292a); solid.quad([l, f, h + 1], [r, f, h + 1], [r, f, h + 1.4], [l, f, h + 1.4], hex);
    solid.tri([r, f, h + 1.05], [r, k, h + 1.05], [r, f, h + 1.4], hex); solid.tri([l, k, h + 1.05], [l, f, h + 1.05], [l, f, h + 1.4], hex); solid.tri([r, k, h + 1.05], [r, k, h + 1.1], [r, f, h + 1.4], hex); solid.tri([l, k, h + 1.1], [l, k, h + 1.05], [l, f, h + 1.4], hex);
    for (const e of [-1, 1]) solid.block(x + e * 1.02, y, h + 0.62, 0.12, 0.9, 0.14, 0, hex);
  }
  // dark canopy over the loading door
  const dock = { x: 346.95, y: 104.4 }, dh = soil(345, 104.4);
  solid.block(dock.x - 1.05, dock.y, dh + 3.2, 2.1, 5.2, 0.28, 0.07, 0x34373a); solid.block(dock.x - 0.02, dock.y, dh + 0.1, 0.12, 2.6, 2.7, 0.07, 0x9a9d9e);
  for (let i = 1; i < 6; i++) solid.block(dock.x - 0.09, dock.y, dh + 0.1 + i * 0.45, 0.04, 2.6, 0.03, 0.07, 0x6d7072);
  for (const e of [-2.4, 2.4]) { solid.block(dock.x - 1.95, dock.y + e, dh, 0.12, 0.12, 3.25, 0, 0x34373a); site.circle(dock.x - 1.95, dock.y + e, 0.12, 3); }
  // board fences: round the store at the hall's south-west corner, and along the yard's east edge
  for (const line of [[[323.75, 107.9], [323.6, 101.4], [327.5, 100.4]], [[353.3, 99.2], [353.2, 92], [353, 85.2]]]) for (let i = 1; i < line.length; i++) {
    const [p, q] = [P(line[i - 1]), P(line[i])], L = Math.hypot(q.x - p.x, q.y - p.y), n = Math.round(L / 0.2), dir = Math.atan2(q.y - p.y, q.x - p.x);
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t; solid.block(x, y, soil(x, y) - 0.15, L / n - 0.015, 0.05, 1.95, dir, k % 3 ? 0x7d6a55 : 0x73614e); }
    site.barrier(p, q, 0.2, Math.max(soil(p.x, p.y), soil(q.x, q.y)) + 1.9);
    site.clear([p, q, { x: q.x + 0.05, y: q.y + 0.05 }], 0.2);
  }
  for (const [x, y, w, d, tall, hex] of [[325.3, 106.6, 1.2, 1, 1.1, 0xb9a98b], [326.8, 106.7, 1.2, 1, 0.75, 0xcfccc2], [324.8, 104.6, 1, 1.2, 0.6, 0xa98f68], [325.2, 102.8, 1.2, 1, 0.9, 0x8f9294]]) place(x, y, w, d, tall, hex);
  site.pave([[323.8, 101.5], [328, 100.4], [328, 108.2], [323.9, 107.9]].map(P), 0x55585d, PLAIN, 0.03, false);
  site.reserve([[328, 107.2], [345.6, 108.5], [346.2, 99.6], [346.8, 99.6], [346.6, 109.7], [324, 107.9], [324, 101.4], [327.8, 101]].map(P)); // no flower beds in the yard
}

// ---- 82 Park Manor West ----

// Entrance court, quad terrace and front bed. Same local frame as park_manor_west() in assets/blender/assemble_modern.py:
// x runs north-east along the north wing, y towards the Tomasso lawn. Positions from aerial/04 and 51/02.
function buildManorWest(site) {
  const { solid, soil } = site, rot = (44.2 * Math.PI) / 180, c = Math.cos(rot), s = Math.sin(rot);
  const T = (x, y) => ({ x: 104.4 + x * c - y * s, y: 372.5 + x * s + y * c });
  const PAVER = 0x7f8388, CONCRETE = 0x9b9c9a, SLAT = 0x8d6a4c;

  site.pave([T(-24.2, -9.5), T(-13.6, -9.5), T(-13.6, -6.3), T(-8, -6.3), T(-8, -0.7), T(-13.8, -0.7), T(-13.8, 5.6), T(-18.4, 5.6), T(-18.7, 8), T(-24.2, 8)], PAVER, FLAGS); // 82/02
  site.pave([T(1.5, -17.2), T(16.8, -17.2), T(16.8, -6.9), T(1.5, -6.9)], PAVER, FLAGS);
  site.pave([T(38.6, -10.7), T(49.6, -10.7), T(49.6, -6.9), T(42, -6.9), T(42, -4.2), T(39.1, -4.2), T(39.1, -6.9), T(38.6, -6.9)], PALE, SLABS);

  site.reserve([T(-15, -6.3), T(-7.5, -6.3), T(-7.5, -0.7), T(-15, -0.7)]); // no shrubs under the portico
  for (const y of [-1, -1.55, -5.45, -6]) { const p = T(-14.1, y); site.circle(p.x, p.y, 0.24, 3.95); } // its columns

  // Concrete seat walls topped with timber slats, 82/04: a level top over ground that may slope
  const bench = (x0, y0, x1, y1) => {
    const p = T(x0, y0), q = T(x1, y1), L = Math.hypot(q.x - p.x, q.y - p.y), dir = Math.atan2(q.y - p.y, q.x - p.x), mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const ends = [soil(p.x, p.y), soil(mx, my), soil(q.x, q.y)], top = Math.max(...ends) + 0.42, foot = Math.min(...ends) - 0.3, n = Math.round(L / 0.13);
    solid.block(mx, my, foot, L, 0.56, top - foot - 0.05, dir, CONCRETE);
    solid.block(mx, my, top - 0.05, L - 0.06, 0.5, 0.03, dir, 0x2c2a28);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; solid.block(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, top - 0.02, L / n - 0.02, 0.62, 0.07, dir, i % 3 ? SLAT : 0x9b7a5c); }
    site.barrier(p, q, 0.6, top + 0.05);
    site.clear([p, q, { x: q.x + 0.05, y: q.y + 0.05 }], 0.4);
  };
  bench(-24.7, 14.5, -24.7, -6.4); // between the court and the College Drive lawn
  bench(-25.3, -6.7, -29.3, -6.7);
  bench(15.6, -7.4, 15.6, -12.4);
  bench(8.6, -15.7, 16.1, -15.7);

  // three dark bowls beside the door, 82/02
  for (const [x, y, r] of [[-15.2, -7.6, 0.42], [-15.4, -8.7, 0.55], [-15.2, -9.7, 0.42]]) {
    const p = T(x, y), h = soil(p.x, p.y) + PAVED;
    solid.geometry(new THREE.CylinderGeometry(r, r * 0.45, r * 0.85, 14).translate(p.x, h + r * 0.425, -p.y), 0x2f3032);
    site.put(BUSH, p.x, p.y, { fx: c, fy: s, s: r * 0.7, color: 0x5f8c3a, tall: 0.7, base: h + r * 0.6 });
    site.circle(p.x, p.y, r, r);
  }

  // bed along College Drive: a loose hedge at the wall, strap leaves in front of it, then mulch
  site.pave([T(-16.6, -46.6), T(-13.35, -46.6), T(-13.35, -10.1), T(-16.6, -10.1)], 0xffffff, LAWN + 1, 0.04, false);
  for (let y = -10.8, i = 0; y > -46.2; y -= 0.85, i++) {
    const p = T(-14.5 + 0.12 * Math.sin(i * 2.1), y), q = T(-15.6 + 0.15 * Math.cos(i * 1.7), y + 0.3);
    site.put(BUSH, p.x, p.y, { fx: Math.cos(i * 2.4), fy: Math.sin(i * 2.4), s: 0.58 + 0.07 * Math.sin(i * 1.3), color: i % 4 ? 0x3f6b36 : 0x4c7a3d, tall: 0.95 });
    site.circle(p.x, p.y, 0.5, 0.7);
    site.put(LILY, q.x, q.y, { fx: Math.cos(i), fy: Math.sin(i), s: 0.8, color: 0x6d8f4a });
  }
}

// ---- 81 Mandell Family Hall ----

// Front steps and podium (81/01) and the back terrace (81/02, aerial/12). Canopies, columns and doors belong to mandell()
// in assets/blender/assemble_modern.py.
function buildMandell(site, b) {
  const { ground, solid, soil } = site, base = b.base, CONCRETE = 0xa9a69c, PAVER = 0x9a9b98;
  const rail = (a, b, za, zb, color, tall = 0.95, gap = 1.3) => { // rail between two points of the given floor heights
    const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / gap)), on = (t, h) => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, za + (zb - za) * t + h];
    for (const h of gap < 1 ? [0.08, tall] : [tall / 2, tall]) solid.bar(on(0, h), on(1, h), 0.045, color);
    for (let k = 0; k <= n; k++) solid.bar(on(k / n, -0.05), on(k / n, tall), gap < 1 ? 0.022 : 0.045, color);
  };

  // -- front: the ground drops almost a metre towards the drive, so the doors open onto a podium --
  const deck = base + 0.3, X = 284.5, S0 = -53.1, S1 = -49.9; // MANDELL_DECK; the podium's edge and the two sides of the steps
  const podium = ensureCCW([[278.62, -58.46], [X, -58.34], [X, -44.4], [279.6, -44.4], [279.6, -47.05], [277.88, -47.34]].map(P));
  ground.flat(podium, deck, CONCRETE, SLABS);
  podium.forEach((p, i) => { const q = podium[(i + 1) % podium.length]; solid.face(p, q, Math.min(soil(p.x, p.y), base) - 0.3, Math.min(soil(q.x, q.y), base) - 0.3, deck, deck, PIER, BLOCKS); });
  site.clear(podium); site.floor(podium, () => deck);
  // Steps down to a landing that slopes on to the walk. It starts at the highest ground along the foot of the steps.
  const tread = 0.36, FOOT = X + 5 * tread, END0 = 289, END1 = 290.1, low = Math.max(soil(FOOT, S0), soil(FOOT, S1)) + PAVED, risers = Math.max(2, Math.round((deck - low) / 0.155)), rise = (deck - low) / risers;
  const foot = X + (risers - 1) * tread, end0 = soil(END0, S0) + PAVED, end1 = soil(END1, S1) + PAVED; // the walk runs at an angle
  const slope = (x, y) => { const u = clamp01((y - S0) / (S1 - S0)), t = clamp01((x - foot) / (END0 + (END1 - END0) * u - foot)); return low + (end0 + (end1 - end0) * u - low) * t; };
  for (let k = 1; k < risers; k++) {
    const x1 = foot - (k - 1) * tread, x0 = x1 - tread, z = low + rise * k, [p, q, r, s] = [[x0, S0], [x1, S0], [x1, S1], [x0, S1]].map(P);
    solid.face(q, r, z - rise - 0.02, z - rise - 0.02, z, z, 0x8b8980);
    ground.quad([p.x, p.y, z], [q.x, q.y, z], [r.x, r.y, z], [s.x, s.y, z], CONCRETE);
    solid.face(p, q, low - 0.9, low - 0.9, z, z, PIER); solid.face(r, s, low - 0.9, low - 0.9, z, z, PIER);
    site.floor([p, q, r, s], () => z);
  }
  const landing = [[foot, S0], [END0, S0], [END1, S1], [foot, S1]].map(P), [l0, l1, l2, l3] = landing.map((p) => [p.x, p.y, slope(p.x, p.y)]);
  ground.quad(l0, l1, l2, l3, CONCRETE, SLABS);
  solid.face(landing[0], landing[1], low - 0.9, end0 - 0.4, l0[2], l1[2], PIER); solid.face(landing[2], landing[3], end1 - 0.4, low - 0.9, l2[2], l3[2], PIER);
  site.clear(landing); site.floor(landing, slope);
  site.clear([[X, S0], [foot, S0], [foot, S1], [X, S1]].map(P));
  for (const y of [S0 + 0.08, S1 - 0.08]) { const a = P([X - 0.3, y]), b = P([foot, y]); rail(a, b, deck, low, STEEL); site.barrier(a, b, 0.14, deck + 0.95); }
  // low concrete wall along the podium, open where the ramp arrives
  const curb = (line) => site.wall(line.map(P), 0.3, () => deck + 0.42, (x, y) => Math.min(soil(x, y), base) - 0.3, PIER, BLOCKS, 0xc2beb5);
  curb([[X - 0.15, -58.2], [X - 0.15, S0 - 0.05]]); curb([[X - 0.15, S1 + 0.05], [X - 0.15, -44.55], [281.6, -44.55]]);
  // Ramp from the walk round a small lawn to the podium's north end, aerial/12. It climbs evenly while the ground falls away.
  const way = edged(smoothLine([[291.5, -46.3], [289.7, -43.6], [289, -40.6], [287.4, -37.7], [284.4, -36.2], [281.7, -37.3], [280.5, -40.2], [280.5, -44.45]].map(P), 5)), hw = 0.92, len = way.at(-1).s;
  const start = site.collision.groundAt(way[0].x, way[0].y) + 0.01, climb = (s) => start + (deck - start) * clamp01(s / (len - 1.4)); // level before the podium
  const side = (p, o) => ({ x: p.x + p.nx * o, y: p.y + p.ny * o }), strip = [...way.map((p) => side(p, -hw)), ...way.slice().reverse().map((p) => side(p, hw))];
  const along = (x, y) => { // distance up the ramp of the nearest point on its center line
    let best = Infinity, s = 0;
    for (let i = 1; i < way.length; i++) {
      const p = way[i - 1], q = way[i], L = q.s - p.s, dx = (q.x - p.x) / L, dy = (q.y - p.y) / L, t = Math.min(L, Math.max(0, (x - p.x) * dx + (y - p.y) * dy)), d = Math.hypot(x - p.x - dx * t, y - p.y - dy * t);
      if (d < best) { best = d; s = p.s + t; }
    }
    return s;
  };
  for (let i = 1; i < way.length; i++) {
    const p = way[i - 1], q = way[i], z0 = climb(p.s), z1 = climb(q.s), [a, b, c, d] = [side(p, -hw), side(q, -hw), side(q, hw), side(p, hw)], under = (v) => Math.min(soil(v.x, v.y), z0) - 0.3;
    ground.quad([a.x, a.y, z0], [b.x, b.y, z1], [c.x, c.y, z1], [d.x, d.y, z0], CONCRETE, PLAIN);
    solid.face(a, b, under(a), under(b), z0, z1, PIER, BLOCKS, p.s); solid.face(c, d, under(c), under(d), z1, z0, PIER, BLOCKS, p.s);
  }
  site.clear(strip); site.floor(strip, (x, y) => climb(along(x, y))); site.reserve(strip.map((p) => ({ ...p })));
  for (const o of [-hw + 0.07, hw - 0.07]) { // rails begin a step in from the walk
    const line = way.filter((_, i) => i >= 2 && i % 2 === 0 || i === way.length - 1);
    for (let i = 1; i < line.length; i++) rail(side(line[i - 1], o), side(line[i], o), climb(line[i - 1].s), climb(line[i].s), STEEL, 0.95, 2);
    // one outline for the whole rail: at the joints of a chain of barriers a player sliding along would be pushed through
    const foot = soil(line[0].x, line[0].y) - 1;
    site.collision.addPolygon(ensureCCW([...line.map((p) => side(p, o - 0.1)), ...line.slice().reverse().map((p) => side(p, o + 0.1))]), deck + 0.95 - foot, foot);
  }
  // clipped shrubs in mulch between that wall and the walk, 81/01
  for (const [y0, y1] of [[-49.5, -44.6], [-57.9, -53.6]]) {
    site.pave([[X + 0.05, y0], [X + 1.7, y0], [X + 1.7, y1], [X + 0.05, y1]].map(P), 0xffffff, LAWN + 1, 0.04, false);
    for (let y = y0 + 0.5, i = 0; y < y1 - 0.2; y += 0.85, i++) { const x = X + 0.85 + 0.15 * Math.sin(i * 2.3); site.put(BUSH, x, y, { fx: Math.cos(i * 2.4), fy: Math.sin(i * 2.4), s: 0.52 + 0.06 * Math.sin(i * 1.3), color: i % 3 ? 0x47773a : 0x5f8c3a, tall: 0.85 }); site.circle(x, y, 0.45, 0.7); }
  }
  site.reserve(podium.map((p) => ({ ...p }))); site.reserve([[X, S0], [END0, S0], [END1, S1], [X, S1]].map(P));

  // -- back: concrete pavers under the canopy and out to a curved wall; the walk from Putney arrives between its two halves --
  const floor = base + 0.07, wall = [[247.3, -86.6], [242.09, -76.66], [239.2, -79.2], [236.07, -81.42], [234.1, -82.9]].map(P), stub = [[230.4, -84.75], [226.9, -85.5]].map(P);
  const terrace = ensureCCW([[248.12, -87.53], ...wall.map((p) => [p.x, p.y]), [232.27, -84.09], [226.72, -85.58], [224.9, -101.94], [232.87, -102.3], [232.87, -95.6], [238, -95.6], [238, -90.8], [243.2, -89.6]].map(P));
  ground.flat(terrace, floor, PAVER, SLABS);
  terrace.forEach((p, i) => { const q = terrace[(i + 1) % terrace.length]; solid.face(p, q, Math.min(soil(p.x, p.y), base) - 0.3, Math.min(soil(q.x, q.y), base) - 0.3, floor - 0.005, floor - 0.005, PIER); });
  site.clear(terrace); site.floor(terrace, () => floor); site.reserve(terrace.map((p) => ({ ...p })));
  for (const line of [wall, stub]) site.wall(line, 0.35, () => floor + 0.5, (x, y) => Math.min(soil(x, y), base) - 0.3, PIER, BLOCKS, 0xc2beb5);
  rail(wall[0], wall[1], floor + 0.5, floor + 0.5, IRON, 0.75, 0.16); // iron rail on the wall's north-east side
  site.barrier(wall[0], wall[1], 0.2, floor + 1.25);
  site.put(TABLE, 239.6, -83.2, { fx: 0.4, color: 0x1f4a35, base: floor }); site.collision.addCircle(239.6, -83.2, 1.05, 0.8, floor);
}

// ---- 11 Keith, 12 Putney ----

// Local meters of a hall -> map; the same frames as keith() and putney() in assets/blender/assemble_modern.py
const turned = (cx, cy, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return (x, y) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c }); };

// The covered walk under the towers, 11/01: scored concrete, brick paving at the gaps, round green tables and black bins
function buildKeith(site) {
  const { solid, soil } = site, T = turned(186.258, 48.329, 22.6), GREEN = 0x1f6b52, rect = (x0, x1, y0, y1) => [T(x0, y0), T(x1, y0), T(x1, y1), T(x0, y1)];
  site.pave(rect(-6.9, -2.15, -20.4, 15.2), 0xa9a69c, SLABS);
  for (const y of [7.0, -2.32, -11.65]) site.pave(rect(-6.9, -4.9, y - 1.15, y + 1.15), BRICKS, BRICK, PAVED + 0.01, false);
  site.reserve(rect(-9.4, -2.2, -20.5, 15.3)); // no shrubs in front of the openings
  for (const [x, y] of [[-5.4, 11.9], [-5.4, 2.6], [-5.4, -6.8], [-5.4, -16.1]]) {
    const p = T(x, y), h = soil(p.x, p.y) + PAVED;
    solid.geometry(new THREE.CylinderGeometry(0.58, 0.58, 0.05, 20).translate(p.x, h + 0.74, -p.y), GREEN);
    solid.geometry(new THREE.CylinderGeometry(0.05, 0.05, 0.72, 8).translate(p.x, h + 0.36, -p.y), IRON);
    for (let k = 0; k < 4; k++) { // four curved benches on bent legs
      const a = k * Math.PI / 2 + 0.2, seat = new THREE.ExtrudeGeometry(new THREE.Shape([...circle(0, 0, 1.08, 7, a, a + 1.17), ...circle(0, 0, 0.8, 7, a, a + 1.17).reverse()].map((q) => new THREE.Vector2(q.x, q.y))), { depth: 0.04, bevelEnabled: false });
      solid.geometry(seat.rotateX(-Math.PI / 2).translate(p.x, h + 0.43, -p.y), GREEN);
      for (const e of [0.2, 0.97]) { const c = Math.cos(a + e), s = Math.sin(a + e); solid.bar([p.x + c * 0.94, p.y + s * 0.94, h + 0.43], [p.x + c * 0.94, p.y + s * 0.94, h + 0.03], 0.04, IRON); solid.bar([p.x + c * 0.94, p.y + s * 0.94, h + 0.03], [p.x + c * 0.2, p.y + s * 0.2, h + 0.06], 0.04, IRON); }
    }
    site.circle(p.x, p.y, 1.0, 0.78);
  }
  for (const y of [9.55, 0.3, -9.1, -18.4]) { // bins against the piers
    const p = T(-4.5, y), h = soil(p.x, p.y) + PAVED;
    solid.geometry(new THREE.CylinderGeometry(0.29, 0.26, 0.85, 14).translate(p.x, h + 0.425, -p.y), IRON);
    solid.geometry(new THREE.CylinderGeometry(0.2, 0.31, 0.2, 14).translate(p.x, h + 0.95, -p.y), 0x34302d);
    site.circle(p.x, p.y, 0.3, 1.05);
  }
}

// Grey block paving from the lane to the court door, 12/01
function buildPutney(site) {
  const T = turned(228.2, -17.8, 21.9), apron = [T(-9.6, 3.05), T(-4.05, 3.05), T(-4.05, 9.4), T(-6.2, 9.4), T(-9.6, 9.4)];
  site.pave(apron, 0x9a9b98, SLABS, PAVED + 0.06); // over the kerb of the lane
  site.reserve([T(-9.6, -7.6), T(-4, -7.6), T(-4, 9.4), T(-9.6, 9.4)]); // no shrubs at the door or the greenhouse
}

// ---- 59 Cruickshank Alumni Hall ----

// Planting beside the entrance block, 59/01. The block itself is cruickshank_entrance() in assets/blender/halls.py.
function buildCruickshank(site) {
  const T = turned(329.3, 363.76, 45.73);
  site.reserve([T(-13.2, -6.2), T(-5, -6.2), T(-5, 0), T(-13.2, 0)]); // no shrubs on the door and the name
  site.pave([T(-13.05, -2.6), T(-9.7, -2.7), T(-7.5, -4.4), T(-6.9, -3.7), T(-5.6, -5.9), T(-7.1, -7.4), T(-11, -4.6), T(-13.05, -4.4)], 0xa9a69c, SLABS); // paved from the walk up to the brick
  const bed = [T(-16.4, -0.1), T(-16.4, -2.3), T(-14.9, -3.3), T(-13.2, -3), T(-13.15, -0.1)];
  site.pave(bed, 0xffffff, LAWN + 1, 0.04, false);
  [[-15.4, -0.9, 0.95, 0x4a2f33], [-14.1, -1, 0.7, 0x47773a], [-15.6, -2, 0.65, 0x4d7a3a], [-14.5, -2.3, 0.7, 0x47773a], [-13.65, -2.2, 0.5, 0x5f8c3a]].forEach(([x, y, s, color], i) => {
    const p = T(x, y);
    site.put(BUSH, p.x, p.y, { fx: Math.cos(i * 2.4), fy: Math.sin(i * 2.4), s, color, tall: 0.9 });
    site.circle(p.x, p.y, s * 0.75, s);
    if (i) for (let k = 0; k < 6; k++) { // blue hydrangea heads
      const a = k * 1.05 + i, q = T(x + Math.cos(a) * s * 0.7, y + Math.sin(a) * s * 0.7);
      site.put(FLOWER, q.x, q.y, { fx: Math.cos(a), fy: Math.sin(a), s: 1.1, color: k % 3 ? 0x6f7fd0 : 0x9a86cc, base: site.soil(q.x, q.y) + s * 0.55 });
    }
  });
  const bin = T(-9.55, -3.35), h = site.soil(bin.x, bin.y); // round concrete bin right of the door
  site.solid.geometry(new THREE.CylinderGeometry(0.24, 0.24, 0.72, 16).translate(bin.x, h + 0.38, -bin.y), 0xa89c86);
  site.solid.geometry(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 16).translate(bin.x, h + 0.75, -bin.y), 0x4a4640);
  site.circle(bin.x, bin.y, 0.26, 0.75);
}

// ---- 2 Forest Hall ----

// The brick court in the corner of the building, 2/01 and aerial/19. The recess with the doors belongs to forest() in
// assets/blender/halls.py. Along the court wall x runs from the chimney to the inner corner, y out onto the paving.
function buildForest(site) {
  const west = { x: 465.02, y: 190.17 }, ux = 0.917, uy = -0.399, T = (x, y) => ({ x: west.x + ux * x + uy * y, y: west.y + uy * x - ux * y });
  const court = [T(0, -0.05), T(7.4, -0.05), T(7.4, -1.5), T(9.6, -1.5), T(9.6, -0.05), T(10.2, -0.05), T(10.2, 7.3), T(7.1, 7.9), T(3.6, 7.9), T(0.4, 7.2), T(-1.8, 5.4), T(-2.9, 3), T(-2.2, 1), T(-0.9, 0.2)];
  site.pave(court, BRICKS, BRICK, PAVED + 0.02);
  site.reserve([T(-1, 0.1), T(10.1, 0.1), T(10.1, 7.3), T(-1, 7.3)]); // no shrubs at the doors
  // mulch and rhododendrons round the south side; the walk comes in from the west
  const bed = [T(10.1, 7.3), T(10.1, 9.6), T(6.8, 10.1), T(3.2, 10), T(-0.4, 9.2), T(-2.3, 7.4), T(-1.4, 5.75), T(0.4, 7.2), T(3.6, 7.9), T(7.1, 7.9)];
  site.pave(bed, 0xffffff, LAWN + 1, 0.04, false);
  [[9.2, 8.5, 1], [7.5, 9, 1.15], [5.7, 9, 0.9], [4, 8.95, 1.1], [2.2, 8.7, 0.95], [0.6, 8.2, 1.05], [-0.9, 7.2, 0.85]].forEach(([x, y, s], i) => {
    const p = T(x, y);
    site.put(BUSH, p.x, p.y, { fx: Math.cos(i * 2.4), fy: Math.sin(i * 2.4), s, color: i % 3 === 1 ? 0x7d9a45 : 0x4d7a3a, tall: 1.05 });
    site.circle(p.x, p.y, s * 0.75, s);
  });
  for (const [x, turn] of [[4.6, -0.25], [6.1, 0.2]]) { // two Adirondack chairs against the wall
    const p = T(x, 0.95), c = Math.cos(turn), s = Math.sin(turn);
    site.put(CHAIR, p.x, p.y, { fx: uy * c + ux * s, fy: -ux * c + uy * s, color: 0x9a5f38 });
    site.circle(p.x, p.y, 0.42, 0.9);
  }
}

// ---- 28 Horn Library & Babson Commons ----

// The concrete forecourt between the glass entrance and College Drive, 28/01 and aerial/07. It fills the space between
// the four walks of the map and laps a hand's width onto each, so no grass shows at the seams.
function buildHorn(site) {
  site.pave([[62.99, 305.95], [67.19, 301.96], [73.68, 308.59], [69.89, 312.48]].map(P), PALETTE.concrete, PLAIN);
}
