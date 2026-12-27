// Voxel buildings (DESIGN.md §2.1–2.2, §4.1).
//
// Each footprint is rasterized onto a 0.5 m block grid, extruded into wall
// layers, capped with a stepped roof, and greedy-meshed into vertex-colored
// quads. Windows, doors and trim are just differently colored wall faces.
//
// Every building gets its own grid, aligned to its dominant wall direction,
// so walls stay straight and window rows stay regular on rotated buildings.
// Per-block color jitter happens in the shader (from block coordinates) so
// greedy meshing can still merge large same-colored faces.
//
// Map (x, y) -> scene (X = x, Z = -y). Local voxel axes: 0 = u (along the
// building's dominant direction), 1 = up, 2 = v (perpendicular to u).
import * as THREE from 'three';
import { daylight } from './daylight.js';
import { PALETTE, VOXEL } from '../config.js';
import { insetPolygon, polygonCentroid } from '../map/geom.js';

// voxel types
const AIR = 0, WALL = 1, PARAPET = 2, ROOF = 3, TRIM = 4, LANTERN = 5, DOME = 6, SPIRE = 7, HVAC = 8;

// palette slots, per building
const C_WALL = 0, C_BASE = 1, C_TRIM = 2, C_GLASS = 3, C_FRAME = 4, C_DOOR = 5, C_SHUTTER = 6,
  C_ROOF = 7, C_MEMBRANE = 8, C_COPING = 9, C_PARAPET = 10, C_HVAC = 11, C_DOME = 12, C_SPIRE = 13;

// Facade rules per style, in blocks. Rows are counted from the start of each
// floor: windows fill rows[0]..rows[1]; sill / lintel sit just below / above.
// Windows are w wide with g between them, centered on each straight wall run
// with at least m blocks of plain wall at both ends.
const FACADES = {
  brick: { base: true, belt: true, cornice: true, rows: [2, 4], w: 2, g: 3, m: 2, sill: true, lintel: true, frame: 'trim' },
  brickModern: { base: true, rows: [2, 4], w: 6, g: 2, m: 2, sill: true, lintel: true, frame: 'alu' },
  glass: { curtain: true, mullion: 3 }, // a mullion column after every 2 glass blocks, plus a band at each floor
  white: { rows: [2, 3], w: 3, g: 4, m: 2, shutters: true },
  stone: { rows: [2, 3], w: 2, g: 6, m: 3 },
  house: { floor: 3, rows: [1, 1], w: 1, g: 2, m: 1 },
};

function hash(n) {
  let h = typeof n === 'number' ? n | 0 : [...String(n)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const HOUSE_WALLS = [0xe9e4da, 0xd8cbb0, 0xc6d0d6, 0xeeeae2, 0xb9c4b0, 0xdac6aa, 0xa9b6c2, 0x8e9aa6, 0xf2efe8];
const STYLE_BASE = { brick: PALETTE.brick, brickModern: PALETTE.brick, glass: PALETTE.glass, white: PALETTE.white, stone: PALETTE.stone };

// Slight per-building tint so neighboring halls aren't identical.
function wallColor(style, id) {
  const r = hash(id);
  if (style === 'house') {
    const c = new THREE.Color(HOUSE_WALLS[Math.floor(r * HOUSE_WALLS.length)]);
    const hsl = {}; c.getHSL(hsl);
    return c.setHSL(hsl.h, hsl.s * 0.8, hsl.l); // off-campus is slightly desaturated (§4.5)
  }
  const base = new THREE.Color(STYLE_BASE[style] ?? PALETTE.brick);
  const hsl = {}; base.getHSL(hsl);
  return base.setHSL(hsl.h + (r - 0.5) * 0.02, hsl.s * (0.9 + r * 0.15), hsl.l * (0.94 + r * 0.12));
}

// Roof type: explicit from campus-meta, else inferred from style and size.
function roofKind(b) {
  if (b.roof) return b.roof;
  if (b.kind === 'roof' || b.kind === 'carport') return 'flat';
  if (b.style === 'house') return hash(b.id + 3) < 0.6 ? 'gable' : 'hip';
  if (b.style === 'white') return 'gable';
  if (b.style === 'glass' || b.style === 'brickModern' || b.style === 'stone') return 'flat';
  return b.area > 2600 ? 'flat' : 'hip';
}

// Dominant wall direction in [0, π/2): a length-weighted histogram of edge
// angles folded mod 90°, refined with a 4θ vector mean around the peak.
function dominantAngle(pts) {
  const bins = new Float64Array(90);
  const edges = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const deg = (((ang * 180) / Math.PI) % 90 + 90) % 90;
    bins[Math.floor(deg) % 90] += L;
    edges.push({ ang, deg, L });
  }
  let best = 0, bestW = -1;
  for (let k = 0; k < 90; k++) {
    const w = bins[(k + 89) % 90] + bins[k] + bins[(k + 1) % 90];
    if (w > bestW) { bestW = w; best = k + 0.5; }
  }
  let sx = 0, sy = 0;
  for (const e of edges) {
    const d = Math.abs(e.deg - best), diff = Math.min(d, 90 - d);
    if (diff <= 3) { sx += e.L * Math.cos(4 * e.ang); sy += e.L * Math.sin(4 * e.ang); }
  }
  const a = Math.atan2(sy, sx) / 4;
  return ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
}

// ---------------------------------------------------------------------------
// 2D mask helpers. Masks are Uint8Array(NX * NZ), index x + NX * z, with a
// 1-cell empty border so neighbor lookups never leave the array.

function erode(m, NX, NZ) {
  const o = new Uint8Array(m.length);
  for (let z = 1; z < NZ - 1; z++) for (let x = 1; x < NX - 1; x++) {
    const i = x + NX * z;
    o[i] = m[i] && m[i - 1] && m[i + 1] && m[i - NX] && m[i + NX] ? 1 : 0;
  }
  return o;
}

// Cells that stay in a gable layer s blocks up: both cells s steps away
// across the ridge are still inside the footprint.
function gableLayer(m, NX, NZ, s, acrossX) {
  const o = new Uint8Array(m.length);
  let any = false;
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const i = x + NX * z;
    if (!m[i]) continue;
    const ok = acrossX
      ? x - s >= 0 && x + s < NX && m[i - s] && m[i + s]
      : z - s >= 0 && z + s < NZ && m[i - s * NX] && m[i + s * NX];
    if (ok) { o[i] = 1; any = true; }
  }
  return any ? o : null;
}

// One-block ring outside the footprint, used for half-block eave slabs.
function eaveRing(m, NX, NZ, alongX, alongZ) {
  const o = new Uint8Array(m.length);
  for (let z = 1; z < NZ - 1; z++) for (let x = 1; x < NX - 1; x++) {
    const i = x + NX * z;
    if (m[i]) continue;
    let hit = false;
    for (let dz = -1; dz <= 1 && !hit; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx && !alongX) || (dz && !alongZ)) continue;
      if (m[i + dx + dz * NX]) { hit = true; break; }
    }
    if (hit) o[i] = 1;
  }
  return o;
}

// Split a 2D mask into rectangles (greedy rows, then grow downward).
function rects(m, NX, NZ) {
  const seen = new Uint8Array(m.length), out = [];
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const i = x + NX * z;
    if (!m[i] || seen[i]) continue;
    let w = 1;
    while (x + w < NX && m[i + w] && !seen[i + w]) w++;
    let h = 1;
    grow: for (; z + h < NZ; h++) for (let k = 0; k < w; k++) { const j = i + k + h * NX; if (!m[j] || seen[j]) break grow; }
    for (let dz = 0; dz < h; dz++) for (let k = 0; k < w; k++) seen[i + k + dz * NX] = 1;
    out.push({ x, z, w, h });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Geometry output: buildings are bucketed into chunks for frustum culling.

class ChunkBuilder {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.vox = []; this.idx = []; this.n = 0; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('vox', new THREE.Float32BufferAttribute(this.vox, 4));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// Local block coordinates -> scene space for one building.
class Frame {
  constructor(c, ang, u0, v0, B, base, seed) {
    Object.assign(this, { c, cos: Math.cos(ang), sin: Math.sin(ang), u0, v0, B, base, seed });
  }
  toScene(x, y, z) {
    const um = this.u0 + x * this.B, vm = this.v0 + z * this.B;
    const px = this.c.x + um * this.cos - vm * this.sin, py = this.c.y + um * this.sin + vm * this.cos;
    return [px, this.base + y * this.B, -py];
  }
  normal(axis, sign) {
    if (axis === 1) return [0, sign, 0];
    // local u -> map (cos, sin); local v -> map (-sin, cos); scene Z = -map y
    return axis === 0 ? [this.cos * sign, 0, -this.sin * sign] : [-this.sin * sign, 0, -this.cos * sign];
  }
}

// Push one quad. Corners are local block coords; winding is fixed up against
// the face normal because the local -> scene transform flips handedness.
function emitQuad(cb, fr, corners, axis, sign, color, glass = false) {
  const n = fr.normal(axis, sign);
  const w = corners.map((p) => fr.toScene(p[0], p[1], p[2]));
  const e1 = [w[1][0] - w[0][0], w[1][1] - w[0][1], w[1][2] - w[0][2]];
  const e2 = [w[2][0] - w[0][0], w[2][1] - w[0][1], w[2][2] - w[0][2]];
  const dot = (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n[2];
  const base = cb.n;
  for (let k = 0; k < 4; k++) {
    cb.pos.push(w[k][0], w[k][1], w[k][2]);
    cb.nrm.push(n[0], n[1], n[2]);
    cb.col.push(color.r, color.g, color.b);
    // nudge just inside the block so floor() in the shader picks this block
    const p = corners[k];
    cb.vox.push(p[0] - (axis === 0 ? sign * 0.01 : 0) + fr.seed, p[1] - (axis === 1 ? sign * 0.01 : 0), p[2] - (axis === 2 ? sign * 0.01 : 0) + fr.seed, glass ? 1 : 0);
  }
  if (dot > 0) cb.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  else cb.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  cb.n += 4;
}

function emitBox(cb, fr, x0, y0, z0, x1, y1, z1, color) {
  const P = (x, y, z) => [x, y, z];
  emitQuad(cb, fr, [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], 0, 1, color);
  emitQuad(cb, fr, [P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], 0, -1, color);
  emitQuad(cb, fr, [P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)], 1, 1, color);
  emitQuad(cb, fr, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], 1, -1, color);
  emitQuad(cb, fr, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], 2, 1, color);
  emitQuad(cb, fr, [P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0)], 2, -1, color);
}

// Greedy mesher (Lysenko-style): for each axis, sweep slices, build a mask of
// visible faces keyed by color and side, and merge equal neighbors into
// rectangles. Dims are [NX, NY, NZ]; strides map (axis0, axis1, axis2).
function greedyMesh(vol, dims, colorOf, cb, fr, palette) {
  const S = [1, dims[0] * dims[2], dims[0]];
  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3, v = (d + 2) % 3;
    const du = dims[u], dv = dims[v];
    const mask = new Int32Array(du * dv);
    const x = [0, 0, 0];
    for (x[d] = -1; x[d] < dims[d];) {
      let n = 0;
      for (x[v] = 0; x[v] < dv; x[v]++) for (x[u] = 0; x[u] < du; x[u]++, n++) {
        const i = x[0] * S[0] + x[1] * S[1] + x[2] * S[2];
        const a = x[d] >= 0 ? vol[i] : AIR;
        const b = x[d] < dims[d] - 1 ? vol[i + S[d]] : AIR;
        if ((a === AIR) === (b === AIR)) mask[n] = 0;
        else if (a !== AIR) mask[n] = colorOf(a, x[0], x[1], x[2], d, 1) + 1;
        else mask[n] = -(colorOf(b, x[0] + (d === 0), x[1] + (d === 1), x[2] + (d === 2), d, -1) + 1);
      }
      x[d]++;
      n = 0;
      for (let j = 0; j < dv; j++) for (let i = 0; i < du;) {
        const c = mask[n];
        if (!c) { i++; n++; continue; }
        let w = 1;
        while (i + w < du && mask[n + w] === c) w++;
        let h = 1;
        grow: for (; j + h < dv; h++) for (let k = 0; k < w; k++) if (mask[n + k + h * du] !== c) break grow;
        const p = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0];
        p[d] = x[d]; p[u] = i; p[v] = j; a[u] = w; b[v] = h;
        const q = (s, t) => [p[0] + a[0] * s + b[0] * t, p[1] + a[1] * s + b[1] * t, p[2] + a[2] * s + b[2] * t];
        emitQuad(cb, fr, [q(0, 0), q(1, 0), q(1, 1), q(0, 1)], d, c > 0 ? 1 : -1, palette[Math.abs(c) - 1], Math.abs(c) - 1 === C_GLASS);
        for (let t = 0; t < h; t++) for (let k = 0; k < w; k++) mask[n + k + t * du] = 0;
        i += w; n += w;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Facades

// Wall-run bookkeeping: for each of the 4 side directions, every exposed
// footprint cell gets its position along its straight run and the run length.
const DIRS = [[0, 1], [0, -1], [2, 1], [2, -1]]; // [axis, sign]
const dirIndex = (axis, sign) => (axis === 0 ? 0 : 2) + (sign > 0 ? 0 : 1);

function wallRuns(m, NX, NZ) {
  return DIRS.map(([axis, sign]) => {
    const pos = new Int16Array(m.length).fill(-1), len = new Int16Array(m.length);
    const off = axis === 0 ? sign : sign * NX; // outward neighbor
    const step = axis === 0 ? NX : 1; // runs go along the other horizontal axis
    const lines = axis === 0 ? NX : NZ, cells = axis === 0 ? NZ : NX;
    for (let l = 0; l < lines; l++) {
      let start = -1;
      for (let c = 0; c <= cells; c++) {
        const i = axis === 0 ? l + c * NX : c + l * NX;
        const exposed = c < cells && m[i] && !m[i + off];
        if (exposed && start < 0) start = c;
        if (!exposed && start >= 0) {
          for (let k = start; k < c; k++) {
            const j = axis === 0 ? l + k * NX : k + l * NX;
            pos[j] = k - start; len[j] = c - start;
          }
          start = -1;
        }
      }
    }
    return { pos, len, step };
  });
}

// Walls that run at an angle to the building's grid become stair-steps whose
// runs are too short for windows. For faces whose nearest footprint edge is
// diagonal, measure position/length along that edge instead, so windows line
// up as columns across the steps.
function diagonalRuns(runs, lp, NX, iMin, jMin, B) {
  const edges = lp.map((a, k) => {
    const q = lp[(k + 1) % lp.length];
    const du = q.u - a.u, dv = q.v - a.v, L = Math.hypot(du, dv);
    return { a, du: du / L, dv: dv / L, L, diag: L > 1e-6 && Math.min(Math.abs(du), Math.abs(dv)) / L > 0.17 };
  });
  DIRS.forEach(([axis, sign], di) => {
    const r = runs[di];
    for (let i = 0; i < r.pos.length; i++) {
      if (r.pos[i] < 0) continue;
      const x = i % NX, z = Math.floor(i / NX);
      // face center in local meters
      const u = (x - 1 + iMin + (axis === 0 ? (sign > 0 ? 1 : 0) : 0.5)) * B;
      const v = (z - 1 + jMin + (axis === 2 ? (sign > 0 ? 1 : 0) : 0.5)) * B;
      let best = null, bestD = Infinity, bestT = 0;
      for (const e of edges) {
        if (e.L < 1e-6) continue;
        const t = Math.max(0, Math.min(e.L, (u - e.a.u) * e.du + (v - e.a.v) * e.dv));
        const d = Math.hypot(e.a.u + e.du * t - u, e.a.v + e.dv * t - v);
        if (d < bestD) { bestD = d; best = e; bestT = t; }
      }
      if (best?.diag) { r.pos[i] = Math.floor(bestT / B); r.len[i] = Math.floor(best.L / B); }
    }
  });
}

// Column within a window (0..w-1) at position pos of a run, or -1 for wall.
function windowColumn(F, pos, len) {
  const bay = F.w + F.g;
  const n = Math.floor((len - 2 * F.m + F.g) / bay);
  if (n <= 0) return -1;
  const used = n * bay - F.g;
  const q = pos - Math.floor((len - used) / 2);
  if (q < 0 || q >= used) return -1;
  const k = q % bay;
  return k < F.w ? k : -1;
}

// Pick one entrance per campus building: the middle of its longest run.
function placeDoor(runs, m) {
  let best = null;
  runs.forEach((r, di) => {
    for (let i = 0; i < m.length; i++) if (r.pos[i] === 0 && r.len[i] >= 8 && (!best || r.len[i] > best.len)) best = { di, start: i, len: r.len[i] };
  });
  if (!best) return null;
  const { step } = runs[best.di];
  const cells = new Map(), c0 = Math.floor(best.len / 2) - 1;
  for (let k = -1; k <= 2; k++) cells.set(best.start + (c0 + k) * step, k === -1 || k === 2 ? 'frame' : 'door');
  return { di: best.di, cells };
}

// ---------------------------------------------------------------------------

function voxelizeBuilding(b, chunkFor) {
  const house = b.style === 'house';
  const campusLook = b.campus && !house;
  const B = house ? VOXEL.houseBlock : VOXEL.block;
  const F = FACADES[b.style] ?? FACADES.brick;
  const floorH = F.floor ?? VOXEL.floorBlocks;

  // local frame around the centroid
  const c = polygonCentroid(b.pts);
  const ang = dominantAngle(b.pts);
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const lp = b.pts.map((p) => ({ u: (p.x - c.x) * cs + (p.y - c.y) * sn, v: -(p.x - c.x) * sn + (p.y - c.y) * cs }));
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const p of lp) { minU = Math.min(minU, p.u); maxU = Math.max(maxU, p.u); minV = Math.min(minV, p.v); maxV = Math.max(maxV, p.v); }
  const iMin = Math.floor(minU / B), jMin = Math.floor(minV / B);
  const NX = Math.ceil(maxU / B) - iMin + 2, NZ = Math.ceil(maxV / B) - jMin + 2;

  // scanline rasterization: a cell is inside if its center is inside
  const m = new Uint8Array(NX * NZ);
  let count = 0;
  for (let z = 1; z < NZ - 1; z++) {
    const v = (jMin + z - 1 + 0.5) * B;
    const xs = [];
    for (let k = 0; k < lp.length; k++) {
      const a = lp[k], q = lp[(k + 1) % lp.length];
      if ((a.v > v) !== (q.v > v)) xs.push(a.u + ((v - a.v) * (q.u - a.u)) / (q.v - a.v));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.ceil(xs[k] / B - 0.5), i1 = Math.ceil(xs[k + 1] / B - 0.5) - 1;
      for (let i = i0; i <= i1; i++) {
        const x = i - iMin + 1;
        if (x >= 1 && x < NX - 1) { m[x + NX * z] = 1; count++; }
      }
    }
  }
  if (!count) return b.height;

  const Hl = Math.max(2, Math.round(b.height / B)); // wall layers
  const roof = roofKind(b);
  const ridgeAlongX = NX >= NZ; // gable ridge runs along the longer local axis

  // roof layers above the walls
  const roofLayers = [];
  if (roof === 'hip') {
    const cap = house ? 4 : VOXEL.maxHipSteps;
    let cur = m;
    for (let s = 0; s < cap; s++) {
      roofLayers.push(cur);
      const next = erode(cur, NX, NZ);
      if (!next.some((x) => x)) break;
      cur = next;
    }
  } else if (roof === 'gable') {
    for (let s = 0; s < 40; s++) {
      const l = gableLayer(m, NX, NZ, s, !ridgeAlongX);
      if (!l) break;
      roofLayers.push(l);
    }
  }
  const parapet = roof === 'flat' && campusLook && b.kind !== 'roof' && b.kind !== 'carport';

  // extras: rooftop units, cupola, steeple (boxes in local block coords)
  const boxes = [];
  const cx = 1 - iMin, cz = 1 - jMin; // cell holding the centroid (local origin)
  const roofTopAt = (x, z) => {
    let top = Hl;
    roofLayers.forEach((l, s) => { if (l[x + NX * z]) top = Hl + s + 1; });
    return top;
  };
  if (roof === 'flat' && campusLook && b.area > 900) {
    const inner = erode(erode(erode(erode(m, NX, NZ), NX, NZ), NX, NZ), NX, NZ);
    const cells = [];
    for (let i = 0; i < inner.length; i++) if (inner[i]) cells.push(i);
    const n = cells.length ? 1 + Math.floor(hash(b.id + 7) * 3) : 0;
    for (let k = 0; k < n; k++) {
      const i = cells[Math.floor(hash(b.id + k * 13) * cells.length)];
      const x = i % NX, z = Math.floor(i / NX);
      const w = 2 + Math.floor(hash(b.id + k * 3) * 3), d = 2 + Math.floor(hash(b.id + k * 5) * 2);
      boxes.push({ x0: x - w, x1: x + w, z0: z - d, z1: z + d, y0: Hl, y1: Hl + 3, t: HVAC });
    }
  }
  if (b.cupola) {
    const at = b.cupolaAt;
    let x = cx, z = cz;
    if (at) {
      x = Math.floor(((at.x - c.x) * cs + (at.y - c.y) * sn) / B) - iMin + 1;
      z = Math.floor((-(at.x - c.x) * sn + (at.y - c.y) * cs) / B) - jMin + 1;
    }
    const y = roofTopAt(x, z);
    boxes.push(
      { x0: x - 4, x1: x + 4, z0: z - 4, z1: z + 4, y0: y - 1, y1: y + 3, t: TRIM },
      { x0: x - 3, x1: x + 3, z0: z - 3, z1: z + 3, y0: y + 3, y1: y + 8, t: LANTERN, cut: true },
      { x0: x - 3, x1: x + 3, z0: z - 3, z1: z + 3, y0: y + 8, y1: y + 9, t: DOME, cut: true },
      { x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2, y0: y + 9, y1: y + 11, t: DOME },
      { x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1, y0: y + 11, y1: y + 12, t: DOME },
      { x0: x, x1: x + 1, z0: z, z1: z + 1, y0: y + 12, y1: y + 16, t: SPIRE },
    );
  }
  if (b.steeple) {
    const x = cx, z = cz, y = Hl;
    boxes.push(
      { x0: x - 3, x1: x + 3, z0: z - 3, z1: z + 3, y0: y - 2, y1: y + 12, t: TRIM },
      { x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2, y0: y + 12, y1: y + 18, t: LANTERN },
      { x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2, y0: y + 18, y1: y + 19, t: TRIM },
      { x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1, y0: y + 19, y1: y + 28, t: TRIM },
      { x0: x, x1: x + 1, z0: z, z1: z + 1, y0: y + 28, y1: y + 34, t: TRIM },
    );
  }

  let NY = Hl + roofLayers.length + (parapet ? 1 : 0) + 1;
  for (const bx of boxes) NY = Math.max(NY, bx.y1 + 1);

  // fill the volume (index x + NX * (z + NZ * y))
  const vol = new Uint8Array(NX * NY * NZ);
  const L = NX * NZ;
  for (let y = 0; y < Hl; y++) for (let i = 0; i < L; i++) if (m[i]) vol[i + y * L] = WALL;
  roofLayers.forEach((l, s) => { for (let i = 0; i < L; i++) if (l[i]) vol[i + (Hl + s) * L] = ROOF; });
  if (parapet) {
    const inner = erode(m, NX, NZ);
    for (let i = 0; i < L; i++) if (m[i] && !inner[i]) vol[i + Hl * L] = PARAPET;
  }
  for (const bx of boxes) {
    for (let y = Math.max(0, bx.y0); y < bx.y1; y++) for (let z = Math.max(0, bx.z0); z < Math.min(NZ, bx.z1); z++) for (let x = Math.max(0, bx.x0); x < Math.min(NX, bx.x1); x++) {
      // "cut" clips corners so square blocks read as octagons
      if (bx.cut && (x === bx.x0 || x === bx.x1 - 1) && (z === bx.z0 || z === bx.z1 - 1)) continue;
      if (bx.t === HVAC && !m[x + NX * z]) continue;
      vol[x + NX * z + y * L] = bx.t;
    }
  }

  // palette
  const P = new Array(14);
  P[C_WALL] = wallColor(b.style, b.id);
  P[C_BASE] = new THREE.Color(PALETTE.granite);
  P[C_TRIM] = new THREE.Color(PALETTE.trim);
  P[C_GLASS] = new THREE.Color(b.style === 'glass' ? PALETTE.glass : PALETTE.window);
  P[C_FRAME] = new THREE.Color(F.frame === 'trim' ? PALETTE.trim : PALETTE.modern);
  P[C_DOOR] = new THREE.Color(PALETTE.door);
  P[C_SHUTTER] = new THREE.Color(PALETTE.shutter);
  P[C_ROOF] = house
    ? new THREE.Color().setHSL(0.06 + hash(b.id) * 0.05, 0.08, 0.22 + hash(b.id + 1) * 0.12)
    : new THREE.Color(b.style === 'white' ? PALETTE.shingle : PALETTE.roofSlate);
  P[C_MEMBRANE] = new THREE.Color(PALETTE.roofFlat);
  P[C_COPING] = new THREE.Color(PALETTE.coping);
  P[C_PARAPET] = b.style === 'glass' ? new THREE.Color(PALETTE.modern) : P[C_WALL];
  P[C_HVAC] = new THREE.Color(PALETTE.hvac);
  P[C_DOME] = new THREE.Color(PALETTE.cupola);
  P[C_SPIRE] = new THREE.Color(PALETTE.shutter);

  const runs = wallRuns(m, NX, NZ);
  const door = campusLook ? placeDoor(runs, m) : null; // placed on a straight run, before diagonal remapping
  diagonalRuns(runs, lp, NX, iMin, jMin, B);
  const base = F.base && campusLook ? 1 : 0;
  const cornice = F.cornice && campusLook && roof !== 'flat';
  const nf = Math.max(1, Math.floor((Hl - base - (cornice ? 1 : 0)) / floorH));

  const facade = (x, y, z, axis, sign) => {
    const di = dirIndex(axis, sign), r = runs[di], i = x + NX * z;
    const pos = r.pos[i], len = r.len[i];
    if (door && door.di === di && door.cells.has(i)) {
      const kind = door.cells.get(i);
      if (y <= 4) return kind === 'door' ? C_DOOR : C_FRAME;
      if (y === 5) return C_FRAME;
    }
    if (y < base) return C_BASE;
    if (cornice && y === Hl - 1) return C_TRIM;
    const row = y - base, fi = Math.floor(row / floorH), f = row % floorH;
    if (fi >= nf || pos < 0) return C_WALL;
    if (F.belt && fi > 0 && f === 0) return C_TRIM;
    if (F.curtain) return f === 0 || pos % F.mullion === F.mullion - 1 ? C_FRAME : C_GLASS;
    const k = windowColumn(F, pos, len);
    if (k < 0) return C_WALL;
    if (f >= F.rows[0] && f <= F.rows[1]) return F.shutters && k !== 1 ? C_SHUTTER : C_GLASS;
    if ((F.sill && f === F.rows[0] - 1) || (F.lintel && f === F.rows[1] + 1)) return C_FRAME;
    return C_WALL;
  };

  const colorOf = (t, x, y, z, axis, sign) => {
    switch (t) {
      case WALL:
        if (axis === 1) return sign > 0 ? (roof === 'flat' ? C_MEMBRANE : C_ROOF) : C_WALL;
        return facade(x, y, z, axis, sign);
      case PARAPET: return axis === 1 && sign > 0 ? C_COPING : C_PARAPET;
      case ROOF:
        // gable ends are wall-colored triangles
        if (roof === 'gable' && axis !== 1 && (axis === 0) === ridgeAlongX) return C_WALL;
        return C_ROOF;
      case TRIM: return C_TRIM;
      case LANTERN: return axis !== 1 && (x + z) % 2 === 0 && y % 4 !== 0 ? C_GLASS : C_TRIM;
      case DOME: return C_DOME;
      case SPIRE: return C_SPIRE;
      case HVAC: return C_HVAC;
      default: return C_WALL;
    }
  };

  const fr = new Frame(c, ang, (iMin - 1) * B, (jMin - 1) * B, B, b.base, Math.floor(hash(b.id + 11) * 512));
  const cb = chunkFor(c);
  greedyMesh(vol, [NX, NY, NZ], colorOf, cb, fr, P);

  // half-block eave slabs around pitched roofs (DESIGN.md §4.1)
  let top = NY;
  for (let y = NY - 1; y >= 0; y--) {
    let any = false;
    for (let i = 0; i < L && !any; i++) if (vol[i + y * L]) any = true;
    if (any) { top = y + 1; break; }
  }
  if (roofLayers.length) {
    const ring = roof === 'gable' ? eaveRing(m, NX, NZ, !ridgeAlongX, ridgeAlongX) : eaveRing(m, NX, NZ, true, true);
    for (const r of rects(ring, NX, NZ)) emitBox(cb, fr, r.x, Hl, r.z, r.x + r.w, Hl + 0.5, r.z + r.h, P[C_ROOF]);
  }
  return top * B;
}

// Lambert + per-block lightness jitter from the 'vox' attribute.
function voxelMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGlow = daylight.windowGlow;
    s.uniforms.uWarm = { value: new THREE.Color(PALETTE.lampGlow) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 vox;\nvarying vec4 vVox;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVox = vox;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vVox;
uniform float uGlow;
uniform vec3 uWarm;
float vxHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= 1.0 + (vxHash(floor(vVox.xyz)) - 0.5) * ${(2 * VOXEL.jitter).toFixed(3)};`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// The fourth component marks glass faces, including curtain walls.
totalEmissiveRadiance += uWarm * vVox.w * uGlow;`);
  };
  return mat;
}

// Granite footings that close the gap below any building, of whatever kind, where the ground dips under
// its floor. Each is one ring around the footprint, a little proud of the walls.
export function buildFoundations(campus) {
  const pos = [], { heightAt } = campus.terrain;
  const quad = (a, b, c, d) => { for (const [p, y] of [a, b, c, a, c, d]) pos.push(p.x, y, -p.y); };
  for (const { pts, base } of campus.buildings) {
    const outer = insetPolygon(pts, -0.06) ?? pts, inner = insetPolygon(pts, 0.3) ?? pts, n = pts.length;
    let low = base;
    for (let i = 0; i < n; i++) {
      const a = outer[i], b = outer[(i + 1) % n], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
      for (let k = 0; k <= steps; k++) low = Math.min(low, heightAt(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps));
    }
    if (low > base - 0.02) continue;
    // the ledge starts just under ground that is level with the floor and rises inward, past the foot of the wall
    const top = base - 0.01, back = base + 0.08, bottom = low - 0.15;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      quad([outer[i], bottom], [outer[j], bottom], [outer[j], top], [outer[i], top]);
      quad([outer[i], top], [outer[j], top], [inner[j], back], [inner[i], back]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: PALETTE.granite }));
  mesh.name = 'foundations';
  mesh.receiveShadow = true;
  return mesh;
}

export function buildBuildings(buildings) {
  const chunks = new Map();
  const chunkFor = (p) => {
    const key = `${Math.floor(p.x / VOXEL.chunk)},${Math.floor(p.y / VOXEL.chunk)}`;
    if (!chunks.has(key)) chunks.set(key, new ChunkBuilder());
    return chunks.get(key);
  };
  const tops = new Map();
  for (const b of buildings) tops.set(b.id, voxelizeBuilding(b, chunkFor));

  const group = new THREE.Group();
  group.name = 'buildings';
  const mat = voxelMaterial();
  for (const cb of chunks.values()) {
    if (!cb.n) continue;
    const mesh = new THREE.Mesh(cb.build(), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, tops };
}
