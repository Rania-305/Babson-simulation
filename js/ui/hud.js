// HUD: location card, minimap, full campus map, discovery toasts.
import { bbox, distToPolygon, pointInPolygon } from '../map/geom.js';
import { MAP, UI, renderMapImage } from './map-art.js';

export { renderMapImage }; // tests/shots.html draws it on its own

// Places named on the campus map itself, most important first; the rest are dots that show their name on hover.
// true: always above its dot (new games start right below the Globe, and the player arrow would cover the name)
const LANDMARKS = [
  ['Kerry Murphy Healey Park', 'The Globe', true], ['Reynolds Campus Center', 'Reynolds'], ['Horn Library & Babson Commons', 'Horn Library'],
  ["Trim Dining Hall & Roger's Pub", 'Trim Dining Hall'], ['Len Green Rec & Athletics Complex (LGRAC) / Webster Center', 'Webster Center'],
  ['Glavin Family Chapel', 'Chapel'], ['Olin Hall – F.W. Olin Graduate School of Business', 'Olin Hall'], ['Park Manor Central', 'Park Manor'],
  ['Babson Executive Conference Center & HELV', 'Conference Center'], ['Longfellow Health Club'], ['MacDowell Field'], ['Tennis Courts'],
  ['Woodland Hill 5', 'Woodland Hill'], ['Babson Skating Center', 'Skating Center'], ['Coleman Hall'],
];
const RESULTS = 6; // most search results shown at once

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

// Matches a canvas's backing store to its size on screen, so it stays sharp on high-density displays.
function fitCanvas(c, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), bw = Math.round(w * dpr), bh = Math.round(h * dpr);
  if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS pixels
  g.imageSmoothingQuality = 'high';
  return g;
}

// Player arrow around the origin, `r` tall from its middle to its tip, pointing up.
function drawArrow(g, r) {
  g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.75, r * 0.78); g.lineTo(0, r * 0.36); g.lineTo(-r * 0.75, r * 0.78); g.closePath();
  g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = UI.night; g.stroke();
  g.fillStyle = UI.title; g.fill();
}

// Map pin with its tip at (x, y): amber where the player will land, only an outline where they can't.
function drawPin(g, x, y, solid) {
  const r = 8, cy = y - 19;
  g.beginPath(); g.arc(x, cy, r, Math.PI * 0.86, Math.PI * 0.14); g.lineTo(x, y); g.closePath();
  g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = UI.night; g.stroke();
  g.fillStyle = solid ? UI.glow : UI.night; g.fill();
  if (!solid) { g.lineWidth = 1.5; g.strokeStyle = UI.title; g.stroke(); }
  g.beginPath(); g.arc(x, cy, 3, 0, Math.PI * 2); g.fillStyle = solid ? UI.night : UI.title; g.fill();
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const NAME_FONT = '500 13px Geist, system-ui, sans-serif';
const numbered = (num, name) => `${num ? `<span class="num">${num}</span>` : ''}${name}`;

export class HUD {
  constructor(root, campus, save) {
    this.campus = campus;
    this.save = save;
    this.map = renderMapImage(campus);
    // Set by the game, which knows about collision, the camera and input.
    this.findSpot = () => null; // (x, y, place) => landing spot, or null when there is nowhere to stand
    this.onTeleport = null;     // (spot) => moves the player there
    this.onMapToggle = null;    // (open) => takes or gives back the controls
    root.innerHTML = '';

    this.locCard = el('div', 'hud-card hud-location');
    this.locCard.innerHTML = '<div class="hud-kicker">You are at</div><div class="hud-loc-name"></div><div class="hud-loc-sub"></div>';
    this.mini = el('button', 'hud-minimap', '<canvas></canvas><span class="hud-mini-n" aria-hidden="true">N</span>');
    this.mini.type = 'button';
    this.mini.title = 'Teleport (M)';
    this.mini.setAttribute('aria-label', 'Open the campus map to teleport');
    this.mini.setAttribute('aria-keyshortcuts', 'M');
    this.miniCanvas = this.mini.querySelector('canvas');
    this.miniN = this.mini.querySelector('.hud-mini-n');
    this.teleBtn = el('button', 'hud-teleport', '<kbd>M</kbd> Teleport');
    this.teleBtn.type = 'button';
    for (const b of [this.mini, this.teleBtn]) {
      b.addEventListener('mousedown', (e) => e.preventDefault()); // never take focus, or Space would press it instead of jumping
      b.addEventListener('click', () => this.toggleMap(true));
    }
    this.toasts = el('div', 'hud-toasts');
    this.hint = el('div', 'hud-card hud-hint',
      '<b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump · <b>E</b> ride or drive · <b>Mouse</b> look (click to capture) · <b>Wheel</b> zoom · <b>M</b> teleport · <b>Esc</b> menu');
    this.saveDot = el('div', 'hud-save', 'Saved');
    this.prompt = el('div', 'hud-card hud-prompt hidden');
    this.promptText = ''; this.rideTime = 0;
    const top = el('div', 'hud-top'); // laid out together so a toast never covers the location card
    top.append(this.locCard, this.toasts);
    const side = el('div', 'hud-side'); // same for the minimap and the teleport button under it
    side.append(this.mini, this.teleBtn);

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
    this.buildMap();
    root.append(top, side, this.hint, this.saveDot, this.prompt, this.bigMap);
    setTimeout(() => this.hint.classList.add('faded'), 14000);
    this.lastLocKey = null;
    this.locTimer = 0;
  }

  buildMap() {
    this.bigMap = el('div', 'bigmap hidden');
    this.bigMap.tabIndex = -1; // holds focus on opening, so M still closes the map and Tab starts at its first control
    for (const [k, v] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-labelledby', 'bigmap-title'], ['aria-describedby', 'bigmap-how']]) this.bigMap.setAttribute(k, v);
    this.bigMap.innerHTML = `<div class="bigmap-inner">
      <div class="bigmap-head"><h2 id="bigmap-title">Where to?</h2><p id="bigmap-how">Click anywhere on the map to teleport</p>
        <div class="bigmap-find"><input class="bigmap-search" type="text" placeholder="Search for a place" aria-label="Search for a place by name or number" autocomplete="off" spellcheck="false"><ul class="bigmap-list hidden" aria-label="Search results"></ul></div>
        <button type="button" class="text-btn strong" data-close>Close <kbd>M</kbd></button></div>
      <div class="bigmap-view"><canvas></canvas><div class="bigmap-label hidden"></div>
        <div class="bigmap-pop hidden"><div class="pop-name" role="status"></div><button type="button" class="menu-item bigmap-go">Teleport</button></div></div>
      <div class="bigmap-foot"><span class="bigmap-count"></span><span>Map data © OpenStreetMap contributors</span></div></div>`;
    const $ = (s) => this.bigMap.querySelector(s);
    this.bigCanvas = $('canvas'); this.mapLabel = $('.bigmap-label');
    this.search = $('.bigmap-search'); this.list = $('.bigmap-list');
    this.pop = $('.bigmap-pop'); this.popName = $('.pop-name'); this.goBtn = $('.bigmap-go');
    this.pick = this.hover = null; // pick: { x, y, place, spot }; hover: a place

    this.rows = [...this.places].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).map((place) => {
      const li = el('li'), btn = el('button', 'bigmap-row', place.name);
      btn.type = 'button';
      btn.addEventListener('click', () => this.pickRow(place));
      btn.addEventListener('pointerenter', () => { this.hover = place; });
      btn.addEventListener('pointerleave', () => { this.hover = null; });
      btn.addEventListener('focus', () => { this.hover = place; });
      btn.addEventListener('blur', () => { this.hover = null; });
      li.append(btn);
      this.list.append(li);
      return { place, li, btn, text: `${place.num ?? ''} ${place.name} ${(place.wings ?? []).join(' ')}`.toLowerCase() };
    });
    this.noMatch = el('li', 'bigmap-none', 'No place matches');
    this.list.append(this.noMatch);
    this.search.addEventListener('input', () => this.filterRows());

    const view = this.bigCanvas;
    view.addEventListener('pointermove', (e) => {
      const at = this.mapPoint(e);
      this.hover = at?.place ?? null;
      view.style.cursor = at ? 'pointer' : 'default';
    });
    view.addEventListener('pointerleave', () => { this.hover = null; });
    view.addEventListener('click', (e) => {
      const at = this.mapPoint(e);
      if (at) this.pickAt(at.x, at.y, at.place);
    });
    view.addEventListener('dblclick', (e) => { if (this.mapPoint(e)) this.go(); }); // its first click made the pick
    this.goBtn.addEventListener('click', () => this.go());
    $('[data-close]').addEventListener('click', () => this.toggleMap(false));
  }

  get total() { return this.places.length; }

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

  // What E does here: get on the ride within reach. The keys for riding show for the first few seconds of a ride.
  // A car keeps saying how to get out whenever it stands still.
  promptRide(dt, ride, near, speed = 0) {
    this.rideTime = ride ? this.rideTime + dt : 0;
    const car = ride?.spec.car && (this.rideTime < 9 ? '<kbd>W</kbd> Gas <kbd>S</kbd> Brake, reverse <kbd>A</kbd> <kbd>D</kbd> Steer <kbd>Space</kbd> Handbrake <kbd>B</kbd> Horn <kbd>E</kbd> Get out' : speed < 0.5 ? '<kbd>E</kbd> Get out' : '');
    const text = ride?.spec.car ? car : ride ? (this.rideTime < 6 ? `<kbd>Shift</kbd> Speed up ${ride.kind === 'bike' ? '<kbd>B</kbd> Ring bell ' : ''}<kbd>E</kbd> Get off` : '') : near ? `<kbd>E</kbd> ${near.prompt}` : '';
    if (text === this.promptText) return;
    this.promptText = text;
    if (text) this.prompt.innerHTML = text;
    this.prompt.classList.toggle('hidden', !text);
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
    this.player = player;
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
          nameEl.innerHTML = numbered(place.num, place.name);
          subEl.textContent = place.wings?.length ? `Includes ${place.wings.join(', ')}` : '';
        } else {
          nameEl.textContent = key === '__campus' ? 'Babson College' : 'Wellesley, MA';
          subEl.textContent = key === '__campus' ? 'Babson Park' : 'Off campus';
        }
        this.locCard.classList.remove('pulse'); void this.locCard.offsetWidth; this.locCard.classList.add('pulse');
      }
      if (place && !this.discovered.has(place.key) && dist < (place.poly ? 10 : 20)) {
        this.discovered.add(place.key);
        this.save.discovered = [...this.discovered];
        this.toast(`<div class="toast-kicker">New place discovered</div><div class="toast-title">${numbered(place.num, place.name)}</div><div class="toast-sub">${this.discovered.size} of ${this.total} on campus</div>`, 'discover');
      }
    }
    if (this.mapOpen) this.drawBigMap(player); else this.drawMinimap(player, cameraYaw);
  }

  // After a teleport: name the new place on the next frame instead of the next check.
  refreshLocation() { this.locTimer = 0; }

  drawMinimap(player, cameraYaw) {
    const S = this.miniCanvas.clientWidth, zoom = 1.6; // CSS px per meter
    if (!S) return;
    const g = fitCanvas(this.miniCanvas, S, S);
    const k = zoom / (this.map.X(1) - this.map.X(0));
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = MAP.land; g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(cameraYaw); // camera-forward is up
    g.scale(k, k);
    g.drawImage(this.map.canvas, -this.map.X(player.mapX), -this.map.Y(player.mapY));
    g.restore();
    // player arrow (relative to camera)
    // player compass heading is (π - yaw); camera-forward heading is -cameraYaw
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(Math.PI - player.yaw + cameraYaw);
    drawArrow(g, 9);
    g.restore();
    // north marker orbits on the rim
    const a = cameraYaw - Math.PI / 2, R = this.mini.clientWidth / 2, r = R - 9;
    this.miniN.style.transform = `translate(${R + Math.cos(a) * r - 9}px, ${R + Math.sin(a) * r - 9}px)`;
  }

  // ---------- campus map ----------
  get mapOpen() { return !this.bigMap.classList.contains('hidden'); }

  toggleMap(force) {
    const show = force ?? !this.mapOpen;
    if (show === this.mapOpen) return show;
    this.bigMap.classList.toggle('hidden', !show);
    if (show) {
      this.bigMap.querySelector('.bigmap-count').textContent = `${this.discovered.size} of ${this.total} places visited`;
      this.clearSearch();
      this.setPick(null);
      this.hover = null;
      this.drawn = '';
      this.bigMap.focus();
    } else if (this.bigMap.contains(document.activeElement)) document.activeElement.blur();
    this.onMapToggle?.(show);
    return show;
  }

  // Results appear under the search box only while something is typed in it.
  filterRows() {
    const words = this.search.value.toLowerCase().split(/\s+/).filter(Boolean);
    this.shownRows = words.length ? this.rows.filter((r) => words.every((w) => r.text.includes(w))).slice(0, RESULTS) : [];
    for (const r of this.rows) r.li.hidden = !this.shownRows.includes(r);
    this.noMatch.hidden = this.shownRows.length > 0;
    this.list.classList.toggle('hidden', !words.length);
  }

  clearSearch() { this.search.value = ''; this.filterRows(); }

  pickRow(place) {
    this.clearSearch();
    this.hover = null;
    this.pickAt(place.x, place.y, place);
    (this.pick.spot ? this.goBtn : this.bigMap).focus();
  }

  // Where a mouse event is on the map: { x, y } in meters, plus the place under it. Null outside the artwork.
  mapPoint(e) {
    const f = this.fit, X0 = this.map.X(0), Y0 = this.map.Y(0);
    if (!f) return null;
    const box = this.bigCanvas.getBoundingClientRect(), mx = e.clientX - box.left, my = e.clientY - box.top;
    const px = (mx - f.ox) / f.s, py = (my - f.oy) / f.s;
    if (px < 0 || py < 0 || px > this.map.w || py > this.map.h) return null;
    const named = f.names.find((n) => mx > n.x0 && mx < n.x1 && my > n.y0 && my < n.y1);
    let place = named?.place ?? null, near = 9;
    if (!place) f.dots.forEach((p) => { const d = Math.hypot(p.x - mx, p.y - my); if (d < near) { near = d; place = p.place; } });
    if (place) return { x: place.x, y: place.y, place };
    const x = (px - X0) / (this.map.X(1) - X0), y = (py - Y0) / (this.map.Y(1) - Y0); // X and Y are linear
    return { x, y, place: this.places.find((p) => p.poly && pointInPolygon(x, y, p.poly)) ?? null }; // anywhere on a roof counts, on the side clicked
  }

  pickAt(x, y, place = null) { this.setPick({ x, y, place, spot: this.findSpot(x, y, place) }); }

  setPick(pick) {
    this.pick = pick;
    this.pop.classList.toggle('hidden', !pick);
    if (!pick) return;
    const { x, y, spot, place } = pick, near = place ? null : this.where(x, y).place;
    const onCampus = this.campus.boundary && pointInPolygon(x, y, this.campus.boundary);
    this.popName.textContent = !spot ? 'You can’t stand here. Try another spot.' : place ? place.name : near ? `Near ${near.name}` : onCampus ? 'Campus grounds' : 'Off campus';
    this.goBtn.classList.toggle('hidden', !spot);
  }

  go() { if (this.pick?.spot) this.onTeleport?.(this.pick.spot); }

  // Every key press while the map is open comes here first.
  mapKey(e) {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = document.activeElement, typing = at === this.search, row = this.shownRows.findIndex((r) => r.btn === at);
    if (e.code === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (this.search.value) { this.clearSearch(); this.search.focus(); } else if (this.pick) this.setPick(null); else this.toggleMap(false);
    } else if (e.code === 'KeyM' && !typing) {
      if (!e.repeat) this.toggleMap(false);
    } else if (e.key === 'Enter') {
      if (at?.matches('[data-close]')) return;
      e.preventDefault(); // or a focused button would be pressed as well
      if (e.repeat) return;
      // in a search, the first Enter picks the place and the next one goes there
      const target = row >= 0 ? this.shownRows[row] : typing ? this.shownRows[0] : null;
      if (target) this.pickRow(target.place);
      else if (!this.search.value.trim()) this.go();
    } else if ((typing && e.key === 'ArrowDown') || row >= 0) {
      const last = this.shownRows.length - 1;
      const to = { ArrowDown: Math.min(last, row + 1), ArrowUp: row - 1 }[e.key];
      if (to === undefined || last < 0) return;
      e.preventDefault();
      (to < 0 ? this.search : this.shownRows[to].btn).focus();
    }
  }

  // Scale and place the map for a view of this size, and decide which landmark names fit without touching each other.
  layoutMap(g, W, H) {
    // fill the view, as long as the whole campus stays in it; the outskirts may run off the edge
    const { w, h } = this.map, b = bbox(this.campus.boundary ?? this.places);
    const x0 = this.map.X(b.minX), x1 = this.map.X(b.maxX), y0 = this.map.Y(b.maxY), y1 = this.map.Y(b.minY), M = 28;
    const s = Math.max(Math.min(W / w, H / h), Math.min(Math.max(W / w, H / h), (W - M) / (x1 - x0), (H - M) / (y1 - y0)));
    const align = (size, room, mid) => (size <= room ? (room - size) / 2 : clamp(room / 2 - mid, room - size, 0));
    const ox = align(w * s, W, (x0 + x1) / 2 * s), oy = align(h * s, H, (y0 + y1) / 2 * s);
    const dots = this.places.map((place) => ({ place, x: ox + this.map.X(place.x) * s, y: oy + this.map.Y(place.y) * s }));
    const names = [];
    g.font = NAME_FONT;
    for (const [key, text = key, above] of LANDMARKS) {
      const dot = dots.find((d) => d.place.key === key);
      if (!dot) continue;
      const half = g.measureText(text).width / 2, x = clamp(dot.x, half + 6, W - half - 6);
      for (const y of above ? [dot.y - 15] : [dot.y + 15, dot.y - 15]) { // under its dot, or above it
        const box = { place: dot.place, text, x, y, x0: x - half - 4, x1: x + half + 4, y0: y - 9, y1: y + 9 };
        if (names.some((n) => box.x0 < n.x1 && box.x1 > n.x0 && box.y0 < n.y1 && box.y1 > n.y0)) continue;
        names.push(box);
        break;
      }
    }
    // a dot under a name would only smudge it
    const clear = dots.filter((d) => !names.some((n) => n.place !== d.place && d.x > n.x0 - 3 && d.x < n.x1 + 3 && d.y > n.y0 - 2 && d.y < n.y1 + 2));
    return { W, H, s, ox, oy, dots: clear, names };
  }

  drawBigMap(player) {
    const view = this.bigCanvas.parentElement, W = view.clientWidth, H = view.clientHeight;
    if (!W || !H) return;
    const { hover, pick } = this;
    // the game runs on behind the map, so only redraw when something on it changed
    const now = [W, H, window.devicePixelRatio, player.mapX.toFixed(1), player.mapY.toFixed(1), player.yaw.toFixed(2), this.discovered.size, hover?.key, pick?.x, pick?.y, pick?.place?.key].join();
    if (now === this.drawn) return;
    this.drawn = now;
    const g = fitCanvas(this.bigCanvas, W, H);
    if (this.fit?.W !== W || this.fit?.H !== H) this.fit = this.layoutMap(g, W, H);
    const { s, ox, oy, dots, names } = this.fit;
    const X = (x) => ox + this.map.X(x) * s, Y = (y) => oy + this.map.Y(y) * s;
    g.fillStyle = MAP.land; g.fillRect(0, 0, W, H);
    g.drawImage(this.map.canvas, ox, oy, this.map.w * s, this.map.h * s);
    // small dots: amber once visited
    const dot = (x, y, place, r) => {
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
      g.lineWidth = 3; g.strokeStyle = UI.night; g.stroke();
      g.fillStyle = this.discovered.has(place.key) ? UI.glow : UI.title; g.fill();
    };
    for (const d of dots) dot(d.x, d.y, d.place, 3);
    g.font = NAME_FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = UI.night; g.fillStyle = UI.title;
    for (const n of names) { g.strokeText(n.text, n.x, n.y); g.fillText(n.text, n.x, n.y); }
    const px = clamp(X(player.mapX), 14, W - 14), py = clamp(Y(player.mapY), 14, H - 14);
    g.save(); g.translate(px, py); g.rotate(Math.PI - player.yaw);
    drawArrow(g, 13);
    g.restore();
    if (hover) dot(X(hover.x), Y(hover.y), hover, 5.5);
    if (pick) {
      const x = X((pick.spot ?? pick).x), y = Y((pick.spot ?? pick).y);
      drawPin(g, x, y, !!pick.spot);
      this.float(this.pop, x, y, 34, 10, W, H);
    }
    // the pop-up already names the picked place
    const show = hover && hover !== pick?.place;
    this.mapLabel.classList.toggle('hidden', !show);
    if (show) { this.mapLabel.textContent = hover.name; this.float(this.mapLabel, X(hover.x), Y(hover.y), 12, 12, W, H); }
  }

  // Puts a box centered above (x, y), or below it when there is no room, and keeps it inside the view.
  float(box, x, y, above, below, W, H) {
    const w = box.offsetWidth, h = box.offsetHeight;
    const left = clamp(x - w / 2, 6, W - w - 6), top = y - above - h < 6 ? y + below : y - above - h;
    box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
}
