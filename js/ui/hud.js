// HUD: location card, stats, minimap, full campus map, discovery toasts.
import { distToPolygon, pointInPolygon } from '../map/geom.js';

const PX = 1.25; // pixels per meter in the pre-rendered map

// Dusk palette to match the menus: indigo land, lavender roads, warm brick campus buildings.
const MAP = {
  land: '#1b1d47', campus: '#272b60', wood: '#1f3450', woodDot: 'rgba(120,170,150,0.16)', wetland: '#22385a',
  grass: '#2d4264', pitch: '#33596a', pitchLine: 'rgba(243,240,255,0.4)', tennis: '#2f6472', track: '#7a4562',
  parking: '#363866', parkingEdge: '#4a4c80', water: '#4478b0', farmland: '#28345c',
  road: '#8f8dbd', roadCase: '#14163a', footway: '#6462a0', path: '#75668f',
  bldg: '#c9694f', bldgEdge: '#f0a583', bldgModern: '#b5627a', bldgGlass: '#8fa5d2', bldgWhite: '#dcd6ec', bldgStone: '#b8a593', bldgOther: '#4b4b7f', bldgOtherEdge: '#62629a',
  shadow: 'rgba(8,9,30,0.45)', boundary: 'rgba(255,196,107,0.6)',
};
// Same values as --title, --lamp-glow, and --scrim in style.css (canvas can't read CSS variables).
const UI = { title: '#f3f0ff', glow: '#ffc46b', night: '#14163a' };

export function renderMapImage(campus) {
  const { bounds } = campus;
  const w = Math.ceil((bounds.maxX - bounds.minX) * PX), h = Math.ceil((bounds.maxY - bounds.minY) * PX);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const X = (x) => (x - bounds.minX) * PX, Y = (y) => (bounds.maxY - y) * PX;
  const poly = (pts, dx = 0, dy = 0) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p.x) + dx, Y(p.y) + dy) : g.moveTo(X(p.x) + dx, Y(p.y) + dy))); g.closePath(); };
  const line = (pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y)))); };

  g.fillStyle = MAP.land; g.fillRect(0, 0, w, h);
  if (campus.boundary) { poly(campus.boundary); g.fillStyle = MAP.campus; g.fill(); }

  // woods get a stipple so they read as forest, not just "darker green"
  const dots = document.createElement('canvas'); dots.width = dots.height = 24;
  { const d = dots.getContext('2d'); d.fillStyle = MAP.wood; d.fillRect(0, 0, 24, 24); d.fillStyle = MAP.woodDot;
    for (const [x, y] of [[4, 5], [16, 3], [10, 13], [21, 15], [3, 20], [14, 21]]) { d.beginPath(); d.arc(x, y, 2.2, 0, Math.PI * 2); d.fill(); } }
  const fill = { wood: g.createPattern(dots, 'repeat'), wetland: MAP.wetland, grass: MAP.grass, pitch: MAP.pitch, parking: MAP.parking, water: MAP.water, track: MAP.track, farmland: MAP.farmland };
  for (const a of campus.areas) {
    if (!fill[a.kind]) continue;
    poly(a.pts); g.fillStyle = a.sport === 'tennis' ? MAP.tennis : fill[a.kind]; g.fill();
    if (a.kind === 'pitch' && a.area > 600) { g.strokeStyle = MAP.pitchLine; g.lineWidth = 1.2; g.stroke(); }
    if (a.kind === 'parking') { g.strokeStyle = MAP.parkingEdge; g.lineWidth = 1; g.stroke(); }
  }
  if (campus.boundary) { poly(campus.boundary); g.strokeStyle = MAP.boundary; g.lineWidth = 2; g.setLineDash([8, 6]); g.stroke(); g.setLineDash([]); }

  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of campus.streams) { g.strokeStyle = MAP.water; g.lineWidth = s.width * PX; line(s.pts); g.stroke(); }
  // paths, then road casings, then road fills (so junctions merge cleanly)
  for (const r of campus.roads) {
    if (r.kind === 'road') continue;
    g.strokeStyle = r.kind === 'path' ? MAP.path : MAP.footway;
    g.lineWidth = Math.max(1.1, r.width * PX * 0.8);
    if (r.kind === 'path') g.setLineDash([4, 3]);
    line(r.pts); g.stroke(); g.setLineDash([]);
  }
  const roads = campus.roads.filter((r) => r.kind === 'road');
  for (const r of roads) { g.strokeStyle = MAP.roadCase; g.lineWidth = r.width * PX + 2.5; line(r.pts); g.stroke(); }
  for (const r of roads) { g.strokeStyle = MAP.road; g.lineWidth = r.width * PX; line(r.pts); g.stroke(); }

  // buildings: soft drop shadow, then fill + edge
  g.fillStyle = MAP.shadow;
  for (const b of campus.buildings) { poly(b.pts, 2, 2.5); g.fill(); }
  for (const b of campus.buildings) {
    poly(b.pts);
    let f = MAP.bldgOther, e = MAP.bldgOtherEdge;
    if (b.campus) {
      e = MAP.bldgEdge;
      f = b.style === 'glass' || b.style === 'modern' ? MAP.bldgGlass : b.style === 'white' ? MAP.bldgWhite : b.style === 'brickModern' ? MAP.bldgModern : b.style === 'stone' ? MAP.bldgStone : MAP.bldg;
    }
    g.fillStyle = f; g.fill();
    g.strokeStyle = e; g.lineWidth = 1; g.stroke();
  }
  if (campus.globe) {
    const gx = X(campus.globe.x), gy = Y(campus.globe.y);
    g.fillStyle = MAP.bldgModern; g.beginPath(); g.arc(gx, gy, 11 * PX, 0, Math.PI * 2); g.fill();
    g.fillStyle = MAP.water; g.strokeStyle = UI.title; g.lineWidth = 1.5; g.beginPath(); g.arc(gx, gy, 4.5 * PX, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  return { canvas: c, X, Y, w, h };
}

// Nudge map markers apart until no two centers are closer than `sep`, keeping each near its true spot.
export function spreadMarkers(anchors, sep, W, H) {
  const pts = anchors.map((a) => ({ x: a.x, y: a.y }));
  const PULL = 250, MAX = 600; // rounds with a weak pull back to the true spot, then rounds that only separate
  for (let round = 0; round < MAX; round++) {
    if (round < PULL) pts.forEach((p, i) => { p.x += (anchors[i].x - p.x) * 0.03; p.y += (anchors[i].y - p.y) * 0.03; });
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i], b = pts[j];
        const gap = Math.hypot(b.x - a.x, b.y - a.y);
        if (gap >= sep) continue;
        // unit direction from a to b; if they share a spot, pick any fixed direction
        const ux = gap < 0.01 ? Math.cos(i) : (b.x - a.x) / gap, uy = gap < 0.01 ? Math.sin(i) : (b.y - a.y) / gap;
        const push = (sep - gap + 0.05) / 2;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        moved = true;
      }
    }
    for (const p of pts) { p.x = Math.min(W - sep / 2, Math.max(sep / 2, p.x)); p.y = Math.min(H - sep / 2, Math.max(sep / 2, p.y)); }
    if (!moved && round >= PULL) break;
  }
  return pts;
}

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export class HUD {
  constructor(root, campus, save) {
    this.campus = campus;
    this.save = save;
    this.map = renderMapImage(campus);
    root.innerHTML = '';

    this.locCard = el('div', 'hud-card hud-location');
    this.locCard.innerHTML = '<div class="hud-kicker">You are at</div><div class="hud-loc-name"></div><div class="hud-loc-sub"></div>';
    this.statCard = el('div', 'hud-card hud-stats');
    this.mini = el('div', 'hud-minimap');
    this.miniCanvas = el('canvas'); this.miniCanvas.width = this.miniCanvas.height = 200;
    this.mini.append(this.miniCanvas, el('div', 'hud-mini-n', 'N'));
    this.miniName = el('div', 'hud-mini-name');
    this.toasts = el('div', 'hud-toasts');
    this.hint = el('div', 'hud-card hud-hint',
      '<b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump · <b>Mouse</b> look (click to capture) · <b>Wheel</b> zoom · <b>M</b> map · <b>Esc</b> menu');
    this.saveDot = el('div', 'hud-save', 'Saved');
    this.bigMap = el('div', 'bigmap hidden');
    this.bigMap.innerHTML = '<div class="bigmap-inner"><div class="bigmap-head"><h2>Campus Map</h2><span class="bigmap-count"></span><button class="text-btn strong" data-close>Close (M)</button></div><div class="bigmap-view"><canvas></canvas></div><p class="credit">Map data © OpenStreetMap contributors · Building numbers from the Babson campus map</p></div>';
    this.bigCanvas = this.bigMap.querySelector('canvas');
    this.bigMap.querySelector('[data-close]').addEventListener('click', () => this.toggleMap(false));
    const top = el('div', 'hud-top'); // laid out together so a toast never covers the location card
    top.append(this.locCard, this.toasts);
    root.append(top, this.statCard, this.mini, this.miniName, this.hint, this.saveDot, this.bigMap);
    setTimeout(() => this.hint.classList.add('faded'), 14000);

    // discoverable places: named campus buildings + labeled parks/fields
    const seen = new Set();
    this.places = [];
    for (const b of campus.buildings) {
      if (!b.campus || !b.name || seen.has(b.name)) continue;
      seen.add(b.name);
      this.places.push({ key: b.name, name: b.name, num: b.num, poly: b.pts, x: b.centroid.x, y: b.centroid.y, wings: b.wings });
    }
    for (const l of campus.labels) {
      if (l.building || seen.has(l.name)) continue;
      seen.add(l.name);
      this.places.push({ key: l.name, name: l.name, num: l.num, x: l.x, y: l.y, radius: 30 });
    }
    this.discovered = new Set(save.discovered || []);
    this.lastLocKey = null;
    this.locTimer = 0;
    this.renderStats();
  }

  get total() { return this.places.length; }

  renderStats() {
    const s = this.save.stats;
    const titles = ['Freshman', 'Sophomore', 'Junior', 'Senior', 'Alumni'];
    this.statCard.innerHTML = `<div class="stat-cash">$${s.cash.toLocaleString()}</div>
      <div class="stat-level">Lv ${s.level} · ${titles[s.level - 1] ?? 'Alumni'}</div>
      <div class="xpbar"><i style="width:${Math.min(100, (s.xp % 100))}%"></i></div>
      <div class="stat-disc">${this.discovered.size}/${this.total} places discovered</div>`;
  }

  toast(html, cls = '') {
    const t = el('div', 'toast ' + cls, html);
    this.toasts.appendChild(t);
    setTimeout(() => t.classList.add('out'), 3800);
    setTimeout(() => t.remove(), 4400);
  }

  flashSaved(ok = true) {
    this.saveDot.textContent = ok ? 'Saved' : 'Save failed — storage unavailable';
    this.saveDot.classList.toggle('error', !ok);
    this.saveDot.classList.remove('show'); void this.saveDot.offsetWidth; this.saveDot.classList.add('show');
  }

  where(x, y) {
    let best = null, bd = Infinity;
    for (const p of this.places) {
      // score: lower is "more here". Buildings count when you're right next to them;
      // parks/fields count anywhere inside their radius but rank below a building doorstep.
      let d;
      if (p.poly) {
        if (Math.abs(p.x - x) > 250 || Math.abs(p.y - y) > 250) continue;
        d = distToPolygon(x, y, p.poly);
        if (d > 14) continue;
      } else {
        const r = Math.hypot(p.x - x, p.y - y);
        if (r > p.radius) continue;
        d = 2 + (r / p.radius) * 10;
      }
      if (d < bd) { bd = d; best = p; }
    }
    return { place: best, dist: bd };
  }

  update(dt, player, cameraYaw) {
    this.locTimer -= dt;
    if (this.locTimer <= 0) {
      this.locTimer = 0.25;
      const x = player.mapX, y = player.mapY;
      const { place, dist } = this.where(x, y);
      const key = place?.key ?? (this.campus.boundary && pointInPolygon(x, y, this.campus.boundary) ? '__campus' : '__town');
      if (key !== this.lastLocKey) {
        this.lastLocKey = key;
        const nameEl = this.locCard.querySelector('.hud-loc-name'), subEl = this.locCard.querySelector('.hud-loc-sub');
        if (place) {
          nameEl.innerHTML = `${place.num ? `<span class="num">${place.num}</span>` : ''}${place.name}`;
          subEl.textContent = place.wings?.length ? `Includes ${place.wings.join(', ')}` : '';
        } else {
          nameEl.textContent = key === '__campus' ? 'Babson College' : 'Wellesley, MA';
          subEl.textContent = key === '__campus' ? 'Babson Park' : 'Off campus';
        }
        this.miniName.innerHTML = nameEl.innerHTML;
        this.miniName.title = nameEl.textContent;
        this.locCard.classList.remove('pulse'); void this.locCard.offsetWidth; this.locCard.classList.add('pulse');
      }
      if (place && !this.discovered.has(place.key) && dist < (place.poly ? 10 : 20)) {
        this.discovered.add(place.key);
        this.save.discovered = [...this.discovered];
        this.toast(`<div class="toast-kicker">New place discovered</div><div class="toast-title">${place.num ? `<span class="num">${place.num}</span>` : ''}${place.name}</div><div class="toast-sub">${this.discovered.size} of ${this.total} on campus</div>`, 'discover');
        this.renderStats();
      }
    }
    this.drawMinimap(player, cameraYaw);
    if (!this.bigMap.classList.contains('hidden')) this.drawBigMap(player);
  }

  drawMinimap(player, cameraYaw) {
    const c = this.miniCanvas, g = c.getContext('2d');
    const S = c.width, zoom = 1.6; // px per meter
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = MAP.land; g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(cameraYaw); // camera-forward is up
    g.scale(zoom / PX, zoom / PX);
    g.drawImage(this.map.canvas, -this.map.X(player.mapX), -this.map.Y(player.mapY));
    g.restore();
    // player arrow (relative to camera)
    // player compass heading is (π - yaw); camera-forward heading is -cameraYaw
    const rel = Math.PI - player.yaw + cameraYaw;
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(rel);
    g.fillStyle = UI.title; g.strokeStyle = UI.night; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(7, 7); g.lineTo(0, 3); g.lineTo(-7, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // north marker orbits the rim
    const n = this.mini.querySelector('.hud-mini-n');
    const a = cameraYaw - Math.PI / 2;
    const r = S / 2 - 12;
    n.style.transform = `translate(${S / 2 + Math.cos(a) * r - 9}px, ${S / 2 + Math.sin(a) * r - 9}px)`;
  }

  toggleMap(force) {
    const show = force ?? this.bigMap.classList.contains('hidden');
    this.bigMap.classList.toggle('hidden', !show);
    this.bigMap.querySelector('.bigmap-count').textContent = `${this.discovered.size}/${this.total} discovered`;
    return show;
  }

  drawBigMap(player) {
    const view = this.bigCanvas.parentElement;
    const W = view.clientWidth, H = view.clientHeight;
    if (this.bigCanvas.width !== W || this.bigCanvas.height !== H) { this.bigCanvas.width = W; this.bigCanvas.height = H; }
    const g = this.bigCanvas.getContext('2d');
    const s = Math.min(W / this.map.w, H / this.map.h);
    const ox = (W - this.map.w * s) / 2, oy = (H - this.map.h * s) / 2;
    g.fillStyle = MAP.land; g.fillRect(0, 0, W, H);
    g.drawImage(this.map.canvas, ox, oy, this.map.w * s, this.map.h * s);
    g.font = '500 11px Geist, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const R = 9.5;
    if (this.markers?.W !== W || this.markers?.H !== H) {
      const places = this.places.filter((p) => p.num);
      const anchors = places.map((p) => ({ x: ox + this.map.X(p.x) * s, y: oy + this.map.Y(p.y) * s }));
      this.markers = { W, H, places, anchors, pts: spreadMarkers(anchors, 2 * R + 2.5, W, H) };
    }
    const { places, anchors, pts } = this.markers;
    // a marker that no longer covers its building gets a line back to it
    g.strokeStyle = g.fillStyle = UI.title; g.lineWidth = 1;
    pts.forEach((m, i) => {
      const a = anchors[i];
      if (Math.hypot(m.x - a.x, m.y - a.y) <= R) return;
      g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(a.x, a.y); g.stroke();
      g.beginPath(); g.arc(a.x, a.y, 2, 0, Math.PI * 2); g.fill();
    });
    pts.forEach(({ x, y }, i) => {
      const known = this.discovered.has(places[i].key);
      g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2);
      g.fillStyle = known ? UI.glow : UI.night; g.fill();
      g.lineWidth = 1.5; g.strokeStyle = known ? UI.night : UI.title; g.stroke();
      g.fillStyle = known ? UI.night : UI.title; g.fillText(places[i].num, x, y + 0.5);
    });
    const px = ox + this.map.X(player.mapX) * s, py = oy + this.map.Y(player.mapY) * s;
    g.save(); g.translate(px, py); g.rotate(Math.PI - player.yaw);
    g.fillStyle = UI.title; g.strokeStyle = UI.night; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -12); g.lineTo(9, 9); g.lineTo(0, 4); g.lineTo(-9, 9); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}
