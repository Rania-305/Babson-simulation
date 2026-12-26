// The ground: terrain, land-use areas (lawns, woods, fields, parking), roads and paths,
// plus the "ground field": map-wide textures that tell the ground, grass, tree and
// lamp shaders what kind of ground is where and how much lamp light falls on it.
// Raised parts (walks, kerbs, stairs) come from pavement.js; drape.js fits everything to the terrain.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { bbox, pointInPolygon, polygonArea, segmentIntersectT } from '../map/geom.js';
import { TERRAIN_GLSL } from '../map/terrain.js';
import { Surface, edged } from './drape.js';
import { KERB_WIDTH, ROAD_LIFT, centerLine, halfDisc, isGlobePlaza, isPlaza, pavement, smoothLine, walkLine } from './pavement.js';
import { stripeTexture } from './textures.js';
import { daylight } from './daylight.js';

export { isPlaza, smoothLine, walkLine } from './pavement.js';

// Drawing order of the layers, bottom to top. y is meters above the terrain; polygon offset (material())
// separates the layers at long range, where a few centimeters fall below depth precision.
// The last four have real height, set in pavement.js. They get no slope-dependent offset, which would pull their
// steep sides in front of the tops.
const LAYER = {
  water: { y: 0.008, order: 1 }, track: { y: 0.009, order: 2 }, pitch: { y: 0.01, order: 3 }, line: { y: 0.013, order: 4 },
  parking: { y: 0.016, order: 5 }, path: { y: 0.021, order: 6 }, road: { y: ROAD_LIFT, order: 7 }, mark: { y: 0.029, order: 8 },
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
  };
  mat.customProgramCacheKey = () => 'ground:' + colorGLSL;
  return mat;
}

// The mask runs from 1 (open grass) to 0 (paved) just outside every edge: a dark, trodden rim there sets the grass off.
const GLSL_BASE = `diffuseColor.rgb = grassColor(map, land); diffuseColor.rgb *= 1.0 - 0.10 * fine * gNoise(map * vec2(6.0, 4.0));
  vec2 muv = gUv(map), min01 = step(abs(muv - 0.5), vec2(0.5));
  diffuseColor.rgb *= 1.0 - 0.34 * min01.x * min01.y * (1.0 - smoothstep(0.45, 0.8, texture2D(uGMask, muv).r));`;
// Concrete slabs, 1.5 m long, with a sawn joint across the walk. A joint narrower than a pixel gets fainter instead of flickering.
const GLSL_CONCRETE = `float sl = vWalk.x / 1.5, px = max(fwidth(vWalk.x), 0.001), seen = 1.0 - smoothstep(0.3, 1.1, px);
  float joint = (1.0 - smoothstep(0.025, 0.025 + px, abs(fract(sl + 0.5) - 0.5) * 1.5)) * min(1.0, 0.07 / px);
  diffuseColor.rgb *= 0.95 + 0.08 * gNoise(map / 3.1) + fine * 0.07 * (gNoise(map * 7.0) - 0.5);
  diffuseColor.rgb *= 1.0 + seen * (0.13 * (gHash(vec2(floor(sl), vWalk.y)) - 0.5) - 0.5 * joint);`;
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
const GLSL_PITCH = '';
// Slow color shimmer; the sky is picked up through the fog color, which follows the time of day.
const GLSL_WATER = `float wt = uGTime * 0.35;
  float broad = gNoise(map * 0.16 + vec2(wt * 0.3, -wt * 0.2));
  float warp = gNoise(map * vec2(0.5, 0.8) + vec2(wt, -wt * 0.6)) + 0.5 * gNoise(map * 1.7 - vec2(wt, wt * 0.7));
  float ripple = sin(dot(map, vec2(0.9, 2.6)) + warp * 7.0 + uGTime * 0.8); // long, broken wavelets
  diffuseColor.rgb *= 0.74 + 0.34 * broad + 0.07 * ripple * fine;
  #ifdef USE_FOG
    diffuseColor.rgb = mix(diffuseColor.rgb, fogColor, 0.16 + 0.2 * broad + 0.16 * fine * smoothstep(0.7, 1.0, ripple));
  #endif`;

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
  const areas = {}, outlines = flat(LAYER.line);
  for (const a of campus.areas) {
    if (!/^(pitch|track|parking|water)$/.test(a.kind)) continue;
    const s = areas[a.sport === 'tennis' ? 'tennis' : a.kind] ??= flat(LAYER[a.kind]);
    if (a.kind === 'water') { s.level = true; s.lift = waterLift(campus.terrain, a.pts); }
    s.shape(a.pts);
    if (a.kind === 'pitch' && a.area > 600) outlines.ribbon(edged([...a.pts, a.pts[0]]), 0.16, 0.16);
  }
  const stripes = stripeTexture(); stripes.repeat.set(1 / 12, 1 / 12);
  const mats = {
    pitch: () => groundMaterial(field, GLSL_PITCH, LAYER.pitch, { color: PALETTE.pitch, map: stripes }),
    tennis: () => groundMaterial(field, GLSL_PITCH, LAYER.pitch, { color: 0x3d7f6d }),
    track: () => groundMaterial(field, GLSL_PATH, LAYER.track, { color: PALETTE.track }),
    parking: () => groundMaterial(field, GLSL_ASPHALT, LAYER.parking, { color: PALETTE.parking }),
    water: () => groundMaterial(field, GLSL_WATER, LAYER.water, { color: PALETTE.water }),
  };
  for (const [kind, s] of Object.entries(areas)) show(s, mats[kind](), kind, { uv: kind === 'pitch' });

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
  if (paved.rails.length) {
    const m = new THREE.Mesh(mergeGeometries(paved.rails), new THREE.MeshLambertMaterial({ color: PALETTE.shutter }));
    m.castShadow = m.receiveShadow = true; m.name = 'handrails';
    group.add(m);
  }

  const { yellow, white, stalls } = buildMarkings(campus, lines, () => flat(LAYER.mark));
  show(outlines, groundMaterial(field, glslFade(PALETTE.pitch, 120, 320), LAYER.line, { color: PALETTE.trim }), 'pitch-lines');
  show(yellow, groundMaterial(field, '', LAYER.mark, { color: PALETTE.gold }), 'centre-lines');
  show(white, groundMaterial(field, '', LAYER.mark, { color: PALETTE.trim }), 'white-lines');
  show(stalls, groundMaterial(field, glslFade(PALETTE.parking, 35, 110), LAYER.mark, { color: PALETTE.trim }), 'stalls');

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
  if (!inside.length) return () => LAYER.water.y;
  inside.sort((p, q) => p - q);
  const level = inside[inside.length >> 1];
  return (x, y) => Math.min(0.15, Math.max(LAYER.water.y, level - terrain.heightAt(x, y)));
}

// Dashed centre lines, zebra crossings where walkways cross streets, and parking stalls.
function buildMarkings(campus, smooth, surface) {
  const yellow = surface(), white = surface(), stalls = surface();
  const bar = (mesh, x, y, dx, dy, len, wid) => {
    const ax = (dx * len) / 2, ay = (dy * len) / 2, bx = (-dy * wid) / 2, by = (dx * wid) / 2;
    mesh.quad({ x: x - ax - bx, y: y - ay - by }, { x: x + ax - bx, y: y + ay - by }, { x: x + ax + bx, y: y + ay + by }, { x: x - ax + bx, y: y - ay + by });
  };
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

  for (const { r, pts } of roads) {
    if (r.width < 6.5) continue;
    walkLine(pts, 2.5, 9, (x, y, dx, dy) => {
      if (!crossings.some((c) => Math.hypot(c.x - x, c.y - y) < 4.5)) bar(yellow, x, y, dx, dy, 3, 0.16);
    });
  }

  // stalls line both sides of every aisle that runs through a parking lot
  const lots = campus.areas.filter((a) => a.kind === 'parking').map((a) => ({ pts: a.pts, bb: bbox(a.pts), area: Math.abs(polygonArea(a.pts)) }));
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
  return { yellow, white, stalls };
}
