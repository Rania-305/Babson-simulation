// Shared constants. World units are meters.
// Map coordinates: x = meters east, y = meters north of ORIGIN.
// Three.js scene: X = east, Y = up, Z = south (so north is -Z).

export const ORIGIN = { lat: 42.2955, lon: -71.2665 };
export const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180); // meters per degree longitude
export const KY = 110540; // meters per degree latitude

export function project(lat, lon) {
  return { x: (lon - ORIGIN.lon) * KX, y: (lat - ORIGIN.lat) * KY };
}

export const PLAYER = {
  radius: 0.4,
  height: 1.75,
  walkSpeed: 4.6,
  sprintSpeed: 10,
  jumpVelocity: 6.2,
  gravity: 20,
  turnRate: 12,
};

// Things to ride. Speeds in m/s (the player sprints at 10); boost is the speed with Shift held.
// accel in m/s², turn in radians per second at low speed.
export const RIDES = {
  scooter: { name: 'e-scooter', cruise: 11, boost: 17, accel: 8, turn: 3.2 },
  bike: { name: 'bike', cruise: 10, boost: 15, accel: 6, turn: 2.8 },
};

// Top of the sidewalk slabs above the lawn, in meters. Stairs, terraces and hand-laid paving line up with it.
export const WALK_TOP = 0.05;

export const SAVE = {
  key: 'babsonsim.saves.v1',
  version: 1,
  slots: 3,
  autosaveSeconds: 60,
};

// Sound on/off belongs to this browser, not to a save slot, so it has its own localStorage key.
export const SOUND_KEY = 'babsonsim.sound';
export const MUSIC_KEY = 'babsonsim.music';

// Voxel world (DESIGN.md §2.1–2.2). Sizes are meters; layer counts are blocks.
export const VOXEL = {
  block: 0.5, // campus block size
  houseBlock: 1.0, // off-campus houses are simplified (DESIGN.md §4.5)
  floorBlocks: 7, // 3.5 m storey
  maxHipSteps: 12, // hip roofs stop rising after 6 m and finish in a flat deck
  jitter: 0.03, // ±3% per-block lightness variation (done in the shader)
  chunk: 64, // building meshes are merged into chunks of this size for culling
};

// Early-fall palette (fixed season).
export const PALETTE = {
  sky: 0xa9d2ee,
  fog: 0xd3e5ef,
  grass: 0x5e7a3f,
  grassCampus: 0x77984f,
  pitch: 0x5b9442,
  wood: 0x4b6634,
  wetland: 0x6a7d4a,
  water: 0x4f8fb0,
  asphalt: 0x45484d,
  parking: 0x55585d,
  footway: 0x6e7176,
  plaza: 0xc9c2b4,
  brickPaver: 0x9c5a46,
  path: 0xb59d77, // woodland trails
  concrete: 0xaaa9a4, // paved walks and outdoor steps; dark enough to stay clear of the bloom threshold
  track: 0xa1442f,
  brick: 0xa4513c,
  brickDark: 0x8a3f2e,
  modern: 0xc9ced3,
  white: 0xece6da,
  stone: 0xb9ab95,
  house: 0xd9d1c2,
  roofSlate: 0x565b63,
  roofFlat: 0xe2e2dc,
  trim: 0xf2efe8,
  glass: 0x7f9fb3,
  window: 0x668599,
  door: 0x2f3b33,
  granite: 0x8f8b84,
  kerb: 0x9b9a97,
  benchWood: 0x8a6240,
  coping: 0xd9d4c8,
  shutter: 0x2b2f2e,
  hvac: 0xb4b7ba,
  shingle: 0x6b6e72,
  cupola: 0x4f6b5e,
  babsonGreen: 0x006a4d,
  // DESIGN.md §8 tokens for the Blender art pass
  babsonGreenLt: 0x2f8f6b,
  gold: 0xf2c14e,
  slate: 0x565b63,
  grassField: 0x5e7a3f,
  paver: 0x9c5a46,
  aluminum: 0xc9ced3,
  lampGlow: 0xffc46b,
  fallRed: 0xb8432f,
  fallOrange: 0xd9822b,
  fallGold: 0xe0b040,
  pine: 0x2f5a3a,
  foliage: [0x4a7330, 0x557f35, 0x60893a, 0x41672b, 0x6e8d38, 0xc29a3a, 0xc9732e, 0xa9432e],
};
