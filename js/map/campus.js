// Loads OpenStreetMap data + Babson campus-map metadata and turns it into
// plain map-space geometry (meters, x = east, y = north).
import { project } from '../config.js';
import { bbox, distToPolygon, distToSegment, pointInPolygon, polygonArea, polygonCentroid, ensureCCW } from './geom.js';
import { addStairs, surveyStairs } from './stairs.js';
import { loadSurvey } from './survey.js';
import { buildTerrain } from './terrain.js';

const ROAD_WIDTH = {
  motorway: 12, trunk: 11, primary: 9, secondary: 8.5, tertiary: 7.5, residential: 6.5,
  unclassified: 6, secondary_link: 6, tertiary_link: 6, primary_link: 6, service: 5,
  pedestrian: 4, footway: 2.2, cycleway: 2.4, steps: 2.2, path: 1.6, track: 3,
};
const VEHICLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential',
  'unclassified', 'secondary_link', 'tertiary_link', 'primary_link', 'service']);

function areaKind(t) {
  if (t.natural === 'water' || t.landuse === 'reservoir' || t.leisure === 'swimming_pool') return 'water';
  if (t.natural === 'wetland') return 'wetland';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.leisure === 'nature_reserve') return 'wood';
  if (t.leisure === 'pitch') return 'pitch';
  if (t.leisure === 'track') return 'track';
  if (t.amenity === 'parking' && !t.building && t.parking !== 'multi-storey' && t.parking !== 'underground') return 'parking';
  if (t.landuse === 'grass' || t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'cemetery'
    || t.landuse === 'meadow' || t.landuse === 'recreation_ground' || t.leisure === 'sports_centre') return 'grass';
  if (t.landuse === 'farmland') return 'farmland';
  return null;
}

function cleanRing(geometry) {
  const pts = geometry.map((g) => project(g.lat, g.lon));
  if (pts.length > 1) {
    const a = pts[0], b = pts[pts.length - 1];
    if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) pts.pop();
  }
  // drop consecutive near-duplicates
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > 0.05) out.push(p);
  }
  return out;
}

function isClosed(geometry) {
  if (!geometry || geometry.length < 4) return false;
  const a = geometry[0], b = geometry[geometry.length - 1];
  return a.lat === b.lat && a.lon === b.lon;
}

function defaultHeight(tags, area, onCampus) {
  const lv = parseFloat(tags['building:levels']);
  if (tags.height && !isNaN(parseFloat(tags.height))) return parseFloat(tags.height);
  if (!isNaN(lv)) return lv * 3.4 + 1;
  const b = tags.building;
  if (b === 'garage' || b === 'shed' || b === 'roof' || b === 'carport') return 3.2;
  if (area < 60) return 3.6;
  if (onCampus) return area > 1500 ? 12 : area > 500 ? 10 : 8;
  return area > 400 ? 9 : 7.5;
}

function wingFootprint(hub, w) {
  // rectangle from hub outward along angle (degrees, 0 = east, 90 = north)
  const a = (w.angle * Math.PI) / 180;
  const dx = Math.cos(a), dy = Math.sin(a);
  const nx = -dy, ny = dx;
  const h = w.width / 2, back = w.width * 0.4;
  const sx = hub.x - dx * back, sy = hub.y - dy * back;
  const ex = hub.x + dx * w.length, ey = hub.y + dy * w.length;
  return ensureCCW([
    { x: sx + nx * h, y: sy + ny * h }, { x: sx - nx * h, y: sy - ny * h },
    { x: ex - nx * h, y: ey - ny * h }, { x: ex + nx * h, y: ey + ny * h },
  ]);
}

// Surveyed stalls the map has no lot for: one paved strip per run of stalls, from their heads to the aisle in front.
// Walks, plazas, stairs and buildings stay clear; a strip laps a little under the road or onto the lot it meets.
function stallStrips(survey, roads, areas, buildings) {
  const DEPTH = 5.4, AISLE = 14, boxed = (list) => list.map((o) => ({ o, bb: bbox(o.pts) }));
  const all = { ways: boxed(roads), lots: boxed(areas.filter((a) => a.kind === 'parking')), houses: boxed(buildings) }, out = [];
  for (const row of survey?.parkingRows ?? []) {
    const b = bbox([{ x: row.x1, y: row.y1 }, { x: row.x2, y: row.y2 }]), m = DEPTH + AISLE + 8;
    const [ways, lots, houses] = [all.ways, all.lots, all.houses].map((l) => l.filter(({ bb }) => bb.minX < b.maxX + m && bb.maxX > b.minX - m && bb.minY < b.maxY + m && bb.maxY > b.minY - m).map(({ o }) => o));
    const edge = (r, x, y) => { let d = Infinity; for (let i = 1; i < r.pts.length; i++) d = Math.min(d, distToSegment(x, y, r.pts[i - 1].x, r.pts[i - 1].y, r.pts[i].x, r.pts[i].y)); return d - r.width / 2; };
    const plaza = (r) => r.highway === 'pedestrian' && r.pts.length > 3 && Math.hypot(r.pts[0].x - r.pts.at(-1).x, r.pts[0].y - r.pts.at(-1).y) < 0.1;
    const paved = (x, y) => lots.some((l) => pointInPolygon(x, y, l.pts)) || ways.some((r) => r.kind === 'road' && edge(r, x, y) < -0.4);
    const taken = (x, y) => houses.some((h) => distToPolygon(x, y, h.pts) < 0.5) || ways.some((r) => r.kind !== 'road' && (edge(r, x, y) < 0.5 || (plaza(r) && pointInPolygon(x, y, r.pts))));
    const n = row.stallsPerSide, wx = (row.x2 - row.x1) / n, wy = (row.y2 - row.y1) / n, a = (row.stallAngleDeg * Math.PI) / 180;
    for (let side = 0; side < row.sides; side++) {
      const ux = Math.cos(a) * (side ? -1 : 1), uy = Math.sin(a) * (side ? -1 : 1), at = (t, d) => [row.x1 + wx * t + ux * d, row.y1 + wy * t + uy * d];
      let heads = [], mouths = [];
      const flush = () => {
        const pts = ensureCCW([...heads, ...mouths.reverse()].map(([x, y]) => ({ x, y })));
        if (pts.length) out.push({ pts, kind: 'parking', sport: null, name: null, area: Math.abs(polygonArea(pts)) });
        heads = []; mouths = [];
      };
      for (let i = 0; i < n; i++) {
        const free = (d) => [0, 0.5, 1].every((t) => !taken(...at(i + t, d)));
        let from = 0, to = 0;
        while (from <= 1.2 && !free(from)) from += 0.3;
        for (let d = from; d <= DEPTH && from <= 1.2; d += 0.4) if (!free(d)) from = 9;
        if (from > 1.2 || (paved(...at(i + 0.5, 2.6)) && paved(...at(i + 0.5, 4.3)))) { flush(); continue; }
        for (let d = DEPTH; d < DEPTH + AISLE && free(d); d += 0.4) if (paved(...at(i + 0.5, d))) { to = d + 0.3; break; }
        if (!to) { flush(); continue; } // no way for a car to get there
        heads.push(at(i, from), at(i + 1, from)); mouths.push(at(i, to), at(i + 1, to));
      }
      flush();
    }
  }
  return out;
}

export async function loadCampus(onProgress = () => {}) {
  onProgress('Downloading campus map…');
  const [osm, meta, elevation, survey] = await Promise.all([
    fetch('data/campus-osm.json').then((r) => { if (!r.ok) throw new Error('map data ' + r.status); return r.json(); }),
    fetch('data/campus-meta.json').then((r) => { if (!r.ok) throw new Error('meta data ' + r.status); return r.json(); }),
    fetch('data/campus-elevation.json').then((r) => { if (!r.ok) throw new Error('elevation data ' + r.status); return r.json(); }),
    loadSurvey(),
  ]);
  onProgress('Surveying campus…');

  const boundaryEl = osm.elements.find((e) => e.id === meta.boundaryWayId && e.geometry);
  const boundary = boundaryEl ? ensureCCW(cleanRing(boundaryEl.geometry)) : null;
  const onCampus = (p) => (boundary ? pointInPolygon(p.x, p.y, boundary) : true);

  const buildings = [];
  const roads = [];
  const areas = [];
  const streams = [];
  const seenBuilding = new Set();

  for (const e of osm.elements) {
    if (e.type !== 'way' || !e.geometry) continue;
    const t = e.tags || {};
    if (t.building && t.building !== 'bridge' && isClosed(e.geometry)) {
      if (seenBuilding.has(e.id)) continue;
      seenBuilding.add(e.id);
      const pts = ensureCCW(cleanRing(e.geometry));
      if (pts.length < 3) continue;
      const area = Math.abs(polygonArea(pts));
      if (area < 8) continue;
      const c = polygonCentroid(pts);
      const campus = onCampus(c);
      const m = meta.buildings[String(e.id)] || null;
      buildings.push({
        id: e.id,
        pts,
        area,
        centroid: c,
        campus,
        name: m?.name ?? (campus ? t.name ?? null : null),
        num: m?.num ?? null,
        wings: m?.wings ?? [],
        style: m?.style ?? (campus ? 'brick' : 'house'),
        height: m?.height ?? defaultHeight(t, area, campus),
        steeple: !!m?.steeple,
        roof: m?.roof ?? null,
        cupola: !!m?.cupola,
        dormers: m?.dormers,
        kind: t.building,
      });
      continue;
    }
    if (t.highway) {
      if (t.tunnel === 'yes' || t.highway === 'proposed' || t.highway === 'construction') continue;
      const width = ROAD_WIDTH[t.highway];
      if (!width) continue;
      const pts = cleanRing(e.geometry);
      if (isClosed(e.geometry)) pts.push({ ...pts[0] });
      if (pts.length < 2) continue;
      const kind = VEHICLE.has(t.highway) ? 'road'
        : (t.highway === 'path' || t.highway === 'track') && t.surface !== 'paved' && t.surface !== 'asphalt' ? 'path' : 'footway';
      roads.push({ pts, width, kind, highway: t.highway, name: t.name || null });
      continue;
    }
    if (t.waterway === 'stream' || t.waterway === 'river' || t.waterway === 'brook' || t.waterway === 'ditch') {
      const pts = cleanRing(e.geometry);
      if (pts.length >= 2) streams.push({ pts, width: t.waterway === 'river' ? 8 : 3, name: t.name || null });
      continue;
    }
    const kind = areaKind(t);
    if (kind && isClosed(e.geometry)) {
      const pts = ensureCCW(cleanRing(e.geometry));
      if (pts.length >= 3) areas.push({ pts, kind, sport: t.sport || null, name: t.name || null, area: Math.abs(polygonArea(pts)) });
    }
  }

  for (const xb of meta.extraBuildings || []) {
    xb.wings.forEach((w, i) => {
      const pts = wingFootprint(xb.hub, w);
      buildings.push({
        id: `extra-${xb.num}-${i}`, pts, area: Math.abs(polygonArea(pts)), centroid: polygonCentroid(pts), campus: true,
        name: i === 0 ? xb.name : null, num: i === 0 ? xb.num : null, wings: [], style: xb.style, height: xb.height,
        steeple: false, kind: 'yes', approx: true, roof: xb.roof ?? null,
      });
    });
  }

  // The Globe stands on level ground too. Leveling also sets `base`, the ground floor's height, on each of these.
  const globe = meta.globe && { ...meta.globe };
  if (globe) globe.pts = roads.find((r) => r.highway === 'pedestrian' && r.pts.length > 3 && pointInPolygon(globe.x, globe.y, r.pts))?.pts ?? [globe];
  const walks = surveyStairs(roads, survey, globe);
  const terrain = buildTerrain(elevation, globe ? [...buildings, globe] : buildings, walks);
  const ways = addStairs(walks, terrain, buildings);
  areas.push(...stallStrips(survey, ways, areas, buildings));

  // world bounds: everything we have data for, trimmed to a sensible play area
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of boundary || []) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const pad = 160;
  const bounds = { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad };

  // larger areas first so smaller ones draw on top
  areas.sort((a, b) => b.area - a.area);

  const labels = [
    ...buildings.filter((b) => b.name && b.campus).map((b) => ({ name: b.name, num: b.num, x: b.centroid.x, y: b.centroid.y, height: b.height, building: b })),
    ...(meta.labels || []).map((l) => ({ ...l, height: 6 })),
  ];

  onProgress('Campus surveyed');
  return { boundary, buildings, roads: ways, areas, streams, labels, bounds, terrain, globe, survey, spawn: meta.spawn };
}
