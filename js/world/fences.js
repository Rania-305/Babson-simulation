// Fences around the playing fields: dark windscreens with white lettering, chain-link, waist-high rails and ball nets.
// Traced on the 2025 aerials (Building-refs/photos/aerial/14 and 15) and the field photos (general/26 to 31).
import * as THREE from 'three';
import { FIELD_GLSL, groundField } from './ground.js';
import { FENCES, LETTERS } from './fence-lines.js';

const STEEL = 0x24282a, COLORS = { black: 0x15181a, green: 0x1b2c26, brick: 0x7a4233, pale: 0x9da3a4, yellow: 0xd8b13a };
const INK = '#e9ebe8';
// bay: distance between posts, post: their thickness, rail: thickness of the top rail
const KINDS = {
  screen: { bay: 3, post: 0.08, rail: 0.06 },
  mesh: { bay: 3, post: 0.08, rail: 0.05, wire: 0 },
  rail: { bay: 2.5, post: 0.06, rail: 0.05, wire: 0 },
  net: { bay: 9, post: 0.2, rail: 0, wire: 1, sag: 0.09 }, // hangs between tall poles; sag is a share of the height
};
const STEP = 0.3, THICK = 0.22; // spacing and radius of the round obstacles that make a fence solid

export function buildFences(campus, collision) {
  const group = new THREE.Group(), field = groundField(campus), ground = collision.groundAt;
  group.name = 'fences';
  const solidMat = litMaterial(field, { vertexColors: true, side: THREE.DoubleSide }), wireMat = wireMaterial(field);
  const names = [...new Set(FENCES.map((f) => f.field))], sheet = letterSheet(LETTERS);
  let count = 0;

  for (const name of names) { // one set of meshes per field, so that fields out of view cost nothing
    const solid = builder(), wire = builder(), letters = builder();
    for (const f of FENCES) if (f.field === name) { count++; for (const part of cut(f)) fence(f, part, solid, wire); }
    LETTERS.forEach((l, i) => { if (l.field === name) letter(l, sheet.rows[i], letters); });
    group.add(...[solid.mesh(solidMat, 'color'), wire.mesh(wireMat, 'aWire'), letters.mesh(sheet.material(field), 'uv')].filter(Boolean));
    group.children.forEach((m) => { m.receiveShadow = true; m.castShadow = m.material === solidMat; });
  }
  return { group, count };

  // One unbroken stretch of fence between two gates or ends.
  function fence(f, pts, solid, wire) {
    const k = KINDS[f.kind], hex = COLORS[f.color ?? 'black'], frame = f.color === 'pale' ? hex : STEEL, cap = COLORS[f.cap] ?? (f.kind === 'screen' ? hex : frame), up = f.from ?? 0; // from: a net may start above a lower fence
    const foot = (p) => new THREE.Vector3(p.x, ground(p.x, p.y), -p.y);
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / (f.bay ?? k.bay)));
      const at = (t) => foot({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      for (let j = 0; j < n; j++) {
        const p = at(j / n), q = at((j + 1) / n), w = L / n;
        solid.post(p, f.h, f.post ?? k.post, frame);
        if (i === pts.length - 1 && j === n - 1) solid.post(q, f.h, f.post ?? k.post, frame);
        if (k.rail) for (const y of [f.h, ...(f.bars ?? [])]) solid.beam(p, q, y, k.rail, cap);
        if (f.kind === 'screen') solid.panel(p, q, -0.1, f.h - 0.03, hex);
        else if (!k.sag) wire.net(p, q, up, up, f.h, f.h, run, w, k.wire);
        else for (let s = 0, m = 6; s < m; s++) { // the upper edge of a net hangs in a curve
          const top = (t) => f.h - 0.15 - 4 * t * (1 - t) * k.sag * f.h;
          wire.net(p.clone().lerp(q, s / m), p.clone().lerp(q, (s + 1) / m), up, up, top(s / m), top((s + 1) / m), run + (w * s) / m, w / m, k.wire);
        }
        run += w;
      }
      // Circles rather than wall polygons: those push a walker out on the far side of anything thinner than the walker.
      // The camera looks past circles this small, which suits chain-link.
      if (!up) for (let j = 0, m = Math.ceil(L / STEP); j <= m; j++) collision.addCircle(a.x + ((b.x - a.x) * j) / m, a.y + ((b.y - a.y) * j) / m, THICK, f.h);
      if (f.kind === 'screen') { // opaque, so the camera must stay on the walker's side; the circles keep walkers off this
        const nx = (-(b.y - a.y) / L) * 0.05, ny = ((b.x - a.x) / L) * 0.05, base = Math.min(ground(a.x, a.y), ground(b.x, b.y));
        collision.addPolygon([{ x: a.x - nx, y: a.y - ny }, { x: b.x - nx, y: b.y - ny }, { x: b.x + nx, y: b.y + ny }, { x: a.x + nx, y: a.y + ny }], f.h, base);
      }
    }
  }

  // White lettering just in front of its screen, bent along with it.
  function letter(l, row, out) {
    const lines = FENCES.filter((f) => f.field === l.field && f.kind === 'screen').map((f) => ({ f, line: measured(f.pts.map(([x, y]) => ({ x, y }))) }));
    let best = null;
    for (const c of lines) { const n = nearest(c.line, l); if (!best || n.d < best.d) best = { ...c, ...n }; }
    if (!best) return;
    const { f, line, s } = best, size = l.size ?? f.h * 0.5, half = (size * row.aspect) / 2, middle = l.up ?? f.h / 2;
    const at = (d) => pointAt(line, d), m = at(s), ahead = at(s + 0.1);
    // seen from l.face, does the line run to the right?
    const dx = ahead.x - m.x, dy = ahead.y - m.y, side = Math.sign(dx * (l.face[1] - m.y) - dy * (l.face[0] - m.x)) || 1, right = side < 0;
    const stops = [s - half, ...line.at.filter((d) => d > s - half && d < s + half), s + half].flatMap((d, i, all) => { // no piece longer than a bay, so it keeps to the slope
      const next = all[i + 1], n = next === undefined ? 1 : Math.max(1, Math.ceil((next - d) / 1.5));
      return next === undefined ? [d] : Array.from({ length: n }, (_, j) => d + ((next - d) * j) / n);
    });
    for (let i = 1; i < stops.length; i++) {
      const mid = at((stops[i - 1] + stops[i]) / 2), [p, q] = [stops[i - 1], stops[i]].map((d) => {
        const c = at(d), nx = -mid.dy * side * 0.06, ny = mid.dx * side * 0.06; // clear of the screen and its posts
        return new THREE.Vector3(c.x + nx, ground(c.x, c.y) + middle, -(c.y + ny));
      });
      const u = [stops[i - 1], stops[i]].map((d) => { const t = (d - s + half) / (2 * half); return (right ? t : 1 - t) * row.width; });
      const ends = right ? [p, q, u[0], u[1]] : [q, p, u[1], u[0]];
      out.decal(ends[0], ends[1], size / 2, ends[2], ends[3], row.v0, row.v1);
    }
  }
}

// ---- lines ----

function measured(pts) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, at, length: at.at(-1) };
}
function pointAt({ pts, at }, s) {
  let i = 1;
  while (i < pts.length - 1 && at[i] < s) i++;
  const a = pts[i - 1], b = pts[i], L = at[i] - at[i - 1], dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
  return { x: a.x + dx * (s - at[i - 1]), y: a.y + dy * (s - at[i - 1]), dx, dy };
}
function nearest({ pts, at }, p) {
  let best = { d: Infinity, s: 0 };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = at[i] - at[i - 1], t = Math.max(0, Math.min(L, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L));
    const d = Math.hypot(a.x + ((b.x - a.x) * t) / L - p.x, a.y + ((b.y - a.y) * t) / L - p.y);
    if (d < best.d) best = { d, s: at[i - 1] + t };
  }
  return best;
}
// The stretches of a fence that are left between its gates [x, y, width].
function cut(f) {
  const line = measured(f.pts.map(([x, y]) => ({ x, y }))), out = [];
  const holes = (f.gates ?? []).map(([x, y, w]) => { const { s } = nearest(line, { x, y }); return [s - w / 2, s + w / 2]; }).sort((a, b) => a[0] - b[0]);
  let from = 0;
  for (const [a, b] of [...holes, [line.length, line.length]]) {
    if (a - from > 0.3) out.push([pointAt(line, from), ...line.pts.filter((_, i) => line.at[i] > from + 0.05 && line.at[i] < a - 0.05), pointAt(line, a)]);
    from = Math.max(from, b);
  }
  return out;
}

// ---- meshes ----

function builder() {
  const pos = [], nrm = [], extra = [], color = new THREE.Color(), u = new THREE.Vector3(), v = new THREE.Vector3();
  const quad = (a, b, c, d, e) => { // counterclockwise from the front; e: the extra attribute per corner
    const n = u.subVectors(b, a).cross(v.subVectors(d, a)).normalize();
    [a, b, c, a, c, d].forEach((p, i) => { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); extra.push(...e[[0, 1, 2, 0, 2, 3][i]]); });
  };
  const paint = (hex) => { color.set(hex); const c = [color.r, color.g, color.b]; return [c, c, c, c]; };
  const V = (p, y, x = 0, z = 0) => new THREE.Vector3(p.x + x, p.y + y, p.z + z);
  return {
    panel(p, q, low, high, hex) { quad(V(p, low), V(q, low), V(q, high), V(p, high), paint(hex)); },
    post(p, h, w, hex) {
      const r = w / 2, c = paint(hex), y0 = -0.3, y1 = h + 0.04, k = [[-r, r], [r, r], [r, -r], [-r, -r]];
      k.forEach(([x, z], i) => { const [x2, z2] = k[(i + 1) % 4]; quad(V(p, y0, x, z), V(p, y0, x2, z2), V(p, y1, x2, z2), V(p, y1, x, z), c); });
      quad(...k.map(([x, z]) => V(p, y1, x, z)), c);
    },
    beam(p, q, y, w, hex) { // top rail
      const L = Math.hypot(q.x - p.x, q.z - p.z), r = w / 2, x = (-(q.z - p.z) / L) * r, z = ((q.x - p.x) / L) * r, c = paint(hex);
      quad(V(p, y - r, x, z), V(q, y - r, x, z), V(q, y + r, x, z), V(p, y + r, x, z), c);
      quad(V(q, y - r, -x, -z), V(p, y - r, -x, -z), V(p, y + r, -x, -z), V(q, y + r, -x, -z), c);
      quad(V(p, y + r, x, z), V(q, y + r, x, z), V(q, y + r, -x, -z), V(p, y + r, -x, -z), c);
    },
    net(p, q, low0, low1, high0, high1, s, w, kind) { quad(V(p, low0), V(q, low1), V(q, high1), V(p, high0), [[s, low0, kind], [s + w, low1, kind], [s + w, high1, kind], [s, high0, kind]]); },
    decal(p, q, r, u0, u1, v0, v1) { quad(V(p, -r), V(q, -r), V(q, r), V(p, r), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); },
    mesh(material, name) {
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute(name, new THREE.Float32BufferAttribute(extra, name === 'uv' ? 2 : 3));
      return new THREE.Mesh(g, material);
    },
  };
}

// Lambert that also takes the light of the lamps, like walls.js. `wire` adds the attribute aWire and GLSL that sets the opacity.
function litMaterial(field, options, wire = '') {
  const mat = new THREE.MeshLambertMaterial(options);
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vMap;${wire && ' attribute vec3 aWire; varying vec3 vWire;'}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvMap = vec2(position.x, -position.z);${wire && ' vWire = aWire;'}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vMap;${wire && ' varying vec3 vWire;'}\n${FIELD_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${wire}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight(diffuseColor.rgb, gLand(vMap).b);');
  };
  mat.customProgramCacheKey = () => `fence${wire.length}`;
  return mat;
}

// Diamonds of wire (0) or square net (1). Once a cell nears the size of a pixel it turns into an even veil, so it never shimmers.
const wireMaterial = (field) => litMaterial(field, { color: STEEL, side: THREE.DoubleSide, transparent: true, depthWrite: false }, `
  bool net = vWire.z > 0.5;
  vec2 q = net ? vWire.xy / 0.12 : vec2(vWire.x + vWire.y, vWire.x - vWire.y) / 0.11;
  vec2 px = max(fwidth(q), vec2(1e-4)), off = 0.5 - abs(fract(q) - 0.5);
  float wide = net ? 0.035 : 0.06;
  vec2 line = 1.0 - smoothstep(vec2(wide), vec2(wide) + px, off);
  float veil = net ? 0.26 : 0.42;
  diffuseColor.a = mix(max(line.x, line.y) * 0.95, veil, smoothstep(0.2, 0.6, max(px.x, px.y)));`);

// All lettering on one canvas, a row each. aspect: width of a text over its height; width: its share of the canvas.
function letterSheet(letters) {
  const W = 2048, ROW = 128, canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = Math.max(1, letters.length) * ROW;
  const g = canvas.getContext('2d');
  g.fillStyle = INK; g.textBaseline = 'middle';
  const rows = letters.map((l, i) => {
    let px = 124;
    const font = () => { g.font = `900 ${px}px Rockwell, "Roboto Slab", Georgia, serif`; };
    for (font(); g.measureText(l.text).width > W - 16; font()) px -= 4;
    const w = g.measureText(l.text).width + 12;
    g.fillText(l.text, 6, (i + 0.54) * ROW);
    return { aspect: w / ROW, width: w / W, v0: 1 - (i + 1) / letters.length, v1: 1 - i / letters.length };
  });
  let material = null;
  return {
    rows,
    material(field) {
      if (material) return material;
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      return (material = litMaterial(field, { map, transparent: true, depthWrite: false }));
    },
  };
}
