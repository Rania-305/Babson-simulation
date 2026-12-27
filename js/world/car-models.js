// The fancy cars the player can drive: original designs built in code, with turning wheels and working lights.
// Axes: +z forward, y up, +x to the driver's left (the same as the student). The origin is on the ground midway between the axles.
//
// Bodies are smooth hulls stretched over a few lines that run the length of the car. Windows, intakes and wheel arches
// are cut out of the hull along drawn outlines, and seams, trim and light strips are laid onto it. Everything is
// symmetric, so only the left half is worked out and then mirrored.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { daylight } from './daylight.js';

const { lerp, clamp } = THREE.MathUtils;

// ---- finishes ----

const GLOW = { none: 0, head: 1, tail: 2, mesh: 3 }; // what the shader adds; mesh = fine grille wire
// [colour, mirror strength seen head-on, roughness, metal, glow]; null = the paint of the single car
const LOOK = {
  paint: [null, 0.09, 0.03, 0.3],
  glass: [0x0a0e13, 0.085, 0.02, 0],
  gloss: [0x0b0c0e, 0.05, 0.05, 0], // black trim and carbon panels
  matte: [0x101113, 0.012, 0.7, 0],
  dark: [0x050506, 0, 1, 0], // inside of openings
  mesh: [0x060607, 0.02, 0.6, 0, GLOW.mesh],
  seam: [0x070708, 0.01, 0.8, 0],
  chrome: [0xd4d8db, 0.3, 0.06, 0.8],
  satin: [0x8f959b, 0.12, 0.35, 0.6],
  alloy: [0xb4b9be, 0.12, 0.2, 0.55],
  smoke: [0x34383d, 0.1, 0.2, 0.5], // dark alloy
  disc: [0x6f7478, 0.06, 0.4, 0.55],
  rubber: [0x121314, 0.012, 0.8, 0],
  red: [0xb3140f, 0.05, 0.15, 0], yellow: [0xe0a80c, 0.05, 0.15, 0], blue: [0x1666b8, 0.05, 0.15, 0], bronze: [0x9a6a3a, 0.08, 0.2, 0.5],
  leather: [0x8a4a26, 0.02, 0.6, 0], stitch: [0xc9b08a, 0.01, 0.8, 0], cabin: [0x17181b, 0.015, 0.6, 0],
  plate: [0xc9cac4, 0.03, 0.4, 0],
  head: [0xdfe6ea, 0.08, 0.1, 0.1, GLOW.head],
  tail: [0x7a0f0d, 0.07, 0.1, 0, GLOW.tail],
};

// What a glossy surface mirrors: the sky of the hour, a line of trees and the ground. No environment map is needed.
const PAINT_GLSL = /* glsl */ `
uniform vec3 uTop, uHorizon, uPaint; uniform vec2 uGlow; uniform float uNight, uLamps;
varying vec4 vCoat, vLook; varying vec3 vPart;
vec3 mirrored(vec3 r, float rough) {
  float turn = atan(r.x, r.z), day = 1.0 - uNight, soft = 0.02 + 0.5 * rough;
  vec3 sky = mix(uHorizon, uTop, smoothstep(0.0, 0.75, r.y));
  vec2 p = r.xz / (max(r.y, 0.0) + 0.35);
  float cloud = sin(p.x * 2.3 + sin(p.y * 1.7)) * sin(p.y * 2.9 + 1.3 * sin(p.x * 1.1));
  sky += vec3(0.5) * day * smoothstep(0.0, 0.9, cloud) * smoothstep(0.1, 0.45, r.y) * (1.0 - rough);
  // street lamps draw warm streaks at night
  float lamp = pow(abs(cos(turn * 3.5 + 0.6)), 40.0) * smoothstep(0.1, 0.2, r.y) * smoothstep(0.55, 0.25, r.y);
  sky += vec3(1.0, 0.72, 0.42) * uLamps * lamp * 0.75 * (1.0 - rough);
  float trees = 0.09 + 0.035 * sin(turn * 7.0) + 0.02 * sin(turn * 17.0 + 1.0);
  vec3 c = mix(uHorizon * vec3(0.13, 0.16, 0.12), sky, smoothstep(trees - soft, trees + soft, r.y));
  return mix(uHorizon * vec3(0.27, 0.27, 0.24), c, smoothstep(-0.03 - soft, soft - 0.03, r.y));
}`;

const materials = new Map(); // shared by all cars of one colour that show the same lights
// state: 'off' parked, 'on' running lights, 'brake'
const GLOWS = { off: [0, 0], on: [1, 1], brake: [1, 2.6], offBrake: [0, 2.6] };
function carMaterial(color, state = 'on', clear = false) {
  const key = `${color}:${state}:${clear}`;
  if (materials.has(key)) return materials.get(key);
  const material = new THREE.MeshPhongMaterial(clear ? { transparent: true, depthWrite: false, side: THREE.DoubleSide } : {});
  const uniforms = {
    uTop: daylight.top, uHorizon: daylight.horizon, uNight: daylight.night, uLamps: daylight.lampGlow,
    uPaint: { value: new THREE.Color(color) }, uGlow: { value: new THREE.Vector2(...GLOWS[state]) },
  };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 _coat, _look; varying vec4 vCoat, vLook; varying vec3 vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoat = vec4(pow(_coat.rgb, vec3(2.2)), _coat.a); vLook = _look; vPart = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT_GLSL}`)
      .replace('#include <color_fragment>', `vec3 coat = mix(vCoat.rgb, uPaint, vCoat.a);
        int glow = int(vLook.a * 255.0 + 0.5);
        if (glow == ${GLOW.mesh}) { // wire mesh, fading to an even tone far away
          vec2 g = vec2(vPart.x + vPart.y, vPart.x - vPart.y) * 26.0, f = abs(fract(g) - 0.5);
          float wide = max(fwidth(g.x), fwidth(g.y));
          coat += vec3(0.075) * mix(smoothstep(0.34, 0.42, max(f.x, f.y)), 0.3, smoothstep(0.15, 0.6, wide));
        }
        diffuseColor.rgb = coat * (1.0 - vLook.b);`)
      .replace('#include <lights_phong_fragment>', `#include <lights_phong_fragment>
        material.specularColor = mix(vec3(vLook.r), coat, vLook.b);
        material.specularShininess = mix(500.0, 12.0, sqrt(vLook.g));
        material.specularStrength = 1.0 - vLook.g;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 eye = normalize(vViewPosition), bounce = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
        float edge = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 5.0);
        float mirror = vLook.r + (0.75 - vLook.r) * edge * (1.0 - vLook.g) * step(0.001, vLook.r);
        reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.8));
        // a sharp reflection in the lacquer over a soft, coloured one in the metal flakes
        reflectedLight.indirectSpecular += mirrored(bounce, vLook.g) * mirror + coat * mirrored(bounce, max(vLook.g, 0.35)) * vLook.b;`)
      .replace('#include <opaque_fragment>', `// sunlit paint stays under the day bloom threshold; only the lamps may glow
        outgoingLight *= min(1.0, mix(1.15, 0.8, uNight) / max(0.001, max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b))));
        if (glow == ${GLOW.head}) outgoingLight += vec3(0.86, 0.94, 1.0) * uGlow.x * mix(0.55, 2.3, uNight);
        if (glow == ${GLOW.tail}) outgoingLight += vec3(1.0, 0.035, 0.02) * uGlow.y * mix(0.42, 1.25, uNight);
        ${clear ? 'diffuseColor.a = clamp(0.16 + 1.2 * edge, 0.0, 0.8);' : ''}
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `car:${clear}`;
  materials.set(key, material);
  return material;
}

// ---- curves and outlines ----

// Smooth line through [[at, value], ...] without overshoot (monotone cubic)
function curve(points) {
  if (typeof points === 'number') return () => points;
  const n = points.length, slope = [], tangent = [];
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  for (let i = 0; i < n; i++) {
    const a = slope[Math.max(0, i - 1)], b = slope[Math.min(n - 2, i)];
    tangent.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  }
  return (x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (points[i + 1][0] < x) i++;
    const h = points[i + 1][0] - points[i][0], t = (x - points[i][0]) / h, u = 1 - t;
    return u * u * (1 + 2 * t) * points[i][1] + t * t * (3 - 2 * t) * points[i + 1][1] + h * t * u * (u * tangent[i] - t * tangent[i + 1]);
  };
}
const bump = (x, at, wide) => Math.exp(-(((x - at) / wide) ** 2));

// Closed outline with its corners rounded by about r
function rounded(points, r = 0.04) {
  const out = [], n = points.length;
  points.forEach((p, i) => {
    const a = points[(i + n - 1) % n], b = points[(i + 1) % n];
    const cut = (q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]), t = Math.min(0.48, r / d); return [lerp(p[0], q[0], t), lerp(p[1], q[1], t)]; };
    const s = cut(a), e = cut(b);
    for (let k = 0; k <= 5; k++) { const t = k / 5, u = 1 - t; out.push([0, 1].map((c) => u * u * s[c] + 2 * u * t * p[c] + t * t * e[c])); }
  });
  return out;
}
// Signed distance to an outline, negative inside
const inside = (loop) => (x, y) => {
  let best = Infinity, sign = 1;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[j], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1), 0, 1);
    best = Math.min(best, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) sign = -sign;
  }
  return sign * Math.sqrt(best);
};
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;

// The flat drawings are made on: which two coordinates they use, and the axis and direction they look along
const VIEW = { side: { a: 2, b: 1, axis: 0, sign: 1 }, front: { a: 0, b: 1, axis: 2, sign: 1 }, rear: { a: 0, b: 1, axis: 2, sign: -1 }, top: { a: 0, b: 2, axis: 1, sign: 1 } };

// ---- hulls ----

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const blend = (a, b, t) => ({ p: a.p.map((v, i) => lerp(v, b.p[i], t)), n: unit(a.n.map((v, i) => lerp(v, b.n[i], t))), s: lerp(a.s, b.s, t), u: lerp(a.u, b.u, t) });

// Points along a cross section: smooth through its corners, `fine` steps between two of them
function section(points, fine = 5) {
  const at = (i) => points[clamp(i, 0, points.length - 1)], out = [];
  const tangent = (i) => {
    if (i === 0) return sub([...at(1), 0], [...at(0), 0]).map((v) => v / Math.hypot(at(1)[0] - at(0)[0], at(1)[1] - at(0)[1]));
    if (i === points.length - 1) return [-1, 0]; // flat across the middle of the car
    const [p, q, r] = [at(i - 1), at(i), at(i + 1)], a = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6, b = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1e-6;
    return [0, 1].map((c) => ((q[c] - p[c]) / a) * (b / (a + b)) + ((r[c] - q[c]) / b) * (a / (a + b)));
  };
  for (let i = 0; i < points.length - 1; i++) {
    const p = at(i), q = at(i + 1), d = Math.hypot(q[0] - p[0], q[1] - p[1]), m = tangent(i), k = tangent(i + 1);
    for (let j = i ? 1 : 0; j <= fine; j++) {
      const t = j / fine, u = 1 - t;
      out.push([...[0, 1].map((c) => u * u * (1 + 2 * t) * p[c] + t * t * (3 - 2 * t) * q[c] + d * t * u * (u * m[c] - t * k[c])), i + t]);
    }
  }
  return out;
}

// Left half of a hull. rows: [[x, y, z], ...] from the sill up to the middle of the top, one per station from rear to front.
// Every corner keeps s (position across, counted in lines) and u (station along the car) for later cuts.
class Hull {
  constructor(rows, look = 'paint') {
    this.tris = [];
    const I = rows.length - 1, J = rows[0].length - 1, faces = [];
    const at = (i, j) => (j > J ? [-rows[i][2 * J - j].p[0], rows[i][2 * J - j].p[1], rows[i][2 * J - j].p[2]] : rows[i][j].p);
    for (let i = 0; i < I; i++) for (let j = 0; j <= J; j++) faces.push(cross(sub(at(i + 1, j + 1), at(i, j)), sub(at(i + 1, j), at(i, j + 1))));
    const face = (i, j) => (i < 0 || i >= I || j < 0 ? null : faces[i * (J + 1) + j]);
    // corner normal: average of the faces around it that do not meet this one at a sharp edge
    const normal = (i, j, ci, cj) => {
      const own = unit(face(i, j)), sum = [0, 0, 0];
      for (const a of [ci - 1, ci]) for (const b of [cj - 1, cj]) {
        const f = face(a, b);
        if (f && dot(unit(f), own) > 0.8) for (let k = 0; k < 3; k++) sum[k] += f[k];
      }
      return unit(sum);
    };
    for (let i = 0; i < I; i++) for (let j = 0; j < J; j++) {
      if (Math.hypot(...face(i, j)) < 1e-9) continue;
      const v = (ci, cj) => ({ ...rows[ci][cj], n: normal(i, j, ci, cj) });
      const a = v(i, j), b = v(i, j + 1), c = v(i + 1, j + 1), d = v(i + 1, j);
      this.tris.push({ v: [a, b, c], look }, { v: [a, c, d], look });
    }
    this.skin = this.tris; // the whole surface before any cuts, for laying things on it
  }

  // Repaints the part where field(corner) < 0. With `depth` (a vector, or a function giving the new place) that part also sinks in and gets side walls;
  // `drop` leaves it open. Only surfaces that still look like `on` are cut.
  cut(field, { look, depth = null, wall = look, on = ['paint'], where = null, drop = false }) {
    const out = [], sink = (v) => (depth ? { ...v, p: typeof depth === 'function' ? depth(v) : v.p.map((c, i) => c + depth[i]) } : v);
    for (const t of this.tris) {
      if (!on.includes(t.look) || (where && !where(t.v[0]))) { out.push(t); continue; }
      const f = t.v.map(field), within = f.filter((d) => d < 0).length;
      const keep = (...v) => { if (!drop) out.push({ v: v.map(sink), look }); };
      if (!within) { out.push(t); continue; }
      if (within === 3) { keep(...t.v); continue; }
      const k = f.findIndex((d) => (d < 0) === (within === 1)); // the corner alone on its side
      const [a, b, c] = [t.v[k], t.v[(k + 1) % 3], t.v[(k + 2) % 3]], fa = f[k], fb = f[(k + 1) % 3], fc = f[(k + 2) % 3];
      const p = blend(a, b, fa / (fa - fb)), q = blend(a, c, fa / (fa - fc));
      if (within === 1) { keep(a, p, q); out.push({ v: [p, b, c], look: t.look }, { v: [p, c, q], look: t.look }); }
      else { out.push({ v: [a, p, q], look: t.look }); keep(p, b, c); keep(p, c, q); }
      if (!depth) continue;
      // wall along the edge, facing into the opening
      const mid = within === 1 ? a.p : b.p, P = sink(p), Q = sink(q);
      let n = unit(cross(sub(q.p, p.p), sub(P.p, p.p)));
      const flip = dot(n, sub(mid, p.p)) < 0;
      if (flip) n = n.map((x) => -x);
      const w = [p, q, Q, P].map((v) => ({ ...v, n })), o = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      out.push({ v: [w[o[0]], w[o[1]], w[o[2]]], look: wall }, { v: [w[o[3]], w[o[4]], w[o[5]]], look: wall });
    }
    this.tris = out;
  }
}

// ---- collecting the parts of a model ----

const M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
class Parts {
  constructor() { this.pos = []; this.nor = []; this.coat = []; this.look = []; this.skins = []; }
  tri(v, look, mirror = false) {
    const [color, shine, rough, metal, glow = 0] = LOOK[look], s = mirror ? -1 : 1, c = new THREE.Color(color ?? 0xffffff).convertLinearToSRGB();
    const paint = [c.r * 255, c.g * 255, c.b * 255, color === null ? 255 : 0], finish = [shine * 255, rough * 255, metal * 255, glow];
    for (const { p, n } of mirror ? [v[0], v[2], v[1]] : v) { this.pos.push(s * p[0], p[1], p[2]); this.nor.push(s * n[0], n[1], n[2]); this.coat.push(...paint); this.look.push(...finish); }
  }
  hull(h) { for (const t of h.tris) { this.tri(t.v, t.look); this.tri(t.v, t.look, true); } }
  // any three.js geometry; both: also mirrored to the right side
  add(geo, look, both = false) {
    const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal;
    const at = (i) => ({ p: [p.getX(i), p.getY(i), p.getZ(i)], n: [n.getX(i), n.getY(i), n.getZ(i)] });
    for (let i = 0; i < p.count; i += 3) { const v = [at(i), at(i + 1), at(i + 2)]; this.tri(v, look); if (both) this.tri(v, look, true); }
  }
  box(w, h, d, x, y, z, look, both = false, [rx, ry, rz] = [0, 0, 0]) {
    this.add(new THREE.BoxGeometry(w, h, d).applyMatrix4(M.makeRotationFromEuler(new THREE.Euler(rx, ry, rz))).translate(x, y, z), look, both);
  }
  // soft box: 1 = ellipsoid, toward 0 = sharp box
  pillow(w, h, d, x, y, z, look, both = false, tilt = 0, soft = 0.45) {
    const g = new THREE.SphereGeometry(1, 20, 14), p = g.attributes.position, f = (v, size) => Math.sign(v) * Math.abs(v) ** soft * size * 0.5;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, f(p.getX(i), w), f(p.getY(i), h), f(p.getZ(i), d));
    g.computeVertexNormals();
    this.add(g.rotateX(tilt).translate(x, y, z), look, both);
  }
  // round bar from a to b
  tube(a, b, r, look, both = false, sides = 10, r2 = r) {
    const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), length = way.length();
    this.add(new THREE.CylinderGeometry(r2, r, length, sides).translate(0, length / 2, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, way.normalize())).translate(from.x, from.y, from.z), look, both);
  }
  // flat outline drawn in a view, `thick` deep behind `from`
  slab(view, points, from, thick, look, both = false) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b))), { depth: thick, bevelEnabled: false });
    if (view === 'side') M.makeBasis(new THREE.Vector3(0, 0, 1), UP, new THREE.Vector3(-1, 0, 0)).setPosition(from, 0, 0);
    else if (view === 'top') M.makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)).setPosition(0, from, 0);
    else M.makeTranslation(0, 0, from - thick);
    this.add(g.applyMatrix4(M), look, both);
  }
  // exhaust tip pointing back
  pipe(x, y, z, r, look = 'chrome', both = true, squash = 1) {
    const g = new THREE.LatheGeometry([[r * 0.8, 0.1], [r * 0.82, 0.005], [r * 0.9, -0.008], [r, 0], [r, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
    const place = (q) => q.rotateX(Math.PI / 2).scale(1, squash, 1).translate(x, y, z);
    this.add(place(g), look, both);
    this.add(place(new THREE.CircleGeometry(r * 0.82, 20).rotateX(Math.PI / 2).translate(0, 0.07, 0)), 'dark', both);
  }

  // Outermost point of the hulls at (a, b) of a view
  touch(view, a, b) {
    const { a: A, b: B, axis, sign } = VIEW[view], flip = axis !== 0 && a < 0, x = flip ? -a : a, cell = 0.08;
    let best = null;
    for (const h of this.skins) {
      h.bins ??= {};
      const bins = h.bins[view] ??= new Map();
      if (!bins.size) for (const t of h.skin) {
        const c = (k, f) => Math.floor(f(...t.v.map((v) => v.p[k])) / cell);
        for (let i = c(A, Math.min); i <= c(A, Math.max); i++) for (let j = c(B, Math.min); j <= c(B, Math.max); j++) { const k = i * 1000 + j; if (bins.has(k)) bins.get(k).push(t); else bins.set(k, [t]); }
      }
      for (const { v: [p, q, r] } of bins.get(Math.floor(x / cell) * 1000 + Math.floor(b / cell)) ?? []) {
        const dx = q.p[A] - p.p[A], dy = q.p[B] - p.p[B], ex = r.p[A] - p.p[A], ey = r.p[B] - p.p[B], area = dx * ey - dy * ex;
        if (Math.abs(area) < 1e-10) continue;
        const s = ((x - p.p[A]) * ey - (b - p.p[B]) * ex) / area, t = (dx * (b - p.p[B]) - dy * (x - p.p[A])) / area;
        if (s < -1e-4 || t < -1e-4 || s + t > 1.0001) continue;
        const mix = (k) => [0, 1, 2].map((c) => p[k][c] * (1 - s - t) + q[k][c] * s + r[k][c] * t), at = mix('p'), n = mix('n');
        if (n[axis] * sign > 0.02 && (!best || at[axis] * sign > best.p[axis] * sign)) best = { p: at, n: unit(n) };
      }
    }
    return best && flip ? { p: [-best.p[0], best.p[1], best.p[2]], n: [-best.n[0], best.n[1], best.n[2]] } : best;
  }

  // Lays a strip along a drawn line onto the hulls. Flat for seams; `high` raises it to a moulding.
  strip(view, line, wide, look, { both = true, high = 0, lift = 0.0025, closed = false, sink = 0 } = {}) {
    const pts = closed ? [...line, line[0]] : line, walk = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [p, q] = [pts[i], pts[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.03));
      for (let k = i ? 1 : 0; k <= n; k++) walk.push(this.touch(view, lerp(p[0], q[0], k / n), lerp(p[1], q[1], k / n)));
    }
    const shape = high ? [[-1, -0.004], [-0.65, high], [0.65, high], [1, -0.004]] : [[-1, lift], [1, lift]], rows = [];
    walk.forEach((w, i) => {
      if (!w) { rows.push(null); return; }
      const a = walk[i - 1] ?? w, b = walk[i + 1] ?? w, way = closed && (i === 0 || i === walk.length - 1) ? sub(walk[1]?.p ?? w.p, walk.at(-2)?.p ?? w.p) : sub(b.p, a.p), across = unit(cross(w.n, unit(way)));
      rows.push(shape.map(([s, h]) => ({ p: w.p.map((c, k) => c + across[k] * s * wide * 0.5 + w.n[k] * (h - sink)), n: high ? unit(w.n.map((c, k) => c + across[k] * s * 0.9)) : w.n })));
    });
    for (let i = 0; i < rows.length - 1; i++) {
      if (!rows[i] || !rows[i + 1]) continue;
      for (let j = 0; j < shape.length - 1; j++) {
        const [a, b, c, d] = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]], out = dot(cross(sub(b.p, a.p), sub(d.p, a.p)), a.n) > 0;
        for (const v of out ? [[a, b, c], [a, c, d]] : [[a, c, b], [a, d, c]]) { this.tri(v, look); if (both) this.tri(v, look, true); }
      }
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('_coat', new THREE.Uint8BufferAttribute(this.coat, 4, true));
    g.setAttribute('_look', new THREE.Uint8BufferAttribute(this.look, 4, true));
    return mergeVertices(g, 1e-4);
  }
}

// ---- wheels ----

const lathe = (points, sides = 44) => new THREE.LatheGeometry(points.map(([r, x]) => new THREE.Vector2(r, x)), sides).rotateZ(-Math.PI / 2);

// Wheel around the origin with its outer face toward +x. spokes: count; fork: how far a spoke splits toward the rim (radians)
function wheelGeometry({ r, rim = r * 0.77, wide = 0.27, spokes = 10, fork = 0, thin = 0.02, look = 'alloy', dish = 0.055, twist = 0, ring = null }) {
  const m = new Parts(), h = wide / 2;
  m.add(lathe([[rim, -h], [rim + 0.02, -h], [r - 0.025, -h + 0.008], [r - 0.004, -h + 0.035], [r, 0], [r - 0.004, h - 0.035], [r - 0.025, h - 0.008], [rim + 0.02, h], [rim - 0.004, h - 0.004]]), 'rubber');
  m.add(lathe([[rim, h - 0.006], [rim - 0.004, h + 0.004], [rim - 0.016, h + 0.002], [rim - 0.022, h - 0.014]]), ring ?? look); // rim edge
  m.add(lathe([[rim - 0.022, h - 0.014], [rim - 0.03, h - 0.05], [rim - 0.035, -h]]), 'smoke');
  m.add(lathe([[0.12, -h + 0.02], [rim - 0.03, -h + 0.02]].reverse()), 'dark');
  // brake disc
  const d = rim * 0.8;
  m.add(lathe([[d, 0.0], [d, 0.022], [d * 0.6, 0.022], [d * 0.58, 0.04], [0.02, 0.045]]), 'disc');
  const quad = (a, b, c, e, n, k) => { m.tri([a, b, c].map((p) => ({ p, n })), k); m.tri([a, c, e].map((p) => ({ p, n })), k); };
  // spokes are ridged bars from the hub out to the rim, deeper at the hub
  const bar = (t0, t1, w0, w1) => {
    const row = (f) => {
      const rad = lerp(0.045, rim - 0.018, f), t = lerp(t0, t1, f) + twist * f, x = h - 0.012 - dish * (1 - f) ** 1.6, w = lerp(w0, w1, f) / 2;
      const q = (s, dx) => [x + dx, Math.cos(t) * rad - Math.sin(t) * s, Math.sin(t) * rad + Math.cos(t) * s];
      return [q(-w, -0.035), q(-w, -0.006), q(0, 0.004), q(w, -0.006), q(w, -0.035)];
    };
    let last = row(0);
    for (let k = 1; k <= 4; k++) {
      const now = row(k / 4);
      for (let j = 0; j < 4; j++) {
        const n = unit(cross(sub(now[j], last[j]), sub(last[j + 1], last[j])));
        quad(last[j], now[j], now[j + 1], last[j + 1], n, j === 0 || j === 3 ? 'smoke' : look);
      }
      last = now;
    }
  };
  for (let i = 0; i < spokes; i++) {
    const t = (i / spokes) * Math.PI * 2;
    if (fork) { bar(t - fork * 0.12, t - fork, thin * 1.5, thin); bar(t + fork * 0.12, t + fork, thin * 1.5, thin); } else bar(t, t, thin * 1.5, thin);
  }
  m.add(lathe([[0.062, h - dish - 0.05], [0.06, h - dish - 0.006], [0.03, h - dish + 0.004], [0, h - dish + 0.006]]), look);
  m.add(lathe([[0.026, h - dish + 0.004], [0.022, h - dish + 0.01], [0, h - dish + 0.011]], 20), 'gloss');
  return m.geometry();
}

// Brake caliper hugging the disc, on the rear or front side of the axle (side = -1 or 1 along z)
function caliper(m, { r, rim = r * 0.77, wide = 0.27 }, look, side, [x, y, z] = [0, 0, 0], both = false) {
  const d = rim * 0.8, pts = [], from = -0.35, to = 0.75, n = 8;
  for (let k = 0; k <= n; k++) { const t = lerp(from, to, k / n); pts.push([side * Math.cos(t) * d * 1.03, Math.sin(t) * d * 1.03]); }
  for (let k = n; k >= 0; k--) { const t = lerp(from + 0.06, to - 0.06, k / n); pts.push([side * Math.cos(t) * d * 0.66, Math.sin(t) * d * 0.66]); }
  const shift = pts.map(([a, b]) => [a + z, b + y]);
  m.slab('side', side > 0 ? shift : shift.reverse(), x + wide * 0.5 - 0.085 + 0.02, 0.05, look, both);
}

// ---- bodywork ----

const LINES = { side: 3, top: 6 }; // lines of the body section: the feature line of the flank, the inner hood line

// The painted body with its wheel arches. Everything is given along z:
//   W half width · low lower edge · deck height of the fenders · hood height along the middle
//   flare: swell over the wheels · waist: hollow between them · nose/tail { deep, power, mid, lean } round off the ends
function bodyHull(s) {
  const W = curve(s.W), low = curve(s.low), deck = curve(s.deck), hood = curve(s.hood), [za, zb] = s.z, [ra, fa] = s.axles, { flare = 0.03, waist = 0.03, crease = 0.03 } = s;
  const shape = (z) => {
    const w = W(z), lo = low(z), sh = deck(z), b = flare * Math.max(bump(z, ra, 0.52) * (s.haunch ?? 1.2), bump(z, fa, 0.48)), hollow = waist * bump(z, (ra + fa) / 2, (fa - ra) * 0.3);
    const y = (t) => lerp(lo, sh, t);
    return section([[w - 0.075 + b * 0.4, lo], [w - 0.02 + b * 0.6, lo + 0.075], [w + b * 0.8 - hollow, y(0.42)], [w + b, y(0.7)], [w - crease + b * 0.7, y(0.86)], [w - 0.13 + b * 0.3, sh], [w * 0.56, lerp(sh, hood(z), 0.72)], [0, hood(z)]]);
  };
  const rows = [], row = (z, k = 1, dz = 0, end = null) => rows.push(shape(z).map(([x, y, l]) => {
    // the upper half closes over the edge of the hood; the lower half stays upright, so the bumper reaches down to its lower edge
    const Y = end ? end.mid + (y - end.mid) * (y > end.mid ? k : 1 - 0.08 * (1 - k)) : y;
    return { p: [x * k, Y, z + dz + (end ? (end.lean ?? 0) * (Y - end.mid) * Math.min(1, Math.abs(dz) / end.deep) : 0)], s: l, u: z + dz };
  }));
  // the ends close as superellipses: k is the size of the section, dz how far it has moved out
  const sizes = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.78, 0.85, 0.9, 0.94, 0.97, 0.985];
  const out = (k, e) => e.deep * (1 - k ** e.power) ** (1 / e.power), z0 = za + s.tail.deep, z1 = zb - s.nose.deep;
  for (const k of sizes) row(z0, k, -out(k, s.tail), s.tail);
  const n = Math.round((z1 - z0) / 0.045);
  for (let i = 0; i <= n; i++) row(lerp(z0, z1, i / n));
  for (const k of sizes.reverse()) row(z1, k, out(k, s.nose), s.nose);
  const h = new Hull(rows), R = s.r + (s.gap ?? 0.035);
  h.cut(({ p }) => Math.min(disc(ra, s.r + 0.005, R)(p[2], p[1]), disc(fa, s.r + 0.005, R)(p[2], p[1])), { look: 'dark', depth: ({ p }) => [0.62, p[1], p[2]], wall: 'matte', where: ({ p, s: l }) => p[0] > 0.45 && l < 5.4 });
  return h;
}

// The cabin: roof height along z, half width at the belt and at the roof, height of the belt.
// bow: how far the middle of the front and rear screens stands out
function cabinHull(s) {
  const roof = curve(s.roof), base = curve(s.belt), wb = curve(s.wide), wt = curve(s.narrow), [z0, z1] = [s.roof[0][0], s.roof.at(-1)[0]], n = Math.round((z1 - z0) / 0.04), rows = [];
  const [bf, br] = s.bow ?? [0.16, 0.12], top = s.top ?? 0;
  for (let i = 0; i <= n; i++) {
    const z = lerp(z0, z1, i / n), lo = base(z), h = Math.max(0.01, roof(z) - lo), a = wb(z), b = wt(z);
    const pull = -bf * THREE.MathUtils.smoothstep(z, top + 0.05, z1 - 0.25) + br * (1 - THREE.MathUtils.smoothstep(z, z0 + 0.2, top - 0.3));
    rows.push(section([[a, lo], [lerp(a, b, 0.46) + 0.012, lo + h * 0.45], [b, lo + h * 0.86], [b - 0.075, lo + h * 0.955], [b * 0.5, lo + h * 0.993], [0, lo + h]])
      .map(([x, y, l]) => ({ p: [x, y, z + pull * (x / a) ** 2], s: l, u: z })));
  }
  return new Hull(rows, s.look ?? 'paint');
}

// Dark floor under the car, narrower between the wheels
function floor(m, s, y = 0.15) {
  const W = curve(s.W), [ra, fa] = s.axles, half = 0.44, a = s.z[0] + s.tail.deep + 0.06, b = s.z[1] - s.nose.deep - 0.02, left = [];
  for (const [z0, z1] of [[a, ra - half], [ra + half, fa - half], [fa + half, b]]) left.push([0.58, z0], [W(z0) - 0.08, z0], [W(z1) - 0.08, z1], [0.58, z1]);
  m.slab('top', [...left, ...left.map(([x, z]) => [-x, z]).reverse()], y, 0.02, 'dark');
}

const field = (view, loop) => { const f = inside(loop), { a, b } = VIEW[view]; return ({ p }) => f(p[a], p[b]); };
// Opening drawn in a view and sunk into the hull
function opening(h, view, loop, deep, look = 'mesh', { wall = 'gloss', on } = {}) {
  const { axis, sign } = VIEW[view], depth = [0, 0, 0];
  depth[axis] = -sign * deep;
  h.cut(field(view, loop), { look, wall, on, depth: deep ? depth : null, where: ({ n }) => n[axis] * sign > 0.12 });
}
function mirrors(m, x, y, z, look = 'paint', foot = 'gloss') {
  m.pillow(0.2, 0.115, 0.13, x + 0.17, y + 0.1, z, look, true, 0, 0.7);
  m.box(0.155, 0.08, 0.004, x + 0.17, y + 0.1, z - 0.064, 'chrome', true);
  m.tube([x - 0.04, y, z + 0.02], [x + 0.1, y + 0.07, z + 0.01], 0.014, foot, true);
}
// Blank number plate at the rear, `sink` below the skin
function plate(m, y, sink = 0) {
  const { p, n } = m.touch('rear', 0, y);
  m.box(0.33, 0.16, 0.012, 0, y, p[2] - 0.012 + sink, 'plate', false, [Math.asin(n[1]), 0, 0]);
}

// ---- the cars ----

const wing = (z, y, long, thick, tilt = 0.12) => [[0, 0], [0.12, 0.42], [0.4, 0.5], [1, 0.16], [1, 0], [0.5, -0.36], [0.15, -0.4]].map(([a, b]) => {
  const u = -a * long, v = b * thick;
  return [z + u * Math.cos(tilt) + v * Math.sin(tilt), y + v * Math.cos(tilt) - u * Math.sin(tilt)];
});
const flip = (line) => line.map(([a, b]) => [-a, b]).reverse();
const across = (half) => [...flip(half), ...half]; // a line on the left half, continued on the right

// Low mid-engine wedge: side intakes, louvred engine cover, wing and four exhausts
function supercar() {
  const m = new Parts(), wheel = { r: 0.345, rim: 0.272, wide: 0.29, spokes: 5, fork: 0.3, thin: 0.034, look: 'smoke', dish: 0.07, ring: 'red' };
  const s = {
    z: [-2.24, 2.3], axles: [-1.33, 1.33], r: wheel.r, flare: 0.035, waist: 0.07, crease: 0.045,
    W: [[-2.24, 0.9], [-1.33, 0.955], [-0.5, 0.95], [0.4, 0.915], [1.33, 0.935], [1.9, 0.92], [2.3, 0.86]],
    low: [[-2.24, 0.24], [-1.85, 0.16], [0, 0.13], [1.9, 0.12], [2.3, 0.12]],
    deck: [[-2.24, 0.88], [-1.7, 0.935], [-1.25, 0.93], [-0.5, 0.83], [0.3, 0.765], [0.95, 0.78], [1.33, 0.785], [1.8, 0.67], [2.3, 0.46]],
    hood: [[-2.24, 0.86], [-1.5, 0.9], [-0.5, 0.88], [0.6, 0.8], [1.1, 0.72], [1.6, 0.6], [2.3, 0.41]],
    nose: { deep: 0.42, power: 2.6, mid: 0.3, lean: -0.5 }, tail: { deep: 0.14, power: 5, mid: 0.55, lean: -0.16 },
  };
  const body = bodyHull(s), narrow = [[-1.95, 0.36], [-1, 0.5], [0, 0.57], [0.5, 0.6], [1.25, 0.62]];
  const roof = [[-1.95, 0.84], [-1.4, 0.975], [-0.8, 1.09], [-0.2, 1.15], [0.12, 1.14], [0.55, 1.0], [1.25, 0.68]];
  const cabin = cabinHull({ roof, narrow, belt: [[-1.95, 0.78], [0, 0.72], [1.25, 0.6]], wide: [[-1.95, 0.52], [-1, 0.74], [0, 0.81], [0.7, 0.8], [1.25, 0.72]], bow: [0.3, 0], top: 0.1 });
  m.skins.push(body, cabin);
  cabin.cut(({ s: l, u }) => Math.max(0.2 - u, 2.02 - l), { look: 'glass' });
  cabin.cut(field('side', rounded([[1.3, 0.62], [0.3, 1.02], [-0.12, 1.085], [-0.42, 1.03], [-0.66, 0.7]], 0.05)), { look: 'glass', where: ({ s: l }) => l < 2 });
  cabin.cut(({ s: l, u }) => Math.max(u + 0.5, 2.6 - l), { look: 'gloss' });
  const top = curve(roof), side = curve(narrow);
  for (let z = -0.62; z > -1.75; z -= 0.15) m.box(side(z) * 1.62, 0.012, 0.13, 0, top(z) + 0.022, z, 'gloss', false, [0.1 - (top(z + 0.05) - top(z - 0.05)) * 5, 0, 0]);
  // front: corner intakes, blades and slim headlights
  opening(body, 'front', rounded([[0.36, 0.15], [0.86, 0.15], [0.88, 0.34], [0.66, 0.37]], 0.04), 0.14);
  opening(body, 'front', rounded([[-0.3, 0.15], [0.3, 0.15], [0.2, 0.25], [-0.2, 0.25]], 0.03), 0.1);
  opening(body, 'front', rounded([[0.47, 0.4], [0.86, 0.55], [0.87, 0.48], [0.6, 0.39]], 0.02), 0.012, 'gloss');
  m.strip('front', [[0.52, 0.413], [0.85, 0.532]], 0.018, 'head', { high: 0.006 });
  m.strip('front', [[0.62, 0.413], [0.855, 0.495]], 0.012, 'head', { high: 0.005 });
  m.slab('front', [[0.6, 0.15], [0.63, 0.15], [0.76, 0.36], [0.73, 0.36]], 2.06, 0.2, 'paint', true);
  // hood vents
  opening(body, 'top', rounded([[0.2, 1.72], [0.42, 1.62], [0.46, 1.36], [0.24, 1.46]], 0.03), 0.05);
  // flank: big intake behind the door, blade in it
  opening(body, 'side', rounded([[-0.2, 0.62], [-0.86, 0.8], [-0.93, 0.6], [-0.88, 0.4], [-0.62, 0.3]], 0.05), 0.2);
  m.strip('side', [[-0.27, 0.6], [-0.88, 0.56]], 0.05, 'paint', { high: 0.012 });
  m.strip('side', [[0.86, 0.72], [0.86, 0.4], [0.76, 0.21], [-0.36, 0.21], [-0.44, 0.42]], 0.009, 'seam');
  m.strip('side', [[-0.02, 0.665], [-0.2, 0.68]], 0.02, 'gloss', { high: 0.004 });
  m.strip('top', across([[0.0, 1.98], [0.42, 1.9], [0.62, 1.2]]), 0.009, 'seam', { both: false });
  skirts(m, s, 0.115, 0.035);
  // tail
  opening(body, 'rear', rounded([[-0.8, 0.55], [0.8, 0.55], [0.83, 0.78], [-0.83, 0.78]], 0.05), 0.05);
  m.strip('rear', across([[0.06, 0.705], [0.6, 0.715], [0.85, 0.75]]), 0.032, 'tail', { both: false, high: 0.012 });
  m.strip('rear', [[0.85, 0.75], [0.8, 0.62]], 0.026, 'tail', { high: 0.012 });
  opening(body, 'rear', rounded([[-0.72, 0.1], [0.72, 0.1], [0.66, 0.4], [-0.66, 0.4]], 0.05), 0.25, 'matte');
  for (const x of [0.16, 0.34, 0.52]) m.slab('side', [[-1.8, 0.14], [-2.24, 0.12], [-2.27, 0.3], [-1.9, 0.33]], x, 0.014, 'gloss', true);
  m.box(1.36, 0.016, 0.42, 0, 0.2, -2.02, 'gloss', false, [0.3, 0, 0]);
  for (const [x, y] of [[0.075, 0.475], [0.215, 0.475]]) m.pipe(x, y, -2.29, 0.056);
  plate(m, 0.63, 0.03);
  // wing
  m.slab('side', wing(-1.92, 1.09, 0.36, 0.05), 0.84, 1.68, 'gloss');
  m.slab('side', [[-1.88, 1.05], [-2.3, 1.07], [-2.32, 1.17], [-1.98, 1.16]], 0.855, 0.016, 'paint', true);
  m.slab('side', [[-1.86, 0.88], [-2.05, 0.88], [-2.18, 1.1], [-2.02, 1.09]], 0.47, 0.022, 'gloss', true);
  mirrors(m, 0.76, 0.8, 0.62, 'gloss');
  return finish(m, s, [body, cabin], wheel, 'yellow');
}

// Open-top sister: rounder fenders, two humps behind the seats, a ducktail and one pair of big exhausts
function spyder() {
  const m = new Parts(), wheel = { r: 0.345, rim: 0.272, wide: 0.29, spokes: 10, fork: 0.1, thin: 0.018, look: 'alloy', dish: 0.06 };
  const s = {
    z: [-2.2, 2.22], axles: [-1.32, 1.32], r: wheel.r, flare: 0.045, waist: 0.06, crease: 0.05,
    W: [[-2.2, 0.88], [-1.32, 0.945], [-0.4, 0.93], [0.4, 0.915], [1.32, 0.925], [1.8, 0.9], [2.22, 0.8]],
    low: [[-2.2, 0.26], [-1.85, 0.17], [0, 0.14], [1.9, 0.13], [2.22, 0.15]],
    deck: [[-2.2, 0.9], [-1.8, 0.9], [-1.3, 0.92], [-0.6, 0.83], [0.2, 0.79], [0.9, 0.82], [1.3, 0.83], [1.75, 0.73], [2.22, 0.5]],
    hood: [[-2.2, 0.9], [-1.9, 0.84], [-1.3, 0.82], [-0.5, 0.84], [0.6, 0.83], [1.1, 0.76], [1.6, 0.65], [2.22, 0.46]],
    nose: { deep: 0.5, power: 2.3, mid: 0.34, lean: -0.2 }, tail: { deep: 0.2, power: 3.6, mid: 0.56, lean: -0.22 },
  };
  const body = bodyHull(s);
  m.skins.push(body);
  body.cut(field('top', rounded([[-0.68, 0.7], [0.68, 0.7], [0.72, 0.1], [0.66, -0.46], [-0.66, -0.46], [-0.72, 0.1]], 0.14)), { look: 'cabin', wall: 'leather', depth: [0, -0.62, 0], where: ({ n }) => n[1] > 0.2 });
  // nose: teardrop lamps, one wide mouth
  opening(body, 'front', rounded([[0.52, 0.42], [0.74, 0.7], [0.84, 0.66], [0.82, 0.5], [0.7, 0.42]], 0.05), 0.012, 'gloss');
  m.strip('front', [[0.575, 0.445], [0.755, 0.665], [0.8, 0.655]], 0.018, 'head', { high: 0.006 });
  for (const [x, y] of [[0.69, 0.485], [0.755, 0.56]]) m.strip('front', ring(x, y, 0.022), 0.014, 'head', { high: 0.006, closed: true });
  opening(body, 'front', rounded([[-0.62, 0.17], [0.62, 0.17], [0.48, 0.32], [0.2, 0.355], [-0.2, 0.355], [-0.48, 0.32]], 0.05), 0.12);
  for (const x of [0.17, 0.43]) m.slab('front', [[x, 0.16], [x + 0.022, 0.16], [x - 0.01, 0.35], [x - 0.032, 0.35]], 2.13 - x * 0.2, 0.12, 'gloss', true);
  opening(body, 'front', rounded([[0.7, 0.2], [0.8, 0.22], [0.8, 0.36], [0.74, 0.36]], 0.02), 0.08);
  // flank
  opening(body, 'side', rounded([[-0.4, 0.68], [-0.86, 0.76], [-0.92, 0.6], [-0.86, 0.45]], 0.06), 0.14);
  m.strip('side', [[0.84, 0.74], [0.82, 0.38], [0.7, 0.22], [-0.42, 0.22], [-0.5, 0.42], [-0.44, 0.62], [-0.42, 0.8]], 0.009, 'seam');
  m.strip('side', [[0.04, 0.665], [-0.14, 0.672]], 0.02, 'chrome', { high: 0.004 });
  m.strip('top', across([[0, 1.74], [0.4, 1.64], [0.56, 1.1]]), 0.009, 'seam', { both: false });
  skirts(m, s, 0.125, 0.025);
  // humps from the headrests to the tail
  const hump = (z) => curve([[-1.95, 0.84], [-1.4, 0.93], [-0.9, 1.03], [-0.52, 1.085], [-0.44, 1.04]])(z), rows = [];
  for (let i = 0; i <= 34; i++) {
    const z = lerp(-1.95, -0.44, i / 34), h = hump(z), w = lerp(0.16, 0.25, i / 34);
    rows.push(Array.from({ length: 15 }, (_, k) => { const t = (k / 14) * Math.PI, c = Math.cos(t); return new THREE.Vector3(0.36 + Math.sign(c) * Math.abs(c) ** 0.8 * w, 0.76 + (h - 0.76) * Math.sin(t) ** 0.7, z); }));
  }
  m.add(sheet(rows), 'paint', true);
  m.slab('front', [...rows.at(-1).map((v) => [v.x, v.y]), [0.12, 0.6], [0.6, 0.6]].reverse(), -0.436, 0.01, 'cabin', true);
  for (let k = 0; k < 5; k++) m.box(0.19, 0.012, 0.1, 0, 0.865 - k * 0.006, -0.85 - k * 0.15, 'gloss', false, [0.28, 0, 0]);
  // tail
  opening(body, 'rear', rounded([[-0.74, 0.5], [0.74, 0.5], [0.8, 0.74], [-0.8, 0.74]], 0.09), 0.05);
  for (const r of [0.062]) for (const x of [0.52, 0.69]) m.strip('rear', ring(x, 0.665, r), 0.022, 'tail', { high: 0.014, closed: true });
  m.strip('rear', across([[0, 0.8], [0.5, 0.81], [0.78, 0.78]]), 0.014, 'tail', { both: false, high: 0.006 });
  opening(body, 'rear', rounded([[-0.6, 0.1], [0.6, 0.1], [0.52, 0.4], [-0.52, 0.4]], 0.06), 0.22, 'matte');
  for (const x of [0.2, 0.4]) m.slab('side', [[-1.8, 0.15], [-2.16, 0.14], [-2.2, 0.32], [-1.9, 0.35]], x, 0.014, 'gloss', true);
  m.pipe(0.11, 0.43, -2.24, 0.078);
  plate(m, 0.62, 0.03);
  // cockpit
  for (const x of [0.36, -0.36]) seat(m, x, 0.4, -0.12);
  m.pillow(0.2, 0.34, 0.95, 0, 0.42, 0.12, 'cabin', false, 0, 0.3); // console
  m.box(0.09, 0.006, 0.5, 0, 0.594, 0.12, 'satin'); m.pillow(0.045, 0.05, 0.07, 0, 0.625, 0.2, 'chrome');
  m.pillow(1.4, 0.2, 0.34, 0, 0.745, 0.66, 'leather', false, 0.1, 0.3); // dash
  m.box(1.2, 0.012, 0.02, 0, 0.7, 0.5, 'satin');
  m.pillow(0.34, 0.1, 0.16, 0.36, 0.83, 0.56, 'cabin', false, 0.1, 0.4); // instrument hood
  m.box(0.22, 0.12, 0.012, 0, 0.75, 0.49, 'gloss', false, [0.2, 0, 0]); // screen
  m.tube([0.36, 0.7, 0.62], [0.36, 0.695, 0.4], 0.03, 'cabin');
  mirrors(m, 0.8, 0.8, 0.6);
  // low windscreen: clear pane in a black frame
  const pane = screenRows(0.98, 0.79, 0.5, 1.09, 0.72, 0.6), edge = (line) => { for (let i = 0; i < line.length - 1; i++) m.tube(line[i].toArray(), line[i + 1].toArray(), 0.014, 'gloss', false, 8); };
  edge(pane.map((r) => r[0])); edge(pane.map((r) => r.at(-1))); edge(pane.at(-1));
  const g = new Parts();
  g.add(sheet(pane), 'glass');
  const w = new Parts(), R = 0.17;
  w.add(new THREE.TorusGeometry(R, 0.0155, 10, 36).scale(1, 0.94, 1), 'cabin');
  w.pillow(0.12, 0.09, 0.05, 0, 0, 0.02, 'cabin');
  for (const [x, y] of [[R, 0.01], [-R, 0.01], [0, -R * 0.94]]) w.tube([0, 0, 0.015], [x, y, 0], 0.011, 'satin');
  w.box(0.018, 0.02, 0.036, 0, R * 0.94, 0, 'red');
  return { ...finish(m, s, [body], wheel, 'red'), clear: g.geometry(), wheelHand: w.geometry() };
}

// Long hood, short cabin far back, and a roof that runs on to the tail
function tourer() {
  const m = new Parts(), wheel = { r: 0.36, rim: 0.285, wide: 0.28, spokes: 10, fork: 0.13, thin: 0.016, look: 'alloy', dish: 0.05 };
  const s = {
    z: [-2.42, 2.33], axles: [-1.38, 1.38], r: wheel.r, flare: 0.035, waist: 0.045, crease: 0.035, haunch: 1.4,
    W: [[-2.42, 0.84], [-1.9, 0.9], [-1.38, 0.925], [-0.5, 0.905], [0.5, 0.895], [1.38, 0.915], [1.9, 0.89], [2.33, 0.8]],
    low: [[-2.42, 0.32], [-2, 0.2], [0, 0.16], [1.9, 0.15], [2.33, 0.18]],
    deck: [[-2.42, 0.91], [-1.9, 0.94], [-1.35, 0.945], [-0.6, 0.875], [0.3, 0.855], [1.3, 0.855], [1.85, 0.79], [2.33, 0.64]],
    hood: [[-2.42, 0.93], [-1.8, 0.95], [-0.6, 0.93], [0.6, 0.935], [1.3, 0.885], [1.9, 0.78], [2.33, 0.63]],
    nose: { deep: 0.42, power: 2.6, mid: 0.42, lean: 0.12 }, tail: { deep: 0.26, power: 3.2, mid: 0.64, lean: -0.2 },
  };
  const body = bodyHull(s);
  const cabin = cabinHull({
    roof: [[-2.24, 0.9], [-1.7, 1.07], [-1.1, 1.215], [-0.5, 1.285], [-0.15, 1.29], [0.1, 1.265], [0.42, 1.14], [0.98, 0.86]],
    belt: [[-2.24, 0.82], [0, 0.82], [0.98, 0.76]], wide: [[-2.24, 0.6], [-1.4, 0.72], [-0.5, 0.79], [0.3, 0.79], [0.98, 0.72]],
    narrow: [[-2.24, 0.5], [-1.4, 0.54], [-0.4, 0.58], [0.2, 0.6], [0.98, 0.64]], bow: [0.26, 0.14], top: 0,
  });
  m.skins.push(body, cabin);
  cabin.cut(({ s: l, u }) => Math.max(0.12 - u, 3 - l), { look: 'glass' });
  cabin.cut(({ s: l, u }) => Math.max(u + 0.92, -2.08 - u, 3 - l), { look: 'glass' });
  const pane = rounded([[0.86, 0.8], [0.28, 1.12], [-0.05, 1.205], [-0.5, 1.205], [-0.95, 1.12], [-1.32, 0.97], [-1.24, 0.8]], 0.07);
  cabin.cut(field('side', pane), { look: 'glass', where: ({ s: l }) => l < 2.2 });
  m.strip('side', [[0.78, 0.9], [0.28, 1.125], [-0.05, 1.21], [-0.5, 1.21], [-0.95, 1.125], [-1.33, 0.965]], 0.016, 'chrome', { high: 0.006 });
  // wide low grille with bright blades
  const mouth = rounded([[-0.56, 0.26], [0.56, 0.26], [0.66, 0.4], [0.52, 0.56], [-0.52, 0.56], [-0.66, 0.4]], 0.08);
  opening(body, 'front', mouth, 0.09);
  m.strip('front', mouth, 0.02, 'chrome', { high: 0.01, both: false, closed: true });
  for (const y of [0.33, 0.4, 0.47]) m.strip('front', across([[0, y], [0.6 - Math.abs(y - 0.4) * 0.6, y]]), 0.018, 'satin', { both: false, high: 0.008, sink: 0.035 });
  opening(body, 'front', rounded([[0.68, 0.2], [0.8, 0.26], [0.82, 0.38], [0.74, 0.36]], 0.03), 0.07);
  opening(body, 'front', rounded([[0.56, 0.6], [0.82, 0.7], [0.83, 0.62], [0.7, 0.56]], 0.04), 0.01, 'gloss');
  m.strip('front', [[0.72, 0.575], [0.815, 0.63], [0.81, 0.685], [0.6, 0.61]], 0.014, 'head', { high: 0.006 });
  m.strip('front', ring(0.72, 0.622, 0.018), 0.016, 'head', { high: 0.006, closed: true });
  // hood: two creases; gill with a bright blade behind the front wheel
  m.strip('top', [[0.26, 2.05], [0.34, 0.95]], 0.02, 'paint', { high: 0.007 });
  m.strip('top', across([[0, 2.12], [0.5, 2.04], [0.66, 1.7], [0.68, 0.8]]), 0.008, 'seam', { both: false });
  opening(body, 'side', rounded([[0.92, 0.73], [0.62, 0.7], [0.72, 0.5], [0.87, 0.46]], 0.03), 0.05);
  m.strip('side', [[0.9, 0.665], [0.46, 0.655]], 0.02, 'chrome', { high: 0.008 });
  m.strip('side', [[0.56, 0.84], [0.54, 0.4], [0.46, 0.23], [-0.74, 0.23], [-0.86, 0.48], [-0.8, 0.84]], 0.008, 'seam');
  m.strip('side', [[-0.5, 0.735], [-0.68, 0.74]], 0.022, 'chrome', { high: 0.006 });
  m.strip('side', [[0.92, 0.2], [-0.92, 0.2]], 0.014, 'chrome', { high: 0.006 });
  // tail: one thin lamp from corner to corner
  m.strip('rear', across([[0, 0.79], [0.5, 0.8], [0.8, 0.77], [0.835, 0.7]]), 0.03, 'tail', { both: false, high: 0.008 });
  m.strip('rear', across([[0, 0.765], [0.5, 0.775], [0.78, 0.745]]), 0.012, 'gloss', { both: false });
  opening(body, 'rear', rounded([[-0.68, 0.2], [0.68, 0.2], [0.6, 0.42], [-0.6, 0.42]], 0.06), 0.1, 'matte');
  m.pipe(0.5, 0.36, -2.37, 0.075, 'chrome', true, 0.72);
  m.box(0.7, 0.014, 0.2, 0, 0.27, -2.28, 'gloss', false, [0.2, 0, 0]);
  m.strip('rear', rounded([[-0.24, 0.5], [0.24, 0.5], [0.26, 0.68], [-0.26, 0.68]], 0.03), 0.008, 'seam', { both: false, closed: true });
  plate(m, 0.59);
  mirrors(m, 0.8, 0.86, 0.5);
  return finish(m, s, [body, cabin], wheel, 'bronze');
}

// Stately four-door: long, upright, with a slatted grille and bright trim
function saloon() {
  const m = new Parts(), wheel = { r: 0.37, rim: 0.292, wide: 0.27, spokes: 20, thin: 0.02, look: 'alloy', dish: 0.03, twist: 0.12 };
  const s = {
    z: [-2.66, 2.5], axles: [-1.58, 1.58], r: wheel.r, flare: 0.022, waist: 0.02, crease: 0.028, haunch: 1.1,
    W: [[-2.66, 0.86], [-2.1, 0.93], [-1.5, 0.95], [0, 0.95], [1.5, 0.945], [2, 0.93], [2.5, 0.86]],
    low: [[-2.66, 0.3], [-2.2, 0.21], [0, 0.18], [2, 0.18], [2.5, 0.2]],
    deck: [[-2.66, 0.94], [-2.2, 0.99], [-1.4, 1.0], [0, 0.965], [1, 0.95], [1.7, 0.92], [2.1, 0.89], [2.5, 0.82]],
    hood: [[-2.66, 0.97], [-2.1, 1.02], [-1.4, 1.03], [0, 1.02], [1.1, 1.0], [1.8, 0.955], [2.2, 0.92], [2.5, 0.86]],
    nose: { deep: 0.2, power: 3.4, mid: 0.52, lean: 0.04 }, tail: { deep: 0.24, power: 3.4, mid: 0.66, lean: -0.1 },
  };
  const body = bodyHull(s);
  const cabin = cabinHull({
    roof: [[-2.1, 0.98], [-1.75, 1.15], [-1.25, 1.345], [-0.8, 1.43], [-0.25, 1.46], [0.2, 1.44], [0.45, 1.37], [0.8, 1.2], [1.3, 0.94]],
    belt: [[-2.1, 0.9], [0, 0.92], [1.3, 0.86]], wide: [[-2.1, 0.68], [-1.4, 0.78], [-0.4, 0.835], [0.6, 0.835], [1.3, 0.78]],
    narrow: [[-2.1, 0.58], [-1.3, 0.62], [-0.3, 0.655], [0.4, 0.655], [1.3, 0.7]], bow: [0.2, 0.16], top: -0.2,
  });
  m.skins.push(body, cabin);
  cabin.cut(({ s: l, u }) => Math.max(0.36 - u, 3 - l), { look: 'glass' });
  cabin.cut(({ s: l, u }) => Math.max(u + 1.22, 3 - l), { look: 'glass' });
  const pane = [[1.1, 0.9], [0.62, 1.235], [0.36, 1.345], [-0.25, 1.385], [-0.8, 1.355], [-1.2, 1.25], [-1.56, 1.06], [-1.5, 0.9]];
  cabin.cut(field('side', rounded(pane, 0.05)), { look: 'glass', where: ({ s: l }) => l < 2.2 });
  m.strip('side', [[0.98, 0.985], [0.62, 1.24], [0.36, 1.35], [-0.25, 1.39], [-0.8, 1.36], [-1.2, 1.255], [-1.55, 1.065]], 0.02, 'chrome', { high: 0.007 });
  for (const [z, y] of [[-0.1, 1.385], [-1.02, 1.3]]) m.strip('side', [[z, 0.96], [z, y]], z > -1 ? 0.075 : 0.022, 'gloss', { high: 0.004 });
  m.strip('side', [[1.05, 0.955], [-1.75, 0.985]], 0.018, 'chrome', { high: 0.007 });
  // upright grille with slats
  const grille = rounded([[-0.4, 0.4], [0.4, 0.4], [0.47, 0.6], [0.46, 0.83], [-0.46, 0.83], [-0.47, 0.6]], 0.05);
  opening(body, 'front', grille, 0.07, 'dark', { wall: 'chrome' });
  m.strip('front', grille, 0.036, 'chrome', { both: false, high: 0.016, closed: true });
  for (let i = 0; i <= 8; i++) { const x = i * 0.049; m.strip('front', [[x, 0.42], [x + 0.004, 0.81]], 0.016, 'chrome', { high: 0.014, sink: 0.03, both: i > 0 }); }
  m.strip('top', [[0, 2.4], [0, 1.2]], 0.014, 'chrome', { both: false, high: 0.006 });
  opening(body, 'front', rounded([[0.54, 0.68], [0.87, 0.7], [0.88, 0.8], [0.54, 0.79]], 0.025), 0.012, 'gloss');
  m.strip('front', [[0.86, 0.715], [0.56, 0.7], [0.56, 0.775], [0.86, 0.785]], 0.014, 'head', { high: 0.006 });
  for (const x of [0.65, 0.76]) m.strip('front', [[x - 0.028, 0.74], [x + 0.028, 0.744]], 0.03, 'head', { high: 0.006 });
  opening(body, 'front', rounded([[0.5, 0.29], [0.84, 0.31], [0.84, 0.45], [0.58, 0.43]], 0.03), 0.06);
  m.strip('front', [[0.54, 0.36], [0.84, 0.375]], 0.014, 'chrome', { high: 0.007 });
  opening(body, 'front', rounded([[-0.4, 0.25], [0.4, 0.25], [0.38, 0.33], [-0.38, 0.33]], 0.03), 0.06);
  // four doors
  m.strip('side', [[1.02, 0.93], [1.0, 0.34], [0.94, 0.27], [-1.02, 0.27], [-1.14, 0.48], [-1.22, 0.7], [-1.16, 0.96]], 0.008, 'seam');
  m.strip('side', [[-0.1, 0.95], [-0.1, 0.27]], 0.008, 'seam');
  for (const z of [0.12, -0.92]) m.strip('side', [[z, 0.815], [z - 0.2, 0.82]], 0.024, 'chrome', { high: 0.01 });
  m.strip('side', [[1.12, 0.31], [-1.1, 0.31]], 0.022, 'chrome', { high: 0.008 });
  m.strip('side', [[1.14, 0.72], [1.06, 0.72]], 0.05, 'chrome', { high: 0.006 });
  m.strip('top', across([[0, 2.36], [0.56, 2.3], [0.66, 1.9], [0.72, 1.1]]), 0.008, 'seam', { both: false });
  // tail
  opening(body, 'rear', rounded([[-0.86, 0.74], [0.86, 0.74], [0.86, 0.85], [-0.86, 0.85]], 0.03), 0.01, 'gloss');
  m.strip('rear', across([[0, 0.8], [0.6, 0.8], [0.87, 0.8]]), 0.03, 'tail', { both: false, high: 0.008 });
  for (const y of [0.765, 0.832]) m.strip('rear', [[0.5, y], [0.86, y]], 0.014, 'tail', { high: 0.006 });
  m.strip('rear', across([[0, 0.875], [0.84, 0.87]]), 0.014, 'chrome', { both: false, high: 0.007 });
  m.strip('rear', across([[0, 0.4], [0.86, 0.41]]), 0.018, 'chrome', { both: false, high: 0.007 });
  opening(body, 'rear', rounded([[-0.7, 0.26], [0.7, 0.26], [0.66, 0.36], [-0.66, 0.36]], 0.03), 0.06, 'matte');
  for (const x of [0.52]) m.box(0.22, 0.06, 0.1, x, 0.31, -2.58, 'chrome', true), m.box(0.19, 0.036, 0.01, x, 0.31, -2.63, 'dark', true);
  m.strip('top', across([[0, -2.05], [0.62, -2.05], [0.7, -2.5]]), 0.008, 'seam', { both: false });
  plate(m, 0.6);
  mirrors(m, 0.84, 0.95, 0.78, 'paint', 'chrome');
  fin(m, -1.0, 1.4);
  return finish(m, s, [body, cabin], wheel, 'smoke');
}

// Coupe-roofed crossover, a hand taller than the cars above
function crossover() {
  const m = new Parts(), wheel = { r: 0.385, rim: 0.3, wide: 0.27, spokes: 5, fork: 0.22, thin: 0.036, look: 'alloy', dish: 0.04 };
  const s = {
    z: [-2.36, 2.3], axles: [-1.43, 1.43], r: wheel.r, flare: 0.035, waist: 0.05, crease: 0.04, haunch: 1.3, gap: 0.045,
    W: [[-2.36, 0.87], [-1.9, 0.92], [-1.4, 0.935], [0, 0.92], [1.4, 0.93], [1.9, 0.92], [2.3, 0.84]],
    low: [[-2.36, 0.38], [-2, 0.27], [0, 0.23], [1.9, 0.23], [2.3, 0.26]],
    deck: [[-2.36, 1.02], [-1.9, 1.07], [-1.3, 1.06], [-0.4, 0.99], [0.6, 0.97], [1.4, 0.96], [1.85, 0.91], [2.3, 0.8]],
    hood: [[-2.36, 1.04], [-1.8, 1.1], [-0.4, 1.06], [0.8, 1.05], [1.4, 1.0], [1.9, 0.93], [2.3, 0.82]],
    nose: { deep: 0.3, power: 3, mid: 0.54, lean: 0.05 }, tail: { deep: 0.26, power: 3.2, mid: 0.72, lean: -0.12 },
  };
  const body = bodyHull(s);
  const cabin = cabinHull({
    roof: [[-2.26, 1.04], [-1.9, 1.2], [-1.4, 1.41], [-0.8, 1.54], [-0.2, 1.58], [0.15, 1.555], [0.45, 1.45], [0.75, 1.26], [1.16, 0.98]],
    belt: [[-2.26, 0.95], [0, 0.94], [1.16, 0.88]], wide: [[-2.26, 0.68], [-1.4, 0.77], [-0.4, 0.825], [0.5, 0.82], [1.16, 0.76]],
    narrow: [[-2.26, 0.58], [-1.3, 0.61], [-0.3, 0.655], [0.3, 0.655], [1.16, 0.68]], bow: [0.22, 0.16], top: -0.1,
  });
  m.skins.push(body, cabin);
  cabin.cut(({ s: l, u }) => Math.max(0.26 - u, 3 - l), { look: 'glass' });
  cabin.cut(({ s: l, u }) => Math.max(u + 1.36, 3 - l), { look: 'glass' });
  cabin.cut(field('side', rounded([[1.0, 0.92], [0.52, 1.33], [0.2, 1.465], [-0.3, 1.495], [-0.85, 1.455], [-1.3, 1.33], [-1.68, 1.13], [-1.5, 0.96]], 0.05)), { look: 'glass', where: ({ s: l }) => l < 2.2 });
  cabin.cut(({ s: l, u }) => Math.max(u - 0.26, -1.36 - u, 3 - l), { look: 'glass' }); // glass roof
  m.strip('side', [[0.86, 1.045], [0.52, 1.335], [0.2, 1.47], [-0.3, 1.5], [-0.85, 1.46], [-1.3, 1.335], [-1.68, 1.135]], 0.018, 'satin', { high: 0.007 });
  for (const z of [-0.06, -0.98]) m.strip('side', [[z, 0.98], [z, 1.48 + Math.min(0, z + 0.4) * 0.12]], z > -0.5 ? 0.075 : 0.02, 'gloss', { high: 0.004 });
  // front: thin running lights above, main lamps in the corners, wide mesh grille
  const mouth = rounded([[-0.4, 0.36], [0.4, 0.36], [0.58, 0.56], [0.48, 0.73], [-0.48, 0.73], [-0.58, 0.56]], 0.05);
  opening(body, 'front', mouth, 0.08);
  m.strip('front', mouth, 0.024, 'satin', { both: false, high: 0.012, closed: true });
  m.strip('front', across([[0, 0.55], [0.54, 0.55]]), 0.03, 'gloss', { both: false, high: 0.012, sink: 0.03 });
  opening(body, 'front', rounded([[0.55, 0.74], [0.87, 0.81], [0.88, 0.755], [0.6, 0.69]], 0.015), 0.01, 'gloss');
  m.strip('front', [[0.57, 0.728], [0.87, 0.79]], 0.018, 'head', { high: 0.007 });
  opening(body, 'front', rounded([[0.66, 0.36], [0.86, 0.42], [0.87, 0.62], [0.72, 0.58]], 0.03), 0.05, 'gloss');
  for (const y of [0.45, 0.53]) m.strip('front', [[0.74, y], [0.84, y + 0.025]], 0.036, 'head', { high: 0.012, sink: 0.03 });
  // black cladding along the sill and over the wheels
  const [ra, fa] = s.axles, R = s.r + s.gap;
  m.strip('side', [[fa - R - 0.02, 0.3], [ra + R + 0.02, 0.3]], 0.13, 'gloss', { high: 0.01 });
  for (const a of s.axles) m.strip('side', Array.from({ length: 19 }, (_, k) => { const t = lerp(-0.12, Math.PI + 0.12, k / 18); return [a + Math.cos(t) * (R + 0.02), s.r + 0.005 + Math.sin(t) * (R + 0.02)]; }), 0.05, 'gloss', { high: 0.01 });
  m.strip('side', [[fa - R - 0.04, 0.375], [ra + R + 0.04, 0.375]], 0.014, 'chrome', { high: 0.006 });
  m.strip('side', [[0.92, 0.95], [0.9, 0.44], [0.86, 0.4], [-0.88, 0.4], [-0.98, 0.62], [-1.1, 0.84], [-1.06, 1.02]], 0.008, 'seam');
  m.strip('side', [[-0.06, 0.97], [-0.06, 0.4]], 0.008, 'seam');
  for (const z of [0.14, -0.84]) m.strip('side', [[z, 0.845], [z - 0.19, 0.852]], 0.024, 'satin', { high: 0.008 });
  m.strip('top', across([[0, 2.12], [0.56, 2.04], [0.66, 1.7], [0.72, 0.98]]), 0.008, 'seam', { both: false });
  m.strip('top', [[0.3, 2.0], [0.42, 1.0]], 0.022, 'paint', { high: 0.007 });
  // tail
  opening(body, 'rear', rounded([[-0.88, 0.83], [0.88, 0.83], [0.88, 0.94], [-0.88, 0.94]], 0.03), 0.01, 'gloss');
  m.strip('rear', across([[0, 0.89], [0.55, 0.89], [0.88, 0.91]]), 0.028, 'tail', { both: false, high: 0.01 });
  m.strip('rear', [[0.5, 0.86], [0.88, 0.865]], 0.012, 'tail', { high: 0.008 });
  opening(body, 'rear', rounded([[-0.74, 0.3], [0.74, 0.3], [0.7, 0.54], [-0.7, 0.54]], 0.05), 0.06, 'gloss');
  m.box(0.8, 0.03, 0.2, 0, 0.4, -2.28, 'satin', false, [0.2, 0, 0]);
  m.pipe(0.54, 0.43, -2.35, 0.07, 'chrome', true, 0.7);
  plate(m, 0.68);
  // lip at the end of the roof
  m.slab('side', wing(-1.24, 1.462, 0.36, 0.035, -0.1), 0.54, 1.08, 'gloss');
  m.slab('side', [[-1.3, 1.42], [-1.56, 1.32], [-1.58, 1.42]], 0.535, 0.02, 'gloss', true);
  mirrors(m, 0.83, 0.98, 0.72, 'gloss');
  fin(m, -0.98, 1.505);
  return finish(m, s, [body, cabin], wheel, 'blue');
}

// ---- shared pieces ----

const ring = (x, y, r) => Array.from({ length: 20 }, (_, k) => [x + Math.cos((k / 20) * Math.PI * 2) * r, y + Math.sin((k / 20) * Math.PI * 2) * r]);
// Smooth surface through rows of points
function sheet(rows) {
  const w = rows[0].length, g = new THREE.BufferGeometry(), index = [];
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < w - 1; j++) { const a = i * w + j; index.push(a, a + w, a + w + 1, a, a + w + 1, a + 1); }
  g.setFromPoints(rows.flat()).setIndex(index);
  g.computeVertexNormals();
  return g;
}
// Curved windscreen from (z0, y0, half width w0) at its foot to (z1, y1, w1) at its top
const screenRows = (z0, y0, z1, y1, w0, w1) => Array.from({ length: 7 }, (_, i) => Array.from({ length: 17 }, (_, j) => {
  const t = i / 6, u = (j / 16) * 2 - 1;
  return new THREE.Vector3(u * lerp(w0, w1, t), lerp(y0, y1, t) - 0.03 * u * u * t, lerp(z0, z1, t) - 0.3 * u * u * (1 - 0.35 * t));
}));
function seat(m, x, y, z) {
  m.pillow(0.44, 0.14, 0.5, x, y - 0.07, z + 0.1, 'leather', false, -0.14, 0.4);
  m.pillow(0.42, 0.62, 0.13, x, y + 0.25, z - 0.23, 'leather', false, -0.3, 0.4);
  for (const s of [1, -1]) { m.pillow(0.08, 0.2, 0.44, x + s * 0.21, y - 0.01, z + 0.1, 'cabin', false, -0.14, 0.5); m.pillow(0.08, 0.5, 0.18, x + s * 0.2, y + 0.23, z - 0.18, 'cabin', false, -0.3, 0.5); }
  m.pillow(0.26, 0.16, 0.1, x, y + 0.6, z - 0.34, 'leather', false, -0.25, 0.5);
}
const fin = (m, z, y) => m.slab('side', [[z + 0.1, y], [z - 0.08, y], [z - 0.09, y + 0.075], [z - 0.05, y + 0.07]], 0.012, 0.024, 'gloss');
// Black splitter under the nose and blades under the doors
function skirts(m, s, y, out) {
  const W = curve(s.W), [, fa] = s.axles, [ra] = s.axles, { deep, power } = s.nose, z1 = s.z[1] - deep, lip = [];
  for (let i = 0; i <= 14; i++) { const k = 1 - i / 14; lip.push([W(z1) * k + (k ? out * 0.5 : 0), z1 + deep * (1 - k ** power) ** (1 / power) + out]); }
  lip.unshift([W(z1) + out * 0.4, fa + 0.42]);
  m.slab('top', [...lip, ...lip.slice(0, -1).map(([x, z]) => [-x, z]).reverse()], y + 0.018, 0.022, 'gloss');
  m.slab('top', [[W(0.8) - 0.12, fa - 0.42], [W(-0.8) - 0.12, ra + 0.42], [W(-0.8) + 0.03, ra + 0.42], [W(0) - 0.01, 0], [W(0.8) + 0.02, fa - 0.42]].reverse(), y + 0.03, 0.022, 'gloss', true);
}
// Adds what every car has and packs the geometry. The rear calipers never move, so they are part of the body.
function finish(m, s, hulls, wheel, brakes) {
  for (const h of hulls) m.hull(h);
  floor(m, s);
  const [ra, fa] = s.axles, track = curve(s.W)(fa) + (s.flare ?? 0.03) - 0.02 - wheel.wide / 2;
  caliper(m, wheel, brakes, 1, [track, wheel.r, ra], true);
  const c = new Parts();
  caliper(c, wheel, brakes, -1);
  return { body: m.geometry(), wheel: wheelGeometry(wheel), caliper: c.geometry(), track, front: fa, rear: ra };
}

// Lengths in meters. rider: how the student sits in the open car; seat = middle of the driver along x, `grip` in the
// steering wheel's own axes (see RiderPose in js/game/player.js). steer: height, place along z and tilt of that wheel.
const SHAPE = {
  supercar: { make: supercar, radius: 0.345, size: { L: 4.62, W: 2.0, H: 1.17 }, rider: null },
  spyder: {
    make: spyder, radius: 0.345, size: { L: 4.45, W: 2.0, H: 1.1 }, steer: { y: 0.72, z: 0.36, tilt: 0.38 },
    rider: { seat: 0.36, hips: [0, 0.45, -0.17], lean: -0.22, grip: [0.165, 0.02, 0], feet: [[0.1, 0.24, 0.66], [-0.1, 0.24, 0.7]] },
  },
  tourer: { make: tourer, radius: 0.36, size: { L: 4.78, W: 1.96, H: 1.29 }, rider: null },
  saloon: { make: saloon, radius: 0.37, size: { L: 5.17, W: 1.95, H: 1.48 }, rider: null },
  crossover: { make: crossover, radius: 0.385, size: { L: 4.67, W: 1.97, H: 1.58 }, rider: null },
};

const models = new Map(); // cars of one kind share their geometry

// Returns { group, steer, shape, wheelbase, size, roll(meters), turn(angle), pedal(), parked(on), brake(on) }.
export function createCarModel(kind, color) {
  const shape = SHAPE[kind];
  if (!models.has(kind)) models.set(kind, shape.make());
  const parts = models.get(kind), group = new THREE.Group(), lit = [];
  const mesh = (geometry, parent, shadow = true) => {
    const m = new THREE.Mesh(geometry, carMaterial(color));
    m.castShadow = shadow; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  lit.push(mesh(parts.body, group));
  const wheels = [], hubs = [];
  for (const z of [parts.front, parts.rear]) for (const s of [1, -1]) {
    const hub = new THREE.Group();
    hub.position.set(s * parts.track, shape.radius, z);
    hub.scale.x = s; // the right wheels are mirrored
    group.add(hub);
    wheels.push(mesh(parts.wheel, hub));
    if (z === parts.front) { hubs.push(hub); mesh(parts.caliper, hub, false); }
  }
  const steer = new THREE.Group(), tilt = shape.steer?.tilt ?? 0;
  group.add(steer);
  if (parts.wheelHand) {
    steer.position.set(shape.rider.seat, shape.steer.y, shape.steer.z);
    steer.rotation.set(tilt, 0, 0);
    mesh(parts.wheelHand, steer);
    const pane = new THREE.Mesh(parts.clear, carMaterial(color, 'on', true));
    group.add(pane);
  }
  let off = false, braking = false;
  const lamps = () => { for (const m of lit) m.material = carMaterial(color, braking ? (off ? 'offBrake' : 'brake') : off ? 'off' : 'on'); };
  return {
    group, steer, shape, wheelbase: parts.front - parts.rear, size: shape.size,
    roll(meters) { for (const w of wheels) w.rotation.x = (w.rotation.x + meters / shape.radius) % (Math.PI * 2); },
    turn(angle) {
      for (const h of hubs) h.rotation.y = angle;
      steer.rotation.z = clamp(-angle * 2.2, -1.2, 1.2); // seen from the seat, left is anticlockwise
    },
    pedal() {},
    parked(on) { if (on !== off) { off = on; lamps(); } },
    brake(on) { if (on !== braking) { braking = on; lamps(); } },
  };
}
