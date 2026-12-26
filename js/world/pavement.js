// Everything raised above the ground: concrete walks, brick plazas, granite kerbs and outdoor stairs.
// Heights are functions of the position alone, so pieces that meet or overlap always agree.
import { WALK_TOP } from '../config.js';
import { bbox, distToPolygon, distToSegment, pointInPolygon } from '../map/geom.js';
import { Drape, Surface, edged, surfaceIndex } from './drape.js';
import { planJoints } from './joints.js';
import { buildFlights, buildStairs } from './steps.js';

export const ROAD_LIFT = 0.026; // road surface above the ground (see LAYER in ground.js)
const WALK_LOW = 0.032, WALK_RISE = WALK_TOP - WALK_LOW; // a slab's top above the ground: ramped down at a road, and extra height elsewhere
const KERB_TOP = ROAD_LIFT + 0.08;
export const KERB_WIDTH = 0.18;
const RAMP = 1.3; // length of the ramp from road level to full height
const GLOBE_FLOOR = 0.13; // top of the Globe model's plaza above globe.base; walks ramp up to be flush with it
const GLOBE_RAMP = 2; // length of that ramp
const KERB_REACH = 120; // streets farther than this from campus go without kerbs
const FAR = 2.5; // distances to roads and lots beyond this are not told apart

export const isPlaza = (r) => r.highway === 'pedestrian' && r.pts.length > 3
  && Math.hypot(r.pts[0].x - r.pts.at(-1).x, r.pts[0].y - r.pts.at(-1).y) < 0.01;
// The Globe model brings its own plaza, built from this same outline.
export const isGlobePlaza = (campus, r) => !!campus.globe && isPlaza(r) && pointInPolygon(campus.globe.x, campus.globe.y, r.pts);

// Rounds the corners of a polyline: each bend becomes a short quadratic curve.
export function smoothLine(pts, radius = 4) {
  const n = pts.length;
  if (n < 3) return pts;
  const closed = Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y) < 0.01;
  const out = closed ? [] : [pts[0]];
  const bend = (a, p, b) => {
    const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const ka = Math.min(radius, la * 0.45) / (la || 1), kb = Math.min(radius, lb * 0.45) / (lb || 1);
    const cos = ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (la * lb || 1);
    if (cos < -0.998) { out.push(p); return; } // already straight
    const s = { x: p.x + (a.x - p.x) * ka, y: p.y + (a.y - p.y) * ka }, e = { x: p.x + (b.x - p.x) * kb, y: p.y + (b.y - p.y) * kb };
    const steps = cos < -0.9 ? 2 : 5;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      out.push({ x: u * u * s.x + 2 * u * t * p.x + t * t * e.x, y: u * u * s.y + 2 * u * t * p.y + t * t * e.y });
    }
  };
  if (closed) bend(pts[n - 2], pts[0], pts[1]);
  for (let i = 1; i < n - 1; i++) bend(pts[i - 1], pts[i], pts[i + 1]);
  out.push(closed ? out[0] : pts[n - 1]);
  return out;
}

// Point and direction at regular distances along a polyline.
export function walkLine(pts, start, step, fn) {
  let s = start, base = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
    for (; s <= base + L; s += step) fn(a.x + dx * (s - base), a.y + dy * (s - base), dx, dy, s);
    base += L;
  }
  return base;
}

// Center line of a road or walk as it is drawn.
export const centerLine = (r) => smoothLine(r.pts, r.kind === 'road' ? 7 : 4);

// Rounded end of a ribbon, continuing its slab pattern; `end` picks the first or last point.
export function halfDisc(line, end, r) {
  const p = line.at(end), q = line.at(end ? -2 : 1), L = Math.hypot(p.x - q.x, p.y - q.y) || 1;
  const dx = (p.x - q.x) / L, dy = (p.y - q.y) / L, out = [];
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8 - 0.5) * Math.PI, c = Math.cos(t) * r, s = Math.sin(t) * r;
    out.push({ x: p.x + dx * c - dy * s, y: p.y + dy * c + dx * s, s: p.s + (end ? c : -c) });
  }
  return out; // counterclockwise
}

// Things listed by the map squares they touch, for quick "what is near this point" lookups.
class Near {
  constructor() { this.cells = new Map(); }
  add(item, minX, minY, maxX, maxY) {
    for (let i = minX >> 3; i <= maxX >> 3; i++) for (let j = minY >> 3; j <= maxY >> 3; j++) {
      const key = i * 65536 + j, list = this.cells.get(key);
      if (list) list.push(item); else this.cells.set(key, [item]);
    }
  }
  at(x, y) { return this.cells.get((x >> 3) * 65536 + (y >> 3)) ?? []; }
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const LAID = new WeakMap();

export function pavement(campus) {
  let laid = LAID.get(campus);
  if (!laid) LAID.set(campus, laid = lay(campus));
  return laid;
}

function lay(campus) {
  const { terrain, globe } = campus, drape = new Drape(terrain);
  const lines = new Map(campus.roads.map((r) => [r, isPlaza(r) ? r.pts : centerLine(r)]));
  const roads = campus.roads.filter((r) => r.kind === 'road');
  const walks = campus.roads.filter((r) => r.kind === 'footway' && !isPlaza(r));

  // ---- distances ----
  const segments = new Near();
  for (const r of roads) {
    const pts = lines.get(r), hw = r.width / 2, m = hw + FAR;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      segments.add({ r, hw, ax: a.x, ay: a.y, bx: b.x, by: b.y }, Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m);
    }
  }
  // meters to the nearest road's edge, negative on the road, at most FAR
  const roadDist = (x, y, skip) => {
    let d = FAR;
    for (const s of segments.at(x, y)) if (!skip?.has(s.r)) d = Math.min(d, distToSegment(x, y, s.ax, s.ay, s.bx, s.by) - s.hw);
    return d;
  };
  const lots = new Near();
  for (const a of campus.areas) if (a.kind === 'parking') { const b = bbox(a.pts); lots.add(a.pts, b.minX - FAR, b.minY - FAR, b.maxX + FAR, b.maxY + FAR); }
  const lotDist = (x, y) => { let d = FAR; for (const pts of lots.at(x, y)) d = Math.min(d, distToPolygon(x, y, pts)); return d; };
  const edgeDist = (x, y, pts) => {
    let d = Infinity;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; d = Math.min(d, distToSegment(x, y, a.x, a.y, b.x, b.y)); }
    return pointInPolygon(x, y, pts) ? -d : d;
  };
  const round = globe && globe.pts.length > 2 ? bbox(globe.pts) : null;
  const globeDist = (x, y) => (round && x > round.minX - FAR && x < round.maxX + FAR && y > round.minY - FAR && y < round.maxY + FAR ? edgeDist(x, y, globe.pts) : FAR);

  // ---- gates: where a walk or trail comes onto a road or lot, kerbs open and slabs ramp down ----
  const gates = new Near();
  const gate = (x, y, r, road) => gates.add({ x, y, r, road }, x - r - 2, y - r - 2, x + r + 2, y + r + 2);
  for (const r of campus.roads) {
    if (r.kind === 'road' || isPlaza(r)) continue;
    const pts = lines.get(r);
    let px, py, pd = null;
    const visit = (x, y, dx, dy) => {
      const d = roadDist(x, y);
      if (pd !== null && (d < 0) !== (pd < 0)) {
        const t = pd / (pd - d), step = Math.hypot(x - px, y - py) || 1;
        // the more oblique the crossing, the longer the opening
        gate(px + (x - px) * t, py + (y - py) * t, r.width / 2 / Math.max(0.4, Math.min(1, Math.abs(d - pd) / step)) + 0.2, true);
      }
      px = x; py = y; pd = d;
    };
    walkLine(pts, 0, 0.5, visit);
    visit(pts.at(-1).x, pts.at(-1).y);
    for (const p of [pts[0], pts.at(-1)]) {
      const d = roadDist(p.x, p.y);
      if (d >= 0 && d < 1.2) gate(p.x, p.y, r.width / 2 + 0.6, true); // stops just short of the kerb
      else if (d >= 0 && lotDist(p.x, p.y) < 0.6) gate(p.x, p.y, 0.4, false);
    }
  }
  const openness = (x, y, ramp) => { // 0 at a gate, 1 away from all of them
    let k = 1;
    for (const g of gates.at(x, y)) k = Math.min(k, (Math.hypot(x - g.x, y - g.y) - g.r) / ramp);
    return clamp01(k);
  };

  const walkLift = (x, y) => {
    let k = 1;
    for (const g of gates.at(x, y)) {
      const away = (Math.hypot(x - g.x, y - g.y) - g.r) / RAMP;
      if (away < k) k = Math.min(k, Math.max(away, g.road ? roadDist(x, y) / RAMP : 0));
    }
    const up = clamp01(1 - globeDist(x, y) / GLOBE_RAMP) * (GLOBE_FLOOR + 0.005 - WALK_TOP);
    return WALK_LOW + (WALK_RISE + up) * clamp01(k);
  };
  // ---- stairs ----
  const treads = new Surface(drape, { level: true });
  const bricks = new Surface(drape, { level: true }); // brick landings
  const rails = [], steel = []; // black iron, and brushed steel tubes
  const crossed = (r) => { // is there another walk at a point beside r?
    const others = walks.filter((o) => o !== r && o.highway !== 'steps').map((o) => ({ hw: o.width / 2, pts: lines.get(o), b: bbox(o.pts) }));
    return (x, y) => others.some(({ hw, pts, b }) => x > b.minX - 2 && x < b.maxX + 2 && y > b.minY - 2 && y < b.maxY + 2
      && pts.some((p, i) => i && distToSegment(x, y, pts[i - 1].x, pts[i - 1].y, p.x, p.y) < hw));
  };
  const stairs = new Set(), flights = new Near();
  for (const r of walks) {
    if (r.highway !== 'steps') continue;
    const built = r.flights ? buildFlights(drape, treads, bricks, r, walkLift) : buildStairs(drape, treads, edged(lines.get(r)), r.width / 2, walkLift, roadDist, crossed(r));
    if (!built) continue;
    const b = bbox(built.outline);
    stairs.add(r); (r.steel ? steel : rails).push(...built.rails);
    flights.add(built.outline, b.minX - 1, b.minY - 1, b.maxX + 1, b.maxY + 1);
  }
  const stairDist = (x, y) => { let d = 1; for (const pts of flights.at(x, y)) d = Math.min(d, edgeDist(x, y, pts)); return d; };

  const walkKeep = (x, y) => Math.min(roadDist(x, y), globeDist(x, y), stairDist(x, y) + 0.06); // slabs reach a little under the stairs, so no gap shows
  const nearGate = (x, y) => gates.at(x, y).some((g) => Math.hypot(x - g.x, y - g.y) < g.r + RAMP + 0.3);
  // Where slabs need fine cutting: at ramps, and where a road may cut into them.
  const nearEdge = (x, y) => roadDist(x, y) < 0.1 || globeDist(x, y) < GLOBE_RAMP + 0.3 || stairDist(x, y) < 0.9 || nearGate(x, y);

  // ---- walks ----
  // joints.js joins the walks into runs and gives runs that meet different levels, a hair apart, so the slabs
  // of one lie over the others at a junction and nothing flickers.
  const squares = new Near();
  for (const r of campus.roads) if (isPlaza(r)) { const b = bbox(r.pts); squares.add(r.pts, b.minX, b.minY, b.maxX, b.maxY); }
  const buried = (x, y) => roadDist(x, y) < 0 || globeDist(x, y) < 0 || squares.at(x, y).some((pts) => pointInPolygon(x, y, pts));
  const runs = planJoints(walks.filter((r) => !stairs.has(r)), lines, buried);
  const hair = Math.min(0.0015, 0.0105 / Math.max(1, ...runs.map((r) => r.level))); // all of them stay below the plazas
  const slabs = new Surface(drape, { detail: nearEdge, keep: walkKeep });
  runs.forEach(({ line, level, loop, meets }, i) => {
    const tag = i % 97, extra = level * hair;
    slabs.lift = (x, y) => walkLift(x, y) + extra; slabs.full = WALK_LOW + WALK_RISE + extra;
    const at = (p, o) => ({ x: p.x + p.nx * o, y: p.y + p.ny * o, s: p.s });
    // Sides of the slabs. Where another walk carries on at the same height there is none: it would show as a dark line.
    const side = (a, b) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25)), mix = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, s: a.s + (b.s - a.s) * t });
      let from = 0;
      for (let k = 0; k <= n; k++) {
        const m = mix((k + 0.5) / n);
        if (k < n && !meets(m.x, m.y)) continue;
        if (k > from) slabs.wall(mix(from / n), mix(k / n), tag);
        from = k + 1;
      }
    };
    const cap = (piece, end, hw) => {
      const rim = halfDisc(piece, end, hw);
      slabs.poly(rim.flatMap((p) => [p.x, p.y, p.s, tag]));
      for (let k = 1; k < rim.length; k++) side(rim[k - 1], rim[k]);
    };
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], hw = a.hw;
      slabs.ribbon([a, b], hw, hw, tag);
      side(at(a, -hw), at(b, -hw));
      side(at(b, hw), at(a, hw));
      // where the width changes, the wider piece ends round
      if (k > 1 && line[k - 2].hw < hw) cap([a, b], 0, hw);
      if (k < line.length - 1 && b.hw < hw) cap([a, b], -1, hw);
    }
    if (loop) return; // a loop has no ends
    cap(line, 0, line[0].hw); cap(line, -1, line.at(-2).hw);
  });

  // ---- plazas ----
  const plazas = new Surface(drape, { lift: (x, y) => walkLift(x, y) + 0.012, detail: nearEdge, keep: walkKeep, full: WALK_LOW + WALK_RISE + 0.012 });
  for (const r of campus.roads) {
    if (!isPlaza(r) || isGlobePlaza(campus, r)) continue;
    const ring = r.pts.slice(0, -1);
    plazas.shape(ring);
    let area = 0;
    ring.forEach((p, i) => { const q = r.pts[i + 1]; area += p.x * q.y - q.x * p.y; });
    ring.forEach((p, i) => (area > 0 ? plazas.wall(p, r.pts[i + 1]) : plazas.wall(r.pts[i + 1], p)));
  }

  // ---- kerbs ----
  // At an opening the kerb sinks to the level of the slab and runs on to its edge, so no grass shows between them.
  const crossings = new Near();
  for (const r of campus.roads) {
    if (r.kind === 'road' || isPlaza(r)) continue;
    const pts = lines.get(r), hw = r.width / 2, m = hw + 1;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      crossings.add({ a, b, hw }, Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m);
    }
  }
  const walkDist = (x, y) => { let d = 1; for (const { a, b, hw } of crossings.at(x, y)) d = Math.min(d, distToSegment(x, y, a.x, a.y, b.x, b.y) - hw); return d; };
  const kerbs = new Surface(drape, { full: KERB_TOP });
  for (const r of roads) {
    const reach = r.highway === 'service' ? 0 : KERB_REACH; // no kerbs along house driveways
    if (campus.boundary && !r.pts.some((p) => distToPolygon(p.x, p.y, campus.boundary) <= reach)) continue;
    const line = edged(lines.get(r)), hw = r.width / 2;
    const skip = straightOn(r, roads); // where the map splits one street in two the kerb runs through
    const height = (x, y) => clamp01(Math.min(Math.max(openness(x, y, 1), WALK_LOW / KERB_TOP), roadDist(x, y, skip) - 0.25, lotDist(x, y) - 0.2, globeDist(x, y))) * KERB_TOP;
    kerbs.lift = height;
    // the height is scaled up to be comparable with the distance, because cuts are placed in proportion to the values
    kerbs.keep = (x, y) => Math.min((height(x, y) - 0.004) * 40, openness(x, y, 1) < 1 ? walkDist(x, y) + 0.01 : 1);
    kerbs.detail = (x, y) => nearGate(x, y) || roadDist(x, y, skip) < 1.5 || lotDist(x, y) < 1.5 || globeDist(x, y) < FAR;
    const at = (p, o) => ({ x: p.x + p.nx * o, y: p.y + p.ny * o, s: p.s });
    for (let k = 1; k < line.length; k++) for (const side of [-1, 1]) {
      const [a, b] = side < 0 ? [line[k - 1], line[k]] : [line[k], line[k - 1]];
      const a0 = at(a, side * (hw - 0.01)), b0 = at(b, side * (hw - 0.01)), a1 = at(a, side * (hw + KERB_WIDTH)), b1 = at(b, side * (hw + KERB_WIDTH));
      kerbs.quad(a1, b1, b0, a0);
      kerbs.wall(a1, b1); // toward the grass
      kerbs.wall(b0, a0); // toward the road
    }
  }

  let index = null;
  return {
    drape, lines, roadDist, slabs, plazas, kerbs, treads, bricks, rails, steel,
    surfaceAt(x, y) {
      if (globeDist(x, y) < 0) return globe.base + GLOBE_FLOOR;
      index ??= surfaceIndex(terrain, [slabs, plazas, kerbs, treads, bricks]);
      return Math.max(terrain.heightAt(x, y) + (roadDist(x, y) < 0 ? ROAD_LIFT : 0), index(x, y));
    },
  };
}

// The road itself plus the roads that carry on from its ends in about the same direction.
function straightOn(r, roads) {
  const out = new Set([r]);
  const ends = (o) => [[o.pts[0], o.pts[1]], [o.pts.at(-1), o.pts.at(-2)]];
  for (const [p, q] of ends(r)) for (const o of roads) {
    if (o === r) continue;
    for (const [a, b] of ends(o)) {
      if (Math.abs(a.x - p.x) > 0.05 || Math.abs(a.y - p.y) > 0.05) continue;
      const ux = p.x - q.x, uy = p.y - q.y, vx = b.x - a.x, vy = b.y - a.y;
      if (ux * vx + uy * vy > 0.8 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) out.add(o);
    }
  }
  return out;
}
