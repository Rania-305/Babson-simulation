// Headless-friendly smoke tests: map loading, terrain, collision, movement, jumping, camera, saves.
// Results are written into #out as lines starting with PASS / FAIL, then a SUMMARY line.
import * as THREE from 'three';
import { DOOR_LANES, PATIO, loadCampus } from '../js/map/campus.js';
import { buildWorld } from '../js/world/world.js';
import { daylight } from '../js/world/daylight.js';
import { Player } from '../js/game/player.js';
import { CollisionWorld } from '../js/game/collision.js';
import { MovementSound, SURFACES } from '../js/game/sound.js';
import { RideSound } from '../js/game/ride-sound.js';
import { Music, SONG_SECONDS } from '../js/game/music.js';
import { surfaceKinds } from '../js/world/surfaces.js';
import { FENCES } from '../js/world/fence-lines.js';
import { Rides } from '../js/game/rides.js';
import { Car, parkCars } from '../js/game/cars.js';
import { ThirdPersonCamera } from '../js/game/camera.js';
import { findLanding, teleport } from '../js/game/teleport.js';
import { bbox, distToPolygon, distToSegment, pointInPolygon, segmentIntersectT } from '../js/map/geom.js';
import { CARS, PLAYER, RIDES, SAVE } from '../js/config.js';
import { loadStore, setSlot, getSlot, deleteSlot, newCampusSave } from '../js/save.js';

// tests run from /tests/, but the game fetches data/ relative to the page
const realFetch = window.fetch.bind(window);
window.fetch = (u, o) => realFetch(typeof u === 'string' && u.startsWith('data/') ? '../' + u : u, o);

const out = document.getElementById('out');
const lines = [];
let fails = 0;
const log = (ok, msg) => { if (!ok) fails++; lines.push(`${ok ? 'PASS' : 'FAIL'} ${msg}`); out.textContent = lines.join('\n'); };

function fakeInput({ f = 0, r = 0, sprint = false, jump = false, hand = false } = {}) {
  return { axis: () => ({ f, r }), isDown: (...c) => (sprint && c.some((k) => k.startsWith('Shift'))) || (hand && c.includes('Space')), wasPressed: (c) => jump && c === 'Space' };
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
  const initialHour = world.sky.hour;
  for (const hour of [18.4, 18.8, 19.2, 22, 0, 5.8, 12]) {
    world.sky.setHour(hour);
    const expected = hour === 12 ? 0 : 1;
    log(daylight.windowGlow.value === expected, `window glow at hour ${hour} is ${daylight.windowGlow.value} (expected ${expected})`);
  }
  world.sky.setHour(initialHour);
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
  log(world.vehicleCount > 500 && world.wallCount > 5 && world.siteCount > 0, `scenery: ${world.vehicleCount} vehicles, ${world.wallCount} walls, ${world.siteCount} pieces around Trim, the chapel and HELV`);
  {
    // fences: solid from both sides, clear of courts, roads and walks, and every field can be walked into through a gate
    const c = world.collision, strides = (a, b) => walkAlong(c, campus.bounds, [a, b].map(([x, y]) => ({ x, y })), { sprint: true }).arrived;
    log(world.fenceCount === FENCES.length, `fences: ${world.fenceCount} stretches around ${new Set(FENCES.map((f) => f.field)).size} fields`);
    const leaks = [], onRoad = [];
    for (const f of FENCES) if (!f.from) for (let i = 1; i < f.pts.length; i++) {
      const [a, b] = [f.pts[i - 1], f.pts[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
      const inGate = (px, py) => (f.gates ?? []).some(([gx, gy, w]) => Math.hypot(px - gx, py - gy) < w / 2 + 0.5);
      for (let k = 0, n = Math.ceil(L); k <= n; k++) {
        const px = a[0] + ((b[0] - a[0]) * k) / n, py = a[1] + ((b[1] - a[1]) * k) / n;
        if (!inGate(px, py) && campus.roads.some((r) => r.pts.some((q, j) => j && distToSegment(px, py, r.pts[j - 1].x, r.pts[j - 1].y, q.x, q.y) < r.width / 2))) { onRoad.push(`${f.field} ${px.toFixed(0)},${py.toFixed(0)}`); }
      }
      if (L < 4 || inGate(x, y)) continue;
      const nx = (-(b[1] - a[1]) / L) * 1.5, ny = ((b[0] - a[0]) / L) * 1.5;
      for (const s of [1, -1]) if (strides([x + nx * s, y + ny * s], [x - nx * s, y - ny * s])) leaks.push(`${f.field} ${x.toFixed(0)},${y.toFixed(0)}`);
    }
    log(leaks.length === 0, `fences stop a runner from both sides${leaks.length ? ': through at ' + leaks.join('; ') : ''}`);
    log(onRoad.length === 0, `no fence stands on a road or walk${onRoad.length ? ': ' + onRoad.join('; ') : ''}`);
    const shut = [];
    for (const f of FENCES) for (const [x, y] of f.gates ?? []) {
      const at = f.pts.slice(1).map((q, i) => ({ a: f.pts[i], b: q })).sort((p, q) => distToSegment(x, y, ...p.a, ...p.b) - distToSegment(x, y, ...q.a, ...q.b))[0], L = Math.hypot(at.b[0] - at.a[0], at.b[1] - at.a[1]);
      const nx = (-(at.b[1] - at.a[1]) / L) * 2, ny = ((at.b[0] - at.a[0]) / L) * 2;
      if (!strides([x + nx, y + ny], [x - nx, y - ny])) shut.push(`${f.field} ${x},${y}`);
    }
    if (!strides([2.5, -109.7], [-6, -118])) shut.push('tennis');
    const kindAt = surfaceKinds(campus), hard = [[-35, -98], [15, -147], [-9, -122], [-56, -88]].map(([x, y]) => kindAt(x, y));
    log(hard.every((k) => k === 'asphalt'), `tennis courts and the ground around them are hard: ${hard.join(', ')}`);
    log(shut.length === 0, `every gate is open${shut.length ? ', except ' + shut.join('; ') : ''}`);
  }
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

  // footsteps: what is underfoot, when the feet land, and what that sounds like
  {
    const kindAt = surfaceKinds(campus), spots = [
      ['brick', campus.spawn.x, campus.spawn.y], ['brick', campus.globe.x + 4, campus.globe.y], ['concrete', 44, 360], ['concrete', 68.4, 307.2], ['concrete', 333.9, 144.2], ['concrete', -260.5, 146.8],
      ['asphalt', 363, -13], ['grass', -249, -276], ['grass', 86.2, 196.2], ['woods', 355, 260], ['wetland', -210, -15], ['trail', -411, 198], ['water', -41, -205],
    ];
    const wrong = spots.filter(([kind, x, y]) => kindAt(x, y) !== kind).map(([kind, x, y]) => `(${x}, ${y}) is ${kindAt(x, y)}, not ${kind}`);
    log(wrong.length === 0, `surfaces underfoot: ${spots.length - wrong.length} of ${spots.length} as drawn${wrong.length ? ': ' + wrong.join('; ') : ''}`);

    const flat = new CollisionWorld(), p = new Player(flat, { minX: -999, maxX: 999, minY: -999, maxY: 999 }), rigged = await p.model.ready;
    let steps = [], jumps = 0, lands = [];
    p.onStep = (foot, run) => steps.push({ foot, run }); p.onJump = () => jumps++; p.onLand = (v) => lands.push(v);
    const go = (seconds, keys) => { for (let i = 0; i < seconds * 60; i++) p.update(1 / 60, fakeInput(keys), 0); };
    p.place(0, 0); go(2, {});
    log(steps.length === 0, 'standing still is silent');
    const pace = {};
    for (const sprint of [false, true]) {
      go(1, { f: 1, sprint }); steps = []; go(6, { f: 1, sprint });
      pace[sprint] = steps.length / 6;
      log(steps.length > 10 && steps.every((s, i) => s.run === sprint && (!i || s.foot !== steps[i - 1].foot)), `${sprint ? 'sprint' : 'walk'}: ${pace[sprint].toFixed(1)} footsteps a second, left and right in turn${rigged ? '' : ' (stand-in figure)'}`);
    }
    go(1, {}); steps = [];
    go(1 / 60, { jump: true }); go(1.5, {});
    log(jumps === 1 && lands.length === 1 && lands[0] > 0.4 && lands[0] <= 1 && steps.length === 0, `jump: ${jumps} push-off, ${lands.length} landing, no steps in the air`);

    // every sound on every surface, rendered without speakers
    const peaks = [], bad = [];
    const render = async (play, options, seconds = 1) => {
      const context = new OfflineAudioContext(2, 44100 * seconds, 44100), sound = new MovementSound({ context, ...options });
      sound.unlock(); play(sound);
      // audio renders on its own thread: keep busy meanwhile, or headless virtual time skips ahead and runs out
      let audio = null, failed = null;
      context.startRendering().then((a) => { audio = a; }, (e) => { failed = e; });
      const { port1, port2 } = new MessageChannel();
      while (!audio && !failed) await new Promise((r) => { port1.onmessage = r; port2.postMessage(0); });
      port1.close();
      if (failed) throw failed;
      let peak = 0;
      for (const c of [0, 1]) for (const v of audio.getChannelData(c)) peak = Math.max(peak, Number.isFinite(v) ? Math.abs(v) : Infinity);
      return peak;
    };
    for (const kind of SURFACES) for (const [name, play] of [['walk', (s) => s.step(kind)], ['run', (s) => s.step(kind, { run: true, foot: 1 })], ['jump', (s) => s.jump(kind)], ['land', (s) => s.land(kind, 1)]]) {
      const peak = await render(play);
      peaks.push(peak);
      if (!(peak > 0.003 && peak < 0.95)) bad.push(`${name} on ${kind} ${peak.toFixed(3)}`);
    }
    log(bad.length === 0, `${peaks.length} movement sounds are audible and never clip (peaks ${Math.min(...peaks).toFixed(2)} to ${Math.max(...peaks).toFixed(2)})${bad.length ? ': ' + bad.join(', ') : ''}`);
    log(await render((s) => s.step('grass'), { muted: true }) < 1e-4, 'muted is silent');

    // background music: once through the whole song by day, a stretch of it at night, and switched off
    const song = Math.ceil(SONG_SECONDS), day = await render((s) => new Music(s).update(0, song), {}, song), night = await render((s) => new Music(s).update(1, 20), {}, 20);
    log(day > 0.03 && day < 0.5 && night > 0.03 && night < 0.5, `music is audible and never clips (peak ${day.toFixed(2)} over ${song} s by day, ${night.toFixed(2)} at night)`);
    log(await render((s) => new Music(s, { muted: true }).update(0, 5), {}, 5) < 1e-4, 'music switched off is silent');
    const at = (setting) => render((s) => { const m = new Music(s); m.setVolume(setting); m.update(0, 20); }, {}, 20), soft = await at(25), full = await at(100);
    log(soft > 0.01 && full > soft * 8 && full < 0.95, `the volume slider works and never clips (peak ${soft.toFixed(2)} at 25, ${full.toFixed(2)} at 100)`);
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

  // Herring Village: the porch and the pavilion are open, the glass behind them and the lawn wall are not
  for (const [name, open, line] of [
    ['from the drive to the porch door', true, [[-255.3, 152], [-255.3, 146.8]]], ['under the pavilion', true, [[-261.5, 146], [-262.9, 142.4]]],
    ['from the porch along the patio', true, [[-260.5, 146.8], [-268, 139.5], [-285, 139.8]]], ['from the patio onto the lawn', true, [[-275, 139.9], [-275, 146]]],
    ['through the porch door', false, [[-255.3, 152], [-255.3, 143]]], ['through the glass of the hall', false, [[-261, 142.6], [-256, 138]]],
    ['through the tall glass', false, [[-279.8, 139.8], [-279.8, 132]]], ['through the glass of the east link', false, [[-247, 149], [-243, 142]]], ['through the lawn wall', false, [[-271.5, 153.5], [-268, 147]]],
  ]) {
    const r = walkAlong(collision, campus.bounds, line.map(([x, y]) => ({ x, y })));
    log(open ? walkOk(r) : !r.arrived, `HELV, ${name}: ${open ? facts(r) : r.arrived ? 'WALKED THROUGH' : 'blocked'}`);
  }

  // Park Manor West: open under the portico up to the glass doors; its columns, side walls and doors are solid.
  // Local frame of buildManorWest() in js/world/sites.js.
  {
    const rot = (44.2 * Math.PI) / 180, c = Math.cos(rot), s = Math.sin(rot);
    for (const [name, open, line] of [
      ['from the court to the doors and back', true, [[-19, -3.5], [-8.8, -3.5], [-19, -3.5]]], ['across the space under the portico', true, [[-16, -3.5], [-12, -1.4], [-9, -1.4], [-9, -5.6], [-12, -5.6], [-16, -3.5]]],
      ['through the doors', false, [[-12, -3.5], [-5, -3.5]]], ['through the north side wall', false, [[-11, -3.5], [-11, 2]]], ['through the south side wall', false, [[-11, -3.5], [-11, -9]]],
    ]) {
      const r = walkAlong(collision, campus.bounds, line.map(([x, y]) => ({ x: 104.4 + x * c - y * s, y: 372.5 + x * s + y * c })));
      log(open ? walkOk(r) : !r.arrived, `Park Manor West, ${name}: ${open ? facts(r) : r.arrived ? 'WALKED THROUGH' : 'blocked'}`);
    }
    const post = { x: 104.4 - 14.1 * c + 1.55 * s, y: 372.5 - 14.1 * s - 1.55 * c }, off = collision.resolve(post.x, post.y, 0.4);
    log(Math.hypot(off.x - post.x, off.y - post.y) > 0.6, 'Park Manor West: the entrance columns are solid');
  }

  // Mandell: up the front steps to the doors, and across the back terrace under the canopy
  for (const [name, open, line] of [
    ['from the walk up the front steps to the doors', true, [[289.4, -51.5], [283.3, -51.5], [280, -56.7]]], ['from the walk behind it to the terrace doors', true, [[228.9, -71.6], [231.4, -77.3], [232.2, -84.1], [240.5, -88.6]]],
    ['along the walk under the white frame', true, [[232.2, -84.1], [230.4, -88.5], [230.4, -103.5]]], ['from the walk up the curved ramp to the doors', true, [[292.3, -47.3], [289.7, -43.6], [289, -40.6], [287.4, -37.7], [284.4, -36.2], [281.7, -37.3], [280.5, -40.2], [280.5, -46], [280, -56.7]]],
    ['through the front doors', false, [[283, -56.7], [275, -56.7]]], ['through the terrace doors', false, [[240.5, -88], [241.5, -94]]], ['through the rails of the ramp', false, [[284.5, -40], [284.3, -33]]], ['through the terrace wall', false, [[238, -76], [240, -84]]],
  ]) {
    const pts = line.map(([x, y]) => ({ x, y })), r = walkAlong(collision, campus.bounds, pts), back = open && walkAlong(collision, campus.bounds, pts.slice().reverse());
    log(open ? walkOk(r) && walkOk(back) : !r.arrived, `Mandell, ${name}: ${open ? `there ${facts(r)}; back ${facts(back)}` : r.arrived ? 'WALKED THROUGH' : 'blocked'}`);
  }

  // Keith: the covered walk under the towers, its three doors and piers; Putney: the court door. Local meters as in sites.js.
  {
    const frame = (cx, cy, deg) => { const a = deg * Math.PI / 180; return ([x, y]) => ({ x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) }); };
    const K = frame(186.258, 48.329, 22.6), Q = frame(228.2, -17.8, 21.9);
    for (const [name, open, at, line] of [
      ['Keith, in at the north bay and along the covered walk to the court', true, K, [[-7.9, 13.8], [-3.2, 13.8], [-3.2, -21.5], [-7.4, -21.5]]],
      ['Keith, in between two piers to the ONE door', true, K, [[-7.9, 4.6], [-2.9, 4.4]]], ['Keith, ONE door', false, K, [[-3.2, 4.35], [-1, 4.35]]], ['Keith, FIRST GEN door', false, K, [[-3.2, -5.05], [-1, -5.05]]],
      ['Keith, chi omega door', false, K, [[-3.2, -14.35], [-1, -14.35]]], ['Keith, brick pier', false, K, [[-7.5, 8.6], [-4, 8.6]]],
      ['Putney, from the lane to the court door', true, Q, [[-8.5, 9], [-6.4, 3.8]]], ['Putney, court door', false, Q, [[-6.4, 3.8], [-6.4, 1]]], ['Putney, greenhouse', false, Q, [[-10, -1], [-7, -1]]],
    ]) {
      const pts = line.map(at), r = walkAlong(collision, campus.bounds, pts), back = open && walkAlong(collision, campus.bounds, pts.slice().reverse());
      log(open ? walkOk(r) && walkOk(back) : !r.arrived, `${name}: ${open ? `there ${facts(r)}; back ${facts(back)}` : r.arrived ? 'WALKED THROUGH' : 'solid'}`);
    }
    // from the walk and from the lawn in front of it, the camera never ends up inside the storeys above
    const [ceiling] = collision.ceilings, cam = new ThirdPersonCamera(new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 4000), document.createElement('div'), collision);
    let bad = 0, views = 0;
    for (const spot of [[-3.2, 10], [-3.2, 0], [-3.5, -17], [-5.4, 0.6], [-8, 3], [-7.5, -8]]) for (const pitch of [-0.1, 0.24, 0.7, 1.3]) for (let k = 0; k < 12; k++) {
      const p = K(spot), focus = new THREE.Vector3(p.x, collision.groundAt(p.x, p.y) + 1.6, -p.y);
      cam.yaw = k * Math.PI / 6; cam.pitch = pitch; cam.update(1 / 60, focus, true);
      const c = cam.camera.position; views++;
      if ((pointInPolygon(c.x, -c.z, ceiling.pts) && c.y > ceiling.low && c.y < ceiling.high) || collision.raycast(p.x, p.y, focus.y, c.x, -c.z, c.y) < 1) bad++;
    }
    const far = K([-10, 0]); // steep enough to clear the eaves
    cam.dist = cam.wantDist = 26; cam.pitch = 1.3; cam.yaw = Math.PI / 2; cam.update(1 / 60, new THREE.Vector3(far.x, collision.groundAt(far.x, far.y) + 1.6, -far.y), true);
    log(cam.camera.position.y > ceiling.high, 'Keith, camera: zoomed out over the roof it stays up there');
    log(collision.ceilings.length === 1 && !bad, `Keith, camera: ${views} views around the covered walk, ${bad} inside or behind the building`);
  }

  // no trunk stands straight in front of the wall letters: [middle of the word, 14 m out from the wall]
  {
    const words = { 'Johnson House': [[186.6, 109.7], [174, 115.8]], 'ΣΦΕ': [[182.6, 101.4], [170, 107.5]], 'ΔΤΔ': [[178.5, 92.9], [165.9, 99]], 'ΣΚ': [[174.5, 84.6], [161.9, 90.7]], 'ΚΚΓ': [[175.6, 57.8], [162.7, 52.4]], ONE: [[179.5, 48.4], [166.6, 43]], 'FIRST GEN': [[183.1, 39.8], [170.2, 34.4]], 'ΧΩ': [[186.4, 32], [173.5, 26.6]] };
    const hidden = Object.entries(words).flatMap(([w, [a, b]]) => [...collision.query(Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.max(a[0], b[0]) + 2, Math.max(a[1], b[1]) + 2)]
      .filter((o) => o.type === 'circle' && o.height > collision.groundAt(o.x, o.y) + 1.5 && distToSegment(o.x, o.y, ...a, ...b) < o.r + 1).map((o) => `${w} by something at (${o.x.toFixed(1)}, ${o.y.toFixed(1)}), ${(o.height - collision.groundAt(o.x, o.y)).toFixed(1)} m high`));
    log(hidden.length === 0, `wall letters of Canfield and Keith are in plain view${hidden.length ? '; NOT ' + hidden.join(', ') : ''}`);
  }

  // Canfield: every entrance can be reached from the walk, and its door is solid
  for (const [name, walk, door] of [['A', [182, 106.7], [185.1, 105.2]], ['B', [178, 98.35], [181.1, 96.8]], ['C', [174, 89.95], [177.1, 88.4]], ['the road-end door', [171.2, 80.75], [173, 79.85]]]) {
    const pts = [walk, door].map(([x, y]) => ({ x, y })), r = walkAlong(collision, campus.bounds, pts), L = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    const past = { x: pts[1].x + ((pts[1].x - pts[0].x) / L) * 3, y: pts[1].y + ((pts[1].y - pts[0].y) / L) * 3 }, through = walkAlong(collision, campus.bounds, [pts[1], past]);
    log(walkOk(r) && !through.arrived, `Canfield, ${name}: ${facts(r)}; door ${through.arrived ? 'WALKED THROUGH' : 'solid'}`);
  }
  // Knight, Malloy and the recreation center: every side door can be reached from its walk or drive, and is solid
  for (const [name, walk, door] of [
    ['Malloy, east', [-100.1, 443.6], [-107.7, 443.7]], ['Malloy, west', [-150, 434.3], [-141.8, 434.8]],
    ['Knight, west', [-155, 448.9], [-139.4, 449.1]], ['Knight, east', [-99.8, 468.2], [-111.2, 468.2]],
    ['Recreation center, west end', [-255, 383.3], [-242.1, 383.1]], ['Recreation center, upper lobby', [-129.5, 321.4], [-117.9, 321]],
    ['Recreation center, lower lobby', [-75, 318.8], [-85.7, 318.6]],
  ]) {
    const pts = [walk, door].map(([x, y]) => ({ x, y })), r = walkAlong(collision, campus.bounds, pts), L = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    const inside = { x: pts[1].x + ((pts[1].x - pts[0].x) / L) * 3, y: pts[1].y + ((pts[1].y - pts[0].y) / L) * 3 }, through = walkAlong(collision, campus.bounds, [pts[1], inside]);
    log(walkOk(r) && !through.arrived, `${name}: ${facts(r)}; door ${through.arrived ? 'WALKED THROUGH' : 'solid'}`);
  }

  for (const [name, line] of [['in', [[284.3, -33], [284.5, -40]]], ['out', [[284.5, -40], [284.3, -33]]], ['off the bend', [[288.6, -40.4], [292, -37]]]]) {
    const r = walkAlong(collision, campus.bounds, line.map(([x, y]) => ({ x, y })), { sprint: true });
    log(!r.arrived, `Mandell, sprint through the rails of the ramp, ${name}: ${r.arrived ? 'RAN THROUGH' : 'blocked'}`);
  }

  // a curved rail made of short thin blocks: nobody slips through where two of them meet
  {
    const rails = new CollisionWorld(), W = 0.1, on = (a, r) => ({ x: Math.cos(a) * r, y: Math.sin(a) * r }), step = Math.PI / 12;
    for (let i = 0; i < 24; i++) rails.addPolygon([on(i * step, 3), on(i * step, 3 + W), on((i + 1) * step, 3 + W), on((i + 1) * step, 3)], 1);
    let runs = 0, through = 0;
    for (const out of [false, true]) for (let k = 0; k < 48; k++) for (const lean of [-0.9, -0.3, 0, 0.3, 0.9]) {
      const a = k * step / 2, from = on(a, out ? 5 : 1), to = on(a + lean, out ? 1 : 5), L = Math.hypot(to.x - from.x, to.y - from.y);
      let p = from;
      for (let i = 0; i < 150; i++) p = rails.resolve(p.x + ((to.x - from.x) / L) * 0.12, p.y + ((to.y - from.y) / L) * 0.12, PLAYER.radius);
      runs++; if (out ? Math.hypot(p.x, p.y) < 3 : Math.hypot(p.x, p.y) > 3) through++;
    }
    const inside = rails.resolve(3.05, 0.4, PLAYER.radius);
    log(!through && Math.abs(Math.hypot(inside.x, inside.y) - 3.05) > 0.4, `jointed thin rail: ${through} of ${runs} runs at it got through; from inside it one is put beside it`);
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

  // e-scooters and bikes: parked around campus, faster than walking, and stopped by the same walls
  {
    const rides = new Rides(campus, collision, world.racks), of = (kind) => rides.list.filter((r) => r.kind === kind).length;
    log(of('scooter') >= 20 && of('bike') >= 20, `parked beside the bike racks: ${of('scooter')} e-scooters, ${of('bike')} bikes`);
    const stuck = rides.list.filter((r) => insideAny(campus, r.x, r.y) || Math.abs(r.base - collision.groundAt(r.x, r.y)) > 0.15);
    log(stuck.length === 0, `parked ones stand on open ground (${stuck.length} do not)`);

    // Reynolds: a level patio, and doors one can walk up to, Sorenson's included, with nothing parked in the way
    const patio = [...PATIO.edge, ...PATIO.wall.slice().reverse()].map(([x, y]) => ({ x, y })), base = campus.buildings.find((b) => b.num === '25').base;
    const uneven = Math.max(...patio.map((q) => Math.abs(terrain.heightAt(q.x, q.y) - base)));
    log(uneven < 0.3, `the patio of Reynolds is level with its floor, within ${uneven.toFixed(2)} m`);
    const ways = { patio: [[170.7, 167.8], [174, 165], [177, 163.8]], front: [[200.2, 199.8], [199.3, 197.2]], bridge: [[186.25, 193.75], [190.4, 192.35]], south: [[175, 131.4], [179.2, 138.3]],
      'Sorenson front': [[180.65, 206.35], [179.95, 204.3]], 'Sorenson bridge': [[186.25, 193.75], [182.45, 195.1]] };
    const shut = Object.entries(ways).filter(([, w]) => !walkAlong(collision, campus.bounds, w.map(([x, y]) => ({ x, y }))).arrived).map(([name]) => name);
    log(shut.length === 0, `the doors of Reynolds and Sorenson can be reached: ${Object.keys(ways).join(', ')}${shut.length ? `; NOT ${shut.join(', ')}` : ''}`);
    const near = DOOR_LANES.map(({ a, b }) => { // solid things within 1.2 m of the way to a back door, short of the wall itself
      const n = Math.hypot(b.x - a.x, b.y - a.y), found = new Set();
      for (let s = 1.6; s <= n; s += 0.4) {
        const x = a.x + ((b.x - a.x) * s) / n, y = a.y + ((b.y - a.y) * s) / n;
        for (const o of collision.query(x - 2, y - 2, x + 2, y + 2)) if (o.height > 0 && (o.type === 'circle' ? Math.hypot(o.x - x, o.y - y) - o.r : o.type === 'poly' ? distToPolygon(x, y, o.pts) : Infinity) < 1.2) found.add(o);
      }
      return found.size;
    });
    log(near.every((n) => n === 0), `nothing stands in front of the back doors of Reynolds (${near.join(' and ')})`);
    const blocking = rides.list.filter((r) => distToPolygon(r.x, r.y, patio) < 1 || Object.values(ways).some((w) => Math.hypot(r.x - w.at(-1)[0], r.y - w.at(-1)[1]) < 2.5));
    log(blocking.length === 0, `no bike or scooter on its patio or at its doors (${blocking.length})`);

    const p = new Player(collision, campus.bounds);
    await p.model.ready;
    p.place(campus.spawn.x, campus.spawn.y, campus.spawn.heading);
    const own = rides.giveScooter(p), away = Math.hypot(own.x - p.mapX, own.y - p.mapY);
    log(rides.nearest(p) === own && away < 2.2, `the player's own e-scooter waits ${away.toFixed(1)} m away`);
    log(rides.interact(p) && p.ride === own && Math.hypot(own.x - p.mapX, own.y - p.mapY) < 0.01, 'E gets on it');
    p.update(1 / 60, fakeInput({ jump: true }), 0);
    log(p.grounded, 'no jumping while riding');
    log(rides.interact(p) && !p.ride && rides.nearest(p) === own && own.model.group.parent === rides.group, 'E gets off again, with the scooter in reach');
    const pose = p.model.animator?.rider.before;
    log(!pose, 'the walking pose is back after the ride');

    // speeds, turning and braking on open ground
    const flat = new CollisionWorld(), open = { minX: -999, maxX: 999, minY: -999, maxY: 999 };
    for (const kind of ['scooter', 'bike']) {
      const lot = new Rides({ roads: [], bounds: open }, flat, [{ x: 0, y: 0, dx: 1, dy: 0, side: 1 }]), ride = lot.list.find((r) => r.kind === kind);
      const q = new Player(flat, open);
      let steps = 0;
      q.onStep = () => steps++;
      q.place(ride.x, ride.y);
      lot.interact(q);
      const go = (seconds, keys, yaw = 0) => { for (let i = 0; i < seconds * 60; i++) q.update(1 / 60, fakeInput(keys), yaw); return q.moved; };
      const cruise = go(4, { f: 1 }), boost = go(4, { f: 1, sprint: true }), spec = RIDES[kind];
      log(q.ride === ride && Math.abs(cruise - spec.cruise) < 0.2 && Math.abs(boost - spec.boost) < 0.2 && cruise > PLAYER.walkSpeed && boost > PLAYER.sprintSpeed && steps === 0, `${spec.name}: ${cruise.toFixed(1)} m/s, ${boost.toFixed(1)} m/s with Shift, no footsteps`);
      const from = q.mapY;
      let frames = 0;
      while (q.moved > 2.1 && frames++ < 600) q.update(1 / 60, fakeInput({ f: -1 }), 0);
      log(frames < 90, `${spec.name}: brakes from full speed in ${(frames / 60).toFixed(1)} s, ${Math.abs(q.mapY - from).toFixed(0)} m`);
      go(3, { f: -1 });
      log(Math.cos(q.yaw) > 0.99, `${spec.name}: then turns around`);
      go(6, {});
      log(q.moved < 0.01, `${spec.name}: rolls to a stop`);
    }

    // the sound of a ride in a given state, rendered without speakers; `after` changes the state at once
    const hear = async (kind, moved, drive, { muted = false, after = null, bell = false } = {}) => {
      const context = new OfflineAudioContext(1, 44100, 44100), sound = new MovementSound({ context, muted }), rideSound = new RideSound(sound);
      const state = { ride: { kind, phase: 0 }, moved, drive, grounded: true };
      rideSound.update(state, () => 'asphalt');
      if (after) rideSound.update({ ...state, ...after }, () => 'asphalt');
      if (bell) rideSound.ring(state.ride);
      let live = true;
      const rendering = context.startRendering().finally(() => { live = false; });
      while (live) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); // as above: keep virtual time from skipping ahead
      const data = (await rendering).getChannelData(0).subarray(26460); // once settled
      let sum = 0, peak = 0;
      for (const x of data) { sum += x * x; peak = Math.max(peak, Number.isFinite(x) ? Math.abs(x) : Infinity); }
      return { rms: Math.sqrt(sum / data.length), peak };
    };
    for (const kind of ['scooter', 'bike']) {
      const { name, cruise, boost } = RIDES[kind], heard = { idle: await hear(kind, 0, 0), cruise: await hear(kind, cruise, 1), boost: await hear(kind, boost, 1), coast: await hear(kind, cruise, 0), brake: await hear(kind, cruise, -1) };
      const moving = Object.entries(heard).filter(([k]) => k !== 'idle').map(([, h]) => h);
      log(heard.idle.rms < 1e-4 && moving.every((h) => h.rms > 0.004 && h.peak < 0.6) && heard.boost.rms > heard.cruise.rms, `${name} sounds: silent at rest, louder with Shift, never clip (${Object.entries(heard).map(([k, h]) => `${k} ${h.rms.toFixed(3)}/${h.peak.toFixed(2)}`).join(', ')})`);
      const off = await hear(kind, cruise, 1, { after: { ride: null } }), mute = await hear(kind, cruise, 1, { muted: true });
      log(off.rms < 1e-4 && mute.rms < 1e-4, `${name} falls silent after getting off, and when muted`);
    }

    const rung = await hear('bike', 0, 0, { bell: true }), hushed = await hear('bike', 0, 0, { bell: true, muted: true }), none = await hear('scooter', 0, 0, { bell: true });
    log(rung.rms > 0.002 && rung.peak < 0.6 && hushed.rms < 1e-4 && none.rms < 1e-4, `the bike's bell rings on (${rung.rms.toFixed(3)}/${rung.peak.toFixed(2)}), but not when muted, and the scooter has none`);

    // full speed into the same buildings as above
    for (const b of targets) {
      rides.interact(p); // on
      const ride = p.ride;
      p.place(b.centroid.x, b.centroid.y - Math.sqrt(b.area) / 2 - 40, 0);
      let hit = null;
      for (let i = 0; i < 60 * 10 && !hit; i++) { p.update(1 / 60, fakeInput({ f: 1, sprint: true }), yawToward(p, b.centroid.x, b.centroid.y)); hit = insideAny(campus, p.mapX, p.mapY); }
      for (let i = 0; i < 60 && !p.grounded; i++) p.update(1 / 60, fakeInput(), 0);
      rides.interact(p); // off, against the wall
      const inside = insideAny(campus, p.mapX, p.mapY) || insideAny(campus, ride.x, ride.y);
      log(ride && !hit && !inside && rides.nearest(p), `ride into ${b.name}: ${hit || inside ? 'ended up inside' : 'blocked by walls, gets off outside'}`);
    }

    // down and up the hill path and a stairway: the drawn height stays close to the ground
    const lines = [campus.roads.filter((r) => r.highway !== 'steps' && r.pts.every(inBounds)).sort((a, b) => Math.abs(drop(b)) - Math.abs(drop(a))).find((r) => openPath(collision, r.pts)),
      campus.roads.filter((r) => r.highway === 'steps' && r.pts.every(inBounds) && openPath(collision, r.pts)).sort((a, b) => Math.abs(drop(b)) - Math.abs(drop(a)))[0]];
    rides.interact(p);
    for (const [i, r] of lines.entries()) for (const pts of [r.pts, r.pts.slice().reverse()]) {
      p.place(pts[0].x, pts[0].y); p.yaw = yawToward(p, pts[1].x, pts[1].y) + Math.PI;
      let next = 1, gap = 0, tilt = 0, frames = 0;
      while (next < pts.length && frames++ < 60 * 90) {
        p.update(1 / 60, fakeInput({ f: 1 }), yawToward(p, pts[next].x, pts[next].y));
        gap = Math.max(gap, Math.abs(p.shownY - collision.groundAt(p.mapX, p.mapY))); tilt = Math.max(tilt, Math.abs(p.pitch));
        if (Math.hypot(pts[next].x - p.mapX, pts[next].y - p.mapY) < 2.5) next++;
      }
      log(p.ride && next === pts.length && gap < 0.5 && tilt < 0.9, `ride ${i ? 'on a stairway' : 'on the hill'}: ${next === pts.length ? 'arrived' : 'STUCK'}, wheels drawn within ${gap.toFixed(2)} m of the ground, tilts up to ${(tilt * 57.3).toFixed(0)}°`);
    }
  }

  // fancy cars on an open field: controls, speeds, solid bodies, getting in and out
  {
    const open = { minX: -9999, maxX: 9999, minY: -9999, maxY: 9999 };
    for (const [kind, spec] of Object.entries(CARS)) {
      const flat = new CollisionWorld(), lot = new Rides({ roads: [], bounds: open }, flat), car = lot.add(new Car(kind, 0xc8201c), 0, 0, 0), p = new Player(flat, open);
      await p.model.ready;
      const go = (seconds, keys) => { let skid = 0; for (let i = 0; i < seconds * 60; i++) { p.update(1 / 60, fakeInput(keys), 1.3); skid = Math.max(skid, p.skid); } return skid; };
      const { L, W } = car.model.size, blocked = flat.resolve(0.1, 0.1, PLAYER.radius);
      p.place(W / 2 + 0.8, 0);
      const near = lot.nearest(p) === car, inside = lot.interact(p) && p.ride === car, free = flat.resolve(0.1, 0.1, PLAYER.radius), hidden = p.model.root.children.every((c) => c === car.model.group || c.visible === !!car.model.shape.rider);
      log(near && inside && hidden && Math.hypot(blocked.x, blocked.y) > W / 2 && free.x === 0.1, `${spec.name}: solid while parked, E gets in${car.model.shape.rider ? ', the driver shows' : ', the driver is behind dark glass'}`);

      let secs = 0;
      while (p.moved < 26.8 && secs < 30) { go(0.1, { f: 1 }); secs += 0.1; } // 60 mph
      go(20, { f: 1 });
      const top = p.moved, from = p.mapY;
      log(Math.abs(top - spec.top) < spec.top * 0.03 && Math.abs(p.mapX) < 0.01 && p.sprinting === false, `${spec.name}: 0 to 60 mph in ${secs.toFixed(1)} s, top speed ${(top * 2.237).toFixed(0)} mph, runs straight wherever the camera looks`);
      log(!lot.interact(p) && p.ride === car, `${spec.name}: no getting out at full speed`);
      let brake = 0;
      while (p.rolling > 0.1 && brake < 20) { go(1 / 60, { f: -1 }); brake += 1 / 60; }
      const stop = Math.abs(p.mapY - from), yaw0 = p.yaw;
      go(3, { f: -1 });
      log(brake < 4 && p.rolling < -spec.reverse * 0.95 && p.yaw === yaw0, `${spec.name}: stops in ${brake.toFixed(1)} s and ${stop.toFixed(0)} m, then backs up at ${(-p.rolling).toFixed(1)} m/s`);
      go(4, {});
      log(p.moved < 0.01, `${spec.name}: rolls to a stop`);

      const turn = (keys, run = 1) => { p.place(0, 0, 180); p.vel.set(0, 0, 0); go(run, { f: 1 }); const a = p.yaw, skid = go(1.2, keys); return { by: p.yaw - a, skid }; }; // yaw grows to the left
      const left = turn({ f: 1, r: -1 }), right = turn({ f: 1, r: 1 }), fast = turn({ f: 1, r: 1 }, 6), slide = turn({ r: 1, hand: true }, 4);
      p.place(0, 0, 180); p.vel.set(0, 0, 0); go(2, { f: -1 });
      const a = p.yaw; go(1, { f: -1, r: 1 });
      log(left.by > 0.4 && Math.abs(left.by + right.by) < 0.01 && Math.abs(fast.by) < Math.abs(right.by) && p.yaw > a, `${spec.name}: A turns left, D right, wider at speed (${(right.by * -57.3).toFixed(0)}° and ${(fast.by * -57.3).toFixed(0)}° in 1.2 s), and mirrored in reverse`);
      log(right.skid < 0.1 && slide.skid > 0.4, `${spec.name}: holds the bend, slides on the handbrake (${right.skid.toFixed(2)}, ${slide.skid.toFixed(2)})`);
      go(8, {});
      const out = lot.interact(p) && !p.ride, body = car.touch(p.mapX, p.mapY), gap = Math.hypot(body.x - p.mapX, body.y - p.mapY), q = flat.resolve(p.mapX, p.mapY, PLAYER.radius);
      log(out && gap > PLAYER.radius && gap < 1.2 && q.x === p.mapX && lot.nearest(p) === car && p.model.root.children.every((c) => c.visible && c.position.x === 0), `${spec.name}: E gets out beside it, ${gap.toFixed(1)} m from the door`);

      // full speed into a wall: the nose stops at it, and the car can back away
      p.place(0, 0, 180);
      flat.addPolygon([{ x: -20, y: -90 }, { x: 20, y: -90 }, { x: 20, y: -80 }, { x: -20, y: -80 }], 5);
      lot.interact(p) || (p.stepTo(car.x + W / 2 + 0.8, car.y), lot.interact(p));
      p.place(0, 0, 180); go(6, { f: 1 });
      const nose = -p.mapY + L / 2; go(1.5, { f: -1 });
      log(p.ride === car && nose < 80.3 && nose > 79 && -p.mapY + L / 2 < 77, `${spec.name}: a wall stops the nose ${(80 - nose).toFixed(2)} m short of it, and it backs away`);
    }
  }

  // the fancy cars on campus: standing free in their stalls, one near the start, all able to drive off
  {
    const rides = new Rides(campus, collision, world.racks), cars = parkCars(rides, world.stalls, campus.spawn), p = new Player(collision, campus.bounds), kinds = new Set(cars.map((c) => c.kind));
    await p.model.ready;
    const away = (c) => Math.hypot(c.x - campus.spawn.x, c.y - campus.spawn.y), apart = Math.min(...cars.flatMap((c, i) => cars.slice(i + 1).map((d) => Math.hypot(c.x - d.x, c.y - d.y))));
    log(cars.length === 9 && kinds.size === Object.keys(CARS).length && away(cars[0]) < 120 && apart > 60, `${cars.length} fancy cars of ${kinds.size} kinds, the first ${away(cars[0]).toFixed(0)} m from the start, at least ${apart.toFixed(0)} m apart (${cars.map((c) => `${c.kind} ${c.x.toFixed(0)},${c.y.toFixed(0)}`).join('; ')})`);
    const stuck = [];
    for (const c of cars) {
      const { x, y, yaw } = c, ahead = c.model.size.L / 2 + 0.7;
      p.place(x + Math.sin(yaw) * ahead, y - Math.cos(yaw) * ahead);
      if (insideAny(campus, x, y) || rides.nearest(p) !== c || !rides.interact(p)) { stuck.push(`${c.kind} not reached`); continue; }
      for (let i = 0; i < 60; i++) p.update(1 / 60, fakeInput({ f: 1 }), 0);
      const gone = Math.hypot(p.mapX - x, p.mapY - y);
      for (let i = 0; i < 240 && p.moved > 0.1; i++) p.update(1 / 60, fakeInput({ hand: true }), 0);
      const wheels = c.stance(collision, p.mapX, p.mapY, p.yaw);
      if (gone < 3) stuck.push(`${c.kind} drove ${gone.toFixed(1)} m`);
      if (Math.abs(p.shownY - wheels.base) > 0.05) stuck.push(`${c.kind} floats`);
      if (!rides.interact(p) || p.ride) stuck.push(`${c.kind} has no way out`);
      if (p.ride) { p.dismount(); rides.group.add(c.model.group); } else c.unpark(collision);
      c.park(collision, x, y, yaw); // back into its stall
    }
    log(stuck.length === 0, `each can be reached, driven out of its stall and left${stuck.length ? '; NOT ' + stuck.join(', ') : ''}`);

    // full speed into the same buildings as above, then teleporting along with the car
    const car = cars[0], ahead = car.model.size.L / 2 + 0.7;
    p.place(car.x + Math.sin(car.yaw) * ahead, car.y - Math.cos(car.yaw) * ahead); rides.interact(p);
    const hits = [], lost = [];
    for (const b of targets) {
      p.place(b.centroid.x, b.centroid.y - Math.sqrt(b.area) / 2 - 40, 0);
      for (let i = 0; i < 60 * 6; i++) { p.update(1 / 60, fakeInput({ f: 1 }), 0); if (insideAny(campus, p.mapX, p.mapY)) { hits.push(b.name); break; } }
      const s = findLanding(campus, collision, b.centroid.x, b.centroid.y, { poly: b.pts }, car.hull), r = car.hull.r + car.hull.reach;
      if (!s) { lost.push(`${b.name}: no landing`); continue; }
      const q = collision.resolve(s.x, s.y, r - 0.01);
      teleport(p, s);
      if (Math.hypot(q.x - s.x, q.y - s.y) > 0.01 || p.ride !== car || p.moved || Math.hypot(p.mapX - s.x, p.mapY - s.y) > 0.01) lost.push(b.name);
    }
    log(hits.length === 0, `a car at full speed is stopped by the walls of ${targets.length} buildings${hits.length ? '; NOT ' + hits.join(', ') : ''}`);
    log(lost.length === 0, `teleport in a car: it comes along and lands with room around it${lost.length ? '; NOT ' + lost.join(', ') : ''}`);
    if (p.ride) p.dismount();
    for (const c of cars) c.unpark(collision); // leave the world as it was for the tests below
  }

  // teleporting: every place and any point of the map leads to safe, open ground
  {
    const b = campus.bounds, land = (x, y, place) => findLanding(campus, collision, x, y, place);
    const wet = campus.areas.filter((a) => a.kind === 'water');
    // what is wrong with standing there, or '' if nothing is
    const trouble = (s) => {
      if (!(s.heading >= 0 && s.heading <= 360)) return 'heading ' + s.heading;
      if (!(s.x > b.minX + 0.5 && s.x < b.maxX - 0.5 && s.y > b.minY + 0.5 && s.y < b.maxY - 0.5)) return 'out of bounds';
      if (insideAny(campus, s.x, s.y)) return 'in a building';
      if (collision.isInsideBuilding(s.x, s.y)?.height > collision.groundAt(s.x, s.y)) return 'in something solid';
      if (wet.some((a) => pointInPolygon(s.x, s.y, a.pts))) return 'in water';
      if (campus.streams.some((r) => r.pts.some((p, i) => i && distToSegment(s.x, s.y, r.pts[i - 1].x, r.pts[i - 1].y, p.x, p.y) < r.width / 2))) return 'in a stream';
      const q = collision.resolve(s.x, s.y, PLAYER.radius + 0.1);
      if (Math.hypot(q.x - s.x, q.y - s.y) > 0.01) return 'too close to something solid';
      const g = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].map(([dx, dy]) => collision.groundAt(s.x + dx, s.y + dy));
      return Math.max(...g) - Math.min(...g) > 0.5 ? 'on a steep bank' : '';
    };

    const seen = new Set(), places = [];
    for (const o of campus.buildings) if (o.campus && o.name && !seen.has(o.name)) { seen.add(o.name); places.push({ name: o.name, x: o.centroid.x, y: o.centroid.y, poly: o.pts }); }
    const built = places.length;
    for (const l of campus.labels) places.push({ name: l.name, x: l.x, y: l.y });
    const spots = places.map((p) => land(p.x, p.y, p));
    const bad = places.map((p, i) => [p.name, spots[i] ? trouble(spots[i]) : 'no landing']).filter(([, t]) => t);
    log(bad.length === 0, `teleport: safe landings at ${built} buildings and ${places.length - built} labels${bad.length ? '; NOT ' + bad.map((t) => t.join(': ')).join(', ') : ''}`);
    const astray = places.slice(0, built).filter((p, i) => {
      const s = spots[i];
      if (!s) return true;
      const a = (s.heading * Math.PI) / 180, d = distToPolygon(s.x, s.y, p.poly);
      return d > 12 || distToPolygon(s.x + Math.sin(a) * (d + 0.3), s.y + Math.cos(a) * (d + 0.3), p.poly) > 0;
    });
    log(astray.length === 0, `teleport: buildings are reached at their walls, facing them${astray.length ? '; NOT ' + astray.map((p) => p.name).join(', ') : ''}`);

    // running in some direction, sliding along whatever is in the way, must lead away from every landing
    const p = new Player(collision, b), walk = (yaw, frames, keys = { f: 1 }) => { for (let i = 0; i < frames; i++) p.update(1 / 60, fakeInput(keys), yaw); };
    const shut = places.filter((_, i) => {
      const s = spots[i];
      for (let k = 0; s && k < 16; k++) {
        p.place(s.x, s.y, s.heading);
        walk((k * Math.PI) / 8, 120, { f: 1, sprint: true });
        if (Math.hypot(p.mapX - s.x, p.mapY - s.y) > 10) return false;
      }
      return true;
    });
    log(shut.length === 0, `teleport: one can run more than 10 m away from every one of them${shut.length ? '; NOT ' + shut.map((q) => q.name).join(', ') : ''}`);

    const unsafe = [];
    let picks = 0, none = 0, kept = 0, moved = 0;
    for (let x = b.minX; x <= b.maxX; x += 40) for (let y = b.minY; y <= b.maxY; y += 40) {
      const s = land(x, y);
      picks++;
      if (!s) { none++; continue; }
      const t = trouble(s);
      if (t) unsafe.push(`${x.toFixed(0)}, ${y.toFixed(0)} ${t}`);
      else if (s.x === x && s.y === y) kept++; else moved++;
    }
    log(unsafe.length === 0 && none < picks * 0.02 && kept > picks / 2, `teleport: ${picks} picks across the map, ${kept} kept as picked, ${moved} moved to safety, ${none} refused${unsafe.length ? '; UNSAFE ' + unsafe.slice(0, 5).join('; ') : ''}`);

    const same = (s, t) => !!s && !!t && s.x === t.x && s.y === t.y && s.heading === t.heading;
    log(same(land(campus.spawn.x, campus.spawn.y), { x: campus.spawn.x, y: campus.spawn.y, heading: 0 }), 'teleport: an open spot is used as picked');
    log(places.every((q, i) => same(spots[i], land(q.x, q.y, q))), 'teleport: the same pick always lands in the same spot');

    // the point of an outline's inside that is farthest from its edge
    const deepest = (pts) => {
      const box = bbox(pts), deep = { d: -1 };
      for (let x = box.minX; x < box.maxX; x += 3) for (let y = box.minY; y < box.maxY; y += 3) {
        if (!pointInPolygon(x, y, pts)) continue;
        const d = Math.min(...pts.map((q, i) => { const r = pts[(i + 1) % pts.length]; return distToSegment(x, y, q.x, q.y, r.x, r.y); }));
        if (d > deep.d) Object.assign(deep, { x, y, d });
      }
      return deep;
    };
    const largest = (list) => list.reduce((m, o) => (o.area > m.area ? o : m));
    for (const [name, pts] of [['the largest pond', largest(wet).pts], ['the largest building', largest(campusBuildings).pts]]) {
      const deep = deepest(pts), s = land(deep.x, deep.y);
      log(s && !trouble(s) && distToPolygon(s.x, s.y, pts) < 12, `teleport: a pick in ${name}, ${deep.d.toFixed(0)} m from its edge, lands just outside`);
    }

    // a closed yard between four walls is no place to land
    const yard = new CollisionWorld(), field = { bounds: { minX: -99, maxX: 99, minY: -99, maxY: 99 }, buildings: [], areas: [], streams: [], roads: [] };
    for (const [x0, y0, x1, y1] of [[-7, -7, 7, -6], [-7, 6, 7, 7], [-7, -6, -6, 6], [6, -6, 7, 6]]) yard.addPolygon([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], 3);
    const over = findLanding(field, yard, 0, 0);
    log(over && Math.max(Math.abs(over.x), Math.abs(over.y)) > 7 && Math.hypot(over.x, over.y) < 10, 'teleport: a pick in a closed yard lands outside it');

    // arriving: on foot, out of a jump, and on a ride
    await p.model.ready;
    const still = (s) => p.grounded && p.vel.length() === 0 && Math.hypot(p.mapX - s.x, p.mapY - s.y) < 1e-6 && p.pos.y === collision.groundAt(p.mapX, p.mapY) && p.shownY === p.pos.y
      && p.lean === 0 && p.pitch === 0 && p.bar === 0 && p.moved === 0 && Math.abs(((p.heading - s.heading + 540) % 360) - 180) < 1e-6;
    const start = { x: campus.spawn.x, y: campus.spawn.y, heading: 0 }, goal = spots[places.findIndex((q) => q.name === named[0])];
    const leaves = (s) => [0, 1, 2, 3].some((k) => { teleport(p, s); walk((k * Math.PI) / 2, 45); return p.grounded && Math.hypot(p.mapX - s.x, p.mapY - s.y) > 1.5 && !insideAny(campus, p.mapX, p.mapY); });
    teleport(p, start); walk(0, 30, { f: 1, sprint: true });
    teleport(p, goal);
    log(still(goal) && leaves(goal), 'teleport on foot: stands still at the goal, then walks on');
    teleport(p, start); walk(0, 1, { f: 1, jump: true }); walk(0, 12);
    const aloft = !p.grounded;
    let thuds = 0;
    p.onLand = () => thuds++;
    teleport(p, goal);
    const calm = still(goal);
    walk(0, 5, {});
    log(aloft && calm && p.grounded && thuds === 0 && !p.model.animator?.air && leaves(goal), 'teleport in mid-jump: stands on the ground at once, without a landing');

    const rides = new Rides(campus, collision, []);
    teleport(p, start);
    const ride = rides.giveScooter(p);
    rides.interact(p); walk(0.6, 40, { f: 1, sprint: true });
    teleport(p, goal);
    const along = p.ride === ride && still(goal) && ride.model.group.parent === p.model.root;
    log(along && leaves(goal) && p.ride === ride, 'teleport on a ride: it comes along and drives on');
    teleport(p, goal);
    log(rides.interact(p) && !p.ride && rides.nearest(p) === ride && !insideAny(campus, p.mapX, p.mapY) && !p.model.animator?.rider.before, 'teleport on a ride: getting off afterwards works');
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
