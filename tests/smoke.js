// Headless-friendly smoke tests: map loading, collision, movement, jumping, saves.
// Results are written into #out as lines starting with PASS / FAIL, then a SUMMARY line.
import { loadCampus } from '../js/map/campus.js';
import { buildWorld } from '../js/world/world.js';
import { Player } from '../js/game/player.js';
import { pointInPolygon } from '../js/map/geom.js';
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
  log(world.treeCount > 3000, `trees planted: ${world.treeCount}`);
  log((performance.now() - t0) < 20000, `load + build time ${(performance.now() - t0).toFixed(0)} ms`);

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
    let peak = 0;
    p.update(1 / 60, fakeInput({ jump: true }), 0);
    for (let i = 0; i < 120; i++) { p.update(1 / 60, fakeInput(), 0); peak = Math.max(peak, p.pos.y); }
    log(peak > 0.8 && peak < 1.6, `jump peak height ${peak.toFixed(2)} m`);
    log(p.pos.y === 0 && p.grounded, 'lands back on the ground');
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
