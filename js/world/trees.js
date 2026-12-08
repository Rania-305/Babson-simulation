// Early-fall trees and shrubs.
// Matches what the aerials and photos show: campus sits inside dense mixed
// woods (oak/maple + white pine); inside campus, big shade trees line the
// paths and lawn edges while the lawns themselves stay open; shrubs hug
// building foundations.
import * as THREE from 'three';
import { PALETTE } from '../config.js';
import { pointInPolygon, bbox, mulberry32 } from '../map/geom.js';

const RES = 2; // occupancy raster resolution (m)

class Raster {
  constructor(b) {
    this.minX = b.minX; this.minY = b.minY;
    this.w = Math.ceil((b.maxX - b.minX) / RES); this.h = Math.ceil((b.maxY - b.minY) / RES);
    this.data = new Uint8Array(this.w * this.h);
  }
  idx(x, y) {
    const i = Math.floor((x - this.minX) / RES), j = Math.floor((y - this.minY) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }
  get(x, y) { const k = this.idx(x, y); return k < 0 ? 1 : this.data[k]; }
  fillPolygon(pts, margin = 0) {
    const b = bbox(pts);
    for (let y = b.minY - margin; y <= b.maxY + margin; y += RES) {
      for (let x = b.minX - margin; x <= b.maxX + margin; x += RES) {
        const k = this.idx(x, y);
        if (k < 0 || this.data[k]) continue;
        if (pointInPolygon(x, y, pts) || (margin > 0 && (pointInPolygon(x + margin, y, pts) || pointInPolygon(x - margin, y, pts) || pointInPolygon(x, y + margin, pts) || pointInPolygon(x, y - margin, pts)))) this.data[k] = 1;
      }
    }
  }
  fillLine(pts, halfWidth) {
    for (let s = 0; s < pts.length - 1; s++) {
      const a = pts[s], b = pts[s + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(L / (RES * 0.75)));
      for (let t = 0; t <= steps; t++) {
        const cx = a.x + ((b.x - a.x) * t) / steps, cy = a.y + ((b.y - a.y) * t) / steps;
        for (let dy = -halfWidth; dy <= halfWidth; dy += RES) for (let dx = -halfWidth; dx <= halfWidth; dx += RES) {
          if (dx * dx + dy * dy > halfWidth * halfWidth) continue;
          const k = this.idx(cx + dx, cy + dy);
          if (k >= 0) this.data[k] = 1;
        }
      }
    }
  }
}

// smooth value noise in [0,1] for natural groves
function valueNoise(seed) {
  const h = (i, j) => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + seed;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

export function buildTrees(campus, collision) {
  const rand = mulberry32(20261201);
  const noise = valueNoise(77);
  const { bounds, boundary } = campus;
  const occ = new Raster(bounds); // hard no-go
  const nearPath = new Raster(bounds); // band alongside paths/roads
  const nearBldg = new Raster(bounds);
  for (const b of campus.buildings) { occ.fillPolygon(b.pts, 3); if (b.campus) nearBldg.fillPolygon(b.pts, 12); }
  for (const r of campus.roads) {
    occ.fillLine(r.pts, r.width / 2 + (r.kind === 'road' ? 2.5 : 1.5));
    nearPath.fillLine(r.pts, r.width / 2 + (r.kind === 'road' ? 9 : 7));
  }
  for (const s of campus.streams) occ.fillLine(s.pts, s.width / 2 + 0.5);
  for (const a of campus.areas) if (a.kind === 'pitch' || a.kind === 'parking' || a.kind === 'water' || a.kind === 'track') occ.fillPolygon(a.pts, 3);
  if (campus.globe) occ.fillLine([campus.globe, campus.globe], 13);

  const zones = campus.areas.filter((a) => a.kind === 'wood' || a.kind === 'wetland' || a.kind === 'grass').map((a) => ({ ...a, bb: bbox(a.pts) }));
  const zoneAt = (x, y) => {
    for (let i = zones.length - 1; i >= 0; i--) {
      const z = zones[i];
      if (x < z.bb.minX || x > z.bb.maxX || y < z.bb.minY || y > z.bb.maxY) continue;
      if (pointInPolygon(x, y, z.pts)) return z.kind;
    }
    return null;
  };

  const trees = [];
  const STEP = 6.5;
  for (let y = bounds.minY; y < bounds.maxY; y += STEP) {
    for (let x = bounds.minX; x < bounds.maxX; x += STEP) {
      const px = x + (rand() - 0.5) * STEP * 0.95, py = y + (rand() - 0.5) * STEP * 0.95;
      const r0 = rand(), r1 = rand(), r2 = rand(), r3 = rand();
      if (occ.get(px, py)) continue;
      const zone = zoneAt(px, py);
      const inCampus = boundary ? pointInPolygon(px, py, boundary) : true;
      const grove = noise(px / 70, py / 70);
      let p, forest = false;
      if (zone === 'wood') { p = 0.92; forest = true; }
      else if (zone === 'wetland') p = 0.35;
      else if (!inCampus) { p = zone === 'grass' ? 0.1 : 0.55 + grove * 0.35; forest = p > 0.75; }
      else {
        // campus lawns: trees along path edges and in occasional groves, lawns open
        const edge = nearPath.get(px, py);
        p = edge ? 0.2 : 0.025;
        if (grove > 0.68) p = Math.max(p, 0.55);
        if (zone === 'grass') p *= 0.6;
        if (nearBldg.get(px, py)) p *= 0.5;
      }
      if (r0 > p) continue;
      const conifer = r1 < (forest ? 0.3 : 0.18) + (grove > 0.6 ? 0.1 : 0);
      trees.push({ x: px, y: py, s: (forest ? 0.85 : 0.8) + r2 * 0.5, conifer, c: r3, rot: r2 * Math.PI * 2, forest });
    }
  }

  // ---- instanced meshes ----
  const group = new THREE.Group();
  group.name = 'trees';
  const dec = trees.filter((t) => !t.conifer), con = trees.filter((t) => t.conifer);

  // mature canopy tree ≈ 13–17 m tall
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.45, 6, 6); trunkGeo.translate(0, 3, 0);
  const crownGeo = new THREE.IcosahedronGeometry(4.2, 1);
  { // lumpy low-poly crown: jitter shared vertices consistently
    const pos = crownGeo.attributes.position, jr = mulberry32(42), seen = new Map();
    for (let i = 0; i < pos.count; i++) {
      const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
      if (!seen.has(key)) seen.set(key, 0.82 + jr() * 0.3);
      const k = seen.get(key);
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.92, pos.getZ(i) * k);
    }
    crownGeo.translate(0, 9.6, 0);
    crownGeo.computeVertexNormals();
  }
  // white pine: tiered cones
  const pineGeo = (() => {
    const parts = [[3.6, 6, 7], [2.9, 5, 10.5], [2, 4.4, 13.6], [1.1, 3.2, 16.2]].map(([r, h, y]) => {
      const g = new THREE.ConeGeometry(r, h, 7); g.translate(0, y, 0); return g.toNonIndexed();
    });
    const pos = [];
    for (const g of parts) pos.push(...g.attributes.position.array);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  })();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4e3b2b, roughness: 1, flatShading: true });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });

  // forest interiors are seen from afar: cheaper 20-face crowns there
  const farGeo = new THREE.IcosahedronGeometry(4.2, 0); farGeo.scale(1, 0.95, 1); farGeo.translate(0, 9.6, 0);
  const near = dec.filter((t) => !t.forest), far = dec.filter((t) => t.forest);
  dec.length = 0; dec.push(...near);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, Math.max(1, trees.length));
  const crowns = new THREE.InstancedMesh(crownGeo, leafMat, Math.max(1, dec.length));
  const farCrowns = new THREE.InstancedMesh(farGeo, leafMat, Math.max(1, far.length));
  const cones = new THREE.InstancedMesh(pineGeo, leafMat.clone(), Math.max(1, con.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const fall = PALETTE.foliage;
  trees.forEach((t, i) => {
    q.setFromAxisAngle(up, t.rot); s.set(t.s, t.s * (t.conifer ? 1.25 : 1), t.s); p.set(t.x, 0, -t.y);
    m.compose(p, q, s); trunks.setMatrixAt(i, m);
    collision.addCircle(t.x, t.y, 0.45 * t.s, 6);
  });
  const placeCrown = (mesh) => (t, i) => {
    q.setFromAxisAngle(up, t.rot); s.set(t.s, t.s * (0.88 + t.c * 0.3), t.s); p.set(t.x, 0, -t.y);
    m.compose(p, q, s); mesh.setMatrixAt(i, m);
    // early fall: mostly green, ~22% turning (a bit less deep in the woods)
    const turning = t.forest ? 0.82 : 0.76;
    const k = t.c < turning ? Math.floor((t.c / turning) * 5) : 5 + Math.floor(((t.c - turning) / (1 - turning)) * 3);
    col.set(fall[Math.min(fall.length - 1, k)]);
    col.offsetHSL(0, -0.04, (t.c - 0.5) * 0.05);
    mesh.setColorAt(i, col);
  };
  dec.forEach(placeCrown(crowns));
  far.forEach(placeCrown(farCrowns));
  con.forEach((t, i) => {
    q.setFromAxisAngle(up, t.rot); s.set(t.s * 0.95, t.s * 1.05, t.s * 0.95); p.set(t.x, 0, -t.y);
    m.compose(p, q, s); cones.setMatrixAt(i, m);
    col.setHSL(0.31 + t.c * 0.04, 0.32, 0.17 + t.c * 0.06); cones.setColorAt(i, col);
  });
  if (!far.length) farCrowns.count = 0;
  for (const im of [trunks, crowns, farCrowns, cones]) {
    im.castShadow = true; im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  if (!trees.length) trunks.count = 0;
  if (!dec.length) crowns.count = 0;
  if (!con.length) cones.count = 0;

  group.add(buildShrubs(campus, occ, rand));
  return { group, count: trees.length, occupancy: occ };
}

// Foundation plantings: rounded evergreen shrubs along campus building walls.
function buildShrubs(campus, occ, rand) {
  const pathOnly = new Raster(campus.bounds);
  for (const r of campus.roads) pathOnly.fillLine(r.pts, r.width / 2 + 1);
  const spots = [];
  for (const b of campus.buildings) {
    if (!b.campus || b.style === 'house' || b.area < 120) continue;
    const n = b.pts.length;
    for (let i = 0; i < n; i++) {
      const a = b.pts[i], c = b.pts[(i + 1) % n];
      const L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L < 4) continue;
      const nx = (c.y - a.y) / L, ny = -(c.x - a.x) / L; // outward (right of CCW edge)
      for (let t = 1.5; t < L - 1.5; t += 2.2) {
        if (rand() < 0.35) continue;
        const off = 1.3 + rand() * 0.6;
        const x = a.x + ((c.x - a.x) * t) / L + nx * off, y = a.y + ((c.y - a.y) * t) / L + ny * off;
        if (pathOnly.get(x, y)) continue;
        spots.push({ x, y, s: 0.7 + rand() * 0.7, c: rand() });
      }
    }
  }
  const geo = new THREE.IcosahedronGeometry(1, 1); geo.scale(1.2, 0.85, 1.2); geo.translate(0, 0.6, 0);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), Math.max(1, spots.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  spots.forEach((o, i) => {
    s.set(o.s, o.s, o.s); p.set(o.x, 0, -o.y);
    m.compose(p, q, s); mesh.setMatrixAt(i, m);
    col.setHSL(0.27 + o.c * 0.07, 0.38, 0.2 + o.c * 0.08); mesh.setColorAt(i, col);
  });
  if (!spots.length) mesh.count = 0;
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = 'shrubs';
  return mesh;
}
