// Procedural canvas textures. Wall textures are greyscale-ish so per-building
// vertex colors (brick, stone, glass…) tint them. Window glass and white trim
// are painted dark/bright enough that the tint barely changes them.
import * as THREE from 'three';
import { mulberry32 } from '../map/geom.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function finish(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// running-bond brick: light mortar lines, slight per-brick value jitter
function paintBrick(g, w, h, rand, courseH = 4, brickW = 12) {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (let y = 0, row = 0; y < h; y += courseH, row++) {
    const off = row % 2 ? brickW / 2 : 0;
    for (let x = -off; x < w; x += brickW) {
      const v = 222 + Math.floor(rand() * 33);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, brickW - 1, courseH - 1);
    }
  }
  g.fillStyle = 'rgba(255,255,255,0.0)';
}

// window glass with a soft sky reflection; dark so brick tint barely shows
function paintGlass(g, x, y, w, h) {
  const grd = g.createLinearGradient(x, y, x + w * 0.4, y + h);
  grd.addColorStop(0, '#3e5367'); grd.addColorStop(0.55, '#1d2833'); grd.addColorStop(1, '#16202a');
  g.fillStyle = grd; g.fillRect(x, y, w, h);
}

// One tile = one window bay (≈3.2 m wide) × one floor (≈3.4 m tall).
// Georgian 6-over-6 sash: white frame + muntins, cast-stone sill and flat-arch lintel.
export function classicWindowTexture() {
  const S = 128;
  const [c, g] = canvas(S, S);
  paintBrick(g, S, S, mulberry32(11));
  const wx = 42, ww = 44, wy = 30, wh = 74;
  // jack-arch lintel + keystone (cream)
  g.fillStyle = '#f3ecdc'; g.fillRect(wx - 6, wy - 9, ww + 12, 8);
  g.fillStyle = '#fbf6ea'; g.fillRect(S / 2 - 5, wy - 11, 10, 11);
  // frame
  g.fillStyle = '#fbfaf6'; g.fillRect(wx - 3, wy - 2, ww + 6, wh + 4);
  paintGlass(g, wx, wy, ww, wh);
  // sashes: meeting rail + 6-over-6 muntins
  g.fillStyle = '#fbfaf6';
  g.fillRect(wx, wy + wh / 2 - 2, ww, 4);
  for (const k of [1, 2]) g.fillRect(wx + (ww * k) / 3 - 1, wy, 2, wh);
  for (const yy of [wy + wh / 4, wy + (3 * wh) / 4]) g.fillRect(wx, yy - 1, ww, 2);
  // sill
  g.fillStyle = '#ece5d4'; g.fillRect(wx - 7, wy + wh + 2, ww + 14, 6);
  return finish(c);
}

// Brick with tall modern windows (Olin, Blank Center, Hollister, Mandell…).
export function brickModernTexture() {
  const S = 128;
  const [c, g] = canvas(S, S);
  paintBrick(g, S, S, mulberry32(23));
  const wx = 14, ww = 100, wy = 22, wh = 86;
  g.fillStyle = '#f4f3ef'; g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8); // white aluminum surround
  paintGlass(g, wx, wy, ww, wh);
  g.fillStyle = '#eceeee';
  g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
  g.fillRect(wx, wy + wh * 0.3, ww, 3);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath(); g.moveTo(wx, wy); g.lineTo(wx + 34, wy); g.lineTo(wx, wy + 60); g.fill();
  g.fillStyle = '#e8e4da'; g.fillRect(0, S - 10, S, 6); // cast-stone band at the floor line
  return finish(c);
}

// Full glass curtain wall (Reynolds, Weissman Foundry).
export function modernWindowTexture() {
  const S = 128;
  const [c, g] = canvas(S, S);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  const grd = g.createLinearGradient(0, 0, 0, S);
  grd.addColorStop(0, '#8fb0c8'); grd.addColorStop(0.5, '#4d6a83'); grd.addColorStop(1, '#33475a');
  g.fillStyle = grd; g.fillRect(0, 10, S, S - 18);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.beginPath(); g.moveTo(10, 10); g.lineTo(46, 10); g.lineTo(14, S - 8); g.lineTo(0, S - 8); g.lineTo(0, 50); g.fill();
  g.fillStyle = '#e3e7ea';
  g.fillRect(0, 0, S, 10); g.fillRect(0, S - 8, S, 8); // spandrel
  g.fillRect(S / 2 - 2, 10, 4, S - 18); g.fillRect(0, 10, 3, S - 18); g.fillRect(S - 3, 10, 3, S - 18);
  return finish(c);
}
export function houseWindowTexture() {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(0,0,0,0.07)';
  for (let y = 2; y < 64; y += 5) g.fillRect(0, y, 64, 1); // clapboard
  g.fillStyle = '#f7f5ef'; g.fillRect(22, 18, 20, 28);
  g.fillStyle = '#34414c'; g.fillRect(24, 20, 16, 24);
  g.fillStyle = '#f7f5ef'; g.fillRect(31, 20, 2, 24); g.fillRect(24, 31, 16, 2);
  g.fillStyle = '#3d4a3a'; g.fillRect(16, 18, 5, 28); g.fillRect(43, 18, 5, 28); // shutters
  return finish(c);
}

// Slate / shingle courses. One tile ≈ 3 m. u runs along the eave, v up the slope.
export function roofTexture() {
  const S = 128;
  const [c, g] = canvas(S, S);
  const rand = mulberry32(5);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  for (let y = 0, row = 0; y < S; y += 8, row++) {
    for (let x = row % 2 ? -5 : 0; x < S; x += 10) {
      const v = 205 + Math.floor(rand() * 50);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, 9, 7);
    }
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, y + 7, S, 1);
  }
  return finish(c);
}

// White/grey TPO membrane with seams, for flat roofs.
export function membraneTexture() {
  const S = 128;
  const [c, g] = canvas(S, S);
  const rand = mulberry32(9);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 500; i++) {
    const v = 228 + Math.floor(rand() * 27);
    g.fillStyle = `rgba(${v},${v},${v},0.6)`;
    g.fillRect(rand() * S, rand() * S, 6, 6);
  }
  g.fillStyle = 'rgba(0,0,0,0.07)';
  for (let x = 0; x < S; x += 32) g.fillRect(x, 0, 1, S);
  return finish(c);
}

export function stripeTexture() {
  // mowing stripes for athletic fields: one tile = 2 stripes
  const [c, g] = canvas(4, 64);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 4, 64);
  g.fillStyle = '#d9e8cc'; g.fillRect(0, 0, 4, 32);
  return finish(c);
}

// Soft, tileable mottling for lawns and asphalt: big blotches + fine grain.
export function groundNoiseTexture() {
  const S = 256;
  const [c, g] = canvas(S, S);
  const rand = mulberry32(3);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, S, S);
  const blot = (x, y, r, a) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      const grd = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      grd.addColorStop(0, `rgba(${a > 0 ? '255,255,255' : '0,0,0'},${Math.abs(a)})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  };
  for (let i = 0; i < 40; i++) blot(rand() * S, rand() * S, 20 + rand() * 50, (rand() - 0.5) * 0.18);
  for (let i = 0; i < 3500; i++) {
    const v = 205 + Math.floor(rand() * 50);
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(rand() * S, rand() * S, 1.5, 1.5);
  }
  return finish(c);
}

export function globeTexture() {
  const [c, g] = canvas(1024, 512);
  const ocean = g.createLinearGradient(0, 0, 0, 512);
  ocean.addColorStop(0, '#2d6e9e'); ocean.addColorStop(0.5, '#3a86b8'); ocean.addColorStop(1, '#2d6e9e');
  g.fillStyle = ocean; g.fillRect(0, 0, 1024, 512);
  const P = (lon, lat) => [((lon + 180) / 360) * 1024, ((90 - lat) / 180) * 512];
  const land = (coords, color = '#6f9a4d') => {
    g.fillStyle = color; g.beginPath();
    coords.forEach(([lon, lat], i) => { const [x, y] = P(lon, lat); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.closePath(); g.fill();
  };
  // very simplified continents
  land([[-168, 66], [-140, 70], [-95, 72], [-75, 62], [-60, 52], [-66, 44], [-76, 35], [-81, 25], [-90, 29], [-97, 26], [-105, 20], [-87, 15], [-78, 8], [-83, 9], [-105, 22], [-117, 32], [-124, 41], [-125, 49], [-135, 58], [-152, 60], [-165, 61]]);
  land([[-50, 82], [-20, 83], [-20, 72], [-42, 60], [-55, 66], [-60, 76]], '#e9eef0');
  land([[-78, 8], [-60, 10], [-50, 0], [-35, -6], [-40, -22], [-55, -35], [-68, -55], [-75, -50], [-72, -20], [-81, -5]]);
  land([[-10, 36], [0, 43], [-9, 44], [-5, 48], [8, 54], [5, 58], [20, 70], [40, 68], [60, 70], [100, 77], [140, 72], [180, 68], [170, 60], [142, 55], [130, 42], [122, 30], [110, 20], [105, 10], [100, 14], [90, 22], [78, 8], [72, 20], [60, 25], [50, 30], [35, 36], [28, 41], [15, 38], [12, 44], [3, 42]]);
  land([[-17, 21], [-10, 35], [10, 37], [32, 31], [43, 12], [51, 11], [40, -15], [35, -25], [20, -35], [12, -18], [9, 4], [-8, 5], [-17, 14]]);
  land([[113, -22], [123, -14], [137, -12], [145, -15], [153, -27], [146, -39], [135, -35], [115, -34]]);
  land([[-180, -78], [180, -78], [180, -90], [-180, -90]], '#eef2f3');
  // graticule
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 30) { const [x] = P(lon, 0); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
  for (let lat = -60; lat <= 60; lat += 30) { const [, y] = P(0, lat); g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
  return finish(c, { repeat: false });
}
