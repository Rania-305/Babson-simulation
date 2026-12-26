// Simple, slightly desaturated houses around campus, plus the small unnamed sheds on it
// (DESIGN.md §4.5). Everything is generated from the map footprints and merged into a few
// large meshes that share one material, so the whole neighborhood costs a handful of draw calls.
//
// A footprint is measured along its longest walls and covered with overlapping rectangles;
// each rectangle carries its own gable or hip roof at the same pitch, so wings meet the main
// roof in proper valleys. Footprints that are not made of right angles get a shallow hip that
// follows their outline, and large blocks get a flat roof with a parapet.
import * as THREE from 'three';
import { PALETTE } from '../config.js';
import { insetPolygon, mulberry32, pointInPolygon, safeInset } from '../map/geom.js';
import { daylight } from './daylight.js';

const CHUNK = 420; // meters; houses are merged into tiles of this size for culling
const EAVE = 0.4; // roof overhang
const FLOOR = 2.75;
const LIT_SHARE = 0.42; // share of windows lit at full windowGlow
const FLAT_AREA = 700; // footprints above this size (m²) are blocks with flat roofs
const SHED_AREA = 450; // unnamed campus buildings up to this size count as sheds
const PLAIN = 0, SIDING = 1, SHINGLE = 2, BRICK = 3; // surface pattern drawn by the shader

const hsl = {};
// Off-campus colors sit back: less saturated than their campus counterparts.
const muted = (hex, sat = 0.62, light = 1) => {
  const c = new THREE.Color(hex); c.getHSL(hsl);
  return c.setHSL(hsl.h, hsl.s * sat, Math.min(1, hsl.l * light));
};
const WALLS = [PALETTE.house, PALETTE.white, PALETTE.trim, PALETTE.stone, PALETTE.modern, PALETTE.glass, PALETTE.wetland].map((c, i) => muted(c, i > 4 ? 0.45 : 0.7, i > 5 ? 1.35 : 1));
const ROOFS = [PALETTE.shingle, PALETTE.slate, PALETTE.asphalt, PALETTE.granite].map((c) => muted(c, 0.7, 0.9));
const TRIM = muted(PALETTE.trim), GLASS = muted(PALETTE.window), STONE = muted(PALETTE.granite), BRICKS = muted(PALETTE.brick, 0.62);
const DOORS = [PALETTE.door, PALETTE.brickDark, PALETTE.shutter, PALETTE.trim].map((c) => muted(c, 0.7));
const SHUTTERS = [PALETTE.shutter, PALETTE.door, PALETTE.slate].map((c) => muted(c, 0.7));
const FLAT_ROOF = muted(PALETTE.roofFlat, 0.7, 0.9);

// Triangle collector. Positions are given in map coordinates plus height above `base`: [x, y, up].
class Mesher {
  constructor() { this.base = 0; this.pos = []; this.nrm = []; this.col = []; this.info = []; }
  // info = (surface pattern, window id: 0 = not a window, base)
  face(pts, color, kind = PLAIN, lit = 0) {
    const [a, b, c] = pts;
    // scene normal, from the map-space cross product
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const L = Math.hypot(...n) || 1; n = n.map((q) => q / L);
    for (let i = 1; i < pts.length - 1; i++) for (const p of [a, pts[i], pts[i + 1]]) {
      this.pos.push(p[0], this.base + p[2], -p[1]); this.nrm.push(n[0], n[2], -n[1]);
      this.col.push(color.r, color.g, color.b); this.info.push(kind, lit, this.base);
    }
  }
  // Upright rectangle on a wall from a to b (interior on the left), from s0 to s1 along it.
  panel(w, s0, s1, z0, z1, out, color, kind, lit) {
    const p = (s, z) => [w.a.x + w.dx * s + w.dy * out, w.a.y + w.dy * s - w.dx * out, z];
    this.face([p(s0, z0), p(s1, z0), p(s1, z1), p(s0, z1)], color, kind, lit);
  }
  // Box without a bottom; frame maps local (u, v) to map (x, y).
  box(f, u0, v0, u1, v1, z0, z1, color, kind = PLAIN, topColor = color) {
    const c = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => f.at(u, v));
    for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; this.face([[...a, z0], [...b, z0], [...b, z1], [...a, z1]], color, kind); }
    this.face(c.map((p) => [...p, z1]), topColor);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aHouse', new THREE.Float32BufferAttribute(this.info, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function houseMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glow = new THREE.Color(PALETTE.lampGlow);
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGlow = daylight.windowGlow; s.uniforms.uNight = daylight.night; s.uniforms.uWarm = { value: glow };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aHouse; varying vec2 vHouse; varying vec3 vSpot;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // x = meters along the wall, y = height above the ground floor, z = meters down the roof slope
        vec2 across = normalize(vec2(normal.z, -normal.x) + vec2(1e-5, 0.0));
        float up = position.y - aHouse.z;
        vHouse = aHouse.xy; vSpot = vec3(dot(position.xz, across), up, up / max(0.2, sqrt(1.0 - normal.y * normal.y)));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vHouse; varying vec3 vSpot; uniform float uGlow; uniform float uNight; uniform vec3 uWarm;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fine = 1.0 - smoothstep(14.0, 55.0, length(vViewPosition)); // courses fade out before they can shimmer
        float course = vHouse.x < 1.5 ? vSpot.y / 0.2 : vHouse.x < 2.5 ? vSpot.z / 0.3 : vSpot.y / 0.15;
        float line = smoothstep(0.62, 0.95, fract(course));
        float brick = vHouse.x > 2.5 ? step(0.9, fract(vSpot.x / 0.42 + 0.5 * mod(floor(course), 2.0))) : 0.0;
        if (vHouse.x > 0.5) diffuseColor.rgb *= 1.0 - fine * 0.16 * max(line, brick);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vHouse.y > 0.0) { // windows come on one after another as the evening glow rises
          float lit = step(0.01, uGlow) * step(vHouse.y, uGlow * ${LIT_SHARE.toFixed(2)});
          diffuseColor.rgb *= 1.0 - 0.6 * max(lit, uNight);
          totalEmissiveRadiance += uWarm * lit * mix(0.5, 0.8, uGlow) * 0.72;
        }`);
  };
  mat.customProgramCacheKey = () => 'house';
  return mat;
}

// ---- footprint analysis ----

// Local frame along the longest wall direction (length-weighted, folded to 90 degrees).
function frameOf(b) {
  let sx = 0, sy = 0;
  const n = b.pts.length;
  for (let i = 0; i < n; i++) {
    const p = b.pts[i], q = b.pts[(i + 1) % n], L = Math.hypot(q.x - p.x, q.y - p.y), a = Math.atan2(q.y - p.y, q.x - p.x) * 4;
    sx += Math.cos(a) * L * L; sy += Math.sin(a) * L * L;
  }
  const t = Math.atan2(sy, sx) / 4, c = Math.cos(t), s = Math.sin(t), o = b.centroid;
  return {
    at: (u, v) => [o.x + u * c - v * s, o.y + u * s + v * c],
    local: (p) => ({ x: (p.x - o.x) * c + (p.y - o.y) * s, y: (p.y - o.y) * c - (p.x - o.x) * s }),
  };
}

// Sorted coordinates with near-equal ones merged.
function levels(values) {
  const out = [];
  for (const v of values.sort((a, b) => a - b)) if (!out.length || v - out.at(-1) > 0.6) out.push(v);
  return out;
}

// Covers a right-angled footprint with the fewest large rectangles; null if it has other angles.
function rectangles(pts, area) {
  const xs = levels(pts.map((p) => p.x)), ys = levels(pts.map((p) => p.y));
  const nx = xs.length - 1, ny = ys.length - 1;
  if (nx < 1 || ny < 1) return null;
  const inside = [], todo = [];
  let covered = 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const k = pointInPolygon((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, pts);
    inside[j * nx + i] = todo[j * nx + i] = k;
    if (k) covered += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
  }
  // slanted corners and curved bays lower the overlap between the grid and the real outline
  let slack = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    slack += Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (Math.abs(covered - area) > area * 0.1 || slack > area * 0.25) return null;

  const rects = [];
  for (let guard = 0; guard < 7 && todo.some(Boolean); guard++) {
    let best = null, score = 0;
    for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) {
      let i1 = nx;
      for (let j = j0; j < ny; j++) {
        let i = i0;
        while (i < i1 && inside[j * nx + i]) i++;
        i1 = i;
        if (i1 <= i0) break;
        let fresh = 0;
        for (let a = i0; a < i1; a++) for (let c = j0; c <= j; c++) if (todo[c * nx + a]) fresh += (xs[a + 1] - xs[a]) * (ys[c + 1] - ys[c]);
        const w = xs[i1] - xs[i0], h = ys[j + 1] - ys[j0];
        const s = fresh * (0.75 + 0.25 * Math.min(1, Math.min(w, h) / 6)); // prefers solid shapes over slivers
        if (s > score) { score = s; best = { i0, i1, j0, j1: j + 1 }; }
      }
    }
    if (!best) break;
    for (let a = best.i0; a < best.i1; a++) for (let c = best.j0; c < best.j1; c++) todo[c * nx + a] = false;
    rects.push({ x0: xs[best.i0], x1: xs[best.i1], y0: ys[best.j0], y1: ys[best.j1] });
  }
  return rects;
}

// ---- roofs ----

// Gable or hip over a local rectangle, ridge along its longer side. open0/open1: is that ridge end
// an outside wall (gets a gable wall and an overhang) or buried in the main roof?
function pitchedRoof(m, f, r, eave, pitch, hip, look, open0 = true, open1 = true) {
  const flip = r.y1 - r.y0 > r.x1 - r.x0;
  const at = flip ? (u, v, z) => [...f.at(-v, u), z] : (u, v, z) => [...f.at(u, v), z];
  const [u0, u1, v0, v1] = flip ? [r.y0, r.y1, -r.x1, -r.x0] : [r.x0, r.x1, r.y0, r.y1];
  const half = (v1 - v0) / 2, mid = (v0 + v1) / 2, top = eave + half * pitch;
  const lo = eave - EAVE * pitch, T = 0.16; // roof plane at the overhang, and slab thickness
  const e0 = open0 ? u0 - (hip ? EAVE : 0.3) : u0, e1 = open1 ? u1 + (hip ? EAVE : 0.3) : u1;
  const V0 = v0 - EAVE, V1 = v1 + EAVE;
  const inset0 = hip && open0 ? half + EAVE : 0, inset1 = hip && open1 ? half + EAVE : 0;
  const k = T + 0.02, peak = top + T;
  const a = at(e0, V0, lo + T), b = at(e1, V0, lo + T), c = at(e1, V1, lo + T), d = at(e0, V1, lo + T);
  const p = at(e0 + inset0, mid, peak), q = at(e1 - inset1, mid, peak);
  m.face([a, b, q, p], look.roof, SHINGLE); m.face([c, d, p, q], look.roof, SHINGLE);
  if (inset0) m.face([d, a, p], look.roof, SHINGLE);
  if (inset1) m.face([b, c, q], look.roof, SHINGLE);
  // fascia boards and soffit
  const drop = (s) => [s[0], s[1], s[2] - k];
  const edge = (s, t) => m.face([drop(s), drop(t), t, s], TRIM);
  edge(a, b); edge(c, d);
  if (hip) { if (open0) edge(d, a); if (open1) edge(b, c); m.face([drop(d), drop(c), drop(b), drop(a)], TRIM); } else {
    m.face([drop(p), drop(q), drop(b), drop(a)], TRIM); m.face([drop(q), drop(p), drop(d), drop(c)], TRIM);
    if (open0) { edge(d, p); edge(p, a); m.face([at(u0, v1, eave), at(u0, v0, eave), at(u0, mid, top)], look.wall, look.pattern); }
    if (open1) { edge(b, q); edge(q, c); m.face([at(u1, v0, eave), at(u1, v1, eave), at(u1, mid, top)], look.wall, look.pattern); }
    // attic window
    for (const [u, s, open] of [[u0, -1, open0], [u1, 1, open1]]) if (open && half * pitch > 2) {
      const pane = (w, z0, z1, out, color, lit) => m.face([at(u + s * out, mid - s * w, z0), at(u + s * out, mid + s * w, z0), at(u + s * out, mid + s * w, z1), at(u + s * out, mid - s * w, z1)], color, PLAIN, lit);
      pane(0.52, eave + 0.32, eave + 1.62, 0.04, TRIM, 0); pane(0.4, eave + 0.44, eave + 1.5, 0.07, GLASS, look.lit());
    }
  }
  return { top, flip, mid, u0, u1, at };
}

function roofRects(m, f, rects, eave, pitch, hip, look) {
  const main = rects.reduce((a, r) => (a && (a.x1 - a.x0) * (a.y1 - a.y0) >= (r.x1 - r.x0) * (r.y1 - r.y0) ? a : r), null);
  let ridge = null;
  for (const r of rects) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    // the pitch flattens on very deep buildings, so roofs never tower over their walls
    const slope = Math.min(pitch, 4.2 / (Math.min(w, h) / 2));
    if (r === main) { ridge = pitchedRoof(m, f, r, eave, slope, hip, look); continue; }
    // a wing stops under the middle of the main roof instead of poking out on its far side
    const q = { ...r }, open = [true, true], cx = (main.x0 + main.x1) / 2, cy = (main.y0 + main.y1) / 2;
    const alongX = w >= h;
    const [lo, hi, M0, M1, mc] = alongX ? ['x0', 'x1', main.x0, main.x1, cx] : ['y0', 'y1', main.y0, main.y1, cy];
    if (q[lo] >= M0 - 0.1 && q[lo] < M1 && q[hi] > M1 + 0.1) { q[lo] = Math.max(q[lo], Math.min(mc, q[hi] - 1)); open[0] = false; }
    if (q[hi] <= M1 + 0.1 && q[hi] > M0 && q[lo] < M0 - 0.1) { q[hi] = Math.min(q[hi], Math.max(mc, q[lo] + 1)); open[1] = false; }
    pitchedRoof(m, f, q, eave - 0.03, slope, hip, look, open[0], open[1]);
  }
  return ridge;
}

// Shallow hip that follows any outline, finished with a flat cap.
function outlineRoof(m, b, eave, look) {
  const inset = safeInset(b.pts, Math.min(3.5, Math.sqrt(b.area) * 0.2), 0.5);
  if (!inset) return flatRoof(m, b, eave, look);
  const cap = inset.pts, top = eave + inset.d * 0.6;
  for (let i = 0; i < b.pts.length; i++) {
    const j = (i + 1) % b.pts.length, p = b.pts[i], q = b.pts[j];
    m.face([[p.x, p.y, eave], [q.x, q.y, eave], [cap[j].x, cap[j].y, top], [cap[i].x, cap[i].y, top]], look.roof, SHINGLE);
  }
  fill(m, cap, top, look.roof);
  return top;
}

function flatRoof(m, b, top, look) {
  const inner = insetPolygon(b.pts, 0.35), H = 0.7;
  fill(m, b.pts, top, FLAT_ROOF);
  if (!inner) return top;
  b.pts.forEach((p, i) => {
    const j = (i + 1) % b.pts.length, q = b.pts[j], a = inner[i], c = inner[j];
    m.face([[p.x, p.y, top], [q.x, q.y, top], [q.x, q.y, top + H], [p.x, p.y, top + H]], look.wall, look.pattern);
    m.face([[p.x, p.y, top + H], [q.x, q.y, top + H], [c.x, c.y, top + H], [a.x, a.y, top + H]], TRIM);
    m.face([[c.x, c.y, top], [a.x, a.y, top], [a.x, a.y, top + H], [c.x, c.y, top + H]], look.wall);
  });
  return top + H;
}

function fill(m, pts, z, color) {
  const v = pts.map((p) => new THREE.Vector2(p.x, p.y));
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
    const [a, b, c] = t.map((i) => [pts[i].x, pts[i].y, z]);
    m.face((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? [a, b, c] : [a, c, b], color);
  }
}

// ---- walls ----

function wallsOf(b) {
  return b.pts.map((a, i) => {
    const c = b.pts[(i + 1) % b.pts.length], L = Math.hypot(c.x - a.x, c.y - a.y);
    return { a, L, dx: (c.x - a.x) / L, dy: (c.y - a.y) / L };
  });
}

function windowAt(m, w, s, z, width, height, look, shutters) {
  m.panel(w, s - width / 2 - 0.12, s + width / 2 + 0.12, z - 0.12, z + height + 0.14, 0.04, TRIM);
  const lit = look.lit();
  // double-hung sashes: two panes with the rail showing between them
  m.panel(w, s - width / 2, s + width / 2, z, z + height / 2 - 0.04, 0.07, GLASS, PLAIN, lit);
  m.panel(w, s - width / 2, s + width / 2, z + height / 2 + 0.04, z + height, 0.07, GLASS, PLAIN, lit);
  if (shutters) for (const k of [-1, 1]) {
    const c = s + k * (width / 2 + 0.32);
    m.panel(w, c - 0.18, c + 0.18, z - 0.06, z + height + 0.06, 0.055, look.shutter);
  }
}

function dressWalls(m, b, walls, floors, eave, look, doorWall) {
  for (const w of walls) {
    m.panel(w, 0, w.L, 0, eave, 0, look.wall, look.pattern);
    if (w.L > 1) m.panel(w, 0, w.L, 0, 0.35, 0.03, STONE);
    const n = Math.floor((w.L - 0.9) / look.spacing);
    if (n < 1) continue;
    const door = w === doorWall ? Math.floor(n / 2) : -1;
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) * w.L) / n;
      for (let k = 0; k < floors; k++) {
        if (k === 0 && i === door) {
          m.panel(w, s - 0.68, s + 0.68, 0.2, 2.62, 0.05, TRIM);
          m.panel(w, s - 0.48, s + 0.48, 0.2, 2.4, 0.08, look.door);
          // step and hood; u runs against the wall direction, so that (u, outward) is a right-handed frame
          const f = { at: (u, v) => [w.a.x + w.dx * (s - u) + w.dy * v, w.a.y + w.dy * (s - u) - w.dx * v] };
          m.box(f, -0.9, 0, 0.9, 0.95, 0, 0.2, STONE);
          m.box(f, -0.95, 0, 0.95, 0.75, 2.66, 2.8, TRIM);
          continue;
        }
        windowAt(m, w, s, 0.95 + k * look.floor, look.window, 1.35, look, look.shutters && w.L / n > look.window + 1.5);
      }
    }
  }
}

function buildHouse(m, b) {
  const rand = mulberry32(((typeof b.id === 'number' ? b.id : 7) * 2654435761) >>> 0), pick = (list) => list[Math.floor(rand() * list.length)];
  const big = b.area > FLAT_AREA, shed = b.area < 70, openSided = b.kind === 'roof' || b.kind === 'carport';
  const look = {
    wall: big ? (rand() < 0.6 ? BRICKS : pick(WALLS)) : pick(WALLS).clone(), roof: pick(ROOFS), door: pick(DOORS), shutter: pick(SHUTTERS),
    shutters: !big && !shed && rand() < 0.45, spacing: big ? 3.2 : 2.7, window: big ? 1.5 : 0.95, floor: big ? 3.4 : FLOOR,
    lit: () => 0.02 + rand() * 0.98, pattern: SIDING,
  };
  if (look.wall === BRICKS || (!shed && rand() < 0.12)) { look.wall = BRICKS; look.pattern = BRICK; }
  const walls = wallsOf(b);
  const floors = big ? Math.max(2, Math.round((b.height - 1) / 3.4)) : b.height < 5 ? 1 : rand() < 0.22 ? 1 : 2;
  const eave = big ? floors * look.floor + 0.5 : shed ? 2.4 : floors * FLOOR + 0.35;

  if (openSided) { // a plain roof on posts
    for (const p of b.pts) { const f = { at: (u, v) => [p.x + u, p.y + v] }; m.box(f, -0.1, -0.1, 0.1, 0.1, 0, 2.7, TRIM); }
    fill(m, b.pts, 2.9, look.roof);
    fill(m, [...b.pts].reverse(), 2.7, TRIM);
    for (const w of walls) m.panel(w, 0, w.L, 2.7, 2.9, 0, TRIM);
    return 2.9;
  }
  const front = walls.reduce((a, w) => (w.L > a.L ? w : a)); // the door goes on the longest wall
  if (shed) {
    for (const w of walls) m.panel(w, 0, w.L, 0, eave, 0, look.wall, look.pattern);
    m.panel(front, front.L / 2 - 0.85, front.L / 2 + 0.85, 0.05, 2.1, 0.05, TRIM);
    m.panel(front, front.L / 2 - 0.72, front.L / 2 + 0.72, 0.05, 1.98, 0.08, look.door);
  } else dressWalls(m, b, walls, floors, eave, look, front);

  if (big) return flatRoof(m, b, eave, look);
  const f = frameOf(b), rects = rectangles(b.pts.map(f.local), b.area);
  if (!rects) return outlineRoof(m, b, eave, look);
  const ridge = roofRects(m, f, rects, eave, shed ? 0.5 : 0.62 + rand() * 0.16, !shed && rand() < 0.28, look);
  if (!shed && rand() < 0.8) { // chimney astride the ridge, a little off the middle
    const u = ridge.u0 + (ridge.u1 - ridge.u0) * (rand() < 0.5 ? 0.3 : 0.7), z = ridge.top;
    const at = { at: (a, c) => ridge.at(u + a, ridge.mid + c, 0).slice(0, 2) };
    m.box(at, -0.4, -0.55, 0.4, 0.55, z - 1.2, z + 0.95, BRICKS, BRICK);
    m.box(at, -0.48, -0.63, 0.48, 0.63, z + 0.95, z + 1.1, STONE);
  }
  return ridge.top + 0.2;
}

// Buildings this module can stand in for: everything off campus, and small unnamed ones on it.
const isPlain = (b) => !b.campus || (!b.num && !b.approx && b.area < SHED_AREA);

// covered: ids that already have a model and must be left alone.
export function buildHouses(buildings, covered = new Set()) {
  const group = new THREE.Group();
  group.name = 'houses';
  const replaced = new Set(), tops = new Map(), tiles = new Map();
  for (const b of buildings) {
    if (covered.has(b.id) || !isPlain(b)) continue;
    const key = `${Math.floor(b.centroid.x / CHUNK)},${Math.floor(b.centroid.y / CHUNK)}`;
    if (!tiles.has(key)) tiles.set(key, new Mesher());
    tiles.get(key).base = b.base;
    tops.set(b.id, buildHouse(tiles.get(key), b));
    replaced.add(b.id);
  }
  const mat = houseMaterial();
  for (const [key, m] of tiles) {
    const mesh = new THREE.Mesh(m.geometry(), mat);
    mesh.name = `houses-${key}`;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, replaced, tops };
}
