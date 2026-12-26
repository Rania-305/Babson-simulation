// Plans how the slabs of the concrete walks meet: which walk runs through a junction, which ones stop at its edge,
// and where along each walk the sawn joints fall.
import { distToSegment } from '../map/geom.js';
import { edged } from './drape.js';

const SLAB = 1.5; // slab length in meters, as drawn by GLSL_CONCRETE in ground.js
const STRAIGHT = -0.8; // two walks whose directions away from a shared end have a dot product below this are one walk
const SAMPLE = 0.1; // distance between the points tested for lying on another walk
const SLIVER = 0.4; // stops closer together than this count as one
const SHORT = 0.9; // a visible stretch shorter than this gets a joint at one end only, or it would look like a strip

const keyOf = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

// `lines` holds the drawn center line of each walk. Returns the walks as runs, each { line, level, loop, meets }: `line` is an
// edged() line whose s counts slabs and whose points carry the half width hw of the stretch that starts there.
// meets(x, y) tells whether another run lies at a point. Where runs share a map point, the one with the higher level lies on top. `buried(x, y)` tells where a road or plaza
// takes the place of the slabs.
export function planJoints(walks, lines, buried) {
  const runs = joinRuns(walks, lines);
  stack(runs);
  for (const run of runs) fitSlabs(run, buried);
  return runs;
}

// The map splits one walk into many; pieces that carry straight on become a single run.
function joinRuns(walks, lines) {
  const ends = new Map(), partner = new Map(); // point -> walk ends there; "walk index:end" -> the end it carries on from
  const closed = (r) => keyOf(r.pts[0]) === keyOf(r.pts.at(-1));
  walks.forEach((r, i) => {
    if (closed(r)) return;
    const pts = lines.get(r);
    for (const end of [0, 1]) {
      const p = pts.at(end ? -1 : 0), q = pts.at(end ? -2 : 1), L = Math.hypot(q.x - p.x, q.y - p.y) || 1, key = keyOf(p);
      if (!ends.has(key)) ends.set(key, []);
      ends.get(key).push({ id: i * 2 + end, dx: (q.x - p.x) / L, dy: (q.y - p.y) / L });
    }
  });
  for (const list of ends.values()) {
    const pairs = [];
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => { const dot = a.dx * b.dx + a.dy * b.dy; if (dot < STRAIGHT) pairs.push({ a, b, dot }); }));
    pairs.sort((p, q) => p.dot - q.dot); // the straightest pair first
    for (const { a, b } of pairs) if (!partner.has(a.id) && !partner.has(b.id)) { partner.set(a.id, b.id); partner.set(b.id, a.id); }
  }
  const used = new Set(), runs = [];
  const follow = (first) => { // from a walk end onward
    const pts = [], nodes = [];
    for (let id = first; id !== undefined && !used.has(id >> 1); id = partner.get(id ^ 1)) {
      const r = walks[id >> 1], line = lines.get(r), hw = r.width / 2;
      used.add(id >> 1);
      if (pts.length) pts.pop(); // the shared point, given again by the next piece
      for (const p of id & 1 ? line.slice().reverse() : line) pts.push({ x: p.x, y: p.y, hw });
      nodes.push(...r.pts.map(keyOf));
    }
    const line = edged(pts);
    line.forEach((p, i) => { p.hw = pts[i].hw; });
    runs.push({ line, nodes: new Set(nodes), tips: new Set([keyOf(pts[0]), keyOf(pts.at(-1))]), loop: closed(walks[first >> 1]), level: 0 });
  };
  walks.forEach((r, i) => { for (const id of [i * 2, i * 2 + 1]) if (!partner.has(id) && !used.has(i)) follow(id); });
  walks.forEach((r, i) => { if (!used.has(i)) follow(i * 2); }); // rings of several pieces
  return runs;
}

// Gives touching runs different levels. A run that passes a junction lies over one that ends there, else the longer one is on top.
function stack(runs) {
  const at = new Map();
  for (const run of runs) for (const key of run.nodes) { if (!at.has(key)) at.set(key, []); at.get(key).push(run); }
  for (const run of runs) { run.near = new Set(); run.under = new Set(); }
  for (const [key, list] of at) for (const a of list) for (const b of list) {
    if (a === b) continue;
    a.near.add(b);
    if ((a.loop || !a.tips.has(key)) && !b.loop && b.tips.has(key)) a.under.add(b);
  }
  const left = runs.slice().sort((a, b) => a.line.at(-1).s - b.line.at(-1).s), placed = new Set();
  while (left.length) { // bottom to top; a circle of walks that each end on the next is broken at the shortest
    const k = Math.max(0, left.findIndex((run) => [...run.under].every((o) => placed.has(o)))), [run] = left.splice(k, 1);
    for (const o of run.near) if (placed.has(o)) run.level = Math.max(run.level, o.level + 1);
    placed.add(run);
  }
}

// Is a point on one of these runs?
function onRuns(runs) {
  const parts = runs.flatMap(({ line }) => line.slice(1).map((b, i) => [line[i], b, line[i].hw]));
  return (x, y) => parts.some(([a, b, hw]) => Math.abs(x - a.x) < hw + Math.abs(b.x - a.x) && Math.abs(y - a.y) < hw + Math.abs(b.y - a.y)
    && distToSegment(x, y, a.x, a.y, b.x, b.y) < hw);
}

// Rewrites s so that a whole number of slabs fits between the walks, roads and plazas that lie across this one: a joint falls at their edges,
// just where the full width comes clear, so none is left half hidden at a slanting junction.
function fitSlabs(run, buried) {
  const { line } = run, total = line.at(-1).s, near = [...run.near], over = onRuns(near.filter((o) => o.level > run.level));
  run.meets = onRuns(near);
  const covered = (x, y) => buried(x, y) || over(x, y);
  const stops = [0]; // where the run goes under something or comes out again
  let was = null;
  for (let k = 0, i = 1, n = Math.ceil(total / SAMPLE); k <= n; k++) {
    const s = (total * k) / n;
    while (i < line.length - 1 && line[i].s < s) i++;
    const a = line[i - 1], b = line[i], t = (s - a.s) / (b.s - a.s || 1), mix = (p) => a[p] + (b[p] - a[p]) * t;
    const now = [-a.hw, 0, a.hw].some((o) => covered(mix('x') + mix('nx') * o, mix('y') + mix('ny') * o));
    if (was !== null && now !== was && s - stops.at(-1) > (now ? SHORT : SLIVER) && total - s > SLIVER) stops.push(s);
    was = now;
  }
  stops.push(total);
  const out = [];
  let i = 0, slabs = 0;
  for (let k = 1; k < stops.length; k++) {
    const from = stops[k - 1], to = stops[k], count = Math.max(1, Math.round((to - from) / SLAB)), fit = (s) => (slabs + ((s - from) / (to - from || 1)) * count) * SLAB;
    for (; i < line.length && line[i].s < to - 1e-6; i++) out.push({ ...line[i], s: fit(line[i].s) });
    if (k < stops.length - 1) { // a point of its own at the stop, between its neighbours
      const a = line[i - 1], b = line[i], t = (to - a.s) / (b.s - a.s), mix = (p) => a[p] + (b[p] - a[p]) * t;
      out.push({ x: mix('x'), y: mix('y'), nx: mix('nx'), ny: mix('ny'), hw: a.hw, s: fit(to) });
    }
    slabs += count;
  }
  out.push({ ...line.at(-1), s: slabs * SLAB });
  run.line = out;
}
