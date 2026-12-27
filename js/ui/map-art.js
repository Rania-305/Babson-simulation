// The 2D campus map artwork, drawn once and shared by the minimap and the full campus map.
import { PALETTE } from '../config.js';
import { bbox, mulberry32, pointInPolygon } from '../map/geom.js';
import { COURTS } from '../world/fence-lines.js';
import { COURT } from '../world/ground.js';

export const PX = 1.75; // pixels per meter in the pre-rendered map

// Same values as --title, --lamp-glow, and --scrim in style.css (canvas can't read CSS variables).
export const UI = { title: '#f3f0ff', glow: '#ffc46b', night: '#14163a' };

// Colors are [r, g, b]. Everything on the map is a world color from PALETTE at dusk: grayed a little, then mixed toward the UI's night indigo.
const rgb = (hex) => [hex >> 16, (hex >> 8) & 255, hex & 255];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c, alpha = 1) => `rgba(${c.map(Math.round)},${alpha})`;
const NIGHT = rgb(parseInt(UI.night.slice(1), 16)), WHITE = [255, 255, 255];
function dusk(hex, dark, gray = 0.15) {
  const c = rgb(hex), l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  return mix(mix(c, [l, l, l], gray), NIGHT, dark);
}

const HAZE = mix(NIGHT, [20, 24, 120], 0.25), VEIL = 0.76; // land outside the campus sinks this far into an indigo haze
const GROUND = {
  lawn: dusk(PALETTE.grassCampus, 0.4), grass: dusk(PALETTE.grassCampus, 0.36), wood: dusk(PALETTE.wood, 0.5), wetland: dusk(PALETTE.wetland, 0.48, 0),
  farmland: dusk(PALETTE.path, 0.62), pitch: dusk(PALETTE.pitch, 0.38, 0.25), court: dusk(PALETTE.babsonGreenLt, 0.45, 0.2), clay: dusk(PALETTE.path, 0.38),
  tennis: dusk(COURT.blue, 0.2, 0), surround: dusk(COURT.green, 0.42),
  parking: dusk(PALETTE.parking, 0.42), water: dusk(PALETTE.water, 0.38), track: dusk(PALETTE.track, 0.4),
  road: dusk(PALETTE.asphalt, 0.45), kerb: dusk(PALETTE.kerb, 0.5), walk: dusk(PALETTE.plaza, 0.27, 0.2), path: dusk(PALETTE.path, 0.42), paver: dusk(PALETTE.brickPaver, 0.3),
};
const LAND = mix(GROUND.lawn, HAZE, VEIL);
export const MAP = { land: css(LAND) };

// [walls, roof]
const slate = dusk(PALETTE.roofSlate, 0.2), brick = dusk(PALETTE.brick, 0.16, 0.12);
const HALLS = {
  brick: [brick, mix(brick, slate, 0.22)],
  brickModern: [brick, mix(brick, dusk(PALETTE.stone, 0.25), 0.42)],
  white: [dusk(PALETTE.white, 0.42), dusk(PALETTE.white, 0.32)],
  stone: [dusk(PALETTE.stone, 0.36), dusk(PALETTE.stone, 0.27)],
  glass: [dusk(PALETTE.glass, 0.34), dusk(PALETTE.modern, 0.4)],
  house: [dusk(PALETTE.house, 0.5), dusk(PALETTE.shingle, 0.12)],
};
HALLS.modern = HALLS.glass;

// the greens sit close together, so the woods stay calm
const CROWNS = [...PALETTE.foliage.slice(0, 5).map((c) => mix(dusk(c, 0.46, 0.2), dusk(PALETTE.wood, 0.4), 0.4)), dusk(PALETTE.pine, 0.42), ...[PALETTE.fallGold, PALETTE.fallOrange, PALETTE.fallRed].map((c) => dusk(c, 0.46, 0.25))];
const PINE = 5, FALL = 6;

// Every tree of one color shares a small picture of a crown: a scalloped edge, lit from the northwest.
function crownSprite(color, i) {
  const S = 40, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = S;
  g.translate(S / 2, S / 2);
  const lobes = (r, dx, dy, fill) => {
    g.fillStyle = fill; g.beginPath(); g.arc(dx, dy, r, 0, 7);
    for (let k = 0; k < 7; k++) { const a = k * 0.9 + i; g.moveTo(dx, dy); g.arc(dx + Math.cos(a) * r * 0.72, dy + Math.sin(a) * r * 0.72, r * 0.46, 0, 7); }
    g.fill();
  };
  lobes(14.5, 0, 0, css(mix(color, NIGHT, 0.24)));
  lobes(11.5, -1.6, -1.8, css(color));
  lobes(6, -3.6, -4, css(mix(color, WHITE, 0.05)));
  return c;
}

// All the trees to draw, [x, y, crown radius, sprite]
function plantTrees(campus) {
  const rand = mulberry32(20261201), out = [], { survey, bounds } = campus;
  const pick = (conifer, fall) => {
    const a = rand(), b = rand();
    return conifer ? PINE : a < fall ? FALL + Math.floor(b * 3) : Math.floor(b * PINE);
  };
  for (const [list, fall] of [[survey?.trees, 0.1], [survey?.woodTrees, 0.045]]) for (const [x, y, r, , kind] of list ?? []) out.push([x, y, r, pick(kind === 1, fall)]);
  // the survey stops short of the outer woods and the campus edges, so those get trees by rule
  const share = { wood: 0.9, wetland: 0.5, grass: 0.06, lawn: 0.45 };
  const zones = campus.areas.map((a) => ({ pts: a.pts, bb: bbox(a.pts), share: share[a.kind] ?? 0 })).reverse(); // smallest first
  if (campus.boundary) zones.push({ pts: campus.boundary, bb: bbox(campus.boundary), share: share.lawn, campus: true });
  const [x0, y0, x1, y1] = survey?.extent ?? [0, 0, 0, 0];
  const cell = (x, y) => `${Math.round(x / 14)},${Math.round(y / 14)}`, seen = new Set(out.map(([x, y]) => cell(x, y)));
  for (let y = bounds.minY; y < bounds.maxY; y += 9) for (let x = bounds.minX; x < bounds.maxX; x += 9) {
    const px = x + rand() * 8, py = y + rand() * 8, s = rand(), r = 3 + rand() * 2.4;
    const z = zones.find(({ pts, bb }) => px > bb.minX && px < bb.maxX && py > bb.minY && py < bb.maxY && pointInPolygon(px, py, pts));
    const past = Math.max(x0 - px, px - x1, y0 - py, py - y1); // meters outside the survey; the surveyed woods thin out from its edge
    if (!z || (z.campus && past < 0) || seen.has(cell(px, py)) || s > z.share + (z.campus ? 0.5 * Math.max(0, 1 - past / 90) : 0)) continue;
    out.push([px, py, r, pick(s < z.share * 0.2, 0.045)]);
  }
  return out.sort((a, b) => b[1] - a[1]);
}

// Slopes facing the evening light from the northwest are a touch lighter, those facing away darker
function hillshade({ bounds, terrain }) {
  const STEP = 6, w = Math.ceil((bounds.maxX - bounds.minX) / STEP), h = Math.ceil((bounds.maxY - bounds.minY) / STEP);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) {
    const x = bounds.minX + (i + 0.5) * STEP, y = bounds.maxY - (j + 0.5) * STEP, d = 9;
    const lit = (terrain.heightAt(x + d, y - d) - terrain.heightAt(x - d, y + d)) / (2 * d);
    const [r, gr, b] = lit > 0 ? rgb(PALETTE.lampGlow) : NIGHT;
    img.data[k] = r; img.data[k + 1] = gr; img.data[k + 2] = b;
    img.data[k + 3] = 255 * Math.min(lit > 0 ? 0.1 : 0.3, Math.abs(lit) * (lit > 0 ? 0.5 : 1.1));
  }
  g.putImageData(img, 0, 0);
  return { canvas: c, w: w * STEP, h: h * STEP };
}

export function renderMapImage(campus) {
  const { bounds, boundary } = campus;
  const w = Math.ceil((bounds.maxX - bounds.minX) * PX), h = Math.ceil((bounds.maxY - bounds.minY) * PX);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const X = (x) => (x - bounds.minX) * PX, Y = (y) => (bounds.maxY - y) * PX;
  const trace = (pts, close, dx = 0, dy = 0) => { pts.forEach((p, i) => (i ? g.lineTo(X(p.x) + dx, Y(p.y) + dy) : g.moveTo(X(p.x) + dx, Y(p.y) + dy))); if (close) g.closePath(); };
  const poly = (pts) => { g.beginPath(); trace(pts, true); };
  const fill = (color) => { g.fillStyle = color; g.fill(); };
  const stroke = (color, width) => { g.strokeStyle = color; g.lineWidth = width; g.stroke(); };
  g.lineCap = g.lineJoin = 'round';

  // ---- land ----
  g.fillStyle = css(GROUND.lawn); g.fillRect(0, 0, w, h);
  for (const d of campus.survey?.denseWood ?? []) {
    g.beginPath();
    for (const ring of [d.outer, ...(d.holes ?? [])]) trace(ring.map(([x, y]) => ({ x, y })), true);
    g.fillStyle = css(GROUND.wood); g.fill('evenodd');
  }
  const surfaces = campus.areas.filter((a) => GROUND[a.kind]);
  const soft = (a) => a.kind !== 'pitch' && a.kind !== 'parking' && a.kind !== 'track';
  for (const a of surfaces.filter(soft)) {
    poly(a.pts); fill(css(GROUND[a.kind]));
    if (a.kind === 'water') stroke(css(mix(GROUND.water, WHITE, 0.16)), 1.5);
  }
  for (const s of campus.streams) { g.beginPath(); trace(s.pts); stroke(css(GROUND.water), s.width * PX); }
  const hills = hillshade(campus);
  g.imageSmoothingQuality = 'high';
  g.drawImage(hills.canvas, 0, 0, hills.w * PX, hills.h * PX);

  for (const pts of COURTS.surrounds) { poly(pts); fill(css(GROUND.surround)); }
  poly(COURTS.strip); fill(css(GROUND.walk));
  for (const a of surfaces.filter((s) => !soft(s))) {
    const court = a.kind === 'pitch' && a.area < 600;
    poly(a.pts); fill(css(a.sport === 'tennis' ? GROUND.tennis : court ? GROUND.court : GROUND[a.kind]));
    if (a.kind === 'pitch') drawPitch(a, court);
  }
  g.beginPath();
  for (const r of campus.survey?.parkingRows ?? []) {
    const a = (r.stallAngleDeg * Math.PI) / 180, n = r.stallsPerSide;
    for (let i = 0; i <= n; i++) {
      const x = r.x1 + ((r.x2 - r.x1) * i) / n, y = r.y1 + ((r.y2 - r.y1) * i) / n, dx = Math.cos(a) * 5, dy = Math.sin(a) * 5;
      g.moveTo(X(r.sides > 1 ? x - dx : x), Y(r.sides > 1 ? y - dy : y)); g.lineTo(X(x + dx), Y(y + dy));
    }
  }
  stroke(css(GROUND.walk, 0.28), 0.9);

  // ---- trees, under everything people walk on ----
  const trees = plantTrees(campus), sprites = CROWNS.map(crownSprite);
  g.beginPath();
  for (const [x, y, r] of trees) { const cx = X(x) + r * 0.6, cy = Y(y) + r * 0.7; g.moveTo(cx, cy); g.arc(cx, cy, r * PX, 0, 7); }
  fill(css(NIGHT, 0.32));
  for (const [x, y, r, s] of trees) { const d = r * PX * 2.2; g.drawImage(sprites[s], X(x) - d / 2, Y(y) - d / 2, d, d); }

  // ---- paths, then road kerbs, then roads, so junctions merge cleanly ----
  const ways = (kinds, width) => {
    const byWidth = new Map();
    for (const r of campus.roads) if (kinds(r)) byWidth.set(r.width, [...(byWidth.get(r.width) ?? []), r]);
    return (color, grow = 0) => { for (const [m, list] of byWidth) { g.beginPath(); for (const r of list) trace(r.pts); stroke(color, width(m) + grow); } };
  };
  const plaza = (r) => r.highway === 'pedestrian' && r.pts.length > 3 && Math.hypot(r.pts[0].x - r.pts.at(-1).x, r.pts[0].y - r.pts.at(-1).y) < 0.1;
  g.setLineDash([5, 4]); ways((r) => r.kind === 'path', () => 1.8)(css(GROUND.path, 0.8)); g.setLineDash([]);
  const walks = ways((r) => r.kind === 'footway' && !plaza(r), (m) => m * PX * 0.8);
  walks(css(NIGHT, 0.3), 1.8); walks(css(GROUND.walk));
  for (const r of campus.roads.filter(plaza)) { poly(r.pts); fill(css(GROUND.paver)); stroke(css(GROUND.walk), 1.4); }
  const roads = ways((r) => r.kind === 'road', (m) => m * PX);
  roads(css(GROUND.kerb), 2.2); roads(css(GROUND.road));

  // ---- buildings: shadow by height, walls, roof, and an edge that catches the light ----
  g.beginPath();
  for (const b of campus.buildings) for (let s = 1; s <= 3; s++) trace(b.pts, true, (b.height * 0.13 * s) * PX, (b.height * 0.16 * s) * PX);
  fill(css(mix(NIGHT, [0, 0, 0], 0.4), 0.42));
  for (const b of campus.buildings) {
    const [wall, roof] = HALLS[b.campus ? b.style : 'house'] ?? HALLS.brick;
    poly(b.pts); fill(css(roof));
    if (!b.campus) continue;
    for (const lit of [false, true]) {
      g.beginPath();
      b.pts.forEach((p, i) => {
        const q = b.pts[(i + 1) % b.pts.length]; // counter-clockwise, so (dy, -dx) points outward
        if (((q.x - p.x) + (q.y - p.y) < 0) === lit) { g.moveTo(X(p.x), Y(p.y)); g.lineTo(X(q.x), Y(q.y)); }
      });
      stroke(css(lit ? mix(roof, WHITE, 0.3) : mix(wall, NIGHT, 0.45)), 1.4);
    }
  }
  if (campus.globe) {
    const gx = X(campus.globe.x), gy = Y(campus.globe.y);
    g.beginPath(); g.arc(gx, gy, 5.6 * PX, 0, 7); fill(css(GROUND.walk));
    g.beginPath(); g.arc(gx, gy, 4 * PX, 0, 7); fill(css(dusk(PALETTE.water, 0.1)));
    g.beginPath(); g.arc(gx - 1.3 * PX, gy - 1.3 * PX, 1.5 * PX, 0, 7); fill(css(mix(dusk(PALETTE.water, 0.1), WHITE, 0.25)));
  }

  // ---- everything past the campus boundary recedes ----
  if (boundary) {
    g.beginPath(); g.rect(0, 0, w, h); trace(boundary, true);
    g.fillStyle = css(HAZE, VEIL); g.fill('evenodd');
    g.save(); g.clip('evenodd'); roads(css(NIGHT, 0.5)); g.restore(); // its roads stay readable
    poly(boundary); stroke(css(rgb(PALETTE.lampGlow), 0.12), 6);
    g.setLineDash([9, 7]); poly(boundary); stroke(css(rgb(PALETTE.lampGlow), 0.6), 1.8); g.setLineDash([]);
  }
  // the picture fades into the plain land the HUD draws around it
  const F = 60 * PX;
  for (const [x, y, sx, sy, dx, dy] of [[0, 0, F, h, 1, 0], [w, 0, -F, h, -1, 0], [0, 0, w, F, 0, 1], [0, h, w, -F, 0, -1]]) {
    const fade = g.createLinearGradient(x, y, x + dx * F, y + dy * F);
    fade.addColorStop(0, MAP.land); fade.addColorStop(1, css(LAND, 0));
    g.fillStyle = fade; g.fillRect(x, y, sx, sy);
  }
  return { canvas: c, X, Y, w, h };


  // Bands mown east to west like the turf in the world, then field lines
  function drawPitch(a, court) {
    const color = css(rgb(PALETTE.trim), court ? 0.45 : 0.28), p = a.pts;
    if (!court) {
      const BAND = 6.7, bb = bbox(p);
      g.save(); g.clip(); g.beginPath();
      for (let y = Math.floor(bb.minY / BAND / 2) * BAND * 2; y < bb.maxY; y += BAND * 2) g.rect(X(bb.minX), Y(y + BAND), (bb.maxX - bb.minX) * PX, BAND * PX);
      fill(css(WHITE, 0.04));
      if (a.sport === 'softball') drawInfield(color);
      g.restore();
    }
    if (p.length !== 4) return;
    // u runs across the pitch and v along its long side, both 0-1
    const len = (i) => Math.hypot(p[(i + 1) % 4].x - p[i].x, p[(i + 1) % 4].y - p[i].y);
    const o = len(0) + len(2) < len(1) + len(3) ? 0 : 1, wide = len(o), long = len(o + 1);
    const [A, B, C, D] = [0, 1, 2, 3].map((i) => p[(o + i) % 4]);
    const at = (u, v) => { const [x, y] = ['x', 'y'].map((k) => (A[k] * (1 - u) + B[k] * u) * (1 - v) + (D[k] * (1 - u) + C[k] * u) * v); return { x, y }; };
    const box = (u0, v0, u1, v1) => trace([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], true);
    g.beginPath();
    if (court) {
      box(0.14, 0.12, 0.86, 0.88); trace([at(0.14, 0.5), at(0.86, 0.5)]);
    } else {
      const mu = 4 / wide, mv = 5 / long, bu = Math.min(20, wide * 0.3) / wide, bv = 16 / long, mid = at(0.5, 0.5);
      box(mu, mv, 1 - mu, 1 - mv); trace([at(mu, 0.5), at(1 - mu, 0.5)]);
      box(0.5 - bu, mv, 0.5 + bu, mv + bv); box(0.5 - bu, 1 - mv - bv, 0.5 + bu, 1 - mv);
      g.moveTo(X(mid.x) + 9 * PX, Y(mid.y)); g.arc(X(mid.x), Y(mid.y), 9 * PX, 0, 7);
    }
    stroke(color, court ? 0.9 : 1.2);
  }

  // The softball field's clay infield; plate and bases stand where js/world/statues.js puts them
  function drawInfield(color) {
    const plate = { x: -56, y: -24.5 }, from = (deg, r) => ({ x: plate.x + Math.cos((deg * Math.PI) / 180) * r, y: plate.y + Math.sin((deg * Math.PI) / 180) * r });
    g.beginPath(); g.arc(X(-56), Y(-12), 20 * PX, 0, 7); fill(css(GROUND.clay));
    g.beginPath(); trace([from(49.6, 90), plate, from(139.6, 90)]); trace([from(49.6, 18.3), from(94.6, 25.9), from(139.6, 18.3)]); stroke(color, 1.2);
  }
}
