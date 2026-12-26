// National flags for the Globe Park poles, drawn with Canvas 2D.
// Every painter works in a 180 x 120 space (3:2): hoist at x = 0, top at y = 0.
const TAU = Math.PI * 2, UP = -Math.PI / 2;

function rect(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

const fill = (g, color) => rect(g, color, 0, 0, 180, 120);

// Bands from the top down, or from the hoist out; weights default to equal.
function stripes(g, colors, { vertical = false, weights = colors.map(() => 1) } = {}) {
  const unit = (vertical ? 180 : 120) / weights.reduce((a, b) => a + b);
  let at = 0;
  colors.forEach((color, i) => {
    const size = weights[i] * unit;
    if (vertical) rect(g, color, at, 0, size, 120);
    else rect(g, color, 0, at, 180, size);
    at += size;
  });
}

function disc(g, color, x, y, r) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function poly(g, color, ...pts) {
  g.fillStyle = color;
  g.beginPath();
  for (const [x, y] of pts) g.lineTo(x, y);
  g.closePath();
  g.fill();
}

function line(g, color, width, ...pts) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.stroke();
}

// dir is where the first point aims; 0.382 is the inner radius of a true pentagram.
function star(g, color, x, y, r, dir = UP, points = 5, inner = 0.382) {
  poly(g, color, ...Array.from({ length: points * 2 }, (_, i) => {
    const a = dir + i * Math.PI / points, d = i % 2 ? r * inner : r;
    return [x + d * Math.cos(a), y + d * Math.sin(a)];
  }));
}

function usa(g) {
  const s = 120 / 13;
  stripes(g, Array.from({ length: 13 }, (_, i) => i % 2 ? '#ffffff' : '#b31942'));
  rect(g, '#0a3161', 0, 0, 72, 7 * s);
  // Nine rows on an 11-column lattice, every other node filled: 6, 5, 6 ... = 50.
  for (let r = 0; r < 9; r++) for (let c = r % 2; c < 11; c += 2) {
    star(g, '#ffffff', 72 * (c + 1) / 12, 7 * s * (r + 1) / 10, 3.7);
  }
}

function guyana(g) {
  fill(g, '#009e49');
  // Each inner triangle keeps its parent's slopes, so the edging stays even.
  poly(g, '#ffffff', [0, 0], [180, 60], [0, 120]);
  poly(g, '#fcd116', [0, 5], [165, 60], [0, 115]);
  poly(g, '#000000', [0, 0], [90, 60], [0, 120]);
  poly(g, '#ce1126', [0, 6.5], [80.25, 60], [0, 113.5]);
}

function india(g) {
  const navy = '#06038d';
  stripes(g, ['#ff671f', '#ffffff', '#046a38']);
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24;
    line(g, navy, 0.9, [90, 60], [90 + 16 * Math.cos(a), 60 + 16 * Math.sin(a)]);
  }
  g.lineWidth = 2;
  g.beginPath();
  g.arc(90, 60, 16.5, 0, TAU);
  g.stroke();
  disc(g, navy, 90, 60, 3);
}

function pakistan(g) {
  const green = '#01411c';
  fill(g, green);
  rect(g, '#ffffff', 0, 0, 45, 120);
  // Crescent and star share the green field's diagonal to the upper fly corner.
  const dir = Math.atan2(-120, 135), along = d => [112.5 + d * Math.cos(dir), 60 + d * Math.sin(dir)];
  disc(g, '#ffffff', ...along(0), 36);
  disc(g, green, ...along(12.3), 33);
  star(g, '#ffffff', ...along(26), 12, dir);
}

// Right half of the maple leaf, top to stem, measured from the centre; scaled to clear the red bars.
const LEAF = [[0, -2000], [359, -1321], [450, -1294], [777, -1483], [573, -431], [684, -374], [1107, -828], [1212, -581],
  [1285, -543], [1827, -658], [1641, -86], [1675, -7], [1887, 92], [946, 854], [926, 927], [1042, 1247], [156, 1069], [45, 1167], [90, 2030]];

function canada(g) {
  stripes(g, ['#d80621', '#ffffff', '#d80621'], { vertical: true, weights: [1, 2, 1] });
  const half = LEAF.map(([x, y]) => [x / 48, y / 48]);
  poly(g, '#d80621', ...half.map(([x, y]) => [90 + x, 60 + y]), ...half.reverse().map(([x, y]) => [90 - x, 60 + y]));
}

function uk(g) {
  fill(g, '#012169');
  line(g, '#ffffff', 24, [-18, -12], [198, 132]);
  line(g, '#ffffff', 24, [-18, 132], [198, -12]);
  // The red saltire is counterchanged: each arm sits on the anticlockwise side of its diagonal.
  for (const [dx, dy] of [[-90, -60], [90, -60], [90, 60], [-90, 60]]) {
    const k = 4 / Math.hypot(dx, dy), x = 90 + dy * k, y = 60 - dx * k;
    line(g, '#c8102e', 8, [x, y], [x + dx * 1.2, y + dy * 1.2]);
  }
  rect(g, '#ffffff', 70, 0, 40, 120);
  rect(g, '#ffffff', 0, 40, 180, 40);
  rect(g, '#c8102e', 78, 0, 24, 120);
  rect(g, '#c8102e', 0, 48, 180, 24);
}

function brazil(g) {
  fill(g, '#009739');
  poly(g, '#fedd00', [14.6, 60], [90, 14.6], [165.4, 60], [90, 105.4]);
  disc(g, '#012169', 90, 60, 30);
  g.save();
  g.clip(); // still the disc's path
  g.strokeStyle = '#ffffff';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(72.9, 120, 70.7, 0, TAU);
  g.stroke();
  g.restore();
  for (const [x, y, r] of [[96, 41, 2], [67, 60, 2.2], [74, 70, 1.7], [82, 63, 1.5], [90, 67, 2], [90, 80, 2],
    [84, 74, 1.6], [96, 73, 1.6], [104, 68, 1.8], [109, 74, 2], [102, 80, 1.7], [76, 79, 1.6]]) star(g, '#ffffff', x, y, r);
}

function jamaica(g) {
  fill(g, '#009b3a');
  poly(g, '#000000', [0, 0], [90, 60], [0, 120]);
  poly(g, '#000000', [180, 0], [90, 60], [180, 120]);
  line(g, '#fed100', 20, [-18, -12], [198, 132]);
  line(g, '#fed100', 20, [-18, 132], [198, -12]);
}

function trinidad(g) {
  fill(g, '#da1a35');
  poly(g, '#ffffff', [0, 0], [52, 0], [180, 120], [128, 120]);
  poly(g, '#000000', [8.7, 0], [43.3, 0], [171.3, 120], [136.7, 120]);
}

function argentina(g) {
  stripes(g, ['#6cace4', '#ffffff', '#6cace4']);
  star(g, '#f6b40e', 90, 60, 17, UP, 16, 0.55);
  disc(g, '#85340a', 90, 60, 8.2);
  disc(g, '#f6b40e', 90, 60, 7.2);
}

function greece(g) {
  const s = 120 / 9, blue = '#0d5eaf';
  stripes(g, Array.from({ length: 9 }, (_, i) => i % 2 ? '#ffffff' : blue));
  rect(g, blue, 0, 0, 5 * s, 5 * s);
  rect(g, '#ffffff', 2 * s, 0, s, 5 * s);
  rect(g, '#ffffff', 0, 2 * s, 5 * s, s);
}

function turkey(g) {
  const red = '#e30a17';
  fill(g, red);
  disc(g, '#ffffff', 60, 60, 30);
  disc(g, red, 67.5, 60, 24);
  star(g, '#ffffff', 98.5, 60, 15, Math.PI);
}

function southAfrica(g) {
  stripes(g, ['#e03c31', '#001489']);
  for (const [color, width] of [['#ffffff', 40], ['#007749', 24]]) {
    line(g, color, width, [-30, -20], [90, 60], [-30, 140]);
    line(g, color, width, [90, 60], [180, 60]);
  }
  // Triangle edges run parallel to the Y's arms: gold starts at the green, black 8 further in.
  poly(g, '#ffb81c', [0, 14.4], [68.4, 60], [0, 105.6]);
  poly(g, '#000000', [0, 24], [54, 60], [0, 96]);
}

function ghana(g) {
  stripes(g, ['#ce1126', '#fcd116', '#006b3f']);
  star(g, '#000000', 90, 62, 21);
}

function kenya(g) {
  stripes(g, ['#000000', '#ffffff', '#bb0000', '#ffffff', '#006600'], { weights: [6, 1, 6, 1, 6] });
  // Pointed oval centred at (x, 60), for the shield and its markings.
  function lens(color, x, rx, ry, y = 60) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y - ry);
    g.quadraticCurveTo(x + rx * 2, y, x, y + ry);
    g.quadraticCurveTo(x - rx * 2, y, x, y - ry);
    g.fill();
  }
  for (const s of [-1, 1]) {
    line(g, '#ffffff', 2.6, [90 - s * 27, 106], [90 + s * 25, 18]);
    poly(g, '#ffffff', [90 + s * 30, 9.5], [90 + s * 27.5, 24], [90 + s * 21, 20]);
  }
  lens('#bb0000', 90, 19, 43);
  g.save();
  g.clip(); // side panels stay inside the shield
  for (const s of [-1, 1]) {
    lens('#ffffff', 90 + s * 20, 13, 46);
    lens('#000000', 90 + s * 20, 11, 44);
  }
  g.restore();
  lens('#ffffff', 90, 3.6, 13);
  lens('#ffffff', 90, 1.8, 9, 34);
  lens('#ffffff', 90, 1.8, 9, 86);
}

function china(g) {
  fill(g, '#ee1c25');
  star(g, '#ffff00', 30, 30, 18);
  // Each small star aims a point at the big one's centre.
  for (const [x, y] of [[60, 12], [72, 24], [72, 42], [60, 54]]) star(g, '#ffff00', x, y, 6, Math.atan2(30 - y, 30 - x));
}

function southKorea(g) {
  const red = '#cd2e3a', blue = '#0047a0', tilt = Math.atan2(120, 180);
  fill(g, '#ffffff');
  g.save();
  g.translate(90, 60);
  g.save();
  g.rotate(tilt);
  disc(g, blue, 0, 0, 30);
  g.fillStyle = red;
  g.beginPath();
  g.arc(0, 0, 30, Math.PI, TAU);
  g.fill();
  disc(g, red, -15, 0, 15);
  disc(g, blue, 15, 0, 15);
  g.restore();
  // Trigrams along the diagonals; 1 is a whole bar, 0 a broken one.
  for (const [angle, bars] of [[tilt + Math.PI, [1, 1, 1]], [-tilt, [0, 1, 0]], [tilt, [0, 0, 0]], [Math.PI - tilt, [1, 0, 1]]]) {
    g.save();
    g.rotate(angle);
    bars.forEach((whole, i) => {
      rect(g, '#000000', 45 + i * 7.5, -15, 5, 30);
      if (!whole) rect(g, '#ffffff', 44.5 + i * 7.5, -1.25, 6, 2.5);
    });
    g.restore();
  }
  g.restore();
}

function philippines(g) {
  const gold = '#fcd116';
  stripes(g, ['#0038a8', '#ce1126']);
  poly(g, '#ffffff', [0, 0], [104, 60], [0, 120]);
  const cx = 34.6;
  // Eight sheaves of three rays, the middle one longest.
  for (let i = 0; i < 8; i++) for (const [off, r] of [[-0.17, 20], [0, 23], [0.17, 20]]) {
    const a = i * TAU / 8 + off;
    line(g, gold, 2, [cx, 60], [cx + r * Math.cos(a), 60 + r * Math.sin(a)]);
  }
  disc(g, gold, cx, 60, 11.5);
  for (const [x, y] of [[9, 15.6], [86, 60], [9, 104.4]]) star(g, gold, x, y, 6.5, Math.atan2(y - 60, x - cx));
}

const flat = (colors, opts) => g => stripes(g, colors, opts);
const upright = { vertical: true };

// The first four were asked for by name; the USA flies at the front.
export const FLAGS = [
  ['usa', 'United States', usa],
  ['guyana', 'Guyana', guyana],
  ['india', 'India', india],
  ['pakistan', 'Pakistan', pakistan],
  ['canada', 'Canada', canada],
  ['uk', 'United Kingdom', uk],
  ['japan', 'Japan', g => { fill(g, '#ffffff'); disc(g, '#bc002d', 90, 60, 36); }],
  ['germany', 'Germany', flat(['#000000', '#dd0000', '#ffce00'])],
  ['france', 'France', flat(['#000091', '#ffffff', '#e1000f'], upright)],
  ['italy', 'Italy', flat(['#008c45', '#f4f5f0', '#cd212a'], upright)],
  ['brazil', 'Brazil', brazil],
  ['jamaica', 'Jamaica', jamaica],
  ['trinidad', 'Trinidad and Tobago', trinidad],
  ['colombia', 'Colombia', flat(['#ffcd00', '#003087', '#c8102e'], { weights: [2, 1, 1] })],
  ['argentina', 'Argentina', argentina],
  ['greece', 'Greece', greece],
  ['turkey', 'Turkey', turkey],
  ['southafrica', 'South Africa', southAfrica],
  ['ghana', 'Ghana', ghana],
  ['nigeria', 'Nigeria', flat(['#008753', '#ffffff', '#008753'], upright)],
  ['kenya', 'Kenya', kenya],
  ['china', 'China', china],
  ['southkorea', 'South Korea', southKorea],
  ['vietnam', 'Vietnam', g => { fill(g, '#da251d'); star(g, '#ffff00', 90, 62, 36); }],
  ['philippines', 'Philippines', philippines],
  ['bangladesh', 'Bangladesh', g => { fill(g, '#006a4e'); disc(g, '#f42a41', 81, 60, 40); }],
  ['sweden', 'Sweden', g => { fill(g, '#006aa7'); rect(g, '#fecc02', 56, 0, 24, 120); rect(g, '#fecc02', 0, 48, 180, 24); }],
  ['switzerland', 'Switzerland', g => { fill(g, '#da291c'); rect(g, '#ffffff', 78.75, 22.5, 22.5, 75); rect(g, '#ffffff', 52.5, 48.75, 75, 22.5); }],
  ['ukraine', 'Ukraine', flat(['#0057b7', '#ffd700'])],
].map(([id, name, paint]) => ({
  id, name,
  draw(g, w, h) {
    g.save();
    g.scale(w / 180, h / 120);
    paint(g);
    g.restore();
  },
}));
