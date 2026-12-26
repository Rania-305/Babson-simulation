// Outdoor stairs: level treads and risers between the heights of the two ends, following the slope
// in between, with closed sides and a simple iron handrail on longer flights.
import * as THREE from 'three';
import { flightLevels } from '../map/stairs.js';

const RISE = 0.165; // preferred step height
const RAIL_HEIGHT = 0.92;
const STEP = 0.1; // sampling distance along the flight

// `line` is an edged() center line, `walkLift` the height of the adjoining slabs above the ground.
// `crossed(x, y)` tells where another walk passes, which the handrail leaves open.
// Returns { rails, outline }, or null if the flight is too flat for steps (then it is a plain walk).
export function buildStairs(drape, surface, line, hw, walkLift, roadDist, crossed) {
  // center line at regular distances, without the parts that lie on a road
  const total = line.at(-1).s, n = Math.max(2, Math.round(total / STEP));
  let k = 1, path = [];
  for (let i = 0; i <= n; i++) {
    const s = (total * i) / n;
    while (k < line.length - 1 && line[k].s < s) k++;
    const a = line[k - 1], b = line[k], t = (s - a.s) / (b.s - a.s || 1), mix = (p) => a[p] + (b[p] - a[p]) * t;
    path.push({ x: mix('x'), y: mix('y'), nx: mix('nx'), ny: mix('ny'), s });
  }
  while (path.length > 2 && roadDist(path[0].x, path[0].y) < 0) path.shift();
  while (path.length > 2 && roadDist(path.at(-1).x, path.at(-1).y) < 0) path.pop();
  // The ends are flush with the walks they join; in between, clear the ground across the whole width.
  const ground = (p, o) => { drape.sample(p.x + p.nx * o, p.y + p.ny * o); return drape.h; };
  path.forEach((p, i) => {
    p.h = i && i < path.length - 1 ? Math.max(ground(p, -hw), ground(p, 0), ground(p, hw)) + 0.03 : ground(p, 0) + walkLift(p.x, p.y);
  });
  if (path[0].h > path.at(-1).h) { // always build upward; the left side stays on the left
    path.reverse();
    for (const p of path) { p.nx = -p.nx; p.ny = -p.ny; }
  }
  const low = path[0].h, high = path.at(-1).h, count = Math.round((high - low) / RISE);
  if (count < 1) return null;
  const rise = (high - low) / count;

  // Each step starts where the slope would rise above the one before. Steep ground gives short
  // treads, flat ground a landing, and no step is ever below the slope.
  const at = (p, o) => ({ x: p.x + p.nx * o, y: p.y + p.ny * o, s: p.s });
  let step = 0, from = 0;
  const flight = (to) => {
    for (let i = from; i < to;) {
      // long flat quads where the line is straight
      let j = i + 1;
      while (j < to && Math.abs(path[j + 1].nx - path[i].nx) + Math.abs(path[j + 1].ny - path[i].ny) < 1e-6) j++;
      const a = path[i], b = path[j];
      surface.quad(at(a, -hw), at(b, -hw), at(b, hw), at(a, hw), 0, 1);
      surface.wall(at(a, -hw), at(b, -hw), 0.8);
      surface.wall(at(b, hw), at(a, hw), 0.8);
      i = j;
    }
  };
  const setLift = () => {
    const z = low + step * rise;
    surface.lift = (x, y) => { drape.sample(x, y); return Math.max(z - drape.h, 0.02); };
  };
  let top = low;
  setLift();
  for (let i = 1; i < path.length; i++) {
    top = Math.max(top, path[i].h);
    const want = Math.min(count, Math.ceil((top - low) / rise - 1e-3));
    if (want <= step) continue;
    if (i - 1 > from) flight(i - 1);
    from = Math.max(from, i - 1); step = want;
    setLift();
    surface.wall(at(path[from], hw), at(path[from], -hw), 0.62); // riser, facing down the flight
  }
  flight(path.length - 1);
  const outline = [...path.map((p) => at(p, -hw)), ...path.map((p) => at(p, hw)).reverse()];
  return { rails: count >= 4 ? handrails(path, low, high, hw, crossed) : [], outline };
}

// A surveyed stairway (js/map/stairs.js): straight flights with landings of known size. Brick landings go to `bricks`.
export function buildFlights(drape, surface, bricks, r, walkLift) {
  const [a, b] = r.pts, L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, hw = r.width / 2;
  const low = r.ends[0] + walkLift(a.x, a.y), high = r.ends[1] + walkLift(b.x, b.y);
  if (high - low < 0.25) return null;
  const at = (s, o) => ({ x: a.x + ux * s - uy * o, y: a.y + uy * s + ux * o, s });
  const levels = flightLevels(r, low, high);
  levels.forEach((v, i) => {
    const top = r.brick && v.landing && i && i < levels.length - 1 ? bricks : surface;
    top.lift = surface.lift = (x, y) => { drape.sample(x, y); return Math.max(v.z - drape.h, 0.02); };
    if (v.to - v.from > 1e-3) {
      top.quad(at(v.from, -hw), at(v.to, -hw), at(v.to, hw), at(v.from, hw), 0, 1);
      surface.wall(at(v.from, -hw), at(v.to, -hw), 0.8);
      surface.wall(at(v.to, hw), at(v.from, hw), 0.8);
    }
    if (i) surface.wall(at(v.from, hw), at(v.from, -hw), 0.62); // riser
    else if (v.to > v.from) surface.wall(at(v.from, hw), at(v.from, -hw), 0.8);
  });
  const end = levels.at(-1);
  if (r.aprons?.[1]) surface.wall(at(end.to, -hw), at(end.to, hw), 0.8);
  const rails = [];
  if (!r.bare) r.flights.forEach(([s0, s1, n], k) => {
    const first = levels.findIndex((v) => v.flight === k), from = levels[first - 1].z, last = levels.findLast((v) => v.flight === k), to = last.z;
    if (n < 3) return;
    const start = levels[first].from, stop = last.from, point = (s, o, h) => { const p = at(s, o); return new THREE.Vector3(p.x, h, -p.y); };
    for (const o of [-hw + 0.12, hw - 0.12, ...(r.centre ? [0] : [])]) {
      const tilt = (to - from) / Math.max(0.5, stop - start), top = (s) => RAIL_HEIGHT + (s <= start ? from : s >= stop ? to : from + (s - start) * tilt);
      const stops = [start - 0.3, start, stop, stop + 0.3];
      for (let i = 1; i < 4; i++) bar(rails, point(stops[i - 1], o, top(stops[i - 1])), point(stops[i], o, top(stops[i])), 0.055, r.steel);
      const m = Math.max(1, Math.round((stop - start + 0.6) / 1.7));
      for (let i = 0; i <= m; i++) {
        const s = start - 0.3 + ((stop - start + 0.6) * i) / m, foot = levels.findLast((v) => v.from <= s)?.z ?? low;
        bar(rails, point(s, o, foot - 0.05), point(s, o, top(s)), 0.045, r.steel);
      }
    }
  });
  const from = levels[0].from, to = end.to;
  return { rails, outline: [at(from, -hw), at(to, -hw), at(to, hw), at(from, hw)] };
}

const UP = new THREE.Vector3(0, 1, 0);
function bar(out, a, b, thick, round = false) {
  const dir = new THREE.Vector3().subVectors(b, a), length = dir.length() + thick * 0.5;
  const g = round ? new THREE.CylinderGeometry(thick / 2, thick / 2, length, 6, 1) : new THREE.BoxGeometry(thick, length, thick);
  out.push(g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()), new THREE.Vector3(1, 1, 1))));
}

function handrails(path, low, high, hw, crossed) {
  const out = [];
  const spans = Math.max(1, Math.round((path.length - 1) * STEP / 1.7));
  let top = low;
  const heights = path.map((p) => (top = Math.min(high, Math.max(top, p.h))));
  for (const side of [-1, 1]) {
    let last = null;
    for (let k = 0; k <= spans; k++) {
      const i = Math.round(((path.length - 1) * k) / spans), p = path[i], o = side * (hw - 0.1);
      const x = p.x + p.nx * o, y = p.y + p.ny * o;
      if (k > 0 && k < spans && crossed(x, y)) { last = null; continue; }
      const foot = new THREE.Vector3(x, heights[i] - 0.1, -y), head = foot.clone().setY(heights[i] + RAIL_HEIGHT);
      bar(out, foot, head, 0.045);
      if (last) bar(out, last, head, 0.055);
      last = head;
    }
  }
  return out;
}
