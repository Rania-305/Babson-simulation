// Ground heights: the USGS grid from data/campus-elevation.json, leveled under buildings.
// Heights are scene y in meters; 0 is the datum in the file. Every surface agrees on one shape:
// grid cells split into two flat triangles along the diagonal from south-west to north-east.
import * as THREE from 'three';
import { WALK_TOP } from '../config.js';
import { bbox, distToPolygon } from './geom.js';
import { flightLevels } from './stairs.js';

const JOIN = 3; // buildings closer than this share one level
const FLAT = 4.5; // level ground this far out from the walls (a grid cell, so walls never meet a slope)
const FADE = 13; // natural ground again from here on
const ANNEX = 1.5; // an annex (paving beside a building) counts as this much farther away, so its level ground ends sooner
// Grading along roads and walks: the ground is even across them and rises steadily along them.
const SPOT = 2; // distance between height samples along a line
const ROUNDS = 40; // smoothing passes; evens out bumps shorter than about 20 m
const MAX_CUT = 1.2; // never move a line further than this
const BED = 4.2; // graded ground this far beside a line, so every grid cell under it is even
const BANK = 10; // natural ground again from here on

function decode(data) {
  const bytes = Uint8Array.from(atob(data.heights), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer), h = new Float32Array(data.cols * data.rows);
  for (let i = 0; i < h.length; i++) h[i] = view.getUint16(i * 2, true) / 100;
  return h;
}

// Sets b.base (the height its ground floor stands on) for every building and levels the grid around it.
export function buildTerrain(data, buildings, roads = []) {
  const { x0, y0, step, cols, rows } = data;
  const h = decode(data);

  // past the grid the edge heights simply carry on
  const heightAt = (x, y) => {
    const u = Math.min(cols - 1, Math.max(0, (x - x0) / step)), v = Math.min(rows - 1, Math.max(0, (y - y0) / step));
    const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v)), fx = u - i, fy = v - j, k = j * cols + i;
    const a = h[k], c = h[k + cols + 1];
    return fx >= fy ? a + (h[k + 1] - a) * fx + (c - h[k + 1]) * fy : a + (h[k + cols] - a) * fy + (c - h[k + cols]) * fx;
  };

  const flights = roads.filter((r) => r.flights);
  const natural = new Map(flights.map((r) => [r, heightAt(r.pts[0].x, r.pts[0].y)]));

  // buildings that touch or nearly touch form one group
  const items = buildings.map((b) => ({ b, bb: bbox(b.pts), group: null }));
  const close = (p, q) => p.bb.minX < q.bb.maxX + JOIN && q.bb.minX < p.bb.maxX + JOIN && p.bb.minY < q.bb.maxY + JOIN && q.bb.minY < p.bb.maxY + JOIN
    && (p.b.pts.some((v) => distToPolygon(v.x, v.y, q.b.pts) < JOIN) || q.b.pts.some((v) => distToPolygon(v.x, v.y, p.b.pts) < JOIN));
  for (const first of items) {
    if (first.group) continue;
    const queue = [first], walls = [];
    first.group = { members: queue, base: 0 };
    for (const it of queue) for (const o of items) if (!o.group && close(it, o)) { o.group = first.group; queue.push(o); }
    // stand on the median height along the walls, so cut and fill balance out
    for (const { b } of queue) if (!b.annex) b.pts.forEach((p, i) => { // an annex takes the level of its building
      const q = b.pts[(i + 1) % b.pts.length], n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 3));
      for (let k = 0; k < n; k++) walls.push(heightAt(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n));
    });
    walls.sort((a, b) => a - b);
    first.group.base = walls[walls.length >> 1];
    for (const { b } of queue) b.base = first.group.base;
  }

  // level the grid; between two groups the nearer one counts more
  const pads = new Float32Array(cols * rows); // 1 where a building needs level ground, 0 where grading may move it
  const walls = new Float32Array(cols * rows).fill(FADE); // meters to the nearest building
  const pull = new Map(); // grid index -> Map(group -> distance to its walls)
  for (const { b, bb, group } of items) {
    const i0 = Math.max(0, Math.ceil((bb.minX - FADE - x0) / step)), i1 = Math.min(cols - 1, Math.floor((bb.maxX + FADE - x0) / step));
    const j0 = Math.max(0, Math.ceil((bb.minY - FADE - y0) / step)), j1 = Math.min(rows - 1, Math.floor((bb.maxY + FADE - y0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = distToPolygon(x0 + i * step, y0 + j * step, b.pts) + (b.annex ? ANNEX : 0); // 0 inside
      if (d >= FADE) continue;
      const k = j * cols + i, near = pull.get(k) ?? new Map();
      walls[k] = Math.min(walls[k], d);
      pads[k] = Math.max(pads[k], Math.min(1, Math.max(0, (FLAT + 2.5 - d) / 2.5)));
      near.set(group, Math.min(d, near.get(group) ?? Infinity));
      pull.set(k, near);
    }
  }
  for (const [k, near] of pull) {
    let sum = 0, total = 0, keep = 1;
    for (const [group, d] of near) {
      const t = Math.min(1, Math.max(0, (FADE - d) / (FADE - FLAT))), w = t * t * (3 - 2 * t);
      const share = w / (0.05 + d * d);
      sum += share * group.base; total += share; keep = Math.min(keep, 1 - w);
    }
    if (total) h[k] = h[k] * keep + (sum / total) * (1 - keep);
  }

  grade();
  for (const r of flights) bed(r);

  const tex = new THREE.DataTexture(h, cols, rows, THREE.RedFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
  return {
    x0, y0, step, cols, rows, heights: h, heightAt,
    uniforms: { uTHeight: { value: tex }, uTGrid: { value: new THREE.Vector4(x0, y0, step, 0) } },
  };

  // Fits the ground under a surveyed stairway: the ends keep their height and nothing pokes through a tread or landing.
  // Each condition on a point moves the three grid heights around it by the smallest amount that meets it.
  // Sets r.ends, the ground heights at foot and head that the steps are laid out for.
  function bed(r) {
    const [a, b] = r.pts, L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, hw = r.width / 2;
    const low = (r.dig ? natural.get(r) : heightAt(a.x, a.y)) - (r.sink ?? 0), high = Math.max(heightAt(b.x, b.y), low + (r.climb ?? 0));
    r.ends = [low, high];
    if (high - low < 0.3) return;
    const reach = new Map(); // grid index -> [lowest, highest] it may go; close to a building hardly at all
    const levels = flightLevels(r, low, high), rules = []; // heights here are ground heights, WALK_TOP below the paving
    const rule = (x, y, z, kind) => { // kind: 0 exactly z, -1 at most z, 1 at least z
      const u = (x - x0) / step, v = (y - y0) / step, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, k = j * cols + i;
      const ids = [k, fx >= fy ? k + 1 : k + cols, k + cols + 1], w = [1 - Math.max(fx, fy), Math.abs(fx - fy), Math.min(fx, fy)];
      for (const id of ids) if (!reach.has(id)) { const room = r.dig ? 2 : Math.min(1.2, Math.max(0, (walls[id] - 1) * 0.5)); reach.set(id, [h[id] - room, h[id] + Math.min(0.5, room)]); }
      const free = w.map((q, n) => (reach.get(ids[n])[1] > h[ids[n]] ? q : 0)), size = free.reduce((sum, q) => sum + q * q, 0);
      if (size > 1e-3) rules.push({ ids, w, free, size, z, kind });
    };
    const across = [-1, -0.5, 0, 0.5, 1].map((k) => k * (hw + 0.1));
    levels.forEach((v, n) => {
      const m = Math.max(1, Math.ceil((v.to - v.from) / 0.5));
      for (let i = 0; i <= m; i++) for (const o of across) {
        const s = v.from + ((v.to - v.from) * i) / m;
        rule(a.x + ux * s - uy * o, a.y + uy * s + ux * o, v.z + WALK_TOP - 0.05, -1);
      }
      if (r.cross !== undefined && v.landing && v.flight === r.cross) for (const o of [-hw - 0.7, hw + 0.7]) {
        const s = (v.from + v.to) / 2;
        rule(a.x + ux * s - uy * o, a.y + uy * s + ux * o, v.z, 0);
      }
    });
    for (const { a: p, b: q, landing } of r.terraces ?? []) { // the lawn below a terrace wall
      const z = levels.findLast((v) => v.flight === landing).z - 0.45;
      for (let i = 0; i <= 4; i++) rule(p[0] + ((q[0] - p[0]) * i) / 4 - ux * 0.5, p[1] + ((q[1] - p[1]) * i) / 4 - uy * 0.5, z, -1);
    }
    for (const p of r.rim ?? []) if (Math.hypot(p.x - b.x, p.y - b.y) < 9) { rule(p.x, p.y, high - 0.2, 1); rule(p.x, p.y, high + 0.05, -1); }
    rule(a.x, a.y, low, 0); rule(b.x, b.y, high, 0);
    for (let round = 0; round < 120; round++) for (const { ids, w, free, size, z, kind } of rules) {
      if (round >= 100 && kind >= 0) continue; // the last word is that nothing pokes through
      const off = z - (h[ids[0]] * w[0] + h[ids[1]] * w[1] + h[ids[2]] * w[2]);
      if (off * kind < 0) continue; // already met
      for (let n = 0; n < 3; n++) { const [min, max] = reach.get(ids[n]); h[ids[n]] = Math.min(max, Math.max(min, h[ids[n]] + (off * free[n]) / size)); }
    }
  }

  // Smooths heights along the network of roads and walks, then shapes the grid beside them to match.
  // Lines that share a map point share a height there. Stairways are left out: they need their slope.
  function grade() {
    const spots = [], joints = new Map();
    const add = (x, y, hw) => { spots.push({ x, y, hw, next: [] }); return spots.length - 1; };
    const joint = (p, hw) => {
      const key = p.x.toFixed(2) + ',' + p.y.toFixed(2);
      let i = joints.get(key);
      if (i === undefined) joints.set(key, i = add(p.x, p.y, hw));
      spots[i].hw = Math.max(spots[i].hw, hw);
      return i;
    };
    const link = (a, b) => { spots[a].next.push(b); spots[b].next.push(a); };
    for (const r of roads) {
      if (r.highway === 'steps') continue;
      for (let i = 1; i < r.pts.length; i++) {
        const p = r.pts[i - 1], q = r.pts[i], n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / SPOT));
        let last = joint(p, r.width / 2);
        for (let k = 1; k < n; k++) {
          const s = add(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n, r.width / 2);
          link(last, s); last = s;
        }
        link(last, joint(q, r.width / 2));
      }
    }
    const padAt = (x, y) => pads[Math.min(rows - 1, Math.max(0, Math.round((y - y0) / step))) * cols + Math.min(cols - 1, Math.max(0, Math.round((x - x0) / step)))];
    const from = Float64Array.from(spots, (s) => heightAt(s.x, s.y));
    const fixed = spots.map((s) => s.next.length < 2 || padAt(s.x, s.y) === 1);
    let now = from.slice(), then = from.slice();
    for (let round = 0; round < ROUNDS; round++) {
      spots.forEach((s, i) => {
        if (fixed[i]) return;
        let sum = 0, total = 0;
        for (const j of s.next) { const w = 1 / (0.2 + Math.hypot(spots[j].x - s.x, spots[j].y - s.y)); sum += w * now[j]; total += w; }
        then[i] = Math.min(from[i] + MAX_CUT, Math.max(from[i] - MAX_CUT, (now[i] + sum / total) / 2));
      });
      [now, then] = [then, now];
    }

    // every grid point takes the height of the closest stretch of line
    const sum = new Float64Array(h.length), total = new Float64Array(h.length), near = new Float32Array(h.length).fill(BANK);
    spots.forEach((s, n) => {
      const R = s.hw + BANK;
      for (let j = Math.max(0, Math.ceil((s.y - R - y0) / step)); j <= Math.min(rows - 1, (s.y + R - y0) / step); j++) {
        for (let i = Math.max(0, Math.ceil((s.x - R - x0) / step)); i <= Math.min(cols - 1, (s.x + R - x0) / step); i++) {
          const k = j * cols + i, d = Math.hypot(x0 + i * step - s.x, y0 + j * step - s.y), w = Math.exp(-(d * d) / 6);
          sum[k] += w * now[n]; total[k] += w; near[k] = Math.min(near[k], d - s.hw);
        }
      }
    });
    for (let k = 0; k < h.length; k++) {
      if (near[k] >= BANK) continue;
      const t = Math.min(1, Math.max(0, (BANK - near[k]) / (BANK - BED)));
      h[k] += (sum[k] / total[k] - h[k]) * t * t * (3 - 2 * t) * (1 - pads[k]);
    }
  }
}

// heightAt() for vertex shaders; needs terrain.uniforms. map = vec2(x east, y north) in meters
export const TERRAIN_GLSL = /* glsl */ `
uniform highp sampler2D uTHeight; uniform vec4 uTGrid;
float terrainY(vec2 map) {
  ivec2 size = textureSize(uTHeight, 0);
  vec2 g = clamp((map - uTGrid.xy) / uTGrid.z, vec2(0.0), vec2(size - 1));
  ivec2 i = min(ivec2(g), size - 2); vec2 f = g - vec2(i);
  float a = texelFetch(uTHeight, i, 0).r, c = texelFetch(uTHeight, i + 1, 0).r;
  float b = texelFetch(uTHeight, i + (f.x >= f.y ? ivec2(1, 0) : ivec2(0, 1)), 0).r;
  return a + (b - a) * max(f.x, f.y) + (c - b) * min(f.x, f.y);
}
`;
