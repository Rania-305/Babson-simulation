// International flags in Globe Park (Building-refs/photos/16, photos 04–06). The artwork is in flag-designs.js.
import * as THREE from 'three';
import { distToSegment, segmentIntersectT } from '../map/geom.js';
import { FLAGS } from './flag-designs.js';
import { groundField, isPlaza, smoothLine, walkLine } from './ground.js';

const FRONT = { x: 193.2, y: 229.3 }; // the USA flag, west of the plaza's mouth on College Drive (16/04)
const ROADSIDE = 2.5; // meters kept clear along streets, so no pole stands in the strip between kerb and sidewalk
const CELL_W = 192, CELL_H = 128, COLS = 6; // one flag in the texture, in pixels, and flags per row

// All flags share one texture, so the cloth stays a single draw call.
function flagTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS; canvas.height = CELL_H * Math.ceil(FLAGS.length / COLS);
  const g = canvas.getContext('2d');
  FLAGS.forEach((flag, i) => {
    g.save();
    g.translate((i % COLS) * CELL_W, Math.floor(i / COLS) * CELL_H);
    g.beginPath(); g.rect(0, 0, CELL_W, CELL_H); g.clip();
    flag.draw(g, CELL_W, CELL_H);
    g.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function buildFlags(campus, collision) {
  const group = new THREE.Group();
  group.name = 'globe-park-flags';
  const field = groundField(campus), globe = campus.globe, posts = [];
  const streets = campus.roads.filter((r) => r.kind === 'road');
  // The park ends at the streets around it: a pole may not stand beside one, or across one from the Globe.
  const inPark = (x, y) => !streets.some((r) => r.pts.some((b, i) => {
    const a = r.pts[i - 1];
    return a && (distToSegment(x, y, a.x, a.y, b.x, b.y) < r.width / 2 + ROADSIDE
      || segmentIntersectT(globe.x, globe.y, x, y, a.x, a.y, b.x, b.y) !== null);
  }));
  function place(x, y, size = 1) {
    if (field.grassAt(x, y) < 0.6 || !inPark(x, y) || posts.some(p => Math.hypot(x - p.x, y - p.y) < 2.8)) return;
    for (const it of collision.query(x - 2, y - 2, x + 2, y + 2)) {
      if (it.type === 'circle' && Math.hypot(x - it.x, y - it.y) < it.r + 1.1) return;
    }
    posts.push({ x, y, base: field.surfaceAt(x, y), size });
    collision.addCircle(x, y, 0.13 * size, 6 * size);
  }

  place(FRONT.x, FRONT.y, 1.5); // first, so the others keep clear of it
  // Loose groves in the beds rather than one ring (16/05, 16/06), open where the three brick approaches cut through.
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    const r = 13.2 + [0, 2.6, 0.9, 4.2, 1.6][i % 5];
    place(globe.x + r * Math.cos(a), globe.y + r * Math.sin(a));
  }
  for (const r of campus.roads) {
    if (r.kind !== 'footway' || isPlaza(r)) continue;
    const off = r.width / 2 + 0.8;
    walkLine(smoothLine(r.pts), 2, 4.5, (x, y, dx, dy) => {
      if (Math.hypot(x - globe.x, y - globe.y) > 33) return;
      for (const side of [-1, 1]) place(x - side * dy * off, y + side * dx * off);
    });
  }
  // Flags are handed out from the front backwards: the USA once, then the others in turn.
  const fromFront = (p) => Math.hypot(p.x - FRONT.x, p.y - FRONT.y);
  posts.sort((a, b) => fromFront(a) - fromFront(b));
  posts.forEach((p, i) => { p.flag = i ? 1 + (i - 1) % (FLAGS.length - 1) : 0; });
  group.userData.posts = posts.map(({ x, y, flag }) => ({ x, y, id: FLAGS[flag].id }));

  const iron = new THREE.MeshStandardMaterial({ color: 0x4a3a2e, metalness: 0.35 });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.075, 6, 10), iron, posts.length);
  const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.062, 0.062, 0.22, 8), iron, posts.length);
  const vertices = [], uvs = [], rows = Math.ceil(FLAGS.length / COLS);
  posts.forEach(({ x, y, base, size, flag }, i) => {
    const scaled = (h) => new THREE.Matrix4().makeScale(size, size, size).setPosition(x, base + h * size, -y);
    poles.setMatrixAt(i, scaled(3));
    caps.setMatrixAt(i, scaled(6));
    const angle = i ? 0.45 + 0.55 * Math.sin(i * 7) : 0.15; // the front flag lies flat to College Drive
    // Pin the hoist to the post and let the folded free edge hang lower.
    function point(u, v) {
      const out = 0.05 + u * 1.4, fold = u * 0.15 * Math.sin(10 * u + i + v);
      return [x + size * (out * Math.cos(angle) - fold * Math.sin(angle)),
        base + size * (5.84 - v * 0.96 - u * (0.44 + 0.18 * Math.cos(i)) + fold * 0.35),
        -y + size * (out * Math.sin(angle) + fold * Math.cos(angle))];
    }
    // A flag's own cell of the texture, two pixels in from its edge so neighbors don't bleed over.
    const col = flag % COLS, row = Math.floor(flag / COLS), inset = (t, px) => (2 + t * (px - 4)) / px;
    for (let j = 0; j < 12; j++) for (let k = 0; k < 3; k++) {
      for (const [du, dv] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
        const u = (j + du) / 12, v = (k + dv) / 3;
        vertices.push(...point(u, v));
        uvs.push((col + inset(u, CELL_W)) / COLS, 1 - (row + inset(v, CELL_H)) / rows);
      }
    }
  });
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  cloth.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cloth.computeVertexNormals();
  group.add(poles, caps, new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide })));
  return { group };
}
