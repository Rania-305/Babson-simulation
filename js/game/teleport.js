// Teleporting from the campus map: finds a safe place to stand near a picked spot, and moves the player there.
import { PLAYER } from '../config.js';
import { bbox, closestOnSegment, distToPolygon, distToSegment, pointInPolygon } from '../map/geom.js';

const ROOM = PLAYER.radius + 0.45; // free space around a landing: the nose and tail of a ride fit in it too
const TIGHT = PLAYER.radius + 0.2; // a spot the player picked themselves may be a little tighter
const EDGE = 2; // meters kept from the edge of the world
const SHORE = 0.5; // and from water
const TILT = 0.35; // most the ground may differ within SPAN meters of a landing
const SPAN = 0.6;
const ON_ROAD = 15; // a car goes this much further to land on one
const LIMIT = 120; // the search gives up this far from the pick
const DOORSTEP = 9; // a landing for a building is at most this far from its walls
const OFF_ROAD = 6; // walk this much further to stay off a road
const STEP = 0.5; // grid of the way-out check; a player can't slip through a wall between two cells
const WAY_OUT = 40; // meters one must be able to walk away from a landing

// Everything a landing has to look at, with bounding boxes. Worked out once per campus.
const indexes = new WeakMap();
function indexOf(campus) {
  let index = indexes.get(campus);
  if (!index) {
    const boxed = (list) => list.map((o) => ({ o, bb: bbox(o.pts) }));
    index = {
      buildings: boxed(campus.buildings), water: boxed(campus.areas.filter((a) => a.kind === 'water')), streams: boxed(campus.streams),
      roads: boxed(campus.roads.filter((r) => r.kind === 'road')), walks: boxed(campus.roads.filter((r) => r.kind === 'footway' && r.highway !== 'steps')),
    };
    indexes.set(campus, index);
  }
  return index;
}

const within = (bb, x, y, m) => x > bb.minX - m && x < bb.maxX + m && y > bb.minY - m && y < bb.maxY + m;
const onLine = (list, x, y, extra) => list.some(({ o, bb }) => {
  const reach = o.width / 2 + extra;
  return within(bb, x, y, reach) && o.pts.some((p, i) => i && distToSegment(x, y, o.pts[i - 1].x, o.pts[i - 1].y, p.x, p.y) < reach);
});

function nearestOnOutline(x, y, pts) {
  let best = null, bestDist = Infinity;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length], c = closestOnSegment(x, y, a.x, a.y, b.x, b.y), d = Math.hypot(c.x - x, c.y - y);
    if (d < bestDist) { best = c; bestDist = d; }
  });
  return best;
}

const compass = (dx, dy) => (Math.hypot(dx, dy) < 0.01 ? 0 : ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);

// The rules for one search. It remembers the closed-off pockets it has found.
class Search {
  // hull: { r, reach } of the car the player is in, which needs more room
  constructor(campus, collision, hull = null) {
    this.hull = hull;
    this.room = hull ? hull.r + hull.reach : ROOM;
    this.body = hull ? hull.r : PLAYER.radius;
    this.index = indexOf(campus);
    this.collision = collision;
    this.bounds = campus.bounds;
    this.sealed = new Set();
  }

  fits(x, y, r) {
    x += 1e-4; y += 2e-4; // resolve() overlooks a wall that runs exactly through the point
    const q = this.collision.resolve(x, y, r);
    return Math.hypot(q.x - x, q.y - y) < 1e-3;
  }

  // Dry, level, open ground?
  safe(x, y, room = this.room) {
    const { index, collision } = this, b = this.bounds;
    if (x < b.minX + EDGE || x > b.maxX - EDGE || y < b.minY + EDGE || y > b.maxY - EDGE) return false;
    if (index.water.some(({ o, bb }) => within(bb, x, y, SHORE) && distToPolygon(x, y, o.pts) < SHORE) || onLine(index.streams, x, y, SHORE)) return false;
    if (index.buildings.some(({ o, bb }) => within(bb, x, y, 0) && pointInPolygon(x, y, o.pts))) return false;
    const solid = collision.isInsideBuilding(x, y); // terraces are in there too, set far below ground: they only keep plants off
    if (solid && solid.height > collision.groundAt(x, y)) return false;
    if (!this.fits(x, y, room)) return false;
    let low = Infinity, high = -Infinity;
    for (const [dx, dy] of [[0, 0], [SPAN, 0], [-SPAN, 0], [0, SPAN], [0, -SPAN]]) {
      const h = collision.groundAt(x + dx, y + dy);
      low = Math.min(low, h); high = Math.max(high, h);
    }
    return high - low <= TILT;
  }

  // Can one walk WAY_OUT meters away from here? Follows the free cells of a grid, those farthest out first,
  // so open ground takes few steps while a closed courtyard is searched to its last corner.
  leadsOut(x, y) {
    const b = this.bounds, i0 = Math.round(x / STEP), j0 = Math.round(y / STEP), key = (i, j) => i * 100003 + j;
    if (this.sealed.has(key(i0, j0))) return false;
    const seen = new Set([key(i0, j0)]), rings = [[[i0, j0]]]; // cells still to visit, by distance from the start
    while (rings.length) {
      const cell = rings.at(-1)?.pop();
      if (!cell) { rings.pop(); continue; }
      for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        const i = cell[0] + di, j = cell[1] + dj, k = key(i, j), px = i * STEP, py = j * STEP;
        if (seen.has(k) || px < b.minX || px > b.maxX || py < b.minY || py > b.maxY || !this.fits(px, py, this.body)) continue;
        seen.add(k);
        const d = Math.hypot(i - i0, j - j0);
        if (d * STEP >= WAY_OUT) return true;
        (rings[Math.floor(d)] ??= []).push([i, j]);
      }
    }
    for (const k of seen) this.sealed.add(k);
    return false;
  }

  good(x, y, room) { return this.safe(x, y, room) && this.leadsOut(x, y); }
  onRoad(x, y) { return onLine(this.index.roads, x, y, 0.5); }

  // What a spot costs for being on a road, or for a car, off it.
  roadCost(x, y) { return this.onRoad(x, y) ? (this.hull ? 0 : OFF_ROAD) : this.hull ? ON_ROAD : 0; }

  // Just outside a building, near the pick (x, y). A walk that ends at the wall leads to a door, so that is
  // worth going round the building for; a walk passing by is the next best, then a gap in the hedge.
  doorstep(x, y, pts) {
    const bb = bbox(pts), spots = [], detour = Math.min(15, 0.3 * Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY));
    const add = (px, py, cost) => { if (within(bb, px, py, DOORSTEP)) spots.push({ x: px, y: py, cost: cost + Math.hypot(px - x, py - y) }); };
    for (const { o, bb: box } of this.index.walks) {
      if (box.minX > bb.maxX + DOORSTEP || box.maxX < bb.minX - DOORSTEP || box.minY > bb.maxY + DOORSTEP || box.maxY < bb.minY - DOORSTEP) continue;
      const doors = [o.pts[0], o.pts.at(-1)].filter((p) => within(bb, p.x, p.y, 1.5) && distToPolygon(p.x, p.y, pts) < 1.5);
      o.pts.forEach((q, i) => {
        if (!i) return;
        const p = o.pts[i - 1], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y)));
        for (let k = 0; k <= n; k++) {
          const px = p.x + ((q.x - p.x) * k) / n, py = p.y + ((q.y - p.y) * k) / n;
          add(px, py, doors.some((e) => Math.hypot(e.x - px, e.y - py) < 6) ? 0 : detour / 2);
        }
      });
    }
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / 2));
      for (let k = 0; k < n; k++) for (const off of [1.5, 2.5, 4, 6, 8]) { // the outward side of a CCW outline is on the right
        const t = (k + 0.5) / n;
        add(a.x + (b.x - a.x) * t + ((b.y - a.y) / L) * off, a.y + (b.y - a.y) * t - ((b.x - a.x) / L) * off, detour);
      }
    });
    // Cheapest first. The rest of the cost takes longer to work out and only adds to it, so most spots never need it.
    let best = null;
    for (const s of spots.sort((p, q) => p.cost - q.cost)) {
      if (best && s.cost >= best.cost) break;
      const d = distToPolygon(s.x, s.y, pts);
      if (d === 0 || d > DOORSTEP) continue;
      s.cost += 1.5 * Math.abs(d - 2.5) + this.roadCost(s.x, s.y);
      if ((!best || s.cost < best.cost) && this.good(s.x, s.y)) best = s;
    }
    return best;
  }

  // The nearest good spot around (x, y), looking along ever wider circles.
  around(x, y) {
    let best = null, bestCost = Infinity;
    for (let r = 0.5; r <= LIMIT && r < bestCost; r += Math.max(0.5, r * 0.06)) {
      const n = Math.ceil((2 * Math.PI * r) / Math.max(0.7, r * 0.06));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI, px = x + Math.sin(a) * r, py = y + Math.cos(a) * r;
        if (!this.safe(px, py)) continue;
        const cost = r + this.roadCost(px, py);
        if (cost < bestCost && this.leadsOut(px, py)) { best = { x: px, y: py }; bestCost = cost; }
      }
    }
    return best;
  }
}

// A safe landing { x, y, heading } near map (x, y), or null when there is none close by.
// place: the entry from HUD.places that was picked, if any (it has x, y, and poly for buildings).
// hull: of the car they are in (see Car), if any.
export function findLanding(campus, collision, x, y, place = null, hull = null) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const b = campus.bounds, search = new Search(campus, collision, hull);
  x = Math.min(b.maxX - EDGE, Math.max(b.minX + EDGE, x)); y = Math.min(b.maxY - EDGE, Math.max(b.minY + EDGE, y));
  const pts = place?.poly ?? search.index.buildings.find(({ o, bb }) => within(bb, x, y, 0) && pointInPolygon(x, y, o.pts))?.o.pts;
  if (!pts && search.good(x, y, hull ? undefined : TIGHT)) return { x, y, heading: 0 };
  const spot = (pts && search.doorstep(x, y, pts)) ?? search.around(x, y);
  if (!spot) return null;
  const face = pts ? nearestOnOutline(spot.x, spot.y, pts) : { x, y };
  return { x: spot.x, y: spot.y, heading: compass(face.x - spot.x, face.y - spot.y) };
}

// Puts the player there, along with the ride they are on. The caller snaps the camera.
export function teleport(player, spot) {
  player.lean = player.pitch = player.bar = player.drive = player.speed = player.moved = player.rolling = player.skid = 0;
  player.sprinting = false;
  player.landed = 1;
  if (!player.ride) player.model.animator?.stopRiding(); // standing, also when this cuts a jump short
  player.place(spot.x, spot.y, spot.heading);
}
