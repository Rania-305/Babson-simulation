// Ground plane, land-use areas (lawns, woods, fields, parking), roads and paths.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { groundNoiseTexture, stripeTexture } from './textures.js';

const AREA_STYLE = {
  farmland: { color: 0x8fa15a, y: 0.02 },
  grass: { color: PALETTE.grassCampus, y: 0.03 },
  wood: { color: PALETTE.wood, y: 0.035 },
  wetland: { color: PALETTE.wetland, y: 0.04 },
  pitch: { color: PALETTE.pitch, y: 0.05 },
  track: { color: PALETTE.track, y: 0.055 },
  parking: { color: PALETTE.parking, y: 0.06 },
  water: { color: PALETTE.water, y: 0.065 },
};

function shapeGeometry(pts, y) {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2); // (x, y, 0) -> (x, 0, -y)
  g.translate(0, y, 0);
  return g;
}

// Triangle-strip ribbon along a polyline (map space), with mitered joins.
export function ribbonGeometry(pts, width, y) {
  const hw = width / 2;
  const pos = [];
  const n = pts.length;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    let nx = -dy, ny = dx, scale = 1;
    if (i > 0 && i < n - 1) {
      const d1x = p.x - a.x, d1y = p.y - a.y, l1 = Math.hypot(d1x, d1y) || 1;
      const m1x = -d1y / l1, m1y = d1x / l1;
      const dot = nx * m1x + ny * m1y;
      scale = Math.min(1.6, 1 / Math.max(0.6, dot));
    }
    left.push([p.x + nx * hw * scale, p.y + ny * hw * scale]);
    right.push([p.x - nx * hw * scale, p.y - ny * hw * scale]);
  }
  for (let i = 0; i < n - 1; i++) {
    const l0 = left[i], r0 = right[i], l1 = left[i + 1], r1 = right[i + 1];
    // upward-facing triangles in scene space (Z = -y)
    pos.push(l0[0], y, -l0[1], r0[0], y, -r0[1], r1[0], y, -r1[1]);
    pos.push(l0[0], y, -l0[1], r1[0], y, -r1[1], l1[0], y, -l1[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fixUpward(g);
  g.computeVertexNormals();
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) { uv[j] = pos[i] / 6; uv[j + 1] = pos[i + 2] / 6; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function fixUpward(g) {
  const p = g.attributes.position.array;
  for (let i = 0; i < p.length; i += 9) {
    const ex = p[i + 3] - p[i], ez = p[i + 5] - p[i + 2];
    const fx = p[i + 6] - p[i], fz = p[i + 8] - p[i + 2];
    if (ez * fx - ex * fz < 0) {
      for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
    }
  }
}

const DISC_CACHE = new Map();
function discGeometry(p, r, y) {
  const key = `${r.toFixed(2)}`;
  let base = DISC_CACHE.get(key);
  if (!base) {
    base = new THREE.CircleGeometry(r, r > 2 ? 12 : 8);
    base.rotateX(-Math.PI / 2);
    base.deleteAttribute('uv');
    DISC_CACHE.set(key, base);
  }
  const g = base.clone();
  g.translate(p.x, y, -p.y);
  const pos = g.attributes.position.array;
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) { uv[j] = pos[i] / 6; uv[j + 1] = pos[i + 2] / 6; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g.index ? g.toNonIndexed() : g;
}

function circleCenterlineFromPolygon(pts) {
  return [...pts, pts[0]];
}

function material(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...extra });
}

export function buildGround(campus) {
  const group = new THREE.Group();
  group.name = 'ground';
  const { bounds } = campus;
  const noise = groundNoiseTexture();

  // base terrain, oversized so the horizon is never empty
  const w = bounds.maxX - bounds.minX + 3000, d = bounds.maxY - bounds.minY + 3000;
  const baseGeo = new THREE.PlaneGeometry(w, d, 1, 1);
  baseGeo.rotateX(-Math.PI / 2);
  baseGeo.translate((bounds.minX + bounds.maxX) / 2, 0, -(bounds.minY + bounds.maxY) / 2);
  const baseTex = noise.clone(); baseTex.repeat.set(w / 45, d / 45); baseTex.needsUpdate = true;
  const base = new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ color: PALETTE.grass, map: baseTex, roughness: 1 }));
  base.receiveShadow = true;
  group.add(base);

  // land-use areas
  const byKind = {};
  const lines = [];
  for (const a of campus.areas) {
    const st = AREA_STYLE[a.kind];
    if (!st) continue;
    let y = st.y;
    const g = shapeGeometry(a.pts, y);
    (byKind[a.sport === 'tennis' ? 'tennis' : a.kind] ??= []).push(g);
    if (a.kind === 'pitch' && a.area > 600) lines.push(ribbonGeometry(circleCenterlineFromPolygon(a.pts), 0.25, st.y + 0.01));
  }
  const stripes = stripeTexture(); stripes.repeat.set(1 / 12, 1 / 12);
  const mats = {
    pitch: material(PALETTE.pitch, { map: stripes }),
    tennis: material(0x3d7f6d),
    grass: material(PALETTE.grassCampus, { map: (() => { const t = noise.clone(); t.repeat.set(1 / 45, 1 / 45); t.needsUpdate = true; return t; })() }),
  };
  for (const [kind, geos] of Object.entries(byKind)) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mats[kind] ?? material(AREA_STYLE[kind].color));
    m.receiveShadow = true;
    if (kind === 'water') { m.material.roughness = 0.2; m.material.metalness = 0.1; }
    group.add(m);
  }
  if (lines.length) {
    const lm = new THREE.Mesh(mergeGeometries(lines, false), material(0xf4f4ee));
    lm.receiveShadow = true;
    group.add(lm);
  }

  // roads & paths
  const roadGeos = { road: [], footway: [], path: [] };
  const Y = { road: 0.08, path: 0.085, footway: 0.1 };
  for (const r of campus.roads) {
    roadGeos[r.kind].push(ribbonGeometry(r.pts, r.width, Y[r.kind]));
    // round joins/caps so bends and junctions don't show notches
    for (const p of r.pts) roadGeos[r.kind].push(discGeometry(p, r.width / 2, Y[r.kind]));
  }
  const tarmac = () => { const t = noise.clone(); t.repeat.set(1, 1); t.needsUpdate = true; return t; };
  const roadMat = {
    road: material(PALETTE.asphalt, { map: tarmac() }),
    footway: material(PALETTE.footway, { map: tarmac() }),
    path: material(PALETTE.path, { map: tarmac() }),
  };
  for (const [k, geos] of Object.entries(roadGeos)) {
    if (!geos.length) continue;
    const m = new THREE.Mesh(mergeGeometries(geos, false), roadMat[k]);
    m.receiveShadow = true;
    group.add(m);
  }
  // center lines on bigger roads
  const dashes = [];
  for (const r of campus.roads) {
    if (r.kind !== 'road' || r.width < 6.5) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      for (let s = 1; s + 3 < L; s += 9) {
        const t0 = s / L, t1 = (s + 3) / L;
        dashes.push(ribbonGeometry([{ x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 }, { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 }], 0.18, 0.09));
      }
    }
  }
  if (dashes.length) group.add(new THREE.Mesh(mergeGeometries(dashes, false), material(0xe8c547)));

  // streams
  const streamGeos = campus.streams.map((s) => ribbonGeometry(s.pts, s.width, 0.07));
  if (streamGeos.length) group.add(new THREE.Mesh(mergeGeometries(streamGeos, false), material(PALETTE.water, { roughness: 0.25 })));

  return group;
}
