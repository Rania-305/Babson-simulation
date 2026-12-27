// Outdoor stairways. Only stairs that are really there are built: those on the map, those of the aerial survey,
// and a few seen on close-ups of the 2023 and 2025 aerials. However steep, any other walk stays a ramp.
import { closestOnSegment, distToSegment } from './geom.js';

// ---- surveyed stairways ----
// Added before the terrain is built, because grading leaves stairs alone and the ground is fitted under their flights.
// A stairway way runs from its foot to its head and has `flights`: [first riser, last riser, number of risers],
// in meters from the foot. Between two flights lies a level landing. Optional: `aprons`, paving of the full width
// before the foot and past the head; `brick` landings; `cross`, the landing another walk passes over; `steel` rails;
// `sink` and `climb`, how far to lower the ground at the foot and what it must rise at least;
// `cut`, where the mapped walk is cut if that is not at the foot and head.
// Flight positions are read off the 2025 aerial and Building-refs/photos/53/06, 51/01, 16/11 and general/31.
const RISER = 0.16;
// Terrace walls beside the quad steps: start, end, and the landing they hold up.
const TERRACES = [
  { a: [165.16, 314.75], b: [160.16, 319.85], landing: 0 }, { a: [162.46, 312.15], b: [156.16, 318.65], landing: 1 },
  { a: [159.76, 310.05], b: [154.66, 315.15], landing: 2 }, { a: [167.46, 307.15], b: [173.96, 300.65], landing: 1 },
];
const PLAN = {
  // on the axis of the door of Park Manor South
  'Quad great steps': { bottom: [168.55, 313.76], top: [159.01, 304.05], flights: [[0, 1.3, 4], [3.1, 5.6, 7], [7.1, 9.5, 6], [11.5, 13.6, 5]], aprons: [1.2, 4.4], cross: 2, steel: true, centre: true, cheeks: [2, 3], terraces: TERRACES },
  // on the axis of the portico; the walk is cut where that axis meets the walks below and above
  'Tomasso NE front plaza': { bottom: [162.13, 473.19], top: [155.79, 467.03], cut: [[163.13, 474.16], [155.03, 466.3]], flights: [[0, 0.8, 3], [2.3, 4.7, 6], [5.5, 8.2, 6]], aprons: [0.6, 0.9], sink: 0.15, brick: true },
  'Barefoot Park NW': { flights: [[0, 4, 8], [4.9, 8.8, 8]] },
  'Putney terrace NW': { flights: [[0, 3, 8], [4.1, 7.1, 8]], centre: true },
  'Putney terrace middle': { flights: [[0, 2.6, 7], [3.4, 5.9, 7]], before: [[203.1, -0.7]], after: [[186.7, -6]] },
  'Putney terrace south': { flights: [[0, 5, 12]], before: [[206.5, -22]], after: [[196.1, -26.5]] },
  'Putney upper terrace long': { width: 8, bottom: [199.44, 22.22], top: [196.86, 21.18], flights: [[0, 2.6, 4]], climb: 0.55, before: [[203.6, 23.9]], after: [[195.8, 20.6]], bare: true },
  // the mapped walk along Putney Hall runs 2 m west of the real one, so these steps move with it
  'Putney upper terrace steps B': { shift: [-2.2, -0.9], flights: [[0, 1.8, 3]], climb: 0.48, before: [[206.9, 7.8]], after: [[200.9, 5.2]] },
  'Putney upper terrace steps C': { flights: [[0, 1.8, 3]], before: [[215.1, -13.6]], after: [[206.6, -17]] },
  'Tennis courts entrance': { bottom: [6.7, -106.9], top: [10.7, -102.9], flights: [[0, 1.5, 5], [2.1, 3.6, 5], [4.2, 5.7, 6]], sink: 0.45, before: [[-0.7, -113.7]], after: [[11.8, -101.8]], aprons: [0, 0.6] },
  'Barefoot Park to Reynolds': { bottom: [165.3, 135.5], top: [160.9, 125.6], width: 2, flights: [[0.4, 3, 6], [4, 6.6, 6], [7.6, 10.6, 7]], aprons: [0, 3.6], before: [[165.8, 137]] },
};
// The walk in the sunken court between Keith and Putney, which the terrace steps lead to
const COURT = [[195.8, 20.6], [197.7, 15.1], [200.9, 5.2], [203.1, -0.7], [206.6, -12], [206.6, -17], [206.5, -22]];
// Walks drawn as arms of a plaza outline: [vertices to drop, vertices put in their place]
const BAREFOOT_ARM = { near: [165.5, 135.3], drop: 4, put: [[160, 126], [161.85, 125.2]] };
// Globe park: the walk north of the plaza climbs to it in three short flights
const NECK = { near: [216.9, 264.6], line: 248.4, minX: 213.5, foot: [216.35, 257.6], head: [215.3, 248.4], flights: [[0, 1.6, 4], [5.1, 6.5, 4], [8, 9.26, 3]] };

// Stairways that neither the map nor the survey has: [foot, head]
const SEEN = [
  [[108, 440.5], [99.5, 436.2]], // walk east of the Blank Center; its handrails are in Building-refs/photos/48/04
  [[-250.2, 219], [-242.3, 226]], // walk up to the south corner of the Upper Deck
];
// Where the treads of a mapped stairway begin and end, by OpenStreetMap id. The map draws these on into a road or porch.
const TREADS = {
  43006629: [[-173.7, 203.4], [-168, 203.4]], // Map Hill Drive
  43006745: [[-125.57, 489.7], [-125.52, 481.3]], // Knight Auditorium, on the axis of the portico
  43048397: [[135.6, 136.5], [133.2, 133.7]], // Reynolds west walk
  42527194: [[243.3, -268.9], [235.6, -258.2]], 42527197: [[253.1, -260.8], [241.8, -252]], // Olin College
};

// Mapped stairways whose upper walk is led to the head of the treads: the map has it 0.9 m beside them
const LED = new Set(['43006629']); // Map Hill Drive

const P = ([x, y]) => ({ x, y });
const way = (pts, width, highway = 'footway', more = {}) => ({ pts: pts.map((p) => (Array.isArray(p) ? P(p) : p)), width, kind: 'footway', highway, name: null, ...more });

export function surveyStairs(roads, survey, globe) {
  if (!survey?.stairs) return roads;
  let out = roads.slice();
  for (const s of survey.stairs) {
    const id = s.name.match(/OSM (\d+)/)?.[1], treads = TREADS[id];
    if (s.offCampus && !treads) continue;
    const mapped = out.find((r) => r.highway === 'steps' && !r.flights && r.pts.some((p, i) => i && distToSegment(s.x, s.y, r.pts[i - 1].x, r.pts[i - 1].y, p.x, p.y) < 1.5));
    if (mapped) {
      const at = out.indexOf(mapped), stair = { ...mapped, width: s.width };
      if (!treads) { out[at] = stair; continue; }
      // the rest of the mapped line is level walk
      let ends = treads.map(P);
      const [foot] = ends;
      let [a, b] = [mapped.pts[0], mapped.pts.at(-1)];
      const far = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
      if (far(a, ends[0]) > far(a, ends[1])) ends = ends.reverse();
      out[at] = { ...stair, pts: ends };
      if (LED.has(id)) {
        const head = treads.map(P)[1], top = far(a, head) < far(b, head) ? a : b;
        out = out.map((r) => (r !== out[at] && r.pts.some((p) => far(p, top) < 0.05) ? { ...r, pts: r.pts.map((p) => (far(p, top) < 0.05 ? head : p)) } : r));
        if (top === a) a = head; else b = head;
      }
      for (const pts of [[a, ends[0]], [ends[1], b]]) if (far(...pts) > 0.3) out.push(way(pts, pts.includes(foot) ? Math.min(s.width, 3.4) : s.width)); // a porch is as wide as its steps
      continue;
    }
    const key = Object.keys(PLAN).find((k) => s.name.startsWith(k));
    if (!key) continue; // the Globe's flights follow below; the rest stand on ground that the map keeps level
    const { before, after, bottom = s.bottom, top = s.top, shift = [0, 0], width = s.width, cut, ...plan } = PLAN[key];
    const foot = P([bottom[0] + shift[0], bottom[1] + shift[1]]), head = P([top[0] + shift[0], top[1] + shift[1]]);
    if (!before && !after) out = cutWalk(out, ...(cut ? cut.map(P) : [foot, head]));
    out.push(way([foot, head], width, 'steps', plan));
    if (before) out.push(way([foot, ...before], Math.min(width, 3.4)));
    if (after) out.push(way([head, ...after], Math.min(width, 3.4)));
  }
  for (const [foot, head] of SEEN) { out = cutWalk(out, P(foot), P(head)); out.push(way([foot, head], 2.2, 'steps')); }
  out.push(way(COURT, 3));

  const arm = plazaArm(out, BAREFOOT_ARM.near);
  if (arm) {
    const at = arm.pts.findIndex((p) => Math.abs(p.x - 164.6) < 0.3 && Math.abs(p.y - 135.4) < 0.3);
    if (at > 0) replaceArm(out, arm, at, BAREFOOT_ARM.drop, BAREFOOT_ARM.put);
  }
  if (globe) cutNeck(out, globe);
  return out;
}

// Takes the stretch between two points beside a walk out of it; its ends then lead to those points.
function cutWalk(roads, a, b) {
  const along = (r, p) => {
    let best = { d: Infinity }, s = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const u = r.pts[i - 1], v = r.pts[i], L = Math.hypot(v.x - u.x, v.y - u.y), q = closestOnSegment(p.x, p.y, u.x, u.y, v.x, v.y), d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best.d) best = { d, s: s + q.t * L };
      s += L;
    }
    return best;
  };
  for (const r of roads) {
    if (r.highway !== 'footway') continue;
    let p = along(r, a), q = along(r, b), first = a, last = b;
    if (p.d > 3 || q.d > 3 || Math.abs(p.s - q.s) < 2) continue;
    if (p.s > q.s) { [p, q] = [q, p]; [first, last] = [last, first]; }
    const start = [], end = [];
    let s = 0;
    r.pts.forEach((v, i) => {
      if (i) s += Math.hypot(v.x - r.pts[i - 1].x, v.y - r.pts[i - 1].y);
      if (s < p.s - 0.3) start.push(v); else if (s > q.s + 0.3) end.push(v);
    });
    const parts = [[...start, first], [last, ...end]].filter((pts) => pts.length > 1).map((pts) => ({ ...r, pts }));
    return roads.flatMap((o) => (o === r ? parts : [o]));
  }
  return roads;
}

const plazaArm = (roads, [x, y]) => roads.find((r) => r.highway === 'pedestrian' && r.pts.length > 3 && r.pts.some((p) => Math.hypot(p.x - x, p.y - y) < 0.3));
function replaceArm(roads, r, at, count, put) {
  const pts = r.pts.slice();
  pts.splice(at, count, ...put.map(P));
  roads[roads.indexOf(r)] = { ...r, pts };
}

function cutNeck(roads, globe) {
  const r = plazaArm(roads, NECK.near), { line, minX, foot, head } = NECK;
  if (!r) return;
  const out = (p) => p.y > line && p.x > minX;
  const at = r.pts.findIndex(out), pts = [];
  if (at <= 0 || out(r.pts.at(-1))) return;
  r.pts.forEach((p, i) => { // the outline, closed by the line where the steps arrive
    const q = r.pts[i - 1];
    if (q && out(p) !== out(q)) { const t = (line - q.y) / (p.y - q.y); pts.push({ x: q.x + (p.x - q.x) * t, y: line }); }
    if (!out(p)) pts.push(p);
  });
  roads[roads.indexOf(r)] = { ...r, pts };
  globe.pts = pts;
  // the Blender model has the old outline: this trims its paving to the new one
  globe.neck = (mesh) => trimMesh(mesh, (x, z) => [line - (globe.y - z), minX - (globe.x + x)]);
  roads.push(way([foot, head], 2.2, 'steps', { flights: NECK.flights, brick: true, steel: true, rim: pts, dig: true }));
  const ux = 0.0855, w = 1.1; // the walk leans a little to the east
  const side = (o, [x, y]) => [x + o, y - o * ux];
  const walk = [side(-w, foot), side(w, foot), side(w, [216.95, 264.7]), side(-w, [216.95, 264.7])];
  roads.push({ ...way([...walk, walk[0]], 4, 'pedestrian') });
}

// Cuts off the part of a mesh where every value of inside(x, z) is negative. Attributes are linear across a triangle.
function trimMesh(mesh, inside) {
  const g = mesh.geometry;
  if (mesh.isInstancedMesh || !g?.index || !g.attributes.position || Object.values(g.attributes).some((a) => a.isInterleavedBufferAttribute)) return;
  mesh.updateMatrix();
  const names = Object.keys(g.attributes), p = g.attributes.position, m = mesh.matrix.elements, n = p.count;
  const side = [], index = [], extra = [];
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    side.push(inside(m[0] * x + m[4] * y + m[8] * z + m[12], m[2] * x + m[6] * y + m[10] * z + m[14]));
  }
  const gone = (i) => side[i][0] < 0 && side[i][1] < 0;
  let cut = false;
  for (let i = 0; i < g.index.count; i += 3) {
    const tri = [0, 1, 2].map((k) => g.index.getX(i + k));
    if (!tri.some(gone)) { index.push(...tri); continue; }
    cut = true;
    const poly = [];
    tri.forEach((a, k) => { // clip at the line; the strip never crosses the other limit
      const b = tri[(k + 1) % 3], u = side[a][0], v = side[b][0];
      if (u >= 0) poly.push(a);
      if (u * v < 0) { extra.push([a, b, u / (u - v)]); poly.push(n + extra.length - 1); }
    });
    for (let k = 2; k < poly.length; k++) index.push(poly[0], poly[k - 1], poly[k]);
  }
  if (!cut) return;
  const out = g.clone();
  for (const name of names) {
    const a = g.attributes[name], size = a.itemSize, array = new a.array.constructor((n + extra.length) * size);
    for (let i = 0; i < n * size; i++) array[i] = a.array[i];
    extra.forEach(([i, j, t], k) => { for (let c = 0; c < size; c++) array[(n + k) * size + c] = a.array[i * size + c] * (1 - t) + a.array[j * size + c] * t; });
    out.setAttribute(name, new a.constructor(array, size, a.normalized));
  }
  out.setIndex(index);
  out.computeBoundingBox(); out.computeBoundingSphere();
  mesh.geometry = out;
}

// The level stretches of a stairway between the heights of its foot and head: { from, to, z, flight, landing },
// upward. The planned risers are thinned out evenly where the ground climbs less than the survey says.
export function flightLevels(r, low, high) {
  const L = Math.hypot(r.pts[1].x - r.pts[0].x, r.pts[1].y - r.pts[0].y), rise = high - low;
  const planned = r.flights.reduce((n, f) => n + f[2], 0), count = Math.max(r.flights.length, Math.min(Math.round(planned * 1.25), Math.round(rise / RISER)));
  const edges = [];
  let sum = 0, used = 0;
  r.flights.forEach(([a, b, n], flight) => {
    sum += n;
    const upTo = Math.max(used + 1, Math.round((sum / planned) * count)), m = upTo - used;
    for (let k = 0; k < m; k++) edges.push({ s: m > 1 ? a + ((b - a) * k) / (m - 1) : (a + b) / 2, flight });
    used = upTo;
  });
  const levels = [{ from: -(r.aprons?.[0] ?? 0), to: edges[0].s, z: low, flight: -1, landing: true }];
  edges.forEach((e, i) => {
    const next = edges[i + 1];
    levels.push({ from: e.s, to: next ? next.s : Math.max(L, e.s) + (r.aprons?.[1] ?? 0), z: low + (rise * (i + 1)) / edges.length, flight: e.flight, landing: !next || next.flight !== e.flight });
  });
  return levels;
}
