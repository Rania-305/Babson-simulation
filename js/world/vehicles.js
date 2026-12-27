// Parked cars and campus vehicles: smooth models built in code, instanced, standing in the surveyed stalls
// (campus.survey.parkingRows, about as full as in the 2025 aerials) and at a few hand-picked places.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { ensureCCW, mulberry32 } from '../map/geom.js';
import { groundField, parkingStalls, smoothLine } from './ground.js';
import { InstanceLod, instancedMaterial } from './trees.js';

const DECK_FLOOR = 3.5; // upper parking deck: roof level above the building's base (parking_deck in assets/blender/assemble_modern.py)
// Its model has painted lines for four rows: [x of the row], spacing along y, in the deck's own axes (turned by 44.8 degrees about a corner point)
const DECK = { x: -257.4, y: 270.2, turn: (44.8 * Math.PI) / 180, rows: [-20.2, -3, 12.4, 29.6], first: -37, pitch: 2.75 };
const BACKED_IN = 0.12; // share of cars parked tail first

// Aerials 13, 14 and 17: mostly black, white and grey, a few blue and red. White stays under the bloom threshold.
export const COLORS = [[0xd6d7d4, 25], [0x26292d, 23], [0x5f6469, 18], [0xa3a8ab, 15], [0x3d4247, 7], [0x27446f, 6], [0x8c2923, 5], [0x1d2a42, 4], [0x8b8474, 2]];
const GLASS = 0x34424f, TYRE = 0x17181a, HUB = 0x92969a, PLASTIC = 0x25272a, LAMP = 0xe4e6e2, TAIL = 0x9c1f1c, PLATE = 0xd9dad3;
const POLICE = 0x1a2024, SILVER = 0xb9bfc2, POLICE_GREEN = 0x3c8f4d, POLICE_BLUE = 0x3f74ff; // photo 51/19
const ORANGE = 0xd9541e, CART_ROOF = 0xcfcabb; // photo general/35

// ---- model building: x forward, y up, z to the right ----

const BODY = -1; // paint standing for the colour of the single car
const rgb = new Map();
const paintOf = (c) => {
  if (c === BODY) return [-1, 0, 0];
  if (!rgb.has(c)) rgb.set(c, new THREE.Color(c).toArray());
  return rgb.get(c);
};
const mix = (a, b, t) => a + (b - a) * t;
// value at x on a line through [[x, value], ...]
function along(points, x) {
  let k = 1;
  while (k < points.length - 1 && points[k][0] < x) k++;
  const [x0, a] = points[k - 1], [x1, b] = points[k];
  return mix(a, b, Math.min(1, Math.max(0, (x - x0) / (x1 - x0))));
}

class Model {
  constructor() { this.pos = []; this.paint = []; this.dx = 0; }
  tri(a, b, c, color) { for (const p of [a, b, c]) { this.pos.push(p[0] + this.dx, p[1], p[2]); this.paint.push(...paintOf(color)); } }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  // the same quad on both sides; given for the right side (z > 0)
  pair(a, b, c, d, color) {
    const m = (p) => [p[0], p[1], -p[2]];
    this.quad(a, b, c, d, color); this.quad(m(d), m(c), m(b), m(a), color);
  }
  box(x0, x1, y0, y1, z0, z1, color, top = color) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
  }
  boxes(x0, x1, y0, y1, z0, z1, color) { this.box(x0, x1, y0, y1, z0, z1, color); this.box(x0, x1, y0, y1, -z1, -z0, color); }
  // Symmetric hull. sections: [{ x, p: [[y, z], ...] }] from rear to front, each from the sill up to the middle of the top.
  // color(segment, band) paints a strip, or leaves it open with null.
  loft(sections, color) {
    for (let i = 0; i < sections.length - 1; i++) {
      const a = sections[i], b = sections[i + 1], at = (s, j) => [s.x, ...s.p[j]];
      for (let j = 0; j < a.p.length - 1; j++) { const c = color(i, j); if (c !== null) this.pair(at(a, j), at(b, j), at(b, j + 1), at(a, j + 1), c); }
    }
  }
  // Closes a hull with a flat face; every band has a middle and an outer colour, split at `share` of the half width.
  cap({ x, p }, front, color, share = 0.56) {
    for (let j = 0; j < p.length - 1; j++) {
      const [y0, z0] = p[j], [y1, z1] = p[j + 1], [mid, out] = color(j), f = (za, zb, zc, zd, c) => (front
        ? this.quad([x, y0, zb], [x, y0, za], [x, y1, zd], [x, y1, zc], c) : this.quad([x, y0, za], [x, y0, zb], [x, y1, zc], [x, y1, zd], c));
      f(-z0 * share, z0 * share, z1 * share, -z1 * share, mid);
      f(z0 * share, z0, z1, z1 * share, out); f(-z0, -z0 * share, -z1 * share, -z1, out);
    }
  }
  // wheels on both sides with their outer face at z
  wheels(x, r, z, near, width = 0.23, hub = HUB) {
    const n = near ? 14 : 7, ring = (rad, dz) => Array.from({ length: n + 1 }, (_, k) => { const t = (k / n) * Math.PI * 2; return [x + Math.cos(t) * rad, r + Math.sin(t) * rad, z + dz]; });
    const rim = ring(r, 0), disc = (c, rr, color) => { for (let k = 0; k < n; k++) { this.tri(c, rr[k], rr[k + 1], color); const m = (p) => [p[0], p[1], -p[2]]; this.tri(m(c), m(rr[k + 1]), m(rr[k]), color); } };
    disc([x, r, z], rim, TYRE);
    if (!near) return;
    const back = ring(r, -width), hubRing = ring(r * 0.64, 0.012), cap = ring(r * 0.2, 0.024);
    for (let k = 0; k < n; k++) this.pair(back[k], back[k + 1], rim[k + 1], rim[k], TYRE);
    disc([x, r, z + 0.012], hubRing, hub); disc([x, r, z + 0.024], cap, PLASTIC);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('_paint', new THREE.Float32BufferAttribute(this.paint, 3));
    return toCreasedNormals(g, 0.75);
  }
}

// Stations along the hull: the given ones plus the outline of the wheel arches. [x, height of the lower edge]
// `inside`: keep given stations that fall within an arch, on its edge.
function stations(xs, axles, arch, r, sill, near, inside = false) {
  const out = xs.filter((x) => !near || inside || !axles.some((a) => Math.abs(x - a) < arch + 0.04)).map((x) => {
    const d = near ? Math.min(...axles.map((a) => Math.abs(x - a))) : arch;
    return [x, d < arch ? r + Math.sqrt(arch * arch - d * d) : sill];
  });
  if (near) for (const a of axles) for (const deg of [180, 150, 118, 90, 62, 30, 0]) {
    const t = (deg * Math.PI) / 180;
    out.push([a + Math.cos(t) * arch, deg % 180 ? r + Math.sin(t) * arch : sill]);
  }
  return out.sort((p, q) => p[0] - q[0]);
}

// A car from a few measurements.
//   top     hood and tail height along x; cabin [x, share of the roof height, what follows toward the front]:
//           'glass' windows, 'post' pillar, 'screen' sloping front or rear window, 'panel' closed side
//   bed     [x0, x1, depth] open load bed
function addCar(m, s, near) {
  const { L, W, H, r, axles, sill = 0.24, top, cabin, bed, lamp = 0.17, trim = null, frame = BODY, grille = PLASTIC } = s, half = L / 2, hw = W / 2;
  // rounded in plan toward both ends
  const width = (x) => { const d = half - Math.abs(x); return hw * along([[0, 0.8], [0.1, 0.895], [0.3, 0.955], [0.75, 1]], d); };
  const xs = near ? [-half, -half + 0.1, -half + 0.3, -half + 0.75, 0, half - 0.75, half - 0.3, half - 0.1, half] : [-half, -half + 0.3, half - 0.3, half];
  for (const [x] of top) if (!xs.some((q) => Math.abs(q - x) < 0.15)) xs.push(x);
  if (bed) xs.push(bed[0], bed[0] + 0.04, bed[1] - 0.04, bed[1]);
  const hull = stations(xs, axles, r + 0.075, r, sill, near).map(([x, y0]) => {
    const w = width(x), y = along(top, x), end = Math.max(0, 1 - (half - Math.abs(x)) / 0.3), low = y0 + 0.07 * end;
    const dip = bed && x > bed[0] + 0.02 && x < bed[1] - 0.02 ? bed[2] : 0;
    const p = [[low, w - 0.035], [Math.max(low + 0.02, sill + 0.13), w], [Math.max(low + 0.04, y - lamp), w], [y - 0.045, w - 0.05], [y, w - 0.15]];
    if (!near) p.splice(1, 1);
    if (bed) p.push([y - dip, w - 0.17]);
    p.push([y + 0.035 * (1 - end) - dip, 0]);
    return { x, p };
  });
  const lampBand = near ? 2 : 1, last = hull.length - 2;
  m.loft(hull, (i, j) => {
    if (j === lampBand && i === 0) return TAIL;
    if (j === lampBand && i === last) return LAMP;
    if (near && j === 0 && trim !== null) return trim;
    const x = (hull[i].x + hull[i + 1].x) / 2;
    if (bed && j >= 4 - !near && x > bed[0] && x < bed[1] && (j >= 5 - !near || x < bed[0] + 0.05 || x > bed[1] - 0.05)) return PLASTIC;
    return BODY;
  });
  m.cap(hull[0], false, (j) => (j === lampBand ? [BODY, TAIL] : j === 0 && near ? [PLASTIC, PLASTIC] : [BODY, BODY]));
  m.cap(hull.at(-1), true, (j) => (j === lampBand ? [near ? BODY : grille, LAMP] : near && j < 2 ? [grille, j ? BODY : PLASTIC] : [near ? BODY : grille, BODY]));

  // cabin
  const roof = cabin.map(([x, f]) => {
    const base = along(top, x) - 0.02, h = (H - base) * f, zb = Math.min(width(x), hw) - 0.1, zr = hw * (s.tumble ?? 0.74);
    return { x, p: [[base, zb], [base + h * 0.87, mix(zb, zr, 0.8 * f)], [base + h * 0.985, mix(zb, zr, f) - 0.07 * f], [base + h + 0.025 * f, 0]] };
  });
  m.loft(roof, (i, j) => {
    const kind = cabin[i][2];
    return j === 1 ? frame : j === 2 ? (kind === 'screen' ? GLASS : s.roof ?? frame) : kind === 'post' || kind === 'panel' ? frame : GLASS;
  });

  const face = hw * (near ? 1 : 1.005);
  for (const a of axles) m.wheels(a, r, face - 0.015, near, s.tyre ?? 0.23);
  // dark underbody: fills the wheel arches, and in the far model, which casts the shadow, reaches the ground
  const e = half - 0.3, z = hw - 0.27, low = near ? 0.17 : 0.02;
  m.pair([-e, low, z], [e, low, z], [e, 0.8, z], [-e, 0.8, z], TYRE);
  m.quad([e, low, z], [e, low, -z], [e, 0.5, -z], [e, 0.5, z], TYRE); m.quad([-e, low, -z], [-e, low, z], [-e, 0.5, z], [-e, 0.5, -z], TYRE);
  if (!near) return;
  const plate = (x, y, d) => (d > 0 ? m.quad([x, y, 0.16], [x, y, -0.16], [x, y + 0.15, -0.16], [x, y + 0.15, 0.16], PLATE) : m.quad([x, y, -0.16], [x, y, 0.16], [x, y + 0.15, 0.16], [x, y + 0.15, -0.16], PLATE));
  plate(-half - 0.012, s.plate ?? 0.62, -1); plate(half + 0.012, sill + 0.12, 1);
  const [mx] = cabin.at(-1), my = along(top, mx);
  m.boxes(mx - 0.42, mx - 0.27, my + 0.03, my + 0.19, hw - 0.06, hw + 0.13, s.mirror ?? BODY);
}

const CARS = {
  sedan: { L: 4.75, W: 1.84, H: 1.45, r: 0.33, axles: [-1.4, 1.42], top: [[-2.375, 0.88], [-2.2, 0.98], [-1.7, 1.0], [0.9, 0.96], [1.5, 0.9], [2.15, 0.76], [2.375, 0.62]],
    cabin: [[-1.95, 0, 'screen'], [-1.12, 0.93, 'post'], [-0.95, 0.97, 'glass'], [-0.12, 1, 'post'], [-0.02, 1, 'glass'], [0.42, 0.95, 'screen'], [1.28, 0]] },
  crossover: { L: 4.6, W: 1.87, H: 1.68, r: 0.36, axles: [-1.33, 1.37], sill: 0.29, trim: PLASTIC, plate: 0.72, lamp: 0.2, top: [[-2.3, 0.98], [-2.1, 1.07], [-1.6, 1.06], [0.9, 1.04], [1.5, 0.98], [2.1, 0.86], [2.3, 0.72]],
    cabin: [[-2.18, 0, 'screen'], [-1.82, 0.9, 'post'], [-1.58, 0.96, 'glass'], [-0.86, 1, 'post'], [-0.76, 1, 'glass'], [0.02, 1, 'post'], [0.12, 1, 'glass'], [0.5, 0.96, 'screen'], [1.3, 0]] },
  suv: { L: 5.0, W: 1.98, H: 1.86, r: 0.39, axles: [-1.45, 1.5], sill: 0.33, trim: PLASTIC, plate: 0.8, lamp: 0.22, tumble: 0.79, top: [[-2.5, 1.05], [-2.36, 1.17], [-1.6, 1.17], [1.0, 1.15], [1.7, 1.11], [2.3, 1.0], [2.5, 0.88]],
    cabin: [[-2.4, 0, 'screen'], [-2.2, 0.92, 'post'], [-2.02, 0.97, 'glass'], [-1.12, 1, 'post'], [-1.0, 1, 'glass'], [-0.08, 1, 'post'], [0.02, 1, 'glass'], [0.55, 0.96, 'screen'], [1.25, 0]] },
  pickup: { L: 5.65, W: 1.99, H: 1.9, r: 0.41, axles: [-1.72, 1.85], sill: 0.4, trim: PLASTIC, plate: 0.66, lamp: 0.24, tumble: 0.77, bed: [-2.72, -0.95, 0.5], top: [[-2.825, 1.13], [-2.76, 1.2], [-0.95, 1.2], [1.4, 1.17], [2.1, 1.14], [2.65, 1.05], [2.825, 0.92]],
    cabin: [[-0.9, 0, 'screen'], [-0.76, 0.95, 'post'], [-0.6, 0.98, 'glass'], [0.14, 1, 'post'], [0.24, 1, 'glass'], [0.85, 0.96, 'screen'], [1.58, 0]] },
  minivan: { L: 5.15, W: 1.99, H: 1.76, r: 0.35, axles: [-1.5, 1.56], sill: 0.26, plate: 0.75, lamp: 0.2, tumble: 0.79, top: [[-2.575, 1.0], [-2.42, 1.07], [0.9, 1.04], [1.75, 0.98], [2.4, 0.82], [2.575, 0.68]],
    cabin: [[-2.48, 0, 'screen'], [-2.24, 0.93, 'post'], [-2.08, 0.97, 'glass'], [-1.05, 1, 'post'], [-0.95, 1, 'glass'], [0.0, 1, 'post'], [0.1, 1, 'glass'], [0.75, 0.95, 'screen'], [1.95, 0]] },
  // plain work van, high roof (the white ones in the service yard, aerial 19)
  van: { L: 5.55, W: 2.02, H: 2.3, r: 0.36, axles: [-1.65, 1.75], sill: 0.3, trim: PLASTIC, plate: 0.75, lamp: 0.24, tumble: 0.86, mirror: PLASTIC, top: [[-2.775, 1.1], [-2.7, 1.18], [1.2, 1.16], [2.1, 1.08], [2.6, 0.95], [2.775, 0.8]],
    cabin: [[-2.74, 0, 'panel'], [-2.64, 0.95, 'panel'], [-2.4, 1, 'panel'], [0.45, 1, 'panel'], [0.6, 1, 'glass'], [1.2, 0.93, 'screen'], [2.12, 0]] },
};

const LETTERS = { P: '111101111100100', O: '111101101101111', L: '100100100100111', I: '010010010010010', C: '111100100100111', E: '111100110100111' };
// Block letters on both sides, centred on x, reading left to right for someone facing the side.
function lettering(m, word, x, y, z, h, color) {
  const u = h / 5, wide = [...word].map((c) => (c === 'I' ? 1 : 3)), total = wide.reduce((a, b) => a + b + 1, -1) * u;
  for (const side of [1, -1]) {
    let at = -total / 2;
    [...word].forEach((c, k) => {
      for (let row = 0; row < 5; row++) for (let col = 0; col < 3; col++) {
        if (LETTERS[c][row * 3 + col] !== '1') continue;
        const a = x + side * (at + (col - (c === 'I' ? 1 : 0)) * u), b = a + side * u, y1 = y + h - row * u;
        m.quad([a, y1 - u, z * side], [b, y1 - u, z * side], [b, y1, z * side], [a, y1, z * side], color);
      }
      at += (wide[k] + 1) * u;
    });
  }
}

// Dark campus police car: a silver band with a green edge sweeps up to the tail, push bar and blue lights (photo 51/19).
function policeModel(kind, near) {
  const m = new Model(), s = CARS[kind], z = s.W / 2 + 0.012, [ra, fa] = s.axles, gap = s.r + 0.12, y = along(s.top, 0) - s.lamp;
  addCar(m, { ...s, trim: null }, near);
  const x0 = ra + gap, x1 = fa - gap, n = near ? 7 : 1, low = (t) => mix(y - 0.17, s.sill + 0.16, t * t), tall = (t) => mix(0.17, 0.1, t);
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n, a = mix(x0, x1, t0), b = mix(x0, x1, t1);
    m.pair([a, low(t0), z], [b, low(t1), z], [b, low(t1) + tall(t1), z], [a, low(t0) + tall(t0), z], SILVER);
    if (near) m.pair([a, low(t0) + tall(t0), z], [b, low(t1) + tall(t1), z], [b, low(t1) + tall(t1) + 0.045, z], [a, low(t0) + tall(t0) + 0.045, z], POLICE_GREEN);
  }
  if (!near) return m.geometry();
  lettering(m, 'POLICE', mix(x0, x1, 0.36), s.sill + 0.1, z + 0.006, 0.23, LAMP);
  const f = s.L / 2;
  m.boxes(f + 0.02, f + 0.12, 0.42, 1.12, 0.34, 0.41, PLASTIC); // push bar
  for (const h of [0.5, 0.78, 1.05]) m.box(f + 0.04, f + 0.12, h, h + 0.06, -0.72, 0.72, PLASTIC);
  m.boxes(f + 0.12, f + 0.14, 1.05, 1.1, 0.12, 0.34, POLICE_BLUE);
  m.boxes(x0, x1, s.sill - 0.02, s.sill + 0.03, s.W / 2 - 0.02, s.W / 2 + 0.03, POLICE_BLUE);
  return m.geometry();
}

// Orange and black utility vehicle with a closed cab and a dump bed (photo general/35)
function utilityModel(near) {
  const m = new Model();
  addCar(m, { L: 3.3, W: 1.55, H: 1.98, r: 0.33, axles: [-1.02, 1.08], sill: 0.42, trim: PLASTIC, plate: 0.6, tumble: 0.82, tyre: 0.27, frame: PLASTIC, mirror: PLASTIC, bed: [-1.6, -0.45, 0.28],
    top: [[-1.65, 0.98], [-1.6, 1.05], [-0.4, 1.05], [0.7, 1.02], [1.2, 0.95], [1.65, 0.75]],
    cabin: [[-0.42, 0, 'screen'], [-0.38, 0.95, 'post'], [-0.28, 1, 'glass'], [0.52, 0.97, 'screen'], [0.95, 0]] }, near);
  if (near) m.pair([-0.36, 0.52, 0.787], [0.6, 0.52, 0.787], [0.6, 0.8, 0.787], [-0.36, 0.8, 0.787], PLASTIC); // black door
  return m.geometry();
}

function cartModel(near) {
  const m = new Model(), post = (x0, x1, z) => { for (const s of [1, -1]) m.box(Math.min(x0, x1) - 0.02, Math.max(x0, x1) + 0.02, 0.6, 1.74, s * z - 0.02, s * z + 0.02, PLASTIC); };
  m.box(-1.1, 1.1, 0.24, 0.36, -0.54, 0.54, PLASTIC);
  const side = (x, y, w) => ({ x, p: [[0.3, w], [y - 0.06, w], [y, w - 0.1], [y + 0.01, 0]] });
  const cowl = [side(0.62, 0.8, 0.54), side(0.8, 0.84, 0.56), side(1.12, 0.66, 0.5), side(1.2, 0.5, 0.42)], tail = [side(-1.2, 0.62, 0.46), side(-1.1, 0.72, 0.55), side(-0.1, 0.72, 0.56)];
  for (const s of [cowl, tail]) { m.loft(s, () => BODY); m.cap(s[0], false, (j) => (j === 1 ? [BODY, TAIL] : [BODY, BODY])); m.cap(s.at(-1), true, (j) => (j === 1 && s === cowl ? [BODY, LAMP] : [BODY, BODY])); }
  m.box(-0.62, 0.0, 0.72, 0.84, -0.5, 0.5, SILVER); m.box(-0.74, -0.6, 0.8, 1.24, -0.5, 0.5, SILVER); // seat
  post(-0.86, -0.86, 0.5); post(0.7, 0.7, 0.5);
  m.box(-1.02, 0.86, 1.74, 1.81, -0.58, 0.58, CART_ROOF);
  m.quad([0.725, 0.84, 0.48], [0.725, 0.84, -0.48], [0.725, 1.72, -0.48], [0.725, 1.72, 0.48], GLASS);
  for (const x of [-0.82, 0.86]) m.wheels(x, 0.23, 0.6, near, 0.2);
  return m.geometry();
}

// White box truck like the one in Trim's yard (aerial 02), 7.4 m long
function truckModel(near) {
  const m = new Model();
  m.dx = 2.35;
  addCar(m, { L: 2.7, W: 2.06, H: 2.25, r: 0.42, axles: [0.35], sill: 0.42, trim: PLASTIC, lamp: 0.24, tumble: 0.84, mirror: PLASTIC, top: [[-1.35, 1.25], [0.2, 1.24], [0.9, 1.18], [1.2, 1.08], [1.35, 0.95]],
    cabin: [[-1.32, 0, 'panel'], [-1.26, 0.96, 'panel'], [-1.0, 1, 'panel'], [-0.75, 1, 'glass'], [-0.1, 0.95, 'screen'], [0.62, 0]] }, near);
  m.dx = 0;
  m.box(-3.6, 1.1, 0.55, 0.92, -0.5, 0.5, PLASTIC);
  const w = 1.16, p = [[0.92, w], [3.1, w], [3.2, w - 0.1], [3.2, 0]], box = [{ x: -3.7, p }, { x: 1.05, p }];
  m.loft(box, () => LAMP);
  m.cap(box[0], false, () => [PLATE, LAMP]); m.cap(box[1], true, () => [LAMP, LAMP]);
  for (const x of [-3.71, 1.06]) m.pair([x - 0.005, 0.9, w + 0.006], [x + 0.07, 0.9, w + 0.006], [x + 0.07, 3.12, w + 0.006], [x - 0.005, 3.12, w + 0.006], HUB);
  m.boxes(-3.73, -3.7, 0.72, 0.88, 0.75, 1.05, TAIL);
  m.wheels(-2.1, 0.42, 1.06, near, 0.45);
  return m.geometry();
}

// Plain white shuttle bus. The aerial survey shows one of this length and colour; there is no photo of it, so it stays unmarked.
function busModel(near) {
  const m = new Model(), half = 4.9, axles = [-2.6, 2.95], posts = [];
  for (let x = -4.3; x < 4; x += 1.42) posts.push(x, x + 0.12);
  const xs = near ? [-half, -half + 0.12, ...posts, half - 0.5, half - 0.12, half] : [-half, -half + 0.12, half - 0.5, half];
  const hull = stations(xs, axles, 0.56, 0.47, 0.34, near, true).map(([x, low]) => {
    const d = half - Math.abs(x), k = along([[0, 0.93], [0.12, 0.985], [0.5, 1]], d), w = 1.25 * k, drop = 0.1 * (1 - Math.min(1, d / 0.12));
    return { x, p: [[low, w - 0.02], [Math.max(low + 0.02, 0.62), w], [1.38, w], [2.42, w - 0.05], [2.86 - drop, w - 0.14], [2.99 - drop, w - 0.36], [3.02 - drop, 0]] };
  });
  m.loft(hull, (i, j) => {
    const a = hull[i].x, mid = (a + hull[i + 1].x) / 2, window = !near || (a > -4.4 && !posts.some((x, k) => k % 2 === 0 && mid > x && mid < x + 0.12));
    return j === 2 && window && a > -half + 0.1 ? GLASS : BODY;
  });
  m.cap(hull[0], false, (j) => (j === 0 ? [PLASTIC, PLASTIC] : j === 1 ? [BODY, TAIL] : j === 2 ? [GLASS, BODY] : [BODY, BODY]), 0.7);
  m.cap(hull.at(-1), true, (j) => (j === 0 ? [PLASTIC, PLASTIC] : j === 1 ? [BODY, LAMP] : j === 2 ? [GLASS, GLASS] : j === 3 ? [PLASTIC, BODY] : [BODY, BODY]), 0.7);
  for (const a of axles) m.wheels(a, 0.47, 1.235, near, 0.3);
  if (near) {
    m.pair([-half + 0.4, 0.3, 0.95], [half - 0.4, 0.3, 0.95], [half - 0.4, 1.1, 0.95], [-half + 0.4, 1.1, 0.95], TYRE);
    m.boxes(half - 0.05, half + 0.2, 1.9, 2.3, 1.2, 1.32, PLASTIC);
    for (const [x0, x1] of [[3.56, 3.94], [3.98, 4.36]]) m.quad([x0, 0.45, 1.264], [x1, 0.45, 1.264], [x1, 2.36, 1.264], [x0, 2.36, 1.264], GLASS); // door on the kerb side
    m.box(-1.2, 1.2, 3.0, 3.16, -0.6, 0.6, BODY); // roof unit
  }
  return m.geometry();
}

const deckLine = () => { const m = new Model(); m.quad([-2.4, 0, 0.06], [2.4, 0, 0.06], [2.4, 0, -0.06], [-2.4, 0, -0.06], PALETTE.trim); return m.geometry(); };
const carModel = (name) => (near) => { const m = new Model(); addCar(m, CARS[name], near); return m.geometry(); };
// length, width and height are what the placement and the collision need
const size = (s) => ({ L: s.L, W: s.W, H: s.H });
export const KINDS = [
  ...Object.keys(CARS).map((name) => ({ name, ...size(CARS[name]), make: carModel(name) })),
  { name: 'police-pickup', ...size(CARS.pickup), color: POLICE, make: (near) => policeModel('pickup', near) },
  { name: 'police-suv', ...size(CARS.suv), color: POLICE, make: (near) => policeModel('suv', near) },
  { name: 'utility', L: 3.3, W: 1.6, H: 1.98, color: ORANGE, make: utilityModel },
  { name: 'cart', L: 2.4, W: 1.2, H: 1.81, color: 0x1c1e21, make: cartModel },
  { name: 'box-truck', L: 7.4, W: 2.32, H: 3.2, color: 0xd6d7d4, make: truckModel },
  { name: 'shuttle', L: 9.8, W: 2.5, H: 3.02, color: 0xd6d7d4, make: busModel },
];
const kindOf = Object.fromEntries(KINDS.map((k, i) => [k.name, i]));
const MIX = [['sedan', 33], ['crossover', 33], ['suv', 14], ['pickup', 7], ['minivan', 9], ['van', 1.5]];

// Campus vehicles: [kind, x, y, heading in degrees (0 = east, 90 = north), colour]
const SERVICE = [
  ['police-pickup', 449.6, 141.2, 25], ['police-suv', 444.1, 138.6, 25], // the drive beside Public Safety
  ['utility', 529.7, 118.1, -68], ['cart', 531.5, 113.2, -68], // east side of Central Services
  ['box-truck', 334.8, 87.9, -90], ['sedan', 330.4, 87.6, 90, 0xd6d7d4], ['sedan', 340.9, 104.2, 0, 0xd6d7d4], ['suv', 340.2, 101.2, 180, 0x26292d], ['crossover', 322.4, 86.9, 90, 0x26292d], // Trim's yard (aerial 02)
  ['shuttle', 286.2, 111, 94], // kerb strip of the Hollister lot
];

// Material for KINDS models, parked or driving.
// iLook = (colour as 0xrrggbb, slope of the ground toward +x and +z, height scale); negative paint takes the car's colour
export const vehicleMaterial = (field) => instancedMaterial(field, {
  pars: 'attribute vec3 _paint;',
  vertGLSL: `transformed.y += dot(transformed.xz - iPlace.xy, iLook.yz);
    vec3 coat = floor(mod(iLook.x / vec3(65536.0, 256.0, 1.0), 256.0)) / 255.0;
    vTint = _paint.r < 0.0 ? pow(coat, vec3(2.2)) : _paint;
    vGlow = lampLight(vTint, pool);`,
});

// ---- placement ----

export function buildVehicles(campus, collision) {
  const field = groundField(campus), rand = mulberry32(2025), items = [], parked = [], spots = [];
  const pick = (list) => { let r = rand() * list.reduce((s, [, w]) => s + w, 0); for (const [v, w] of list) if ((r -= w) < 0) return v; return list[0][0]; };

  // Stands a vehicle on the ground (or on a floor at a given height), tilted to the slope under its wheels.
  const park = (kind, x, y, heading, color, floor = null) => {
    const k = KINDS[kind], dx = Math.cos(heading), dy = Math.sin(heading), a = k.L * 0.3, b = k.W * 0.42;
    const h = (u, v) => floor ?? field.surfaceAt(x + dx * u - dy * v, y + dy * u + dx * v);
    const fl = h(a, b), fr = h(a, -b), rl = h(-a, b), rr = h(-a, -b), base = (fl + fr + rl + rr) / 4;
    const lift = (fl + fr - rl - rr) / (4 * a), roll = (fl + rl - fr - rr) / (4 * b); // rise per meter forward and to the left
    items.push({ kind, x, y, base, s: 1, rot: heading, look: [color, lift * dx - roll * dy, -(lift * dy + roll * dx), 1] });
    parked.push({ x, y });
    if (floor !== null) return; // the deck itself is solid already
    const corner = ([u, v]) => ({ x: x + (dx * u * k.L * 0.97 - dy * v * k.W) / 2, y: y + (dy * u * k.L * 0.97 + dx * v * k.W) / 2 });
    collision.addPolygon(ensureCCW([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(corner)), k.H * 0.94, base);
  };

  for (const [name, x, y, deg, color] of SERVICE) park(kindOf[name], x, y, (deg * Math.PI) / 180, color ?? KINDS[kindOf[name]].color);

  // On the deck the stalls follow the painted lines; rows without paint get their own.
  const paint = [], ca = Math.cos(DECK.turn), sa = Math.sin(DECK.turn);
  const settle = (s) => {
    const cx = s.x + s.ux * 2.6 - DECK.x, cy = s.y + s.uy * 2.6 - DECK.y, u = cx * ca + cy * sa, v = cy * ca - cx * sa, floor = s.deck.base + DECK_FLOOR;
    const cross = Math.abs(s.ux * ca + s.uy * sa) < 0.7, line = (x, y) => paint.push({ kind: KINDS.length, x: x + s.ux * 2.6, y: y + s.uy * 2.6, base: floor + 0.03, s: 1, rot: Math.atan2(s.uy, s.ux), look: [0, 0, 0, 1] });
    if (cross) { for (const e of [-0.5, 0.5]) line(s.x + s.wx * e, s.y + s.wy * e); return s; }
    const slot = (v - DECK.first) / DECK.pitch, to = (Math.floor(slot) + 0.5 - slot) * DECK.pitch, moved = { ...s, x: s.x - sa * to, y: s.y + ca * to, slot: Math.floor(slot) };
    if (!DECK.rows.some((r) => Math.abs(r - u) < 1.8)) for (const e of [-0.5, 0.5]) line(moved.x - sa * DECK.pitch * e, moved.y + ca * DECK.pitch * e);
    return moved;
  };

  // rows: as full as surveyed, with cars and gaps in small clusters
  const rows = new Map();
  for (let s of parkingStalls(campus)) {
    if (s.deck && s.open) s = settle(s);
    const key = `${campus.survey.parkingRows.indexOf(s.row)}/${s.side}`; if (!rows.has(key)) rows.set(key, []);
    if (s.slot === undefined || !rows.get(key).some((o) => o.slot === s.slot)) rows.get(key).push(s);
  }
  for (const list of rows.values()) {
    const wave = rand() * 6, scored = list.map((s) => ({ s, score: rand() + 0.35 * Math.sin(s.i * 0.7 + wave) + (s.kind === 'blue' ? 0.8 : 0) })).filter(({ s }) => s.open && s.kind !== 'hatch');
    scored.sort((p, q) => p.score - q.score);
    const work = /service/i.test(list[0].row.lot), full = Math.round(list[0].row.occupancy * scored.length);
    for (const { s } of scored.slice(full)) if (!s.deck && !work && s.kind === 'car') spots.push(s); // left empty: room for the fancy cars (js/game/cars.js)
    for (const { s } of scored.slice(0, full)) {
      const kind = kindOf[work && rand() < 0.35 ? (rand() < 0.5 ? 'van' : 'pickup') : pick(MIX)], k = KINDS[kind], back = rand() < BACKED_IN;
      const off = 0.4 + rand() * 0.3 + k.L / 2, slip = (rand() - 0.5) * 0.24, W = Math.hypot(s.wx, s.wy);
      const x = s.x + s.ux * off + (s.wx / W) * slip, y = s.y + s.uy * off + (s.wy / W) * slip;
      if (parked.length && parked.some((p, i) => i < SERVICE.length && Math.hypot(p.x - x, p.y - y) < 4.5)) continue;
      const color = kind === kindOf.van ? 0xd6d7d4 : pick(COLORS);
      park(kind, x, y, Math.atan2(-s.uy, -s.ux) + (back ? Math.PI : 0) + (rand() - 0.5) * 0.05, color, s.deck ? s.deck.base + DECK_FLOOR : null);
    }
  }

  // cars parked along a kerb: pulled over to the edge of the nearest road, all facing with the traffic on their side
  const roads = campus.roads.filter((r) => r.kind === 'road').map((r) => ({ r, pts: smoothLine(r.pts, 7) }));
  for (const o of campus.survey?.other ?? []) {
    if (!/parked parallel to the kerb/.test(o.what)) continue;
    let best = null;
    for (const { r, pts } of roads) for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], L = Math.hypot(q.x - p.x, q.y - p.y);
      if (L < 0.01) continue;
      const dx = (q.x - p.x) / L, dy = (q.y - p.y) / L, t = Math.min(L, Math.max(0, (o.x - p.x) * dx + (o.y - p.y) * dy)), cx = p.x + dx * t, cy = p.y + dy * t, d = Math.hypot(o.x - cx, o.y - cy);
      if (!best || d < best.d) best = { d, dx, dy, cx, cy, r, side: (o.x - cx) * -dy + (o.y - cy) * dx > 0 ? 1 : -1 };
    }
    if (!best || best.d > 7) continue;
    const { dx, dy, cx, cy, r, side } = best, off = side * (r.width / 2 - 1.02), x = cx - dy * off, y = cy + dx * off;
    if (parked.some((p) => Math.hypot(p.x - x, p.y - y) < 5.4)) continue;
    park(kindOf[pick(MIX.slice(0, 5))], x, y, Math.atan2(dy, dx) + (side > 0 ? Math.PI : 0), pick(COLORS));
  }

  const group = new THREE.Group();
  group.name = 'vehicles';
  if (items.length) {
    const material = vehicleMaterial(field);
    group.add(new InstanceLod('vehicles', [...KINDS.map((k) => ({ geos: [k.make(true), k.make(false)], reach: 2 })), { geos: [deckLine()], max: 130 }], [...items, ...paint], material).group);
  }
  return { group, count: items.length, spots };
}
