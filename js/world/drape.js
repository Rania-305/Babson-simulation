// Lays flat map shapes onto the terrain. Every polygon is cut along the grid lines and cell
// diagonals of campus.terrain, so each piece is coplanar with the ground under it and nothing pokes through.
//
// Polygons are flat arrays with 4 numbers per corner: map x, map y and two free values
// (`along`, `tag`) that reach the shader as the aWalk attribute. They must be convex.
import * as THREE from 'three';

const S = 4;
const TILE = 512; // meshes are split into squares of this size for culling
const CHUNK = 62; // terrain cells per mesh side
const APRON = 1500; // how far the ground carries on past the grid, so the horizon is never empty
const FOOT = 0.05; // side walls reach this far below the ground

// Splits a convex polygon where the per-corner values change sign: [negative part, positive part].
function split(poly, val) {
  const n = val.length, lo = [], hi = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = val[i], b = val[j], p = i * S, q = j * S;
    if (a <= 0) lo.push(poly[p], poly[p + 1], poly[p + 2], poly[p + 3]);
    if (a >= 0) hi.push(poly[p], poly[p + 1], poly[p + 2], poly[p + 3]);
    if (a * b < 0) {
      const t = a / (a - b);
      for (let k = 0; k < S; k++) { const v = poly[p + k] + (poly[q + k] - poly[p + k]) * t; lo.push(v); hi.push(v); }
    }
  }
  return [lo, hi];
}

// Part of the polygon where value(x, y) >= 0, taking the value as linear between corners.
function keepPositive(poly, value) {
  const val = [];
  let neg = false, pos = false;
  for (let i = 0; i < poly.length; i += S) { const v = value(poly[i], poly[i + 1]); val.push(v); if (v < 0) neg = true; else pos = true; }
  return !neg ? poly : pos ? split(poly, val)[1] : null;
}

// Cuts at every line a*x + b*y = k (k whole, between first and last) and hands the pieces to `next`.
function slice(poly, a, b, c, first, last, next) {
  const val = [];
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < poly.length; i += S) { const v = a * poly[i] + b * poly[i + 1] + c; val.push(v); if (v < min) min = v; if (v > max) max = v; }
  let k = Math.max(first, Math.floor(min + 1e-6) + 1);
  const end = Math.min(last, Math.ceil(max - 1e-6) - 1);
  for (; k <= end; k++) {
    for (let i = 0; i < val.length; i++) { val[i] = a * poly[i * S] + b * poly[i * S + 1] + c - k; if (Math.abs(val[i]) < 1e-7) val[i] = 0; }
    const [lo, hi] = split(poly, val);
    if (lo.length > 2 * S) next(lo);
    if (hi.length <= 2 * S) return;
    poly = hi; val.length = hi.length / S;
  }
  next(poly);
}

// Triangles with room to grow.
class Buffer {
  constructor() {
    this.n = 0; // corners
    this.pos = new Float32Array(3072); this.nrm = new Int16Array(4096); this.walk = new Float32Array(2048);
    this.top = []; this.side = []; // triangle indices: walkable faces, vertical faces
  }
  add(x, y, h, nx, ny, nz, along, tag) {
    const n = this.n++;
    if (n * 3 + 3 > this.pos.length) for (const key of ['pos', 'nrm', 'walk']) {
      const bigger = new this[key].constructor(this[key].length * 2);
      bigger.set(this[key]); this[key] = bigger;
    }
    this.pos[n * 3] = x; this.pos[n * 3 + 1] = h; this.pos[n * 3 + 2] = -y;
    this.nrm[n * 4] = nx * 32767; this.nrm[n * 4 + 1] = ny * 32767; this.nrm[n * 4 + 2] = nz * 32767;
    this.walk[n * 2] = along; this.walk[n * 2 + 1] = tag;
    return n;
  }
}

export class Drape {
  constructor(terrain) {
    this.t = terrain;
    const { cols, rows, step, heights: h } = terrain;
    // smooth normals (scene axes) at the grid points
    const nrm = this.normals = new Float32Array(cols * rows * 3);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i, w = i ? 1 : 0, e = i < cols - 1 ? 1 : 0, s = j ? cols : 0, n = j < rows - 1 ? cols : 0;
      const dx = (h[k + e] - h[k - w]) / ((e + w) * step), dy = (h[k + n] - h[k - s]) / (((n ? 1 : 0) + (s ? 1 : 0)) * step);
      const L = Math.hypot(dx, 1, dy);
      nrm[k * 3] = -dx / L; nrm[k * 3 + 1] = 1 / L; nrm[k * 3 + 2] = dy / L;
    }
    this.h = this.nx = this.ny = this.nz = 0;
  }

  // Height and normal at a map position, left in this.h and this.nx/ny/nz. Same shape as terrain.heightAt.
  sample(x, y) {
    const { x0, y0, step, cols, rows, heights: h } = this.t, nrm = this.normals;
    const u = Math.min(cols - 1, Math.max(0, (x - x0) / step)), v = Math.min(rows - 1, Math.max(0, (y - y0) / step));
    const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v)), fx = u - i, fy = v - j;
    const a = j * cols + i, b = fx >= fy ? a + 1 : a + cols, c = a + cols + 1;
    const wc = Math.min(fx, fy), wa = 1 - Math.max(fx, fy), wb = 1 - wa - wc;
    this.h = h[a] * wa + h[b] * wb + h[c] * wc;
    this.nx = nrm[a * 3] * wa + nrm[b * 3] * wb + nrm[c * 3] * wc;
    this.ny = nrm[a * 3 + 1] * wa + nrm[b * 3 + 1] * wb + nrm[c * 3 + 1] * wc;
    this.nz = nrm[a * 3 + 2] * wa + nrm[b * 3 + 2] * wb + nrm[c * 3 + 2] * wc;
  }

  // Pieces of a polygon that each lie within one flat triangle of the terrain.
  cut(poly, next) {
    const { x0, y0, step, cols, rows } = this.t, k = 1 / step;
    slice(poly, k, 0, -x0 * k, 0, cols - 1, (p) => slice(p, 0, k, -y0 * k, 0, rows - 1, (q) => slice(q, k, -k, (y0 - x0) * k, -rows, cols, next)));
  }

  // The ground itself.
  terrain(mat) {
    const { x0, y0, step, cols, rows, heights: h } = this.t, meshes = [];
    const make = (pos, nrm, index) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setIndex(index);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true; m.name = 'terrain';
      meshes.push(m);
    };
    const put = (pos, nrm, i, j, ox = 0, oy = 0) => {
      const k = j * cols + i;
      pos.push(x0 + i * step + ox, h[k], -(y0 + j * step + oy));
      nrm.push(this.normals[k * 3], this.normals[k * 3 + 1], this.normals[k * 3 + 2]);
    };
    for (let j0 = 0; j0 < rows - 1; j0 += CHUNK) for (let i0 = 0; i0 < cols - 1; i0 += CHUNK) {
      const nx = Math.min(CHUNK, cols - 1 - i0), ny = Math.min(CHUNK, rows - 1 - j0), pos = [], nrm = [], index = [];
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        put(pos, nrm, i0 + i, j0 + j);
        const a = j * (nx + 1) + i;
        if (i < nx && j < ny) index.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
      }
      make(pos, nrm, index);
    }
    // Past the grid the edge heights carry on, so a ring of long strips is enough.
    const ring = [];
    for (let i = 0; i < cols - 1; i++) ring.push([i, 0, 0, -1]);
    for (let j = 0; j < rows - 1; j++) ring.push([cols - 1, j, 1, 0]);
    for (let i = cols - 1; i > 0; i--) ring.push([i, rows - 1, 0, 1]);
    for (let j = rows - 1; j > 0; j--) ring.push([0, j, -1, 0]);
    const pos = [], nrm = [], index = [];
    ring.forEach(([i, j, ox, oy], k) => {
      const [i2, j2] = ring[(k + 1) % ring.length], a = pos.length / 3;
      put(pos, nrm, i, j); put(pos, nrm, i, j, ox * APRON, oy * APRON);
      put(pos, nrm, i2, j2, ox * APRON, oy * APRON); put(pos, nrm, i2, j2);
      index.push(a, a + 1, a + 2, a, a + 2, a + 3);
    });
    for (const [i, j] of [[0, 0], [cols - 1, 0], [cols - 1, rows - 1], [0, rows - 1]]) {
      const a = pos.length / 3, w = i ? 0 : -APRON, s = j ? 0 : -APRON;
      put(pos, nrm, i, j, w, s); put(pos, nrm, i, j, w + APRON, s); put(pos, nrm, i, j, w + APRON, s + APRON); put(pos, nrm, i, j, w, s + APRON);
      index.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
    make(pos, nrm, index);
    return meshes;
  }
}

// One material's worth of draped geometry. `lift` is the height above the ground: a number or lift(x, y).
// `detail` marks places where the lift changes quickly: there pieces are cut to FINE meters.
// `full` is the constant lift everywhere else.
const FINE = 0.5;
const always = () => false;

export class Surface {
  constructor(drape, { lift = 0, detail = always, keep = null, full = null, level = false } = {}) {
    this.drape = drape; this.tiles = new Map();
    this.lift = typeof lift === 'number' ? () => lift : lift;
    this.detail = detail; this.full = full; this.keep = keep; // keep(x, y) >= 0 is the part to build
    this.level = level; // shade as level ground (water, treads)
  }

  buffer(x, y) {
    const key = Math.floor(x / TILE) * 1000 + Math.floor(y / TILE);
    let b = this.tiles.get(key);
    if (!b) this.tiles.set(key, b = new Buffer());
    return b;
  }

  // Convex polygon, either winding.
  poly(poly, lift = this.lift) {
    const n = poly.length;
    let area = 0;
    for (let i = 0; i < n; i += S) { const j = (i + S) % n; area += (poly[i] - poly[0]) * (poly[j + 1] - poly[1]) - (poly[j] - poly[0]) * (poly[i + 1] - poly[1]); }
    if (Math.abs(area) < 1e-6) return;
    if (area < 0) { const r = []; for (let i = n - S; i >= 0; i -= S) r.push(poly[i], poly[i + 1], poly[i + 2], poly[i + 3]); poly = r; }
    this.drape.cut(poly, (p) => {
      if (!this.fine(p)) { this.emit(p, this.full === null ? lift : () => this.full); return; }
      slice(p, 1 / FINE, 0, 0, -1e9, 1e9, (q) => slice(q, 0, 1 / FINE, 0, -1e9, 1e9, (r) => {
        const kept = this.keep ? keepPositive(r, this.keep) : r;
        if (kept) this.emit(kept, lift);
      }));
    });
  }

  // Looks at the corners and the middle; a piece is small enough for that to be safe.
  fine(p) {
    let x = 0, y = 0;
    for (let i = 0; i < p.length; i += S) { if (this.detail(p[i], p[i + 1])) return true; x += p[i]; y += p[i + 1]; }
    return this.detail((x * S) / p.length, (y * S) / p.length);
  }

  emit(p, lift) {
    const d = this.drape, b = this.buffer(p[0], p[1]), first = b.n, n = p.length / S;
    for (let i = 0; i < p.length; i += S) {
      const up = lift(p[i], p[i + 1]);
      d.sample(p[i], p[i + 1]);
      if (this.level) b.add(p[i], p[i + 1], d.h + up, 0, 1, 0, p[i + 2], p[i + 3]);
      else b.add(p[i], p[i + 1], d.h + up, d.nx, d.ny, d.nz, p[i + 2], p[i + 3]);
    }
    for (let i = 2; i < n; i++) b.top.push(first, first + i - 1, first + i);
  }

  quad(a, b, c, d, along = 0, tag = 0) {
    const poly = [a.x, a.y, a.s ?? along, tag, b.x, b.y, b.s ?? along, tag, c.x, c.y, c.s ?? along, tag, d.x, d.y, d.s ?? along, tag];
    // a ribbon folds over itself on the inside of tight bends; two triangles cope with that
    const turn = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (turn(a, b, c) > 0 && turn(b, c, d) > 0 && turn(c, d, a) > 0 && turn(d, a, b) > 0) { this.poly(poly); return; }
    this.poly(poly.slice(0, 12)); this.poly([...poly.slice(0, 4), ...poly.slice(8)]);
  }

  // Any simple outline, {x, y}[].
  shape(pts, tag = 0) {
    const v = pts.map((p) => new THREE.Vector2(p.x, p.y));
    for (const f of THREE.ShapeUtils.triangulateShape(v, [])) this.poly(f.flatMap((i) => [pts[i].x, pts[i].y, 0, tag]));
  }

  // Flat ribbon along an edged() line. Right and left are offsets from the center line.
  ribbon(line, right, left, tag = 0) {
    const at = (p, o) => ({ x: p.x + p.nx * o, y: p.y + p.ny * o, s: p.s });
    for (let i = 1; i < line.length; i++) this.quad(at(line[i - 1], -right), at(line[i], -right), at(line[i], left), at(line[i - 1], left), 0, tag);
  }

  // Vertical face from below the ground up to the lift; it looks to the right of a -> b.
  wall(a, b, tag = 0, lift = this.lift) {
    const { x0, y0, step } = this.drape.t, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    if (L < 1e-4) return;
    const cuts = [0, 1];
    const lines = (from, d, size) => {
      const p = from / size, q = (from + d) / size;
      for (let k = Math.floor(Math.min(p, q)) + 1; k < Math.max(p, q); k++) cuts.push((k - p) / (q - p));
    };
    lines(a.x - x0, dx, step); lines(a.y - y0, dy, step); lines(a.x - x0 - a.y + y0, dx - dy, step);
    cuts.sort((p, q) => p - q);
    // normals lean upward: the thin sides pick up sky light and don't turn black away from the sun
    const nx = (dy / L) * 0.8, ny = 0.6, nz = (dx / L) * 0.8, sa = a.s ?? 0, ds = (b.s ?? 0) - sa;
    const piece = (t0, t1, near) => {
      const ax = a.x + dx * t0, ay = a.y + dy * t0, bx = a.x + dx * t1, by = a.y + dy * t1;
      if (near && this.keep && this.keep((ax + bx) / 2, (ay + by) / 2) < 0) return;
      const flat = !near && this.full !== null, u0 = flat ? this.full : lift(ax, ay), u1 = flat ? this.full : lift(bx, by);
      if (u0 < 0.03 && u1 < 0.03) return;
      const g = this.buffer(ax, ay), d = this.drape, n = g.n;
      d.sample(ax, ay); const h0 = d.h; d.sample(bx, by); const h1 = d.h;
      g.add(ax, ay, h0 - FOOT, nx, ny, nz, sa + ds * t0, tag); g.add(bx, by, h1 - FOOT, nx, ny, nz, sa + ds * t1, tag);
      g.add(bx, by, h1 + u1, nx, ny, nz, sa + ds * t1, tag); g.add(ax, ay, h0 + u0, nx, ny, nz, sa + ds * t0, tag);
      g.side.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    for (let i = 1; i < cuts.length; i++) {
      const t0 = cuts[i - 1], t1 = cuts[i], len = (t1 - t0) * L;
      if (len < 1e-4) continue;
      const near = [t0, (t0 + t1) / 2, t1].some((t) => this.detail(a.x + dx * t, a.y + dy * t));
      const m = near ? Math.ceil(len / FINE) : 1;
      for (let k = 0; k < m; k++) piece(t0 + ((t1 - t0) * k) / m, t0 + ((t1 - t0) * (k + 1)) / m, near);
    }
  }

  // walk: pass the aWalk attribute on; uv: map meters as texture coordinates
  meshes(mat, name, { walk = false, uv = false } = {}) {
    const out = [];
    for (const b of this.tiles.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.pos.slice(0, b.n * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(b.nrm.slice(0, b.n * 4), 4, true));
      if (walk) g.setAttribute('aWalk', new THREE.BufferAttribute(b.walk.slice(0, b.n * 2), 2));
      if (uv) {
        const c = new Float32Array(b.n * 2);
        for (let i = 0; i < b.n; i++) { c[i * 2] = b.pos[i * 3]; c[i * 2 + 1] = -b.pos[i * 3 + 2]; }
        g.setAttribute('uv', new THREE.BufferAttribute(c, 2));
      }
      const index = new (b.n > 65535 ? Uint32Array : Uint16Array)(b.top.length + b.side.length);
      index.set(b.top); index.set(b.side, b.top.length);
      g.setIndex(new THREE.BufferAttribute(index, 1));
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true; m.name = name;
      out.push(m);
    }
    return out;
  }
}

// Center line with what a ribbon needs at each point: the mitered left normal (nx, ny) and the distance s so far.
export function edged(pts) {
  const n = pts.length, out = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const la = Math.hypot(p.x - a.x, p.y - a.y) || 1, lb = Math.hypot(b.x - p.x, b.y - p.y) || 1;
    let dx = (p.x - a.x) / la + (b.x - p.x) / lb, dy = (p.y - a.y) / la + (b.y - p.y) / lb;
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const cos = i > 0 && i < n - 1 ? (dx * (b.x - p.x) + dy * (b.y - p.y)) / lb : 1; // half-angle of the bend
    const k = Math.min(1.6, 1 / Math.max(0.6, cos));
    if (i) s += la;
    out.push({ x: p.x, y: p.y, nx: -dy * k, ny: dx * k, s });
  }
  return out;
}

// Finds the highest walkable face over a point. Draped pieces never straddle a grid cell, so each
// cell simply lists its own triangles.
export function surfaceIndex(terrain, surfaces) {
  const { x0, y0, step, cols, rows } = terrain, cells = cols * rows;
  let total = 0;
  for (const s of surfaces) for (const b of s.tiles.values()) total += b.top.length / 3;
  const tri = new Float32Array(total * 9), cell = new Uint32Array(total), start = new Uint32Array(cells + 1);
  const cellAt = (x, y) => Math.min(rows - 1, Math.max(0, Math.floor((y - y0) / step))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((x - x0) / step)));
  let n = 0;
  for (const s of surfaces) for (const { pos, top } of s.tiles.values()) for (let i = 0; i < top.length; i += 3, n++) {
    for (let k = 0; k < 3; k++) { const v = top[i + k] * 3; tri[n * 9 + k * 3] = pos[v]; tri[n * 9 + k * 3 + 1] = -pos[v + 2]; tri[n * 9 + k * 3 + 2] = pos[v + 1]; }
    const o = n * 9;
    cell[n] = cellAt((tri[o] + tri[o + 3] + tri[o + 6]) / 3, (tri[o + 1] + tri[o + 4] + tri[o + 7]) / 3);
    start[cell[n] + 1]++;
  }
  for (let i = 0; i < cells; i++) start[i + 1] += start[i];
  const fill = start.slice(), sorted = new Float32Array(total * 9);
  for (let i = 0; i < total; i++) sorted.set(tri.subarray(i * 9, i * 9 + 9), fill[cell[i]]++ * 9);

  return (x, y) => {
    let best = -Infinity;
    const c = cellAt(x, y);
    for (let o = start[c] * 9, end = start[c + 1] * 9; o < end; o += 9) {
      const ax = sorted[o], ay = sorted[o + 1], bx = sorted[o + 3], by = sorted[o + 4], cx = sorted[o + 6], cy = sorted[o + 7];
      const wa = (bx - x) * (cy - y) - (by - y) * (cx - x), wb = (cx - x) * (ay - y) - (cy - y) * (ax - x), wc = (ax - x) * (by - y) - (ay - y) * (bx - x);
      const sum = wa + wb + wc;
      if (sum < 1e-9 || wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue; // slack closes hairline cracks
      const h = (sorted[o + 2] * wa + sorted[o + 5] * wb + sorted[o + 8] * wc) / sum;
      if (h > best) best = h;
    }
    return best;
  };
}
