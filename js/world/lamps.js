// Gooseneck lamp posts along campus walkways (photos general/21, 23) and slim light columns around the
// Globe (16/05). Their amber light is not a real light: each lamp paints a soft pool into the ground
// field, which the ground, grass and tree shaders add on top of the scene lighting, scaled by daylight.lampGlow.
import * as THREE from 'three';
import { distToSegment, pointInPolygon } from '../map/geom.js';
import { groundField, smoothLine, walkLine, isPlaza } from './ground.js';
import { drum, layTerraces, model, paintedMaterial, slabs } from './seating.js';
import { InstanceLod } from './trees.js';

const SPACING = 25; // meters between lamps along one path
const MIN_GAP = 16; // and between any two lamps
const POOL_RADIUS = 12;
const GLOBE_FROM = 13, GLOBE_TO = 48; // around the Globe the posts are light columns
const IRON = 0x24211f, BRONZE = 0x5a4634, PANE = 0xd8c9a4; // a little lighter than in the photos, so the shape reads against woods

// The arch reaches out along +z, over the walk.
function gooseneck(far) {
  const n = far ? 5 : 10, arch = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; arch.push(new THREE.Vector3(0, 4.6 + 0.42 * Math.sin(a), 0.42 - 0.42 * Math.cos(a))); }
  const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 3.7, 0), ...arch]);
  const parts = [
    [drum(0.075, 0.085, 3.4, 0, 2, 0, n), IRON], [new THREE.TubeGeometry(neck, far ? 7 : 16, 0.045, far ? 4 : 6), IRON],
    [drum(0.13, 0.33, 0.2, 0, 4.42, 0.84, far ? 8 : 14), IRON], [drum(0.075, 0.12, 0.16, 0, 4.58, 0.84, n), IRON],
    [new THREE.SphereGeometry(0.2, far ? 7 : 12, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.55, 1).translate(0, 4.33, 0.84), PANE, 1],
  ];
  if (!far) parts.push([drum(0.1, 0.12, 0.2, 0, 3.7, 0, n), IRON], [drum(0.1, 0.21, 0.42, 0, 0.29, 0, 12), IRON]);
  parts.push([drum(0.36, 0.38, 0.5, 0, -0.15, 0, far ? 8 : 14), 0xaaa69c]); // footing, deep enough for a slope
  return model(parts);
}
const column = (far) => model([[drum(0.065, 0.065, 3.4, 0, 1.4, 0, far ? 5 : 10), BRONZE], [drum(0.07, 0.07, 0.62, 0, 3.4, 0, far ? 5 : 10), PANE, 1], [drum(0.075, 0.075, 0.06, 0, 3.74, 0, far ? 5 : 10), BRONZE]]);

export function buildLamps(campus, collision) {
  layTerraces(campus); // first, so that no post stands on one
  const field = groundField(campus);
  const lamps = placeLamps(campus, collision, field);
  for (const l of lamps) {
    collision.addCircle(l.x, l.y, 0.2, 4);
    field.addPool(l.x, l.y, POOL_RADIUS);
  }
  const items = lamps.map((l) => ({ kind: l.column ? 1 : 0, x: l.x, y: l.y, base: campus.terrain.heightAt(l.x, l.y), s: 1, rot: l.rot, look: [0, 0, 0, 1] }));
  const group = new THREE.Group();
  group.name = 'lamps';
  if (items.length) group.add(new InstanceLod('lamps', [{ geos: [gooseneck(false), gooseneck(true)], reach: 1.2 }, { geos: [column(false), column(true)] }], items, paintedMaterial(field)).group);
  return { group, count: lamps.length, positions: lamps, ready: Promise.resolve(), update() {} };
}

function placeLamps(campus, collision, field) {
  const lamps = [], blocks = slabs(campus), globeDist = (x, y) => (campus.globe ? Math.hypot(campus.globe.x - x, campus.globe.y - y) : Infinity);
  const clear = (x, y) => {
    if (campus.boundary && !pointInPolygon(x, y, campus.boundary)) return false;
    if (globeDist(x, y) < GLOBE_FROM) return false;
    if (blocks.some((s) => distToSegment(x, y, s.x1, s.y1, s.x2, s.y2) < 1.4)) return false;
    if (lamps.some((l) => Math.hypot(l.x - x, l.y - y) < MIN_GAP)) return false;
    // the post and its base stand on open grass, not on another path, road or lot
    for (const [dx, dy] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) if (field.grassAt(x + dx, y + dy) < 0.4) return false;
    for (let k = 0; k < 8; k++) if (collision.isInsideBuilding(x + Math.cos(k * 0.785) * 2.6, y + Math.sin(k * 0.785) * 2.6)) return false;
    for (const it of collision.query(x - 2, y - 2, x + 2, y + 2)) if (it.type === 'circle' && Math.hypot(it.x - x, it.y - y) < it.r + 1.2) return false;
    return true;
  };
  for (const r of campus.roads) {
    if (r.kind !== 'footway' || isPlaza(r)) continue;
    let side = 1;
    const off = r.width / 2 + 0.85;
    walkLine(smoothLine(r.pts), 6, 3, (x, y, dx, dy, s) => {
      // try every few meters; the gap rule turns this into even spacing that skips blocked spots
      const last = lamps.at(-1);
      if (last?.path === r && s - last.s < SPACING) return;
      for (const k of [side, -side]) {
        const lx = x - dy * k * off, ly = y + dx * k * off;
        if (!clear(lx, ly)) continue;
        lamps.push({ x: lx, y: ly, rot: Math.atan2(dy, dx) + (k > 0 ? 0 : Math.PI), path: r, s, column: globeDist(lx, ly) < GLOBE_TO });
        side = -k;
        return;
      }
    });
  }
  return lamps;
}
