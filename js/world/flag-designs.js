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

// A disc of radius R with a second one (radius r, dx nearer the fly) cut out of it.
function crescent(g, color, x, y, R, dx, r) {
  const a = Math.acos((R * R - r * r + dx * dx) / (2 * dx * R)), b = Math.acos((R * R - r * r - dx * dx) / (2 * dx * r));
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, R, a, TAU - a);
  g.arc(x + dx, y, r, TAU - b, b, true);
  g.fill();
}

// Five-pointed star drawn as one interlaced line.
function pentagram(g, color, width, x, y, r) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  for (let i = 0; i < 5; i++) g.lineTo(x + r * Math.cos(UP + i * TAU * 0.4), y + r * Math.sin(UP + i * TAU * 0.4));
  g.closePath();
  g.stroke();
}

// Off-center crosses on one color, each [color, center x, upright's width, bar's height].
const nordic = (ground, ...crosses) => g => {
  fill(g, ground);
  for (const [color, x, w, h] of crosses) { rect(g, color, x - w / 2, 0, w, 120); rect(g, color, 0, 60 - h / 2, 180, h); }
};

function spain(g) {
  const red = '#aa151b';
  stripes(g, [red, '#f1bf00', red], { weights: [1, 2, 1] });
  for (const x of [40, 67]) { rect(g, '#d9d9d9', x, 52, 4, 24); rect(g, red, x - 1, 62, 6, 3); } // pillars
  poly(g, red, [47, 50], [64, 50], [64, 70], [55.5, 77], [47, 70]);
  rect(g, '#ffffff', 55.5, 51.5, 7, 10);
  rect(g, '#f1bf00', 48.5, 63, 7, 7);
  poly(g, '#c8860a', [47, 48], [45, 41], [51, 44], [55.5, 38], [60, 44], [66, 41], [64, 48]);
}

function portugal(g) {
  fill(g, '#da291c');
  rect(g, '#046a38', 0, 0, 72, 120);
  g.strokeStyle = '#ffe900';
  g.lineWidth = 4;
  for (const [rx, ry] of [[25, 25], [25, 9], [9, 25]]) { g.beginPath(); g.ellipse(72, 60, rx, ry, 0, 0, TAU); g.stroke(); }
  poly(g, '#da291c', [57, 44], [87, 44], [87, 66], [72, 79], [57, 66]);
  poly(g, '#ffffff', [62, 49], [82, 49], [82, 64], [72, 73], [62, 64]);
  for (const [x, y] of [[72, 53], [66, 59], [72, 59], [78, 59], [72, 66]]) disc(g, '#002d72', x, y, 2.2);
}

function chile(g) {
  stripes(g, ['#ffffff', '#da291c']);
  rect(g, '#0032a0', 0, 0, 60, 60);
  star(g, '#ffffff', 30, 31, 16);
}

function venezuela(g) {
  stripes(g, ['#ffcc00', '#00247d', '#cf142b']);
  for (let i = 0; i < 8; i++) {
    const a = (200 + 20 * i) * Math.PI / 180;
    star(g, '#ffffff', 90 + 29 * Math.cos(a), 81 + 29 * Math.sin(a), 4.6, a);
  }
}

function panama(g) {
  const red = '#da121a', blue = '#072357';
  fill(g, '#ffffff');
  rect(g, red, 90, 0, 90, 60);
  rect(g, blue, 0, 60, 90, 60);
  star(g, blue, 45, 32, 17);
  star(g, red, 135, 92, 17);
}

function cuba(g) {
  stripes(g, ['#002a8f', '#ffffff', '#002a8f', '#ffffff', '#002a8f']);
  poly(g, '#cb1515', [0, 0], [104, 60], [0, 120]);
  star(g, '#ffffff', 35, 60, 20);
}

function stLucia(g) {
  fill(g, '#66ccff');
  poly(g, '#ffffff', [90, 10], [131, 110], [49, 110]);
  poly(g, '#000000', [90, 23], [125, 110], [55, 110]);
  poly(g, '#fcd116', [90, 60], [131, 110], [49, 110]);
}

function mexico(g) {
  stripes(g, ['#006341', '#ffffff', '#c8102e'], upright);
  const brown = '#7a4a21';
  g.strokeStyle = '#4c7a34'; // wreath
  g.lineWidth = 3.5;
  g.beginPath();
  g.arc(90, 60, 20, 0.15 * Math.PI, 0.85 * Math.PI);
  g.stroke();
  poly(g, brown, [84, 48], [89, 41], [95, 43], [97, 50], [104, 44], [108, 56], [101, 68], [92, 72], [84, 66], [76, 70], [73, 58], [79, 50], [84, 56]);
  line(g, '#4c7a34', 2.4, [79, 46], [84, 43], [80, 39], [86, 37]); // snake
  poly(g, '#3f8f7f', [80, 74], [100, 74], [96, 79], [84, 79]);
}

function ethiopia(g) {
  stripes(g, ['#078930', '#fcdd09', '#da121a']);
  disc(g, '#0f47af', 90, 60, 32);
  pentagram(g, '#fcdd09', 2.6, 90, 61, 25);
}

function tunisia(g) {
  fill(g, '#e70013');
  disc(g, '#ffffff', 90, 60, 30);
  crescent(g, '#e70013', 90, 60, 22, 6, 18);
  star(g, '#e70013', 97, 60, 12, Math.PI);
}

function algeria(g) {
  stripes(g, ['#006233', '#ffffff'], upright);
  crescent(g, '#d21034', 90, 60, 30, 7.5, 24);
  star(g, '#d21034', 103, 60, 14, Math.PI);
}

function tanzania(g) {
  fill(g, '#00a3dd');
  poly(g, '#1eb53a', [0, 0], [180, 0], [0, 120]);
  line(g, '#fcd116', 47, [-36, 144], [216, -24]);
  line(g, '#000000', 34, [-36, 144], [216, -24]);
}

function singapore(g) {
  stripes(g, ['#ee2536', '#ffffff']);
  crescent(g, '#ffffff', 36, 30, 21, 9, 21);
  for (let i = 0; i < 5; i++) star(g, '#ffffff', 55 + 10.5 * Math.cos(UP + i * TAU / 5), 30 + 10.5 * Math.sin(UP + i * TAU / 5), 4.4);
}

function malaysia(g) {
  stripes(g, Array.from({ length: 14 }, (_, i) => i % 2 ? '#ffffff' : '#cc0001'));
  rect(g, '#010066', 0, 0, 90, 120 * 8 / 14);
  crescent(g, '#ffcc00', 36, 34.3, 25, 8, 21);
  star(g, '#ffcc00', 58, 34.3, 17, UP, 14, 0.55);
}

function qatar(g) {
  fill(g, '#8a1538');
  // Nine points along the edge of the white band.
  const teeth = Array.from({ length: 19 }, (_, i) => [i % 2 ? 66 : 48, i * 120 / 18]);
  poly(g, '#ffffff', [0, 0], ...teeth, [0, 120]);
}

function jordan(g) {
  stripes(g, ['#000000', '#ffffff', '#007a3d']);
  poly(g, '#ce1126', [0, 0], [90, 60], [0, 120]);
  star(g, '#ffffff', 30, 60, 9, UP, 7, 0.45);
}

// Blue ensign: the Union Jack in the upper hoist quarter.
function ensign(g, blue) {
  fill(g, blue);
  g.save();
  g.beginPath();
  g.rect(0, 0, 90, 60);
  g.clip();
  g.scale(0.5, 0.5);
  uk(g);
  g.restore();
}

function australia(g) {
  ensign(g, '#012169');
  for (const [x, y, r] of [[45, 90, 18], [135, 100, 8.6], [113, 54, 8.6], [135, 20, 8.6], [155, 45, 8.6]]) star(g, '#ffffff', x, y, r, UP, 7, 0.45);
  star(g, '#ffffff', 144, 65, 5);
}

function newZealand(g) {
  ensign(g, '#012169');
  for (const [x, y, r] of [[135, 24, 8], [153, 48, 7], [115, 54, 8], [135, 96, 9]]) {
    star(g, '#ffffff', x, y, r + 3);
    star(g, '#c8102e', x, y, r);
  }
}

// The state arms, simplified: gold Algonquian figure and white star on a blue shield, arm and sword above, motto below.
function massachusetts(g) {
  const blue = '#1f4e9e', gold = '#e0a92e';
  fill(g, '#ffffff');
  g.fillStyle = blue;
  g.beginPath();
  g.moveTo(66, 30);
  g.lineTo(114, 30);
  g.bezierCurveTo(116, 62, 110, 80, 90, 92);
  g.bezierCurveTo(70, 80, 64, 62, 66, 30);
  g.fill();
  disc(g, gold, 90, 41, 3.6);
  poly(g, gold, [84, 46], [96, 46], [95, 57], [97, 69], [83, 69], [85, 57]);
  line(g, gold, 3.4, [87, 68], [86, 82]);
  line(g, gold, 3.4, [93, 68], [94, 82]);
  line(g, gold, 2.6, [85, 48], [78, 55], [76, 60]); // arm with the bow
  line(g, gold, 2.6, [95, 48], [102, 54], [101, 62]); // arm with the arrow, point down
  line(g, gold, 1.4, [77, 40], [73, 50], [73, 66], [77, 76]);
  line(g, gold, 1.4, [101, 54], [101, 74]);
  star(g, '#ffffff', 106, 39, 4.6);
  rect(g, blue, 78, 25, 24, 3.4); // wreath under the crest
  line(g, gold, 4.4, [84, 24], [93, 20], [90, 13]);
  line(g, '#8a8f98', 1.8, [76, 11], [106, 11]);
  // Motto ribbon, curving up around the shield's point.
  g.strokeStyle = blue;
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(47, 66);
  g.bezierCurveTo(54, 112, 126, 112, 133, 66);
  g.stroke();
  g.save();
  g.strokeStyle = gold;
  g.lineWidth = 2.6;
  g.setLineDash([3, 1.8]); // too small to read, so dashes stand in for the letters
  g.stroke();
  g.restore();
}

// White with the college's green globe-and-B mark over its name (Building-refs/photos/16/04).
function babson(g) {
  const green = '#14534a';
  fill(g, '#ffffff');
  disc(g, green, 90, 40, 23);
  g.save();
  g.clip(); // still the disc's path
  rect(g, '#ffffff', 66, 16, 22, 48);
  g.strokeStyle = green;
  g.lineWidth = 2;
  for (const rx of [10, 22]) { // meridians
    g.beginPath();
    g.ellipse(90, 40, rx, 22, 0, 0, TAU);
    g.stroke();
  }
  for (const y of [29, 40, 51]) line(g, green, 2, [66, y], [88, y]);
  g.restore();
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#ffffff';
  g.font = 'bold 36px Georgia, "Times New Roman", serif';
  g.fillText('B', 97, 53);
  g.fillStyle = '#22282b';
  g.font = '36px Georgia, "Times New Roman", serif';
  g.fillText('BABSON', 90, 99, 156);
  g.restore();
}

const flat = (colors, opts) => g => stripes(g, colors, opts);
const upright = { vertical: true };

// The owner asked for the first four and the last two by name. flags.js decides which fly at the front.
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
  ['ireland', 'Ireland', flat(['#169b62', '#ffffff', '#ff883e'], upright)],
  ['belgium', 'Belgium', flat(['#000000', '#fdda24', '#ef3340'], upright)],
  ['netherlands', 'Netherlands', flat(['#ae1c28', '#ffffff', '#21468b'])],
  ['austria', 'Austria', flat(['#ef3340', '#ffffff', '#ef3340'])],
  ['poland', 'Poland', flat(['#ffffff', '#dc143c'])],
  ['denmark', 'Denmark', nordic('#c8102e', ['#ffffff', 68, 19, 17])],
  ['norway', 'Norway', nordic('#ba0c2f', ['#ffffff', 65.5, 33, 30], ['#00205b', 65.5, 16.5, 15])],
  ['finland', 'Finland', nordic('#ffffff', ['#002f6c', 65, 30, 32.7])],
  ['iceland', 'Iceland', nordic('#02529c', ['#ffffff', 65, 29, 27], ['#dc1e35', 65, 14.5, 13.5])],
  ['spain', 'Spain', spain],
  ['portugal', 'Portugal', portugal],
  ['estonia', 'Estonia', flat(['#0072ce', '#000000', '#ffffff'])],
  ['czechia', 'Czechia', g => { stripes(g, ['#ffffff', '#d7141a']); poly(g, '#11457e', [0, 0], [90, 60], [0, 120]); }],
  ['chile', 'Chile', chile],
  ['peru', 'Peru', flat(['#d91023', '#ffffff', '#d91023'], upright)],
  ['bolivia', 'Bolivia', flat(['#d52b1e', '#f9e300', '#007934'])],
  ['venezuela', 'Venezuela', venezuela],
  ['panama', 'Panama', panama],
  ['costarica', 'Costa Rica', flat(['#002b7f', '#ffffff', '#ce1126', '#ffffff', '#002b7f'], { weights: [1, 1, 2, 1, 1] })],
  ['cuba', 'Cuba', cuba],
  ['bahamas', 'The Bahamas', g => { stripes(g, ['#00778b', '#ffc72c', '#00778b']); poly(g, '#000000', [0, 0], [104, 60], [0, 120]); }],
  ['stlucia', 'Saint Lucia', stLucia],
  ['suriname', 'Suriname', g => { stripes(g, ['#377e3f', '#ffffff', '#b40a2d', '#ffffff', '#377e3f'], { weights: [2, 1, 4, 1, 2] }); star(g, '#ecc81d', 90, 62, 23); }],
  ['mexico', 'Mexico', mexico],
  ['senegal', 'Senegal', g => { stripes(g, ['#00853f', '#fdef42', '#e31b23'], upright); star(g, '#00853f', 90, 62, 20); }],
  ['cameroon', 'Cameroon', g => { stripes(g, ['#007a5e', '#ce1126', '#fcd116'], upright); star(g, '#fcd116', 90, 62, 18); }],
  ['ethiopia', 'Ethiopia', ethiopia],
  ['morocco', 'Morocco', g => { fill(g, '#c1272d'); pentagram(g, '#006233', 5, 90, 63, 29); }],
  ['tunisia', 'Tunisia', tunisia],
  ['algeria', 'Algeria', algeria],
  ['botswana', 'Botswana', flat(['#75aadb', '#ffffff', '#000000', '#ffffff', '#75aadb'], { weights: [9, 1, 4, 1, 9] })],
  ['tanzania', 'Tanzania', tanzania],
  ['madagascar', 'Madagascar', g => { stripes(g, ['#fc3d32', '#007e3a']); rect(g, '#ffffff', 0, 0, 60, 120); }],
  ['somalia', 'Somalia', g => { fill(g, '#4189dd'); star(g, '#ffffff', 90, 63, 29); }],
  ['thailand', 'Thailand', flat(['#a51931', '#f4f5f8', '#2d2a4a', '#f4f5f8', '#a51931'], { weights: [1, 1, 2, 1, 1] })],
  ['singapore', 'Singapore', singapore],
  ['malaysia', 'Malaysia', malaysia],
  ['laos', 'Laos', g => { stripes(g, ['#ce1126', '#002868', '#ce1126'], { weights: [1, 2, 1] }); disc(g, '#ffffff', 90, 60, 24); }],
  ['qatar', 'Qatar', qatar],
  ['uae', 'United Arab Emirates', g => { stripes(g, ['#00732f', '#ffffff', '#000000']); rect(g, '#ff0000', 0, 0, 45, 120); }],
  ['kuwait', 'Kuwait', g => { stripes(g, ['#007a3d', '#ffffff', '#ce1126']); poly(g, '#000000', [0, 0], [45, 40], [45, 80], [0, 120]); }],
  ['jordan', 'Jordan', jordan],
  ['australia', 'Australia', australia],
  ['newzealand', 'New Zealand', newZealand],
  ['massachusetts', 'Massachusetts', massachusetts],
  ['babson', 'Babson College', babson],
].map(([id, name, paint]) => ({
  id, name,
  draw(g, w, h) {
    g.save();
    g.scale(w / 180, h / 120);
    paint(g);
    g.restore();
  },
}));
