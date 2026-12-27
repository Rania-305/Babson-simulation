// Benches, Adirondack chairs and terrace tables, plus the paved terraces that some of them stand on.
// Spots come from the 2025 aerials and the photos in Building-refs/photos (numbers in the comments).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { PATIO } from '../map/campus.js';
import { bbox, distToPolygon, pointInPolygon } from '../map/geom.js';
import { Drape, Surface } from './drape.js';
import { FIELD_GLSL, groundField } from './ground.js';
import { instancedMaterial } from './trees.js';

// ---- painted models, shared by lamps, furniture and statues ----

export const OWN = null; // a part painted OWN takes the color of its instance, see tone()
export const tone = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b, 1]; };

// parts: [geometry, color, glow]; glow is the share of lamp light the part gives off after dark
export function model(parts) {
  const c = new THREE.Color();
  return mergeGeometries(parts.map(([geometry, color, glow = 0]) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry, n = g.attributes.position.count, paint = new Float32Array(n * 4);
    c.set(color ?? 0);
    for (let i = 0; i < n; i++) paint.set([color === OWN ? -1 : c.r, c.g, c.b, glow], i * 4);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    return g.setAttribute('_paint', new THREE.BufferAttribute(paint, 4));
  }));
}
export const box = (w, h, d, x, y, z, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z);
export const drum = (top, bottom, h, x, y, z, sides = 10) => new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y, z);

export const paintedMaterial = (field) => instancedMaterial(field, {
  pars: 'attribute vec4 _paint;',
  vertGLSL: `vTint = _paint.r < 0.0 ? iLook.xyz : _paint.rgb;
    vGlow = lampLight(vTint, pool) + _paint.a * (uLampColor + 0.35) * 1.5 * uLampGlow;`,
});

// Rotation that turns a model's front (+z) to the map direction (fx, fy).
export const facing = (fx, fy) => Math.atan2(fx, -fy);

// ---- models: x along the seat, +z in front, y up ----

const DARK = PALETTE.shutter;

function gardenBench() { // 28/06: all wood, upright slats under a flat rail
  const parts = [];
  for (const z of [-0.18, 0, 0.18]) parts.push([box(1.6, 0.04, 0.15, 0, 0.44, z), OWN]);
  parts.push([box(1.7, 0.09, 0.05, 0, 0.88, -0.36), OWN], [box(1.6, 0.07, 0.04, 0, 0.53, -0.29), OWN], [box(1.6, 0.1, 0.04, 0, 0.36, 0.25), OWN]);
  for (let i = -6; i <= 6; i++) parts.push([box(0.06, 0.32, 0.03, i * 0.12, 0.7, -0.325, -0.2), OWN]);
  for (const x of [-0.82, 0.82]) parts.push([box(0.08, 0.64, 0.08, x, 0.32, 0.25), OWN], [box(0.08, 0.92, 0.08, x, 0.46, -0.3, -0.1), OWN], [box(0.1, 0.045, 0.66, x, 0.65, -0.02), OWN]);
  return model(parts);
}

function ironBench() { // 33a/02: black frame, brown slats lengthwise
  const wood = 0x5a3a29, parts = [];
  for (const z of [-0.17, 0, 0.17]) parts.push([box(1.8, 0.045, 0.14, 0, 0.45, z), wood]);
  for (const [y, z] of [[0.6, -0.265], [0.74, -0.295], [0.88, -0.325]]) parts.push([box(1.8, 0.11, 0.04, 0, y, z, -0.2), wood]);
  for (const x of [-0.84, 0.84]) {
    parts.push([box(0.06, 0.66, 0.06, x, 0.33, 0.2), DARK], [box(0.06, 0.96, 0.06, x, 0.46, -0.28, -0.14), DARK]);
    parts.push([box(0.06, 0.05, 0.5, x, 0.41, -0.03), DARK], [box(0.08, 0.05, 0.54, x, 0.67, -0.03), DARK]);
  }
  return model(parts);
}
const benchFar = (wood, frame) => model([[box(1.7, 0.05, 0.52, 0, 0.44, 0), wood], [box(1.7, 0.36, 0.05, 0, 0.72, -0.31, -0.2), wood],
  ...[-0.8, 0.8].flatMap((x) => [[box(0.07, 0.65, 0.07, x, 0.32, 0.22), frame], [box(0.07, 0.6, 0.07, x, 0.3, -0.28), frame], [box(0.08, 0.05, 0.55, x, 0.65, -0.02), frame]])]);

// general/06 and 25: a 2.2 m piece of a long concrete block, slats across the top, a strip light under the edge;
// it reaches 0.7 m into the ground, so that a long bench stays level on a slope
const block = (far) => {
  const parts = [[box(2.21, 1.15, 0.52, 0, -0.145, 0), 0xa9aaa8], [box(2.2, 0.03, 0.56, 0, 0.415, 0), 0xe0c79a, 0.55]];
  if (far) parts.push([box(2.2, 0.06, 0.62, 0, 0.46, 0), 0x8d6a4c]);
  else for (let i = 0; i < 18; i++) parts.push([box(0.09, 0.06, 0.62, (i - 8.5) * 0.122, 0.46, 0), i % 3 ? 0x8d6a4c : 0x7b5b41]);
  return model(parts);
};

function adirondack(far) { // general/16 and 21
  const parts = [[box(0.56, 0.035, 0.6, 0, 0.32, 0.04, 0.18), OWN]];
  const slats = far ? [[0, 0.6, 0.78]] : [-2, -1, 0, 1, 2].map((i) => [i, 0.11, 0.8 - 0.05 * i * i]);
  for (const [i, w, h] of slats) parts.push([new THREE.BoxGeometry(w, h, 0.03).translate(0, h / 2, 0).rotateZ(-i * 0.045).rotateX(-0.44).translate(i * 0.12, 0.24, -0.2), OWN]);
  for (const x of [-0.35, 0.35]) parts.push([box(0.13, 0.035, 0.74, x, 0.55, 0), OWN], [box(0.05, 0.54, 0.1, x * 0.95, 0.27, 0.3), OWN], [box(0.04, 0.1, 0.85, x * 0.85, 0.16, -0.1, -0.22), OWN]);
  return model(parts);
}

function table(umbrella, far) { // 25/04; the top has the instance's color
  const parts = [[drum(0.5, 0.5, 0.05, 0, 0.73, 0, far ? 8 : 14), OWN], [drum(0.04, 0.04, 0.7, 0, 0.35, 0, 6), DARK], [drum(0.26, 0.28, 0.04, 0, 0.02, 0, 10), DARK]];
  for (let k = 0; k < 4; k++) {
    const seat = [box(0.44, 0.04, 0.42, 0, 0.45, 0.86), box(0.44, 0.4, 0.035, 0, 0.7, 1.07, 0.12)];
    if (!far) for (const [x, z] of [[-0.2, 0.68], [0.2, 0.68], [-0.2, 1.05], [0.2, 1.05]]) seat.push(box(0.035, 0.45, 0.035, x, 0.225, z));
    for (const g of seat) parts.push([g.rotateY(k * Math.PI / 2 + 0.3), DARK]);
  }
  if (umbrella) {
    parts.push([drum(0.03, 0.03, 1.9, 0, 1.65, 0, 6), DARK], [new THREE.ConeGeometry(1.35, 0.55, 8).translate(0, 2.4, 0), 0x1f6b58], [drum(1.35, 1.32, 0.12, 0, 2.07, 0, 8), 0x1a5a4a]);
  }
  return model(parts);
}

// Kinds for InstanceLod, in the order of KIND.
export const KIND = { garden: 0, iron: 1, block: 2, chair: 3, table: 4, umbrella: 5 };
export const seatKinds = (max) => [
  { geos: [gardenBench(), benchFar(OWN, OWN)], max }, { geos: [ironBench(), benchFar(0x5a3a29, DARK)], max }, { geos: [block(false), block(true)], max: max * 1.4 },
  { geos: [adirondack(false), adirondack(true)], max }, { geos: [table(false, false), table(false, true)], max }, { geos: [table(true, false), table(true, true)], reach: 1.4, max: max * 1.8 },
];

export const TEAK = 0xc9976a, WEATHERED = 0xa39c86, STAINED = 0x3b2e26; // 28/06, general/03, 15/01
const WHITE = 0xe6e4df, ORANGE = 0xb5622f, LIME = 0x9dbb4a, MIX = [0xc8202b, 0xe8642a, 0xe8cf3a, 0x8fb23a, 0x2456b8, 0x2f9fb0, 0x9a978f];

// ---- terraces the map data lacks, outlined on the 2025 aerials ----

const CONCRETE = 0, PAVER = 1, CLAY = 2, STONE = 3, AGGREGATE = 4, BORDER = 5;

// Reynolds, 25/05 and 25/10: tan aggregate up to the glass, a pale stone border and strips of it across the paving
function reynoldsPatio() {
  const N = 60, BAYS = 5, WIDE = 0.7, HALF = 0.2, name = 'reynolds';
  const line = (pts) => new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const outer = line(PATIO.edge), wall = new THREE.CurvePath();
  PATIO.wall.forEach(([x, y], i) => { if (i) wall.add(new THREE.LineCurve3(new THREE.Vector3(...PATIO.wall[i - 1], 0), new THREE.Vector3(x, y, 0))); });
  const rows = (t) => { // the points across the patio at t: outer edge, inside of the border, glass
    const a = outer.getPointAt(t), c = wall.getPointAt(t), b = a.clone().lerp(c, Math.min(0.5, WIDE / a.distanceTo(c)));
    return [a, b, c].map(({ x, y }) => [x, y]);
  };
  const part = (look, from, to, i, j) => { // between t = from and to, from line i to line j
    const n = Math.max(1, Math.round((to - from) * N)), at = Array.from({ length: n + 1 }, (_, k) => rows(from + ((to - from) * k) / n));
    return { name, look, pts: [...at.map((r) => r[i]), ...at.reverse().map((r) => r[j])] };
  };
  const half = HALF / outer.getLength(), out = [];
  for (let k = 0; k < BAYS; k++) {
    const from = k / BAYS + (k ? half : 0), to = (k + 1) / BAYS - (k < BAYS - 1 ? half : 0);
    out.push(part(BORDER, from, to, 0, 1), part(AGGREGATE, from, to, 1, 2));
    if (k) out.push(part(BORDER, k / BAYS - half, k / BAYS + half, 0, 2));
  }
  return out;
}
const TERRACES = [
  ...reynoldsPatio(),
  { name: 'cruickshank', look: STONE, pts: [[329, 361.4], [331, 359.4], [334.5, 358.2], [339, 360], [341.3, 362.5], [341.5, 365.5], [339.5, 368], [336.6, 368.6], [333.4, 366]] }, // aerial/18
  { name: 'recreation', look: CONCRETE, pts: [[-190.5, 349.6], [-190.5, 343.6], [-187, 343.6], [-184.4, 339.6], [-167.5, 339.6], [-167.5, 352.6], [-173.8, 352.6], [-173.8, 349.6]] }, // aerial/09
  // aerial/04: grey triangles beside the quad walk, each with a bench
  { name: 'quad', look: STONE, pts: [[149.6, 386], [153.6, 389.4], [154.6, 382.4]] },
  { name: 'quad', look: STONE, pts: [[153, 358.4], [156.6, 361.8], [156.8, 355]] },
  { name: 'quad', look: STONE, pts: [[162.8, 348], [158.8, 351.6], [159, 344.4]] },
  { name: 'infield', look: CLAY, pts: [[-81.7, -12.5], [-76.5, -9], [-73.5, -2], [-68, 4.5], [-62, 7.7], [-56.5, 8.6], [-50.5, 7.6], [-44.5, 4], [-39.5, -2], [-37, -7.5], [-32.2, -10.5], [-45.5, -25.5], [-52, -28.5], [-60.5, -28.5], [-65.5, -26.5]] }, // aerial/15
];
const LIFT = 0.035; // walkers follow the terrain, so a terrace stays too thin to swallow a shoe
const PAVED = 1; // the mask's value under a terrace: no grass, but unlike 0 it can be told from a walk

const LAID = new WeakMap();

// Paves the terraces into the ground field, once. Anything planted afterwards keeps off them.
export function layTerraces(campus) {
  if (LAID.has(campus)) return LAID.get(campus);
  const field = groundField(campus);
  const list = TERRACES.map((t) => ({ ...t, pts: t.pts.map(([x, y]) => ({ x, y })) }));

  const tex = field.uniforms.uGMask.value, { data, width: w, height: h } = tex.image, r = field.uniforms.uGRect.value;
  for (const t of list) {
    const b = bbox(t.pts), i = (x) => (x - r.x) * w / r.z, j = (y) => (y - r.y) * h / r.w;
    for (let v = Math.floor(j(b.minY)) - 1; v <= j(b.maxY) + 1; v++) for (let u = Math.floor(i(b.minX)) - 1; u <= i(b.maxX) + 1; u++) {
      const k = v * w + u;
      if (data[k] > PAVED && distToPolygon(r.x + (u + 0.5) * r.z / w, r.y + (v + 0.5) * r.w / h, t.pts) < 0.3) data[k] = PAVED;
    }
  }
  tex.needsUpdate = true;
  LAID.set(campus, list);
  return list;
}
// Surveyed block benches, {x, y, x1, y1, x2, y2}; lamps keep off them.
export const slabs = (campus) => (campus.survey?.seating ?? []).filter((s) => s.x2 !== undefined && /slab bench/.test(s.what));

export const onTerrace = (field, x, y) => { const g = field.grassAt(x, y); return g > 0 && g < 0.01; };
export const terraceLift = LIFT;

export function terraceMeshes(campus) {
  const field = groundField(campus), surface = new Surface(new Drape(campus.terrain), { lift: LIFT });
  for (const t of layTerraces(campus)) surface.shape(t.pts, t.look);
  const mat = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -32 }), c = (hex) => { const k = new THREE.Color(hex); return `vec3(${k.r.toFixed(4)}, ${k.g.toFixed(4)}, ${k.b.toFixed(4)})`; };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aWalk; varying vec3 vPad;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPad = vec3(position.x, -position.z, aWalk.y);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPad;\n${FIELD_GLSL}`)
      .replace('#include <map_fragment>', `vec2 map = vPad.xy; float fine = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition));
        vec3 pad = vPad.z < 0.5 ? ${c(PALETTE.concrete)} : vPad.z < 1.5 ? ${c(0xa39a8b)} : vPad.z < 2.5 ? ${c(0xb08a6c)} : vPad.z < 3.5 ? ${c(0xb3aca2)} : vPad.z < 4.5 ? ${c(0xb9a27f)} : ${c(0xc4bdb1)};
        bool seamless = (vPad.z > 1.5 && vPad.z < 2.5) || (vPad.z > 3.5 && vPad.z < 4.5);
        vec2 size = vPad.z < 0.5 ? vec2(1.5) : vec2(0.6, 0.3), q = map / size;
        if (vPad.z > 0.5) q.x += 0.5 * mod(floor(q.y), 2.0);
        vec2 f = abs(fract(q) - 0.5) * size; float joint = step(min(size.x * 0.5 - f.x, size.y * 0.5 - f.y), 0.03);
        pad *= 0.92 + 0.13 * gNoise(map / 3.0) + fine * 0.08 * (gNoise(map * 6.0) - 0.5);
        if (!seamless) pad *= 1.0 + fine * (0.14 * (gHash(floor(q)) - 0.5) - 0.2 * joint);
        diffuseColor.rgb = pad;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight(diffuseColor.rgb, gLand(map).b);');
  };
  mat.customProgramCacheKey = () => 'terrace';
  return surface.meshes(mat, 'terraces', { walk: true });
}

// ---- seats with a known place; furniture.js adds the benches along the walks ----

// site: { settle, seat } from furniture.js. settle() finds the free ground nearest to a wish, seat() puts something there.
export function placeSeating(campus, site) {
  const { settle, seat } = site, count = { benches: 0, slabs: 0, chairs: 0, tables: 0 }, field = groundField(campus);
  const terrace = (name) => layTerraces(campus).filter((t) => t.name === name);
  const paved = (x, y) => onTerrace(field, x, y);
  const bench = (kind, color, x, y, fx, fy, options = {}) => {
    const w = kind === KIND.block ? 2.2 : 1.9, p = settle(x, y, fx, fy, w, 0.8, { reach: 6, ...options });
    if (p) { seat(kind, p, fx, fy, w, 0.65, kind === KIND.block ? 0.5 : 0.85, color); count.benches++; }
    return p;
  };
  const chairs = (colors, x, y, fx, fy, options) => { // a row, side by side
    const n = colors.length, L = Math.hypot(fx, fy), p = settle(x, y, fx, fy, n * 1.05, 1, { reach: 12, tilt: 0.3, ...options });
    fx /= L; fy /= L;
    if (p) colors.forEach((c, i) => { const o = (i - (n - 1) / 2) * 1.05; seat(KIND.chair, { x: p.x - fy * o, y: p.y + fx * o }, fx, fy, 0.75, 0.8, 0.9, c); count.chairs++; });
  };

  // Babson Commons, street entrance (28/01, 28/06): two on each side, facing across the approach
  for (const [x, y, side] of [[62.5, 309, 1], [64.5, 311, 1], [73, 299, -1], [75, 301, -1]]) bench(KIND.garden, TEAK, x, y, 0.72 * side, -0.69 * side, { reach: 8, tilt: 0.3, room: 0.2 });
  // the quad's grey triangles
  for (const t of terrace('quad')) {
    const c = t.pts.reduce((o, p) => ({ x: o.x + p.x / 3, y: o.y + p.y / 3 }), { x: 0, y: 0 }), far = t.pts[0]; // pts[0] is the corner away from the walk
    bench(KIND.garden, WEATHERED, c.x, c.y, Math.sign(c.x - far.x), 0, { reach: 2, on: paved, tilt: 0.2 });
  }
  for (const [x, y, fx, fy] of [[70, 9, -0.7, 0.7], [66.5, 5.5, -0.7, 0.7]]) bench(KIND.garden, STAINED, x, y, fx, fy, { reach: 9 }); // Coleman, 15/01

  // Tomasso Quad: the straight slabs of the survey. The walks of the map run up to 4 m off, so a slab may step aside.
  const open = (x, y) => field.grassAt(x, y) >= 0.5;
  for (const s of slabs(campus)) {
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1), dx = (s.x2 - s.x1) / L, dy = (s.y2 - s.y1) / L, n = Math.max(1, Math.round(L / 2.2));
    let at = [];
    for (const side of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3, 3.5, -3.5, 4, -4]) {
      const free = Array.from({ length: n }, (_, i) => { const o = (i - (n - 1) / 2) * 2.2; return { x: s.x + dx * o - dy * side, y: s.y + dy * o + dx * side }; })
        .filter((p) => settle(p.x, p.y, dy, -dx, 2.2, 0.65, { reach: 0, tilt: 0.6, room: 0, on: open }));
      if (free.length > at.length) at = free;
      if (at.length === n) break;
    }
    if (!at.length) continue;
    const under = at.flatMap((p) => [-1.1, 1.1].map((o) => campus.terrain.heightAt(p.x + dx * o, p.y + dy * o))), level = Math.max(...under) - 0.12;
    const flat = level - Math.min(...under) < 0.6; // one level top, or steps where the slope is too long
    for (const p of at) seat(KIND.block, p, dy, -dx, 2.2, 0.65, 0.5, 0, flat ? level : undefined);
    count.benches++; count.slabs++;
  }

  // Adirondacks: rows on the quad (general/01, 54/07), by the recreation center doors (general/21, aerial/09)
  chairs([ORANGE, ORANGE, ORANGE, ORANGE], 178, 335, 0.6, 0.8);
  chairs([WHITE, WHITE, WHITE, WHITE], 203, 361, -0.7, -0.7);
  chairs([ORANGE, WHITE, ORANGE, WHITE], 192, 349, 0.7, 0.7);
  chairs([WHITE, WHITE, WHITE, WHITE], -170.5, 350.4, 0, -1, { on: paved, reach: 3 });
  chairs([WHITE, WHITE, WHITE], -178.5, 340.9, 0, -1, { on: paved, reach: 4 });
  for (let i = 0; i < 13; i++) { // general/16: a loose ring on the round plaza by the Greek halls, open to one side
    const a = 0.9 + (i / 14) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), p = settle(159 + c * 3.1, 113 + s * 3.1, -c, -s, 0.75, 0.8, { reach: 0, on: (x, y) => field.grassAt(x, y) === 0, tilt: 0.4, room: 0 });
    if (p) { seat(KIND.chair, p, -c, -s, 0.75, 0.8, 0.9, MIX[(i * 3) % MIX.length]); count.chairs++; }
  }

  // 25/10: lime ones on the lawn below the patio of Reynolds; their exact places are a guess
  for (const [x, y, fx, fy] of [[163.2, 147.6, 1, -0.4], [164.2, 144.9, 0.5, 1], [166, 147.8, -1, -0.5], [165.7, 145.4, -0.8, 0.8], [160.2, 148.4, 1, 0.1]]) chairs([LIME], x, y, fx, fy, { reach: 3, room: 0.1 });

  const tables = (list, kind, color, room) => { for (const [x, y] of list) { // everything within reach of a table is solid, chairs included
    const p = settle(x, y, 0, -1, 2, 2, { reach: 1, on: paved, tilt: 0.35, room });
    if (p) { seat(typeof kind === 'function' ? kind(count.tables) : kind, p, 0.3 * (count.tables % 5), -1, 2, 2, 0.8, color); count.tables++; }
  } };
  tables((campus.survey?.seating ?? []).filter((s) => /round table/.test(s.what)).map((s) => [s.x, s.y]), KIND.table, WHITE, 0.1);
  // Reynolds, 25/05: two loose rows along the glass, clear of the door
  tables([[178.7, 166.5], [173, 160.7], [174.6, 158.2], [170.9, 156.6], [172.9, 154.6], [170.2, 152.4], [172.4, 150.3], [170.3, 148.2], [171.7, 145.7]], KIND.umbrella, 0x24282a, 0.1);
  return count;
}
