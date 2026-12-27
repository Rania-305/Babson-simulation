// Campus furniture: benches, litter bins, bike racks and building signs beside the walks, plus the
// seats, statues and field equipment with a known place (seating.js, statues.js).
// Everything is built in code. What isn't surveyed is placed by rule, so it follows the map data.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { DOOR_LANES } from '../map/campus.js';
import { bbox, distToPolygon, distToSegment, ensureCCW, pointInPolygon } from '../map/geom.js';
import { daylight } from './daylight.js';
import { groundField, isPlaza, smoothLine, walkLine } from './ground.js';
import { KIND, STAINED, WEATHERED, box, drum, facing, model, onTerrace, paintedMaterial, placeSeating, seatKinds, terraceLift, terraceMeshes, tone } from './seating.js';
import { landmarkKinds, placeLandmarks } from './statues.js';
import { InstanceLod } from './trees.js';

const JUNCTION_GAP = 55; // between benches at walk junctions
const BENCH_GAP = 14; // between any two benches placed by rule
const RACK_GAP = 35;
const RACK_AREA = 450; // smallest building with its own bike rack, in square meters
const GLOBE_CLEAR = 24; // keeps the opening view free
const HIDE = 230; // small things vanish beyond this distance

// ---- models: x along the walk, +z toward it, y up ----

const BLACK = 0x1d1f20; // near-black of general/22
function binPair(far) { // general/22: slatted barrels with arched hoods, blue for recycling
  const parts = [];
  for (const [x, hood] of [[-0.42, BLACK], [0.42, 0x3d7fc4]]) {
    parts.push([drum(0.25, 0.25, 0.8, x, 0.42, 0, far ? 8 : 14), 0x101213], [drum(0.31, 0.31, 0.06, x, 0.83, 0, far ? 8 : 16), BLACK]);
    if (!far) for (let i = 0; i < 16; i++) parts.push([box(0.07, 0.8, 0.025, 0, 0.42, 0.28).rotateY(i * Math.PI / 8).translate(x, 0, 0), 0x2c2f30]);
    parts.push([new THREE.CylinderGeometry(0.25, 0.25, 0.44, far ? 8 : 14, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, 0.98, 0), hood], [box(0.5, 0.14, 0.44, x, 0.91, 0), hood]);
    parts.push([box(0.3, 0.15, 0.46, x, 1.01, 0), 0x0b0c0d]); // the openings, front and back
  }
  return model(parts);
}

function ringRack(far) { // general/23: a spiral of steel rings on short legs, on a concrete pad
  const parts = [[box(1.9, 0.3, 1, 0, -0.1, 0), PALETTE.concrete], [box(1.5, 0.05, 0.05, 0, 0.14, 0), PALETTE.aluminum]];
  for (let i = 0; i < 6; i++) parts.push([new THREE.TorusGeometry(0.35, 0.03, far ? 3 : 5, far ? 8 : 16).rotateY(Math.PI / 2 + 0.3).translate((i - 2.5) * 0.26, 0.5, 0), PALETTE.aluminum]);
  for (const x of [-0.6, 0.6]) parts.push([box(0.06, 0.2, 0.3, x, 0.1, 0), PALETTE.aluminum]);
  return model(parts);
}

// ---- placement ----

export function buildFurniture(campus, collision) {
  const field = groundField(campus), { heightAt } = campus.terrain;
  const walks = campus.roads.filter((r) => r.kind === 'footway' && r.highway !== 'steps' && !isPlaza(r)).map((r) => ({ r, pts: smoothLine(r.pts) }));
  const flights = campus.roads.filter((r) => r.highway === 'steps').map((r) => bbox(r.pts));
  const grass = (x, y) => field.grassAt(x, y) >= 0.5;

  // Is a w x d rectangle, turned to direction (dx, dy), free, on grass (or what `on` asks for) and nearly level?
  const fits = (x, y, dx, dy, w, d, tilt, { on = grass, room = 0.5, globe = false, outside = false } = {}) => {
    if (!outside && campus.boundary && !pointInPolygon(x, y, campus.boundary)) return false;
    if (!globe && campus.globe && Math.hypot(campus.globe.x - x, campus.globe.y - y) < GLOBE_CLEAR) return false;
    if (DOOR_LANES.some(({ a, b, clear }) => distToSegment(x, y, a.x, a.y, b.x, b.y) < clear)) return false;
    if (flights.some((b) => x > b.minX - 2 && x < b.maxX + 2 && y > b.minY - 2 && y < b.maxY + 2)) return false;
    let lo = Infinity, hi = -Infinity;
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0.5]) {
      const px = x + dx * u * w - dy * v * d, py = y + dy * u * w + dx * v * d, h = heightAt(px, py);
      if (!on(px, py)) return false;
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (hi - lo > tilt) return false;
    const m = Math.hypot(w, d) / 2 + room;
    for (const it of collision.query(x - m, y - m, x + m, y + m)) {
      if (it.type === 'circle' ? Math.hypot(it.x - x, it.y - y) < it.r + m : it.type === 'poly' && distToPolygon(x, y, it.pts) < (on === grass ? m + 0.6 : m)) return false;
    }
    return true;
  };
  const block = (x, y, dx, dy, w, d, height) => collision.addPolygon(ensureCCW([[-1, -1], [1, -1], [1, 1], [-1, 1]]
    .map(([u, v]) => ({ x: x + (dx * u * w - dy * v * d) / 2, y: y + (dy * u * w + dx * v * d) / 2 }))), height, heightAt(x, y));

  const max = HIDE, kinds = [...seatKinds(max), { geos: [binPair(false), binPair(true)], max }, { geos: [ringRack(false), ringRack(true)], max }];
  const BIN = 6, RACK = 7, landmarks = kinds.length;
  kinds.push(...landmarkKinds());
  const items = [], count = { benches: 0, bins: 0, racks: 0, signs: 0 };
  const stand = (kind, x, y, fx, fy, base = heightAt(x, y) + (onTerrace(field, x, y) ? terraceLift : 0), look = [0, 0, 0, 1], along = 0) => {
    const L = Math.hypot(fx, fy); // long things sit on the lower end of a slope
    if (along) base += Math.min(0, ...[-along, along].map((o) => heightAt(x - (fy / L) * o, y + (fx / L) * o) - heightAt(x, y)));
    items.push({ kind, x, y, base, s: 1, rot: facing(fx, fy), look });
  };
  // (fx, fy) is where the front looks; w runs across it
  const solid = (p, fx, fy, w, d, height) => { const L = Math.hypot(fx, fy); block(p.x, p.y, -fy / L, fx / L, w, d, height); };
  // side 1 is left of the walk's direction; the model's front (+z) turns to the walk
  const put = (kind, p) => stand(kind, p.x, p.y, p.dy * p.side, -p.dx * p.side, undefined, undefined, 0.8);
  const beside = (p, off) => ({ x: p.x - p.dy * p.side * off, y: p.y + p.dx * p.side * off });
  const far = (list, x, y, gap) => list.every((o) => Math.hypot(o.x - x, o.y - y) >= gap);
  const near = (b, x, y, bb, m) => x > bb.minX - m && x < bb.maxX + m && y > bb.minY - m && y < bb.maxY + m && distToPolygon(x, y, b.pts) < m;

  // The free place nearest to (x, y) for something w wide and d deep that looks to (fx, fy).
  const settle = (x, y, fx, fy, w, d, { reach = 6, tilt = 0.14, ...options } = {}) => {
    const L = Math.hypot(fx, fy);
    for (let r = 0; r <= reach; r += 0.5) for (let k = 0, n = r ? 12 : 1; k < n; k++) {
      const px = x + Math.cos(k * Math.PI / 6) * r, py = y + Math.sin(k * Math.PI / 6) * r;
      if (fits(px, py, -fy / L, fx / L, w, d, tilt, options)) return { x: px, y: py };
    }
    return null;
  };
  const benches = [];
  const seat = (kind, p, fx, fy, w, d, height, color, base) => {
    stand(kind, p.x, p.y, fx, fy, base, tone(color), kind === KIND.block ? 1 : kind < KIND.block ? 0.8 : 0);
    if (kind >= KIND.table) collision.addCircle(p.x, p.y, w / 2, height); else solid(p, fx, fy, w, d, height);
    if (kind <= KIND.block) benches.push(p);
  };
  const { statues, hydrants } = placeLandmarks(campus, collision, { settle, solid, stand: (kind, ...rest) => stand(landmarks + kind, ...rest) });
  const { benches: placed, slabs, chairs, tables } = placeSeating(campus, { settle, seat });
  count.benches = placed;

  // Every spot beside a walk, once: signs, racks and benches pick theirs near buildings.
  const spots = [], roadside = [];
  for (const { r, pts } of walks) walkLine(pts, 2, 2, (x, y, dx, dy) => { for (const side of [1, -1]) spots.push({ x, y, dx, dy, side, hw: r.width / 2 }); });
  for (const r of campus.roads) if (r.kind === 'road') walkLine(smoothLine(r.pts, 7), 3, 3, (x, y, dx, dy) => { for (const side of [1, -1]) roadside.push({ x, y, dx, dy, side, hw: r.width / 2 + 0.6 }); });
  const halls = campus.buildings.filter((b) => b.campus && b.num && b.name).map((b) => ({ b, bb: bbox(b.pts) }));

  // signs first, because there is one right place per building; closest to 6 m from the wall wins
  const signs = [], named = new Set();
  for (const { b, bb } of halls) {
    if (named.has(b.num)) continue;
    let best = null, bestScore = Infinity;
    for (const list of [spots, roadside]) for (const p of best ? [] : list) { // some halls are only reached by road
      const at = beside(p, p.hw + 1);
      if (!near(b, at.x, at.y, bb, list === spots ? 16 : 30)) continue;
      const score = Math.abs(distToPolygon(at.x, at.y, b.pts) - 6);
      if (score < bestScore && far(signs, at.x, at.y, 6) && fits(at.x, at.y, p.dx, p.dy, BOARD.w + 0.3, 0.4, 0.3)) { best = { ...p, ...at, b }; bestScore = score; }
    }
    if (!best) continue;
    named.add(b.num); signs.push(best);
    block(best.x, best.y, best.dx, best.dy, BOARD.w + 0.2, 0.2, 1.9);
  }
  count.signs = signs.length;

  // A walk that ends at a wall leads to a door. Racks, bins and benches gather there, a few steps to the side.
  const doors = [];
  for (const { r } of walks) for (const e of [r.pts[0], r.pts.at(-1)]) {
    const hall = halls.find(({ b, bb }) => near(b, e.x, e.y, bb, 3.5));
    if (hall && far(doors, e.x, e.y, 12)) doors.push({ x: e.x, y: e.y, hall });
  }
  // the free spot beside a walk whose distance to `at` comes closest to `want`
  const pick = (at, want, off, w, d, tilt, ok) => {
    const found = [];
    for (const p of spots) { const s = Math.abs(Math.hypot(p.x - at.x, p.y - at.y) - want); if (s < 6) found.push([s, p]); }
    found.sort((a, b) => a[0] - b[0]);
    for (const [, p] of found) { const q = beside(p, p.hw + off); if (ok(q) && fits(q.x, q.y, p.dx, p.dy, w, d, tilt)) return { ...p, ...q }; }
    return null;
  };

  const racks = [], bins = [];
  const addRack = (p) => { racks.push(p); count.racks++; put(RACK, p); block(p.x, p.y, p.dx, p.dy, 1.7, 0.75, 0.85); };
  const addBins = (p) => { bins.push(p); count.bins += 2; put(BIN, p); block(p.x, p.y, p.dx, p.dy, 1.45, 0.6, 1.1); };
  const quad = (p) => p.x > 140 && p.x < 250 && p.y > 320 && p.y < 400, coleman = (p) => p.x > 40 && p.x < 115 && p.y > -35 && p.y < 40;
  const addBench = (p) => {
    seat(quad(p) || coleman(p) ? KIND.garden : KIND.iron, p, p.dy * p.side, -p.dx * p.side, 1.8, 0.6, 0.85, quad(p) ? WEATHERED : STAINED);
    count.benches++;
  };
  // Reynolds, 25/10 and 25/07: beside the door on the patio and the one on College Drive; (dx, dy) runs along the wall
  for (const [x, y, dx, dy] of [[177.1, 159.4, -0.5, -0.86], [202.2, 196.1, -0.95, 0.32]]) addBins({ x, y, dx, dy, side: 1 });
  const apart = (list, gap) => (q) => far(list, q.x, q.y, gap);
  for (const door of doors) {
    const rack = door.hall.b.area >= RACK_AREA && pick(door, 8, 0.95, 2, 1.1, 0.2, apart(racks, RACK_GAP));
    if (rack) addRack(rack);
    const bench = pick(door, 5, 0.75, 2, 0.8, 0.14, apart(benches, BENCH_GAP));
    if (bench) addBench(bench);
    const pair = pick(door, 3.5, 0.75, 1.6, 0.7, 0.14, apart(bins, 30));
    if (pair) addBins(pair);
  }
  // and places where three or more walks meet
  const arms = new Map(), met = [];
  for (const { r } of walks) r.pts.forEach((p, i) => {
    const k = `${p.x.toFixed(1)},${p.y.toFixed(1)}`, a = arms.get(k) ?? { x: p.x, y: p.y, n: 0 };
    a.n += i && i < r.pts.length - 1 ? 2 : 1; arms.set(k, a);
  });
  for (const a of arms.values()) {
    if (a.n < 3 || !far(met, a.x, a.y, JUNCTION_GAP) || (campus.boundary && !pointInPolygon(a.x, a.y, campus.boundary))) continue;
    const bench = pick(a, 5, 0.75, 2, 0.8, 0.14, apart(benches, BENCH_GAP));
    if (!bench) continue;
    met.push(a); addBench(bench);
    const pair = met.length % 2 && pick(bench, 2.6, 0.75, 1.6, 0.7, 0.14, apart(bins, 30));
    if (pair) addBins(pair);
  }

  const group = new THREE.Group();
  group.name = 'furniture';
  if (items.length) group.add(new InstanceLod('furniture', kinds, items, paintedMaterial(field)).group);
  group.add(...terraceMeshes(campus));
  const board = signs.length ? buildSigns(signs, heightAt) : null;
  if (board) group.add(...board.meshes);
  return { group, racks, count: { ...count, slabs, chairs, tables, statues, hydrants }, update() { if (board) board.face.emissiveIntensity = 0.4 * daylight.lampGlow.value; } };
}

// ---- building signs: an upright black panel between two posts, readable from both sides (2/01, 84/06) ----
// The real ones end in a street address. We have none that are reliable, so the campus-map number takes its place.

const CELL_W = 256, CELL_H = 300, COLUMNS = 8;
const BOARD = { w: 1.13, h: 1.325, y: 1.13 };
const PANEL = '#15161a', BAND = '#0b6b4c', INK = '#f2f1ec';

function buildSigns(signs, heightAt) {
  const rows = Math.ceil(signs.length / COLUMNS), canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLUMNS; canvas.height = CELL_H * rows;
  const g = canvas.getContext('2d'), faces = [], frames = [];
  signs.forEach((s, i) => {
    const col = i % COLUMNS, row = Math.floor(i / COLUMNS);
    paintSign(g, col * CELL_W, row * CELL_H, s.b);
    const base = Math.max(heightAt(s.x, s.y), heightAt(s.x + s.dx * 0.6, s.y + s.dy * 0.6), heightAt(s.x - s.dx * 0.6, s.y - s.dy * 0.6));
    const place = (geo) => geo.rotateY(Math.atan2(s.dy, s.dx) + (s.side > 0 ? 0 : Math.PI)).translate(s.x, base, -s.y);
    for (const back of [0, 1]) {
      const face = new THREE.PlaneGeometry(BOARD.w, BOARD.h).translate(0, 0, 0.036).rotateY(back * Math.PI).translate(0, BOARD.y, 0), uv = face.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / COLUMNS, 1 - (row + 1 - uv.getY(k)) / rows);
      faces.push(place(face));
    }
    frames.push(place(box(BOARD.w + 0.04, BOARD.h + 0.04, 0.06, 0, BOARD.y, 0)));
    for (const x of [-0.62, 0.62]) frames.push(place(box(0.1, 2.35, 0.1, x, 0.695, 0))); // the posts reach half a meter into the ground
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const face = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0 });
  const boards = new THREE.Mesh(mergeGeometries(faces), face), frame = new THREE.Mesh(mergeGeometries(frames), new THREE.MeshLambertMaterial({ color: 0x1a1b1e }));
  boards.name = 'signs'; frame.name = 'sign-frames';
  frame.castShadow = frame.receiveShadow = boards.receiveShadow = true;
  return { meshes: [boards, frame], face };
}

function paintSign(g, x, y, b) {
  const font = (px) => { g.font = `600 ${px}px "Arial Narrow", "Roboto Condensed", Geist, system-ui, sans-serif`; };
  g.fillStyle = PANEL; g.fillRect(x, y, CELL_W, CELL_H);
  g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(x + 11, y + 11, CELL_W - 22, CELL_H - 22);
  g.fillStyle = BAND; g.fillRect(x + 13, y + 13, CELL_W - 26, 30);
  g.fillStyle = INK; g.textBaseline = 'middle'; g.textAlign = 'center';
  font(26); g.fillText(b.num, x + CELL_W / 2, y + CELL_H - 32, 90);
  // the largest size at which the name fits above the number
  const room = CELL_W - 42, high = CELL_H - 112;
  for (let px = 58; ; px -= 2) {
    font(px);
    const lines = [''];
    for (const word of b.name.split(' ')) {
      const next = `${lines.at(-1)} ${word}`.trim();
      if (g.measureText(next).width <= room || !lines.at(-1)) lines[lines.length - 1] = next; else lines.push(word);
    }
    const tall = lines.length * px * 1.06;
    if ((tall > high || lines.some((l) => g.measureText(l).width > room)) && px > 22) continue;
    lines.forEach((l, i) => g.fillText(l, x + CELL_W / 2, y + 58 + px * 1.06 * (i + 0.5), room));
    g.fillRect(x + 24, y + 62 + tall, CELL_W - 48, 3);
    return;
  }
}
