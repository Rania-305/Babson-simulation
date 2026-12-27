// The ground: terrain, land-use areas (lawns, woods, fields, parking), roads and paths,
// plus the "ground field": map-wide textures that tell the ground, grass, tree and
// lamp shaders what kind of ground is where and how much lamp light falls on it.
// Raised parts (walks, kerbs, stairs) come from pavement.js; drape.js fits everything to the terrain.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { bbox, distToSegment, ensureCCW, pointInPolygon, segmentIntersectT } from '../map/geom.js';
import { TERRAIN_GLSL } from '../map/terrain.js';
import { Surface, edged } from './drape.js';
import { KERB_WIDTH, ROAD_LIFT, centerLine, halfDisc, isGlobePlaza, isPlaza, pavement, smoothLine, walkLine } from './pavement.js';
import { stripeTexture } from './textures.js';
import { daylight } from './daylight.js';
import { COURTS } from './fence-lines.js';
import { reflectPond } from './pond.js';

export { isPlaza, smoothLine, walkLine } from './pavement.js';

// Drawing order of the layers, bottom to top. y is meters above the terrain; polygon offset (material())
// separates the layers at long range, where a few centimeters fall below depth precision.
// The last four have real height, set in pavement.js. They get no slope-dependent offset, which would pull their
// steep sides in front of the tops.
const LAYER = {
  water: { y: 0.008, order: 1 }, track: { y: 0.009, order: 2 }, court: { y: 0.0095, order: 2.5 }, pitch: { y: 0.01, order: 3 }, line: { y: 0.013, order: 4 },
  parking: { y: 0.016, order: 5 }, path: { y: 0.021, order: 6 }, road: { y: ROAD_LIFT, order: 7 }, mark: { y: 0.029, order: 8 }, symbol: { y: 0.033, order: 8.5 },
  walk: { order: 9 }, plaza: { order: 10 }, steps: { order: 11 }, kerb: { order: 12 },
};
const GLOBE_PLAZA = 11.5; // radius kept free of grass around the Globe if the map has no plaza there

// ---- shared field textures ----

const MASK_RES = 0.5, LAND_RES = 2; // meters per texel
const FIELDS = new WeakMap();

export function groundField(campus) {
  let f = FIELDS.get(campus);
  if (f) return f;
  const b = campus.bounds, w = b.maxX - b.minX, h = b.maxY - b.minY;

  // Canvas 2D is the fastest polygon rasterizer available; row 0 is minY so texture v follows map y.
  const layer = (res, paint) => {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w / res); c.height = Math.ceil(h / res);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.setTransform(c.width / w, 0, 0, c.height / h, (-b.minX * c.width) / w, (-b.minY * c.height) / h);
    g.lineJoin = g.lineCap = 'round';
    paint(g);
    return { w: c.width, h: c.height, px: g.getImageData(0, 0, c.width, c.height).data };
  };
  const trace = (g, pts, close) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    if (close) g.closePath();
  };
  const fill = (g, pts, grow = 0) => { trace(g, pts, true); g.fill('evenodd'); if (grow) { g.lineWidth = grow * 2; g.stroke(); } };

  const m = layer(MASK_RES, (g) => {
    g.fillStyle = '#fff'; g.fillRect(b.minX, b.minY, w, h);
    g.fillStyle = g.strokeStyle = '#000';
    for (const a of campus.areas) if (/^(pitch|parking|water|track)$/.test(a.kind)) fill(g, a.pts, 0.3);
    for (const pts of [...COURTS.surrounds, COURTS.strip]) fill(g, pts);
    for (const o of campus.buildings) fill(g, o.pts, 0.4);
    for (const r of campus.roads) {
      if (isPlaza(r)) { fill(g, r.pts, 0.4); continue; }
      trace(g, centerLine(r)); g.lineWidth = r.width + (r.kind === 'road' ? KERB_WIDTH * 2 + 0.4 : 0.5); g.stroke();
    }
    for (const s of campus.streams) { trace(g, smoothLine(s.pts, 6)); g.lineWidth = s.width + 0.5; g.stroke(); }
    if (campus.globe && !campus.roads.some((r) => isGlobePlaza(campus, r))) { g.beginPath(); g.arc(campus.globe.x, campus.globe.y, GLOBE_PLAZA, 0, 7); g.fill(); }
  });
  const mask = new Uint8Array(m.w * m.h);
  for (let i = 0; i < mask.length; i++) mask[i] = m.px[i * 4];

  // land: R = kept campus lawn, G = woodland floor, B = lamp light (painted by lamps.js), A = wetland
  const soft = (kind, blur) => layer(LAND_RES, (g) => {
    g.fillStyle = '#000'; g.fillRect(b.minX, b.minY, w, h);
    g.filter = `blur(${blur}px)`;
    g.fillStyle = '#fff';
    if (kind === 'lawn') { if (campus.boundary) fill(g, campus.boundary); else g.fillRect(b.minX, b.minY, w, h); }
    else for (const a of campus.areas) if (a.kind === kind) fill(g, a.pts);
  });
  const lawn = soft('lawn', 5), wood = soft('wood', 2), wet = soft('wetland', 2);
  const land = new Uint8Array(lawn.w * lawn.h * 4);
  for (let i = 0; i < land.length; i += 4) { land[i] = lawn.px[i]; land[i + 1] = wood.px[i]; land[i + 3] = wet.px[i]; }

  const tex = (data, tw, th, format) => {
    const t = new THREE.DataTexture(data, tw, th, format);
    t.magFilter = t.minFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const maskTex = tex(mask, m.w, m.h, THREE.RedFormat), landTex = tex(land, lawn.w, lawn.h, THREE.RGBAFormat);
  f = {
    uniforms: {
      uSunDir: daylight.sunDir, uSunUp: daylight.sunUp, uHorizon: daylight.horizon,
      ...campus.terrain.uniforms,
      uGMask: { value: maskTex }, uGLand: { value: landTex },
      uGRect: { value: new THREE.Vector4(b.minX, b.minY, w, h) },
      uGTime: { value: 0 }, uLampGlow: daylight.lampGlow, uLampColor: { value: new THREE.Color(PALETTE.lampGlow) },
    },
    // 1 = open grass, 0 = path, road, water, building…
    grassAt(x, y) {
      const i = Math.floor((x - b.minX) / MASK_RES), j = Math.floor((y - b.minY) / MASK_RES);
      return i < 0 || j < 0 || i >= m.w || j >= m.h ? 0 : mask[j * m.w + i] / 255;
    },
    // Height of the walkable surface (scene y), including raised walks, kerbs and stair treads.
    surfaceAt: (x, y) => pavement(campus).surfaceAt(x, y),
    // Adds a soft round pool of lamp light to the ground around (x, y).
    addPool(x, y, r) {
      const cx = (x - b.minX) / LAND_RES, cy = (y - b.minY) / LAND_RES, R = r / LAND_RES;
      for (let j = Math.max(0, Math.floor(cy - R)); j <= Math.min(lawn.h - 1, cy + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(lawn.w - 1, cx + R); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / R;
        if (d >= 1) continue;
        const k = (j * lawn.w + i) * 4 + 2;
        land[k] = Math.min(255, land[k] + 230 * (1 - d * d) ** 2);
      }
      landTex.needsUpdate = true;
    },
  };
  FIELDS.set(campus, f);
  return f;
}

// ---- shared shader code ----

// map = vec2(x east, y north) in meters
export const FIELD_GLSL = /* glsl */ `${TERRAIN_GLSL}
uniform vec3 uSunDir, uHorizon;
uniform float uSunUp;
uniform sampler2D uGMask; uniform sampler2D uGLand; uniform vec4 uGRect; uniform float uGTime; uniform float uLampGlow; uniform vec3 uLampColor;
float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 gUv(vec2 map) { return (map - uGRect.xy) / uGRect.zw; }
vec4 gLand(vec2 map) {
  vec2 uv = gUv(map); vec4 l = texture2D(uGLand, uv);
  vec2 o = max(vec2(0.0), abs(uv - 0.5) - 0.5) * uGRect.zw; // fade out past the mapped area
  return l * (1.0 - smoothstep(0.0, 40.0, max(o.x, o.y)));
}
// capped so that lit ground stays below the bloom threshold (0.85) and only the lanterns glow
vec3 lampLight(vec3 albedo, float pool) { return min(albedo * uLampColor * pool * 1.5, vec3(0.62)) * uLampGlow; }
`;

const v3 = (hex) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };

// Grass color at a map position; shared by the ground plane and the tufts so they blend.
export const GRASS_GLSL = /* glsl */ `
vec3 grassColor(vec2 map, vec4 land) {
  float big = gNoise(map / 17.0), mid = gNoise(map / 4.3 + 40.0);
  vec3 c = mix(${v3(PALETTE.grassField)}, ${v3(PALETTE.grassCampus)}, land.r);
  c = mix(c, ${v3(PALETTE.wetland)}, land.a * 0.8);
  c = mix(c, ${v3(PALETTE.wood)}, land.g * 0.9);
  c *= 0.80 + 0.26 * big + 0.16 * mid;
  return mix(c, c * vec3(1.16, 1.03, 0.72), smoothstep(0.5, 0.95, mid) * (0.65 - 0.35 * land.r)); // dry patches
}
`;

// Lambert material whose base color comes from a GLSL snippet with `map` (position) and `land` in scope.
function groundMaterial(field, colorGLSL, layer, extra = {}) {
  const off = layer ? { polygonOffset: true, polygonOffsetFactor: layer.y ? -0.1 * layer.order : 0, polygonOffsetUnits: -4 * layer.order } : {};
  const mat = new THREE.MeshLambertMaterial({ ...off, ...extra });
  const walk = /vWalk/.test(colorGLSL); // vWalk = the aWalk attribute: meters along the walk, and a number per walk
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vMap;${walk ? '\nattribute vec2 aWalk; varying vec2 vWalk;' : ''}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 gw = modelMatrix * vec4(transformed, 1.0); vMap = vec2(gw.x, -gw.z);' + (walk ? ' vWalk = aWalk;' : ''));
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vMap;${walk ? ' varying vec2 vWalk;' : ''}\n${FIELD_GLSL}\n${GRASS_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 map = vMap; vec4 land = gLand(map);
        float fine = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition)); // small detail fades out before it can shimmer
        ${colorGLSL}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight(diffuseColor.rgb, land.b);');
    if ([GLSL_ASPHALT, GLSL_PAVER, GLSL_CONCRETE].includes(colorGLSL)) {
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 eye = normalize(vViewPosition);
        float grazing = 1.0 - clamp(abs(dot(normal, eye)), 0.0, 1.0);
        float sheen = grazing * grazing * grazing;
        outgoingLight += uHorizon * sheen * 0.046 * (0.6 + 0.4 * land.r);
        #include <opaque_fragment>`);
    }
  };
  mat.customProgramCacheKey = () => 'ground:' + colorGLSL;
  return mat;
}

// The mask runs from 1 (open grass) to 0 (paved) just outside every edge: a slightly darker rim there settles the edge into the lawn.
const GLSL_BASE = `diffuseColor.rgb = grassColor(map, land); diffuseColor.rgb *= 1.0 - 0.10 * fine * gNoise(map * vec2(6.0, 4.0));
  vec2 muv = gUv(map), min01 = step(abs(muv - 0.5), vec2(0.5));
  diffuseColor.rgb *= 1.0 - 0.16 * min01.x * min01.y * (1.0 - smoothstep(0.45, 0.8, texture2D(uGMask, muv).r));`;
// Concrete slabs, 1.5 m long, with a sawn joint across the walk. A joint narrower than a pixel gets fainter instead of flickering.
const GLSL_CONCRETE = `float sl = vWalk.x / 1.5, px = max(fwidth(vWalk.x), 0.001), seen = 1.0 - smoothstep(0.3, 1.1, px);
  float joint = (1.0 - smoothstep(0.012, 0.012 + px, abs(fract(sl + 0.5) - 0.5) * 1.5)) * min(1.0, 0.04 / px);
  diffuseColor.rgb *= 0.95 + 0.08 * gNoise(map / 3.1) + fine * 0.07 * (gNoise(map * 7.0) - 0.5);
  diffuseColor.rgb *= 1.0 + seen * (0.07 * (gHash(vec2(floor(sl), vWalk.y)) - 0.5) - 0.3 * joint);`;
// vWalk.y darkens risers and sides so the treads stand out in any light
const GLSL_STEPS = 'diffuseColor.rgb *= vWalk.y * (0.97 + 0.08 * gNoise(map / 2.0) + fine * 0.07 * (gNoise(map * 7.0) - 0.5));';
const GLSL_KERB = 'diffuseColor.rgb *= 0.92 + 0.12 * gNoise(map / 1.7) + fine * 0.16 * (gNoise(map * 9.0) - 0.5);';
// packed stone dust: broad worn patches plus fine grit
const GLSL_PATH = 'diffuseColor.rgb *= 0.90 + 0.13 * gNoise(map / 2.6) + fine * 0.10 * (gNoise(map * 5.0) - 0.4);';
const GLSL_ASPHALT = 'diffuseColor.rgb *= 0.88 + 0.16 * gNoise(map / 5.0) + fine * 0.14 * (gNoise(map * 6.0) - 0.5);';
// running-bond pavers, 0.6 x 0.3 m so the courses stay visible through the pixel filter
const GLSL_PAVER = `vec2 pv = map / vec2(0.6, 0.3); pv.x += 0.5 * mod(floor(pv.y), 2.0);
  vec2 pf = abs(fract(pv) - 0.5); float joint = max(step(0.46, pf.x), step(0.42, pf.y));
  diffuseColor.rgb *= 0.92 + 0.14 * gNoise(map / 3.0) + fine * (0.22 * (gHash(floor(pv)) - 0.5) - 0.24 * joint);`;
// thin painted lines melt into the surface before they get narrower than a pixel
const glslFade = (hex, near, far) => `diffuseColor.rgb = mix(diffuseColor.rgb, ${v3(hex)}, 0.2 + 0.8 * smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, length(vViewPosition)));`;
// The same for street and stall paint, by the size of a pixel on the ground, which also grows at shallow viewing angles
const glslPaint = (hex, width) => `vec2 mx = dFdx(map), my = dFdy(map);
  diffuseColor.rgb = mix(diffuseColor.rgb, ${v3(hex)}, 0.08 + 0.92 * smoothstep(${(width * 0.8).toFixed(3)}, ${(width * 4.5).toFixed(3)}, sqrt(abs(mx.x * my.y - mx.y * my.x))));`;
const GLSL_PITCH = '';
const GLSL_COURT = 'diffuseColor.rgb *= 0.96 + 0.06 * gNoise(map / 3.0) + fine * 0.04 * (gNoise(map * 9.0) - 0.5);'; // acrylic paint
export const COURT = { blue: 0x54799f, green: 0x5f8f6a }; // Building-refs/photos/general/30 and 31
// Slow color shimmer; the sky is picked up through the fog color, which follows the time of day.
const GLSL_WATER = `float wt = uGTime * 0.35;
  float broad = gNoise(map * 0.16 + vec2(wt * 0.3, -wt * 0.2));
  float warp = gNoise(map * vec2(0.5, 0.8) + vec2(wt, -wt * 0.6)) + 0.5 * gNoise(map * 1.7 - vec2(wt, wt * 0.7));
  float ripple = sin(dot(map, vec2(0.9, 2.6)) + warp * 7.0 + uGTime * 0.8); // long, broken wavelets
  diffuseColor.rgb *= 0.74 + 0.34 * broad + 0.07 * ripple * fine;
  #ifdef USE_FOG
    diffuseColor.rgb = mix(diffuseColor.rgb, fogColor, 0.16 + 0.2 * broad + 0.16 * fine * smoothstep(0.7, 1.0, ripple));
  #endif`;

// The lines of a doubles court that fills the outline: singles sidelines 1.37 m in, service lines 6.4 m from the net.
function tennisLines(pts, surface) {
  const k = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) > Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y) ? 0 : 1;
  const [o, along, , across] = [0, 1, 2, 3].map((i) => pts[(k + i) % 4]), L = Math.hypot(along.x - o.x, along.y - o.y), W = Math.hypot(across.x - o.x, across.y - o.y), HALF = 0.05;
  const at = (s, t) => ({ x: o.x + ((along.x - o.x) * s) / L + ((across.x - o.x) * t) / W, y: o.y + ((along.y - o.y) * s) / L + ((across.y - o.y) * t) / W });
  const line = (s0, t0, s1, t1) => surface.ribbon(edged([at(s0, t0), at(s1, t1)]), HALF, HALF);
  for (const t of [HALF, 1.37, W - 1.37, W - HALF]) line(0, t, L, t);
  for (const s of [HALF, L - HALF]) line(s, 0, s, W);
  for (const s of [L / 2 - 6.4, L / 2 + 6.4]) line(s, 1.37, s, W - 1.37);
  line(L / 2 - 6.4, W / 2, L / 2 + 6.4, W / 2);
}

export function buildGround(campus) {
  const group = new THREE.Group();
  group.name = 'ground';
  const field = groundField(campus);
  const paved = pavement(campus), { drape, lines } = paved;
  const show = (surface, mat, name, options) => { const m = surface.meshes(mat, name, options); if (m.length) group.add(...m); };
  const flat = (layer) => new Surface(drape, { lift: layer.y });

  for (const m of drape.terrain(groundMaterial(field, GLSL_BASE))) {
    m.onBeforeRender = () => { field.uniforms.uGTime.value = (performance.now() / 1000) % 3600; };
    group.add(m);
  }

  // land-use areas with their own surface (lawns, woods and wetland are blended into the terrain shader)
  const areas = {}, outlines = flat(LAYER.line), courtLines = flat(LAYER.line);
  for (const a of campus.areas) {
    if (!/^(pitch|track|parking|water)$/.test(a.kind)) continue;
    if (a.kind === 'water') {
      const { level, lift } = waterLift(campus.terrain, a.pts);
      const pond = new Surface(drape, { level: true, lift });
      pond.shape(a.pts);
      const mat = groundMaterial(field, GLSL_WATER, LAYER.water, { color: PALETTE.water });
      const meshes = pond.meshes(mat, 'water');
      if (meshes.length) group.add(...meshes);
      // The small swimming pools keep the sky shimmer, as does the brook.
      if (a.area > 1200 && level !== undefined) reflectPond(meshes, mat, level);
      continue;
    }
    const s = areas[a.sport === 'tennis' ? 'tennis' : a.kind] ??= flat(LAYER[a.kind]);
    s.shape(a.pts);
    if (a.sport === 'tennis' && a.pts.length === 4) tennisLines(a.pts, courtLines);
    if (a.kind === 'pitch' && a.area > 600) outlines.ribbon(edged([...a.pts, a.pts[0]]), 0.16, 0.16);
  }
  const stripes = stripeTexture(); stripes.repeat.set(1 / 12, 1 / 12);
  const mats = {
    pitch: () => groundMaterial(field, GLSL_PITCH, LAYER.pitch, { color: PALETTE.pitch, map: stripes }),
    tennis: () => groundMaterial(field, GLSL_COURT, LAYER.pitch, { color: COURT.blue }),
    track: () => groundMaterial(field, GLSL_PATH, LAYER.track, { color: PALETTE.track }),
    parking: () => groundMaterial(field, GLSL_ASPHALT, LAYER.parking, { color: PALETTE.parking }),
    water: () => groundMaterial(field, GLSL_WATER, LAYER.water, { color: PALETTE.water }),
  };
  for (const [kind, s] of Object.entries(areas)) show(s, mats[kind](), kind, { uv: kind === 'pitch' });

  const surround = flat(LAYER.court), strip = flat(LAYER.court);
  for (const pts of COURTS.surrounds) surround.shape(ensureCCW(pts));
  strip.shape(ensureCCW(COURTS.strip));
  show(surround, groundMaterial(field, GLSL_COURT, LAYER.court, { color: COURT.green }), 'court-surrounds');
  show(strip, groundMaterial(field, GLSL_COURT, LAYER.court, { color: PALETTE.concrete }), 'court-strip');

  // roads and trails lie flat; walks, plazas, kerbs and stairs are raised
  const roads = flat(LAYER.road), trails = flat(LAYER.path);
  for (const r of campus.roads) {
    if (r.kind === 'footway') continue;
    const line = edged(lines.get(r)), hw = r.width / 2, s = r.kind === 'road' ? roads : trails;
    s.ribbon(line, hw, hw);
    for (const end of [0, -1]) s.poly(halfDisc(line, end, hw).flatMap((p) => [p.x, p.y, 0, 0]));
  }
  show(trails, groundMaterial(field, GLSL_PATH, LAYER.path, { color: PALETTE.path }), 'trails');
  show(roads, groundMaterial(field, GLSL_ASPHALT, LAYER.road, { color: PALETTE.asphalt }), 'roads');
  show(paved.slabs, groundMaterial(field, GLSL_CONCRETE, LAYER.walk, { color: PALETTE.concrete }), 'walkways', { walk: true });
  show(paved.plazas, groundMaterial(field, GLSL_PAVER, LAYER.plaza, { color: PALETTE.paver }), 'plazas');
  show(paved.treads, groundMaterial(field, GLSL_STEPS, LAYER.steps, { color: PALETTE.concrete }), 'steps', { walk: true });
  show(paved.kerbs, groundMaterial(field, GLSL_KERB, LAYER.kerb, { color: PALETTE.kerb }), 'kerbs');
  show(paved.bricks, groundMaterial(field, GLSL_PAVER, LAYER.steps, { color: PALETTE.paver }), 'landings');
  // brushed steel at the quad and the Globe (Building-refs/photos/53/06, 16/11), black iron elsewhere (25/06, 51/03)
  for (const [rails, color] of [[paved.rails, PALETTE.shutter], [paved.steel, 0xc9c8c2]]) {
    if (!rails.length) continue;
    const m = new THREE.Mesh(mergeGeometries(rails), new THREE.MeshPhysicalMaterial({
      color, roughness: 0.38, metalness: 0.3, clearcoat: 0.28, clearcoatRoughness: 0.22,
    }));
    m.castShadow = m.receiveShadow = true; m.name = 'handrails';
    group.add(m);
  }

  const { yellow, white, stalls, whiteStalls, blue, symbols } = buildMarkings(campus, lines, (layer = LAYER.mark) => flat(layer));
  show(outlines, groundMaterial(field, glslFade(PALETTE.pitch, 120, 320), LAYER.line, { color: PALETTE.trim }), 'pitch-lines');
  show(courtLines, groundMaterial(field, glslFade(COURT.blue, 150, 400), LAYER.line, { color: PALETTE.trim }), 'court-lines');
  show(yellow, groundMaterial(field, glslPaint(PALETTE.asphalt, 0.16), LAYER.mark, { color: PAINT.yellow }), 'centre-lines');
  show(white, groundMaterial(field, glslPaint(PALETTE.asphalt, 0.48), LAYER.mark, { color: PALETTE.trim }), 'white-lines');
  show(stalls, groundMaterial(field, glslPaint(PALETTE.parking, 0.14), LAYER.mark, { color: PAINT.yellow }), 'stalls');
  show(whiteStalls, groundMaterial(field, glslPaint(PALETTE.parking, 0.14), LAYER.mark, { color: PALETTE.trim }), 'white-stalls');
  show(blue, groundMaterial(field, glslPaint(PALETTE.parking, 1.7), LAYER.mark, { color: PAINT.blue }), 'accessible-stalls');
  show(symbols, groundMaterial(field, glslPaint(PAINT.blue, 0.15), LAYER.symbol, { color: PALETTE.trim }), 'accessible-signs');

  const brook = flat(LAYER.water);
  for (const s of campus.streams) brook.ribbon(edged(smoothLine(s.pts, 6)), s.width / 2, s.width / 2);
  show(brook, mats.water(), 'streams');

  return group;
}

// Ponds are level at about their middle height. Where the map's outline runs up the bank the water stays
// on the ground, and where the bank drops away it hangs over by a hand's width at most.
function waterLift(terrain, pts) {
  const b = bbox(pts), inside = [], d = Math.max(0.5, (b.maxX - b.minX) / 40);
  for (let x = b.minX + d / 2; x < b.maxX; x += d) for (let y = b.minY + d / 2; y < b.maxY; y += d) if (pointInPolygon(x, y, pts)) inside.push(terrain.heightAt(x, y));
  if (!inside.length) return { lift: () => LAYER.water.y };
  inside.sort((p, q) => p - q);
  const level = inside[inside.length >> 1];
  return { level, lift: (x, y) => Math.min(0.15, Math.max(LAYER.water.y, level - terrain.heightAt(x, y))) };
}

// ---- parking stalls and painted lines ----

const STALL_DEPTH = 5.2, BLUE_PAD = 3.9; // meters from the head of a stall: its mouth, and the middle of a blue pad
// Paint seen in the aerials (Building-refs/photos/aerial): yellow nearly everywhere, white in these lots (10, 16, 18)
const WHITE_LOTS = /^(Knight|Lunder|Nichols|Executive)/;
const PAINT = { yellow: 0xd8a83c, blue: 0x2c62ad };
// Streets without a centre line in aerials 11, 14, 18 and 19; the ones off campus keep the dashed rule
const UNLINED = /^(Park Manor Way|Nichols Road|Sullivan Road|Babson Way)$/;
// Stalls with a blue pad and hatched-out stalls, read by eye from aerials 08, 10, 13, 14, 16, 17, 18 and 19 (map meters)
const BLUE_STALLS = [[323, 25.5], [323.2, 22], [323.6, 18], [324, 13.8], [325.3, -8.5], [325.5, -13.5], [234, 131], [236.5, 125.2], [266.7, 124.8], [270.3, 125.7], [277.6, 129.1],
  [441.4, 254.7], [437.6, 247.9], [-200.5, 249.1], [-196.7, 243.4], [12.9, 491.6], [12.9, 489], [12.9, 486.6], [39.7, 494.3], [39.7, 489.7], [108.4, -71.5], [104, -75], [100.2, -79.3], [-160.5, 424.6]];
const HATCHED_STALLS = [[321, 23.8], [321.2, 19.9], [321.5, 15.9], [321.7, 11.6], [323.3, -10.8], [323.9, -17.9], [231.8, 130.5], [233.5, 127.1], [268, 125.8], [274.4, 128.8],
  [437.1, 251.4], [-199.6, 246.4], [10.9, 494.3], [42, 491.9], [115.5, -64.5], [110.7, -69.8], [106, -73.3], [102, -76.9], [98.3, -82.1],
  [377, 372], [364.3, 351.6], [348.3, 326.4], [346.3, 322.7], [341.7, 318], [333.7, 303], [320.6, 283], [-165.4, 422.8], [-160.8, 422.8], [-174.1, 486.8]];
const UNPAINTED = [335, 88]; // Trim's loading yard has no lines (aerial 02)
const STALLS = new WeakMap();

// Every surveyed stall: { row, side, i, n, x, y, ux, uy, wx, wy, kind, open, deck, white }.
// (x, y) is the middle of its head, (ux, uy) points from there to the mouth, (wx, wy) is one stall along the row.
// kind is 'car', 'blue' or 'hatch'; deck is the building it lies on top of; open is false where the map has
// something else (lawn, a walk, a road, a wall), so neither paint nor cars belong there.
export function parkingStalls(campus) {
  let out = STALLS.get(campus);
  if (out) return out;
  STALLS.set(campus, out = []);
  const field = groundField(campus);
  const allWays = campus.roads.map((r) => ({ r, bb: bbox(r.pts) })), allHouses = campus.buildings.map((b) => ({ b, bb: bbox(b.pts) }));
  const inside = (bb, x, y, m) => x > bb.minX - m && x < bb.maxX + m && y > bb.minY - m && y < bb.maxY + m;
  for (const row of campus.survey?.parkingRows ?? []) {
    const n = row.stallsPerSide, wx = (row.x2 - row.x1) / n, wy = (row.y2 - row.y1) / n, a = (row.stallAngleDeg * Math.PI) / 180;
    const reach = ({ bb }) => bb.minX < Math.max(row.x1, row.x2) + 12 && bb.maxX > Math.min(row.x1, row.x2) - 12 && bb.minY < Math.max(row.y1, row.y2) + 12 && bb.maxY > Math.min(row.y1, row.y2) - 12;
    const ways = allWays.filter(reach), houses = allHouses.filter(reach); // only what is near this row
    for (let side = 0; side < row.sides; side++) for (let i = 0; i < n; i++) {
      const ux = Math.cos(a) * (side ? -1 : 1), uy = Math.sin(a) * (side ? -1 : 1), hx = row.x1 + wx * (i + 0.5), hy = row.y1 + wy * (i + 0.5);
      const at = (d) => [hx + ux * d, hy + uy * d], mid = at(2.6), over = houses.find(({ b, bb }) => [1, 2.6, 4.3].some((d) => inside(bb, ...at(d), 0) && pointInPolygon(...at(d), b.pts)))?.b;
      const deck = over && row.lot === 'Upper Deck' && pointInPolygon(...mid, over.pts) ? over : null, close = ways.filter(({ bb }) => inside(bb, ...mid, 9));
      // a car may stick out over the edge of a drawn aisle, which is narrower than the real one, but not over a walk
      const free = (d) => field.grassAt(...mid) < 0.5 && field.grassAt(...at(4.3)) < 0.5 && !close.some(({ r }) => [d + 1, 2.6, 4.3]
        .some((q, k) => distToLine(...at(q), r.pts) < r.width / 2 + (r.kind !== 'road' ? 0.6 : k === 1 ? 0.9 : -1.2)));
      // where a walk is drawn over the kerb end of a stall, the stall moves out a little
      const back = deck || over ? 0 : [0, 0.4, 0.8, 1.2].find(free), x = hx + ux * (back ?? 0), y = hy + uy * (back ?? 0);
      const open = deck ? [1, 4.3].every((d) => pointInPolygon(...at(d), over.pts)) : !over && back !== undefined;
      out.push({ row, side, i, n, x, y, ux, uy, wx, wy, kind: 'car', open, deck, white: WHITE_LOTS.test(row.lot) });
    }
  }
  for (const [list, kind, depth] of [[HATCHED_STALLS, 'hatch', 2.6], [BLUE_STALLS, 'blue', BLUE_PAD]]) for (const [px, py] of list) {
    let best = null, bd = 2.6;
    for (const s of out) { const d = Math.hypot(s.x + s.ux * depth - px, s.y + s.uy * depth - py); if (d < bd && s.kind === 'car') { bd = d; best = s; } }
    if (best) best.kind = kind;
  }
  return out;
}

function distToLine(x, y, pts) {
  let d = Infinity;
  for (let k = 0; k < pts.length - 1; k++) d = Math.min(d, distToSegment(x, y, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y));
  return d;
}

// Centre lines, zebra crossings where walkways cross streets, and parking stalls.
function buildMarkings(campus, smooth, surface) {
  const yellow = surface(), white = surface(), stalls = surface(), whiteStalls = surface(), blue = surface(), symbols = surface(LAYER.symbol);
  const bar = (mesh, x, y, dx, dy, len, wid) => {
    const ax = (dx * len) / 2, ay = (dy * len) / 2, bx = (-dy * wid) / 2, by = (dx * wid) / 2;
    mesh.quad({ x: x - ax - bx, y: y - ay - by }, { x: x + ax - bx, y: y + ay - by }, { x: x + ax + bx, y: y + ay + by }, { x: x - ax + bx, y: y - ay + by });
  };
  const line = (mesh, x0, y0, x1, y1, wid) => { const L = Math.hypot(x1 - x0, y1 - y0) || 1; bar(mesh, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / L, (y1 - y0) / L, L, wid); };
  const roads = campus.roads.filter((r) => r.kind === 'road' && smooth.has(r)).map((r) => ({ r, pts: smooth.get(r), bb: bbox(r.pts) }));
  const near = (bb, x, y, m) => x > bb.minX - m && x < bb.maxX + m && y > bb.minY - m && y < bb.maxY + m;

  const crossings = [];
  for (const [f, pts] of smooth) {
    if (f.kind !== 'footway' || isPlaza(f)) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], L = Math.hypot(q.x - p.x, q.y - p.y);
      if (L < 0.5) continue;
      for (const { r, pts: rp, bb } of roads) {
        if (r.width < 6 || !near(bb, p.x, p.y, L + 1)) continue;
        for (let k = 0; k < rp.length - 1; k++) {
          const t = segmentIntersectT(p.x, p.y, q.x, q.y, rp[k].x, rp[k].y, rp[k + 1].x, rp[k + 1].y);
          if (t === null) continue;
          const rl = Math.hypot(rp[k + 1].x - rp[k].x, rp[k + 1].y - rp[k].y) || 1;
          const dx = (rp[k + 1].x - rp[k].x) / rl, dy = (rp[k + 1].y - rp[k].y) / rl;
          if (Math.abs(((q.x - p.x) * dx + (q.y - p.y) * dy) / L) > 0.7) continue; // too oblique to be a crossing
          const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
          if (crossings.some((c) => Math.hypot(c.x - x, c.y - y) < 7)) continue;
          crossings.push({ x, y });
          const n = Math.floor((r.width - 0.6) / 0.95);
          for (let s = 0; s < n; s++) {
            const o = (s - (n - 1) / 2) * 0.95;
            bar(white, x - dy * o, y + dx * o, dx, dy, 2.4, 0.48);
          }
        }
      }
    }
  }

  const clear = (x, y, m) => !crossings.some((c) => Math.hypot(c.x - x, c.y - y) < m);
  for (const { r, pts } of roads) {
    if (r.width < 6.5) continue;
    const mid = r.pts[r.pts.length >> 1], home = !campus.boundary || pointInPolygon(mid.x, mid.y, campus.boundary), main = r.width >= 7.5;
    if (!home && !main) {
      walkLine(pts, 2.5, 9, (x, y, dx, dy) => { if (clear(x, y, 4.5)) bar(yellow, x, y, dx, dy, 3, 0.16); });
      continue;
    }
    // campus streets have one solid line, the public roads around campus a double one
    const [p, q] = [r.pts[0], r.pts.at(-1)], loop = Math.hypot(p.x - q.x, p.y - q.y) < 0.1;
    if (!main && (loop || UNLINED.test(r.name ?? ''))) continue;
    // an end that runs into the side of another street stops at its edge
    const stop = [p, q].map((e) => Math.max(0, ...roads.map(({ r: o }) => (o !== r && o.width >= 6.5 && o.pts.slice(1, -1).some((v) => Math.hypot(v.x - e.x, v.y - e.y) < 0.1) ? o.width / 2 + 0.8 : 0))));
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    for (const o of main ? [-0.15, 0.15] : [0]) {
      let run = [];
      const flush = () => { if (run.length > 1) yellow.ribbon(edged(run), 0.08, 0.08); run = []; };
      walkLine(pts, 0.05, 1.5, (x, y, dx, dy, s) => {
        if (s < stop[0] || s > total - stop[1] || !clear(x, y, 2.6)) flush(); else run.push({ x: x - dy * o, y: y + dx * o });
      });
      flush();
    }
  }

  // surveyed stalls
  const hatch = (mesh, x, y, ux, uy, wx, wy, depth) => { // slanted bars across a depth x (wx, wy) patch whose head starts at (x, y)
    const w = Math.hypot(wx, wy);
    for (let d = 0.35; d < depth - w * 0.6; d += 0.95) line(mesh, x + ux * d, y + uy * d, x + ux * (d + w * 0.6) + wx, y + uy * (d + w * 0.6) + wy, 0.13);
  };
  const all = parkingStalls(campus), used = [];
  all.forEach((s, k) => {
    if (!s.open || s.deck) return; // the deck model has its own lines
    used.push({ x: s.x + s.ux * 2.6, y: s.y + s.uy * 2.6 });
    const paint = s.white ? whiteStalls : stalls, x0 = s.x - s.wx / 2, y0 = s.y - s.wy / 2, before = all[k - 1], after = all[k + 1];
    const divide = (x, y) => line(paint, x, y, x + s.ux * STALL_DEPTH, y + s.uy * STALL_DEPTH, 0.14);
    if (!(s.i && before.open)) divide(x0, y0);
    divide(x0 + s.wx, y0 + s.wy);
    if (s.row.sides === 2 && !s.side) line(paint, x0, y0, x0 + s.wx, y0 + s.wy, 0.14); // spine of a double row
    if (s.kind === 'hatch') hatch(paint, x0, y0, s.ux, s.uy, s.wx, s.wy, STALL_DEPTH);
    if (s.kind === 'blue') {
      const cx = s.x + s.ux * BLUE_PAD, cy = s.y + s.uy * BLUE_PAD, put = (u, v, len, wid, across) => bar(symbols, cx + s.ux * u + s.uy * v, cy + s.uy * u - s.ux * v, across ? s.uy : s.ux, across ? -s.ux : s.uy, len, wid);
      bar(blue, cx, cy, s.ux, s.uy, 1.7, 1.7);
      // simplified wheelchair sign: head, back, seat, leg and the wheel below, read from the aisle
      put(-0.58, -0.12, 0.24, 0.24); put(-0.16, -0.12, 0.62, 0.17); put(0.06, 0.08, 0.5, 0.15, true); put(0.3, 0.32, 0.5, 0.15); put(0.55, -0.1, 0.62, 0.13, true); put(0.3, -0.42, 0.5, 0.13);
    }
    // the hatched ends of the long double rows at Trim (aerial 13)
    if (s.row.sides === 2 && s.row.lot.startsWith('Trim') && (s.i === 0 || !after || after.row !== s.row || after.side !== s.side)) {
      const e = s.i ? 1 : -1, L = Math.hypot(s.wx, s.wy), ex = (s.wx / L) * e, ey = (s.wy / L) * e, ox = s.x + ex * L / 2, oy = s.y + ey * L / 2;
      for (let d = 0.4; d < STALL_DEPTH; d += 1) line(paint, ox + s.ux * d, oy + s.uy * d, ox + s.ux * (d + 0.6) + ex * 1.8, oy + s.uy * (d + 0.6) + ey * 1.8, 0.13);
      line(paint, ox + ex * 1.8, oy + ey * 1.8, ox + ex * 1.8 + s.ux * STALL_DEPTH, oy + ey * 1.8 + s.uy * STALL_DEPTH, 0.14);
    }
  });

  // in lots the survey does not cover, stalls line both sides of every aisle
  const lots = campus.areas.filter((a) => a.kind === 'parking').map((a) => ({ pts: a.pts, bb: bbox(a.pts) }))
    .filter((a) => !pointInPolygon(...UNPAINTED, a.pts) && !used.some((p) => near(a.bb, p.x, p.y, 0) && pointInPolygon(p.x, p.y, a.pts)));
  for (const { r, pts } of roads) {
    if (r.highway !== 'service') continue;
    walkLine(pts, 1.5, 2.8, (x, y, dx, dy) => {
      const lot = lots.find((a) => near(a.bb, x, y, 0) && pointInPolygon(x, y, a.pts));
      if (!lot) return;
      for (const s of [-1, 1]) {
        const c = r.width / 2 + 2.5, ex = x - dy * s * (c + 2.4), ey = y + dx * s * (c + 2.4);
        if (!pointInPolygon(ex, ey, lot.pts)) continue;
        if (roads.some((o) => o.r !== r && near(o.bb, ex, ey, 6) && o.pts.some((p) => Math.hypot(p.x - ex, p.y - ey) < o.r.width / 2 + 2.5))) continue;
        bar(stalls, x - dy * s * c, y + dx * s * c, -dy, dx, 4.8, 0.12);
      }
    });
  }
  return { yellow, white, stalls, whiteStalls, blue, symbols };
}
