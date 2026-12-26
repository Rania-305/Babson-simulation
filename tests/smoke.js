// Headless-friendly smoke tests: map loading, terrain, collision, movement, jumping, camera, saves.
// Results are written into #out as lines starting with PASS / FAIL, then a SUMMARY line.
import * as THREE from 'three';
import { loadCampus } from '../js/map/campus.js';
import { buildWorld } from '../js/world/world.js';
import { Player } from '../js/game/player.js';
import { CollisionWorld } from '../js/game/collision.js';
import { ThirdPersonCamera } from '../js/game/camera.js';
import { pointInPolygon, segmentIntersectT } from '../js/map/geom.js';
import { SAVE } from '../js/config.js';
import { loadStore, setSlot, getSlot, deleteSlot, newCampusSave } from '../js/save.js';

// tests run from /tests/, but the game fetches data/ relative to the page
const realFetch = window.fetch.bind(window);
window.fetch = (u, o) => realFetch(typeof u === 'string' && u.startsWith('data/') ? '../' + u : u, o);

const out = document.getElementById('out');
const lines = [];
let fails = 0;
const log = (ok, msg) => { if (!ok) fails++; lines.push(`${ok ? 'PASS' : 'FAIL'} ${msg}`); out.textContent = lines.join('\n'); };

function fakeInput({ f = 0, r = 0, sprint = false, jump = false } = {}) {
  return { axis: () => ({ f, r }), isDown: (...c) => sprint && c.some((k) => k.startsWith('Shift')), wasPressed: (c) => jump && c === 'Space' };
}

function insideAny(campus, x, y) {
  return campus.buildings.find((b) => pointInPolygon(x, y, b.pts));
}

// camera yaw such that "forward" points from player toward (tx, ty) in map space
function yawToward(player, tx, ty) {
  const dx = tx - player.mapX, dz = -(ty - player.mapY);
  // forward = (-sin yaw, -cos yaw) in scene XZ
  return Math.atan2(-dx, -dz);
}

// Walks a player along a map polyline and records how well the feet, and optionally a camera, treat the ground.
function walkAlong(collision, bounds, pts, { sprint = false, camera = null } = {}) {
  const p = new Player(collision, bounds), dt = 1 / 60;
  p.place(pts[0].x, pts[0].y);
  const cam = camera && new ThirdPersonCamera(new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 4000), document.createElement('div'), collision);
  const focus = new THREE.Vector3();
  const r = { arrived: false, airborne: 0, gap: 0, eased: 0, jolt: 0, camLow: Infinity, sightLow: Infinity, low: Infinity, high: -Infinity };
  let next = 1, prevRate = null, limit = 0;
  for (let i = 1; i < pts.length; i++) limit += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  limit = Math.ceil((limit / 3 + 4) * 60);
  for (let i = 0; i < limit; i++) {
    const to = pts[next], y0 = p.shownY, yaw = yawToward(p, to.x, to.y);
    p.update(dt, fakeInput({ f: 1, sprint }), yaw);
    const ground = collision.groundAt(p.mapX, p.mapY);
    if (!p.grounded) r.airborne++;
    r.gap = Math.max(r.gap, Math.abs(p.pos.y - ground));
    r.eased = Math.max(r.eased, Math.abs(p.shownY - ground));
    const rate = p.shownY - y0;
    if (prevRate !== null) r.jolt = Math.max(r.jolt, Math.abs(rate - prevRate)); // change of drawn height per frame, from one frame to the next
    prevRate = rate;
    r.low = Math.min(r.low, ground); r.high = Math.max(r.high, ground);
    if (cam) {
      focus.set(p.pos.x, p.shownY + 1.6, p.pos.z);
      if (camera.orbit) cam.yaw = i * dt * camera.orbit; else cam.yaw = yaw + (camera.turn ?? 0);
      cam.pitch = camera.pitch ?? 0.24;
      cam.update(dt, focus, i === 0);
      const c = cam.camera.position;
      r.camLow = Math.min(r.camLow, c.y - collision.groundAt(c.x, -c.z));
      for (let k = 1; k < 12; k++) {
        const t = k / 12, x = focus.x + (c.x - focus.x) * t, z = focus.z + (c.z - focus.z) * t;
        r.sightLow = Math.min(r.sightLow, focus.y + (c.y - focus.y) * t - collision.groundAt(x, -z));
      }
    }
    if (Math.hypot(to.x - p.mapX, to.y - p.mapY) < 0.5 && ++next === pts.length) { r.arrived = true; break; }
  }
  return r;
}

// true when a polyline keeps clear of walls, trunks and posts, so a test walk along it can't get stuck
function openPath(collision, pts) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n, y = a.y + ((b.y - a.y) * k) / n, q = collision.resolve(x, y, 0.5);
      if (Math.hypot(q.x - x, q.y - y) > 0.01) return false;
    }
  }
  return true;
}

async function run() {
  const t0 = performance.now();
  const campus = await loadCampus();
  const campusBuildings = campus.buildings.filter((b) => b.campus);
  log(campusBuildings.length >= 60, `campus buildings inside boundary: ${campusBuildings.length}`);
  log(campus.buildings.filter((b) => b.num).length >= 50, `buildings matched to campus-map numbers: ${campus.buildings.filter((b) => b.num).length}`);
  // official map entries 39, 68, 70–80 (added from Building-refs/buildings.json)
  const officialNums = ['39', '68', ...Array.from({ length: 11 }, (_, i) => String(70 + i))];
  const missingNums = officialNums.filter((n) => !campus.buildings.some((b) => b.num === n && b.campus));
  log(missingNums.length === 0, `Bryant, Skating Center and Woodland Hill 1–10 are numbered campus buildings${missingNums.length ? ' (missing ' + missingNums.join(', ') + ')' : ''}`);
  log(campus.roads.length > 300, `roads & paths: ${campus.roads.length}`);
  log(!!campus.boundary, 'campus boundary present');
  const named = ['Horn Library & Babson Commons', 'Reynolds Campus Center', 'Trim Dining Hall & Roger\'s Pub', 'Arthur M. Blank Center for Entrepreneurship', 'Len Green Rec & Athletics Complex (LGRAC) / Webster Center', 'Woodside'];
  for (const n of named) log(campus.buildings.some((b) => b.name === n), `has building "${n}"`);
  log(!insideAny(campus, campus.spawn.x, campus.spawn.y), 'spawn point is not inside a building');

  const world = await buildWorld(campus);
  const flags = world.scene.getObjectByName("globe-park-flags")?.children[0];
  log(flags?.count > 24, `Globe and walkway flagpoles: ${flags?.count}`);
  {
    const { posts } = world.scene.getObjectByName("globe-park-flags").userData, streets = campus.roads.filter((r) => r.kind === "road");
    const across = posts.filter((p) => streets.some((r) => r.pts.some((b, i) => i && segmentIntersectT(campus.globe.x, campus.globe.y, p.x, p.y, r.pts[i - 1].x, r.pts[i - 1].y, b.x, b.y) !== null)));
    log(across.length === 0, `flags stay in Globe Park, none across a street (${across.length} are)`);
    const flown = new Set(posts.map((p) => p.id));
    const times = (id) => posts.filter((p) => p.id === id).length, front = posts.slice(0, 3);
    log(["usa", "massachusetts", "babson"].every((id, i) => front[i].id === id && times(id) === 1 && Math.hypot(front[i].x - 194.9, front[i].y - 227.3) < 7), "USA, Massachusetts and Babson flags fly once each, at the front of Globe Park");
    log(flown.size === posts.length, `no flag flies twice (${posts.length} poles, ${flown.size} flags)`);
    log(times("guyana") === 1, `one Guyanese flag (${times("guyana")})`);
    log(["guyana", "india", "pakistan"].every((id) => flown.has(id)) && !flown.has("israel"), `${flown.size} different flags fly: ${[...flown].join(", ")}`);
  }
  log(world.treeCount > 3000, `trees planted: ${world.treeCount}`);
  const placed = world.furnitureCount;
  log(placed.benches > 30 && placed.bins > 10 && placed.racks > 10 && placed.signs >= 45, `furniture: ${Object.entries(placed).map(([k, n]) => `${n} ${k}`).join(', ')}`);
  log(world.vehicleCount > 500 && world.wallCount > 5 && world.siteCount > 0, `scenery: ${world.vehicleCount} vehicles, ${world.wallCount} walls, ${world.siteCount} pieces around Trim and the chapel`);
  {
    // 14 on the map, 12 of the survey, 2 seen on close-ups; the plaza in front of Horn Library and the mapped walks at Trim have none (the steps to Trim's doors are part of sites.js)
    const stairs = campus.roads.filter((r) => r.highway === 'steps'), at = ([x, y], d) => stairs.filter((r) => r.pts.some((p) => Math.hypot(p.x - x, p.y - y) < d)).length;
    const trim = campus.buildings.find((b) => b.num === '7').centroid;
    log(stairs.length === 28 && !at([70, 308], 12) && !at([108, 253], 12) && !at([trim.x, trim.y], 45), `stairways: ${stairs.length}, none in front of Horn or Trim`);
    // the ground just before and past a stairway meets its first and last tread: no jump higher than a tall step
    const jump = (a, b) => {
      const L = Math.hypot(b.x - a.x, b.y - a.y), g = [];
      for (let s = -1; s < 1; s += 0.05) g.push(world.collision.groundAt(a.x + ((b.x - a.x) / L) * s, a.y + ((b.y - a.y) / L) * s));
      return Math.max(...g.slice(1).map((z, i) => Math.abs(z - g[i])));
    };
    const worst = Math.max(...stairs.map((r) => Math.max(jump(r.pts[0], r.pts[1]), jump(r.pts.at(-1), r.pts.at(-2)))));
    log(worst < 0.35, `stairways meet the ground at both ends: highest step ${worst.toFixed(2)} m`);
  }
  log((performance.now() - t0) < 20000, `load + build time ${(performance.now() - t0).toFixed(0)} ms`);

  const { collision } = world, { terrain } = campus;
  {
    let low = Infinity, high = -Infinity;
    for (const h of terrain.heights) { low = Math.min(low, h); high = Math.max(high, h); }
    log(high - low > 15 && high - low < 80, `elevation relief ${(high - low).toFixed(1)} m (${low.toFixed(1)} to ${high.toFixed(1)})`);

    let worst = 0, where = '';
    for (const b of campus.buildings) b.pts.forEach((p, i) => {
      const q = b.pts[(i + 1) % b.pts.length], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2));
      for (let k = 0; k < n; k++) {
        const off = Math.abs(terrain.heightAt(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n) - b.base);
        if (!(off <= worst)) { worst = off; where = b.name || b.id; }
      }
    });
    log(worst <= 0.5, `walls stand on level ground: at most ${worst.toFixed(2)} m off (${where})`);
  }

  // walk & sprint straight into several buildings; we must never end up inside one
  const targets = named.slice(0, 5).map((n) => campus.buildings.find((b) => b.name === n));
  for (const b of targets) {
    for (const sprint of [false, true]) {
      const p = new Player(world.collision, campus.bounds);
      // start 40 m south of the building centroid (or nearest free spot)
      p.place(b.centroid.x, b.centroid.y - Math.sqrt(b.area) / 2 - 40, 0);
      let violated = null;
      const dt = 1 / 60;
      for (let i = 0; i < 60 * 12; i++) {
        p.update(dt, fakeInput({ f: 1, sprint }), yawToward(p, b.centroid.x, b.centroid.y));
        const hit = insideAny(campus, p.mapX, p.mapY);
        if (hit) { violated = hit.name || hit.id; break; }
      }
      log(!violated, `${sprint ? 'sprint' : 'walk'} into ${b.name}: ${violated ? 'ended up inside ' + violated : 'blocked by walls'}`);
    }
  }

  // jumping
  {
    const p = new Player(world.collision, campus.bounds);
    p.place(campus.spawn.x, campus.spawn.y, 0);
    const ground = collision.groundAt(p.mapX, p.mapY);
    let peak = 0;
    p.update(1 / 60, fakeInput({ jump: true }), 0);
    for (let i = 0; i < 120; i++) { p.update(1 / 60, fakeInput(), 0); peak = Math.max(peak, p.pos.y - ground); }
    log(peak > 0.8 && peak < 1.6, `jump peak height ${peak.toFixed(2)} m`);
    log(p.pos.y === ground && p.grounded, 'lands back on the ground');
  }

  // hills: along the path or road with the most climb that nothing blocks, down and up again
  const drop = (r) => collision.groundAt(r.pts[0].x, r.pts[0].y) - collision.groundAt(r.pts.at(-1).x, r.pts.at(-1).y);
  const inBounds = (q) => q.x > campus.bounds.minX + 2 && q.x < campus.bounds.maxX - 2 && q.y > campus.bounds.minY + 2 && q.y < campus.bounds.maxY - 2;
  const walkOk = (r) => r.arrived && r.airborne === 0 && r.gap < 1e-6;
  const facts = (r) => `${r.arrived ? 'arrived' : 'STUCK'}, ${r.airborne} frames off the ground, feet within ${r.gap.toFixed(3)} m, drawn within ${r.eased.toFixed(2)} m`;
  {
    const hill = campus.roads.filter((r) => r.highway !== 'steps' && r.pts.every(inBounds))
      .sort((a, b) => Math.abs(drop(b)) - Math.abs(drop(a))).find((r) => openPath(collision, r.pts));
    const down = drop(hill) > 0 ? hill.pts : hill.pts.slice().reverse(), up = down.slice().reverse();
    for (const sprint of [false, true]) {
      const d = walkAlong(collision, campus.bounds, down, { sprint }), u = walkAlong(collision, campus.bounds, up, { sprint });
      const climb = `${Math.abs(drop(hill)).toFixed(1)} m hill (${hill.name || hill.highway})`;
      log(walkOk(d), `${sprint ? 'sprint' : 'walk'} down a ${climb}: ${facts(d)}`);
      log(walkOk(u), `${sprint ? 'sprint' : 'walk'} up a ${climb}: ${facts(u)}`);
    }
  }

  // the tallest outdoor stairways that nothing blocks, both ways
  {
    const stairs = campus.roads.filter((r) => r.highway === 'steps' && r.pts.every(inBounds) && openPath(collision, r.pts))
      .sort((a, b) => Math.abs(drop(b)) - Math.abs(drop(a))).slice(0, 3);
    log(stairs.length > 0 && Math.abs(drop(stairs[0])) > 2, `outdoor stairways to climb: ${stairs.map((r) => Math.abs(drop(r)).toFixed(1) + ' m').join(', ')}`);
    for (const r of stairs) {
      const there = walkAlong(collision, campus.bounds, r.pts), back = walkAlong(collision, campus.bounds, r.pts.slice().reverse());
      log(walkOk(there) && walkOk(back), `stairway at (${r.pts[0].x.toFixed(0)}, ${r.pts[0].y.toFixed(0)}): there ${facts(there)}; back ${facts(back)}`);
    }
  }

  // Trim's main doors stand on a raised terrace: up the steps from the north-west, and up the ramp from the west
  for (const [name, line] of [['steps', [[325.4, 161.6], [329.4, 157.15], [332.2, 152.6], [333.9, 144.2]]], ['ramp', [[316, 149.5], [320.9, 150.1], [326.6, 150.95], [330, 150], [333.9, 144.2]]]]) {
    const pts = line.map(([x, y]) => ({ x, y })), there = walkAlong(collision, campus.bounds, pts), back = walkAlong(collision, campus.bounds, pts.slice().reverse());
    log(walkOk(there) && walkOk(back), `${name} to Trim's doors: there ${facts(there)}; back ${facts(back)}`);
  }

  // made-up ground with 0.17 m treads and a steep bank: the feet keep to it, the drawn height doesn't hop
  {
    const treads = new CollisionWorld(), open = { minX: -99, maxX: 99, minY: -99, maxY: 99 };
    treads.groundAt = (x) => 20 + Math.min(24, Math.max(0, Math.ceil(x / 0.32))) * 0.17;
    for (const sprint of [false, true]) {
      const u = walkAlong(treads, open, [{ x: -6, y: 0 }, { x: 14, y: 0 }], { sprint }), d = walkAlong(treads, open, [{ x: 14, y: 0 }, { x: -6, y: 0 }], { sprint });
      const jolt = Math.max(u.jolt, d.jolt);
      log(walkOk(u) && walkOk(d) && jolt < 0.06 && Math.max(u.eased, d.eased) < 0.15, `${sprint ? 'sprint' : 'walk'} on 0.17 m treads: up ${facts(u)}; down ${facts(d)}; drawn height changes pace by at most ${(jolt * 100).toFixed(1)} cm a frame`);
    }
    const bank = new CollisionWorld();
    bank.groundAt = (x) => 10 + 0.5 * x;
    for (const [name, yaw] of [['uphill', -Math.PI / 2], ['downhill', Math.PI / 2]]) {
      const p = new Player(bank, open);
      p.place(0, 0);
      for (let i = 0; i < 40; i++) p.update(1 / 60, fakeInput({ f: 1, sprint: true }), yaw);
      p.update(1 / 60, fakeInput({ f: 1, sprint: true, jump: true }), yaw);
      const jumped = !p.grounded;
      let sunk = 0, frames = 0;
      while (!p.grounded && frames++ < 200) { p.update(1 / 60, fakeInput({ f: 1, sprint: true }), yaw); sunk = Math.max(sunk, bank.groundAt(p.mapX) - Math.min(p.pos.y, p.shownY)); }
      log(jumped && p.grounded && sunk < 0.02 && frames > 5 && frames < 90, `sprint jump ${name} on a 50% bank: ${(frames / 60).toFixed(2)} s in the air, sinks ${Math.max(0, sunk).toFixed(3)} m`);
    }
  }

  // camera: over the steepest open slope on campus, looking up it, down it and all around
  {
    const slopes = [];
    const { x0, y0, step, cols, rows } = terrain, L = 14;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = x0 + i * step, y = y0 + j * step;
      for (const [ux, uy] of [[1, 0], [0, 1], [0.707, 0.707], [0.707, -0.707]]) {
        const a = { x: x - ux * L, y: y - uy * L }, b = { x: x + ux * L, y: y + uy * L };
        if (inBounds(a) && inBounds(b)) slopes.push({ a, b, rise: Math.abs(terrain.heightAt(a.x, a.y) - terrain.heightAt(b.x, b.y)) });
      }
    }
    const s = slopes.sort((p, q) => q.rise - p.rise).find((q) => openPath(collision, [q.a, q.b]));
    let camLow = Infinity, sightLow = Infinity, ok = true;
    for (const pts of [[s.a, s.b], [s.b, s.a]]) for (const camera of [{ pitch: 0.24 }, { pitch: -0.15 }, { pitch: -0.15, turn: Math.PI }, { pitch: 0, orbit: 2.5 }]) {
      const r = walkAlong(collision, campus.bounds, pts, { camera });
      ok &&= walkOk(r); camLow = Math.min(camLow, r.camLow); sightLow = Math.min(sightLow, r.sightLow);
    }
    // a kerb edge between two of the camera's own samples may reach a few centimeters over the line
    log(ok && camLow > 0.2 && sightLow > -0.1, `camera on a ${((s.rise / (2 * L)) * 100).toFixed(0)}% slope: never lower than ${camLow.toFixed(2)} m above the ground, line to the player clears it by ${sightLow.toFixed(2)} m`);
  }

  // sprinting across campus: Westgate Hall -> Trim (~1.1 km straight line)
  {
    const from = campus.buildings.find((b) => b.num === '40'), to = campus.buildings.find((b) => b.num === '7');
    const dist = Math.hypot(to.centroid.x - from.centroid.x, to.centroid.y - from.centroid.y);
    const secs = dist / 10;
    log(secs < 150, `Westgate → Trim is ${dist.toFixed(0)} m, ≈${secs.toFixed(0)} s at sprint speed`);
  }

  // save round-trip (restores whatever was stored before)
  {
    let backup = null;
    try { backup = localStorage.getItem(SAVE.key); } catch {}
    try {
      const s = newCampusSave();
      s.player = { x: 1.5, y: 2.5, heading: 90 };
      s.discovered = ['Horn Library & Babson Commons'];
      setSlot('campus', 2, s);
      const back = getSlot('campus', 2);
      log(back?.player?.heading === 90 && back.discovered.length === 1, 'save slot round-trip');
      deleteSlot('campus', 2);
      log(getSlot('campus', 2) === null, 'delete slot');
      log(loadStore().slots.founder.length === SAVE.slots, 'founder mode slots reserved');
    } finally {
      try { backup === null ? localStorage.removeItem(SAVE.key) : localStorage.setItem(SAVE.key, backup); } catch {}
    }
  }

  lines.push(`SUMMARY ${fails === 0 ? 'ALL PASSED' : fails + ' FAILED'}`);
  out.textContent = lines.join('\n');
}

run().catch((e) => { lines.push('FAIL exception: ' + (e?.stack || e)); lines.push('SUMMARY 1 FAILED'); out.textContent = lines.join('\n'); });
