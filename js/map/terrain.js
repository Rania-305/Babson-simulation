// Ground heights: the USGS grid from data/campus-elevation.json, leveled under buildings.
// Heights are scene y in meters; 0 is the datum in the file. Every surface agrees on one shape:
// grid cells split into two flat triangles along the diagonal from south-west to north-east.
import * as THREE from 'three';
import { bbox, distToPolygon } from './geom.js';

const JOIN = 3; // buildings closer than this share one level
const FLAT = 4.5; // level ground this far out from the walls (a grid cell, so walls never meet a slope)
const FADE = 13; // natural ground again from here on

function decode(data) {
  const bytes = Uint8Array.from(atob(data.heights), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer), h = new Float32Array(data.cols * data.rows);
  for (let i = 0; i < h.length; i++) h[i] = view.getUint16(i * 2, true) / 100;
  return h;
}

// Sets b.base (the height its ground floor stands on) for every building and levels the grid around it.
export function buildTerrain(data, buildings) {
  const { x0, y0, step, cols, rows } = data;
  const h = decode(data);

  // past the grid the edge heights simply carry on
  const heightAt = (x, y) => {
    const u = Math.min(cols - 1, Math.max(0, (x - x0) / step)), v = Math.min(rows - 1, Math.max(0, (y - y0) / step));
    const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v)), fx = u - i, fy = v - j, k = j * cols + i;
    const a = h[k], c = h[k + cols + 1];
    return fx >= fy ? a + (h[k + 1] - a) * fx + (c - h[k + 1]) * fy : a + (h[k + cols] - a) * fy + (c - h[k + cols]) * fx;
  };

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
    for (const { b } of queue) b.pts.forEach((p, i) => {
      const q = b.pts[(i + 1) % b.pts.length], n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 3));
      for (let k = 0; k < n; k++) walls.push(heightAt(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n));
    });
    walls.sort((a, b) => a - b);
    first.group.base = walls[walls.length >> 1];
    for (const { b } of queue) b.base = first.group.base;
  }

  // level the grid; between two groups the nearer one counts more
  const pull = new Map(); // grid index -> Map(group -> distance to its walls)
  for (const { b, bb, group } of items) {
    const i0 = Math.max(0, Math.ceil((bb.minX - FADE - x0) / step)), i1 = Math.min(cols - 1, Math.floor((bb.maxX + FADE - x0) / step));
    const j0 = Math.max(0, Math.ceil((bb.minY - FADE - y0) / step)), j1 = Math.min(rows - 1, Math.floor((bb.maxY + FADE - y0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = distToPolygon(x0 + i * step, y0 + j * step, b.pts); // 0 inside
      if (d >= FADE) continue;
      const k = j * cols + i, near = pull.get(k) ?? new Map();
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

  const tex = new THREE.DataTexture(h, cols, rows, THREE.RedFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
  return {
    x0, y0, step, cols, rows, heights: h, heightAt,
    uniforms: { uTHeight: { value: tex }, uTGrid: { value: new THREE.Vector4(x0, y0, step, 0) } },
  };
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
