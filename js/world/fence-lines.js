// Where the fences of the playing fields run, in map meters, for fences.js.
// Lines were read off aerial/14 and 15 (good to about 1 m); heights and the spacing of the lettering are estimates from
// the photos. Some lines stand up to 4 m further in than the real ones, to keep off roads that the map draws wider.
//
// kind: screen (dark windscreen), mesh (chain-link), rail (waist-high chain-link) or net (ball net on tall poles)
// h: height; cap: color of the top rail; bars: heights of extra cross rails; from: a net that starts above a lower fence, which is then the solid part; gates: openings [x, y, width]
export const FENCES = [
  // Tennis, general/30 and 31: screens along the woods and both ends, low rails on the side of the walk
  { field: 'tennis', kind: 'screen', h: 3, pts: [[-40.1, -63.4], [-43.3, -63.5], [-65.5, -84.3], [-66.6, -85.5], [-66.6, -89.1], [-57.3, -98.1], [-56.1, -98.1], [-56, -99.9], [-47, -108.7], [-45.8, -108.7], [-45.6, -110.2], [-36.6, -119], [-35.2, -119.1], [-35.1, -121.4], [-26.3, -130.7], [-22.5, -130.7], [-19.2, -128.6]] },
  { field: 'tennis', kind: 'screen', h: 3, pts: [[48.7, -154.7], [48.3, -157.6], [26.1, -179.8], [20.8, -180.1], [12.6, -171.1], [12.6, -169.3], [11.2, -169.2], [2.5, -160.8], [2.3, -158.9], [1.2, -158.9], [-8.1, -149.7], [-8.1, -147.3], [-9.1, -147.3], [-19.3, -137.8], [-19.2, -134.1], [-16.3, -131.7]] },
  { field: 'tennis', kind: 'mesh', h: 2.5, pts: [[-19.2, -128.6], [-16.3, -131.7]] },
  { field: 'tennis', kind: 'rail', h: 1.1, pts: [[-40.1, -63.4], [-31.1, -72.7], [-31.2, -74.1], [-29.4, -74.5], [-20.9, -83.1], [-20.9, -84.8], [-19, -85], [-10.7, -93.6], [-10.9, -96.5], [-7.8, -96.7], [0.6, -105.5], [5.3, -105.5]] },
  { field: 'tennis', kind: 'rail', h: 1.1, pts: [[8.1, -108.4], [7.6, -112.6], [16.3, -121.6], [16.2, -124.4], [19.4, -124.6], [27.8, -133.1], [27.8, -134.8], [29.5, -135], [37.8, -143.9], [37.8, -145.4], [39.6, -145.6], [48.7, -154.7]] },
  // the way in, between two short screens
  { field: 'tennis', kind: 'screen', h: 2.5, pts: [[0.6, -105.5], [0.5, -109], [-2.9, -111.8]] },
  { field: 'tennis', kind: 'screen', h: 2.5, pts: [[-0.1, -115.5], [3.4, -113], [7.6, -112.6]] },

  // Hartwell-Rogers, general/26: rails, in front of where the grandstands are, and a low screen under a net behind each goal
  { field: 'hartwell', kind: 'rail', h: 1.2, gates: [[-138.9, 166.3, 3], [-50.3, 92.5, 3]], pts: [[-94.2, 40.2], [-96.1, 37.9], [-104.3, 36.1], [-122.5, 53.2], [-163.9, 91.1], [-184.3, 109.3], [-183.6, 117.9], [-156.8, 145.7], [-137.5, 167.9], [-132.5, 168.6], [-123.2, 161.4], [-58.2, 101.8], [-51.4, 96.1], [-49.3, 88.9], [-54.1, 84.3]] },
  { field: 'hartwell', kind: 'screen', h: 1.2, color: 'green', pts: [[-94.2, 40.2], [-74, 62.5], [-54.1, 84.3]] },
  { field: 'hartwell', kind: 'net', h: 5.5, from: 1.2, bay: 8, pts: [[-86.3, 48.9], [-59.2, 78.8]] },
  { field: 'hartwell', kind: 'net', h: 5.5, from: 1.2, bay: 7.2, pts: [[-179.4, 122.3], [-156.8, 145.7], [-149.6, 154]] },

  // MacDowell, general/28
  { field: 'macdowell', kind: 'rail', h: 1.2, gates: [[-77.9, 231, 3], [-41, 109.4, 3], [4.5, 148.3, 3.5]], pts: [[-7, 135.6], [3.2, 146.6], [9.6, 155], [9.6, 158.6], [6, 163], [-22.9, 189.7], [-69, 232.3], [-76.3, 232.3], [-79.5, 229.6], [-119, 187], [-119.4, 181.6], [-117.8, 181.4], [-43, 111.2], [-39, 107.6], [-32.2, 108.6], [-27, 114.2]] },
  { field: 'macdowell', kind: 'screen', h: 1.2, pts: [[-27, 114.2], [-7, 135.6]] },
  { field: 'macdowell', kind: 'net', h: 5, from: 1.2, bay: 6, pts: [[-32.2, 108.6], [1.5, 144.8]] },

  // Isbrandtsen: neither aerial/15 nor the photos show a fence of its own; a plain rail, as the owner asked
  { field: 'isbrandtsen', kind: 'rail', h: 1.2, gates: [[14.4, 148.3, 3], [-32.2, 48, 4]], pts: [[-57.6, 71.4], [17.8, 152], [68.6, 105.1], [-6.9, 24.5], [-57.6, 71.4]] },

  // Softball, general/29: a lettered screen round the outfield, chain-link beside it and a tall backstop
  { field: 'softball', kind: 'mesh', h: 2.4, pts: [[-109.3, 6.8], [-85.7, 32.1]] },
  { field: 'softball', kind: 'screen', h: 2.4, color: 'green', pts: [[-85.7, 32.1], [-80.7, 36.4], [-72.1, 41.8], [-65, 44.6], [-59.3, 45.9], [-50.7, 44.1], [-40.7, 40], [-37.9, 37.2], [-24, 24.3]] },
  { field: 'softball', kind: 'mesh', h: 2.4, pts: [[-24, 24.3], [-13.2, 14.3]] },
  { field: 'softball', kind: 'rail', h: 1.2, gates: [[-15.5, 9.6, 3]], pts: [[-13.2, 14.3], [-18.6, 3.2], [-39.3, -19.6]] },
  { field: 'softball', kind: 'rail', h: 1.2, pts: [[-109.3, 6.8], [-93.6, -6.4], [-80, -16.8]] },
  { field: 'softball', kind: 'mesh', h: 7, bay: 2.8, color: 'pale', post: 0.14, bars: [2.3, 4.6], pts: [[-62.5, -28.1], [-59.4, -29.7], [-56.1, -30.5], [-53, -29.9], [-50, -28.6]] },

  // Govoni, general/27, on the outline of the map: lettered outfield wall, rails along the foul lines, brick wall and net behind the plate
  { field: 'govoni', kind: 'screen', h: 2.3, cap: 'yellow', pts: [[159.4, -480.7], [193.7, -470.5], [208, -467.6], [217.1, -467.6], [224.7, -470.2], [231.4, -475.5], [260.7, -525.9], [265.6, -534.9], [268.4, -541.3], [270.6, -553], [274, -570.8]] },
  { field: 'govoni', kind: 'screen', h: 1.5, cap: 'green', pts: [[140.5, -486.3], [159.4, -480.7]] },
  { field: 'govoni', kind: 'rail', h: 1.4, pts: [[141, -488.3], [163.5, -585.9]] },
  { field: 'govoni', kind: 'screen', h: 1.2, color: 'brick', cap: 'pale', pts: [[163.5, -585.9], [158, -596.2], [170.3, -604], [175.1, -594.8]] },
  { field: 'govoni', kind: 'net', h: 9.1, from: 1.2, bay: 15, pts: [[163.5, -585.9], [158, -596.2], [170.3, -604], [175.1, -594.8]] },
  { field: 'govoni', kind: 'rail', h: 1.4, gates: [[246.1, -577.6, 7]], pts: [[175.1, -594.8], [274, -570.8]] },
];

// Hard ground of the tennis courts, out to their fences, and the pale strip with the way in between the two groups
const [woodsA, woodsB, , pathA, pathB, inA, inB] = FENCES.filter((f) => f.field === 'tennis').map((f) => f.pts);
const outline = (pts) => pts.map(([x, y]) => ({ x, y }));
export const COURTS = {
  surrounds: [[...woodsA, ...[...inA].reverse(), ...pathA.slice(1, -2).reverse()], [...woodsB, ...inB, ...pathB.slice(2, -1)]].map(outline),
  strip: outline([woodsA.at(-1), inA.at(-1), inB[0], woodsB.at(-1)]),
};

// Lettering on the nearest screen of the field, centered at x, y and read from `face`. size: height of the letters
const TENNIS_A = [-35, -98], TENNIS_B = [15, -147], HARTWELL = [-118, 103], MACDOWELL = [-55, 171], SOFTBALL = [-56, -10], GOVONI = [195, -550];
export const LETTERS = [
  { field: 'tennis', text: 'HOME OF THE BEAVERS', x: -54.9, y: -74.1, size: 1.5, face: TENNIS_A },
  { field: 'tennis', text: 'BABSON', x: -41.1, y: -114.6, size: 1.5, face: TENNIS_A }, { field: 'tennis', text: 'BEAVERS', x: -51.5, y: -104.3, size: 1.5, face: TENNIS_A },
  { field: 'tennis', text: 'BABSON', x: 6.9, y: -165, size: 1.5, face: TENNIS_B }, { field: 'tennis', text: 'BEAVERS', x: -3.5, y: -154.3, size: 1.5, face: TENNIS_B },
  { field: 'tennis', text: 'BABSON BEAVERS', x: 37.2, y: -168.7, size: 1.5, face: TENNIS_B },
  { field: 'hartwell', text: 'HARTWELL-ROGERS FIELD', x: -62, y: 75.6, size: 0.75, face: HARTWELL }, { field: 'hartwell', text: 'BABSON', x: -74, y: 62.5, size: 0.75, face: HARTWELL },
  { field: 'hartwell', text: 'HOME OF THE BEAVERS', x: -86, y: 49.3, size: 0.75, face: HARTWELL },
  { field: 'macdowell', text: 'BABSON BEAVERS', x: -17, y: 125, size: 0.75, face: MACDOWELL },
  { field: 'softball', text: 'ALUMNI FIELD', x: -77, y: 38.8, size: 1.2, face: SOFTBALL }, { field: 'softball', text: 'BABSON', x: -60, y: 45.5, size: 1.4, face: SOFTBALL },
  { field: 'softball', text: 'HOME OF THE BEAVERS', x: -34, y: 33.7, size: 1.2, face: SOFTBALL },
  { field: 'govoni', text: 'GOVONI FIELD', x: 213.7, y: -467.6, size: 1.2, face: GOVONI }, { field: 'govoni', text: 'BABSON BEAVERS', x: 237.3, y: -485.6, size: 1.2, face: GOVONI },
  { field: 'govoni', text: 'HOME OF THE BEAVERS', x: 252.9, y: -512.5, size: 1.2, face: GOVONI },
  ...[[169.8, -477.6], [197.4, -469.7], [261, -526.4], [270.4, -551.6]].map(([x, y]) => ({ field: 'govoni', text: 'B', x, y, size: 1.5, face: GOVONI })),
];
