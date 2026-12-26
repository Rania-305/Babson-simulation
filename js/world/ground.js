// Ground plane, land-use areas (lawns, woods, fields, parking), roads and paths,
// plus the "ground field": map-wide textures that tell the ground, grass, tree and
// lamp shaders what kind of ground is where and how much lamp light falls on it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config.js';
import { bbox, pointInPolygon, polygonArea, segmentIntersectT } from '../map/geom.js';
import { TERRAIN_GLSL } from '../map/terrain.js';
import { stripeTexture } from './textures.js';
import { daylight } from './daylight.js';

// Drawing order of the flat layers, bottom to top. y is meters; polygon offset (material())
// separates the layers at long range, where a few centimeters fall below depth precision.
const LAYER = {
  water: { y: 0.012, order: 1 }, track: { y: 0.014, order: 2 }, pitch: { y: 0.016, order: 3 }, line: { y: 0.02, order: 4 },
  parking: { y: 0.024, order: 5 }, pathLip: { y: 0.026, order: 6 }, path: { y: 0.032, order: 7 }, plaza: { y: 0.036, order: 8 },
  roadLip: { y: 0.038, order: 9 }, road: { y: 0.042, order: 10 }, mark: { y: 0.046, order: 11 },
};
const LIP = 0.16; // width of the raised edging along paths, roads and plazas
const GLOBE_PLAZA = 11.5; // radius kept free of grass around the Globe if the map has no plaza there

export const isPlaza = (r) => r.highway === 'pedestrian' && r.pts.length > 3
  && Math.hypot(r.pts[0].x - r.pts.at(-1).x, r.pts[0].y - r.pts.at(-1).y) < 0.01;
// The Globe model brings its own plaza, built from this same outline.
const isGlobePlaza = (campus, r) => !!campus.globe && isPlaza(r) && pointInPolygon(campus.globe.x, campus.globe.y, r.pts);

// ---- shared field textures ----

const MASK_RES = 0.5, LAND_RES = 2; // meters per texel
const FIELDS = new WeakMap();

// Rounds the corners of a polyline: each bend becomes a short quadratic curve.
export function smoothLine(pts, radius = 4) {
  const n = pts.length;
  if (n < 3) return pts;
  const closed = Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y) < 0.01;
  const out = closed ? [] : [pts[0]];
  const bend = (a, p, b) => {
    const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const ka = Math.min(radius, la * 0.45) / (la || 1), kb = Math.min(radius, lb * 0.45) / (lb || 1);
    const cos = ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (la * lb || 1);
    if (cos < -0.998) { out.push(p); return; } // already straight
    const s = { x: p.x + (a.x - p.x) * ka, y: p.y + (a.y - p.y) * ka }, e = { x: p.x + (b.x - p.x) * kb, y: p.y + (b.y - p.y) * kb };
    const steps = cos < -0.9 ? 2 : 5;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      out.push({ x: u * u * s.x + 2 * u * t * p.x + t * t * e.x, y: u * u * s.y + 2 * u * t * p.y + t * t * e.y });
    }
  };
  if (closed) bend(pts[n - 2], pts[0], pts[1]);
  for (let i = 1; i < n - 1; i++) bend(pts[i - 1], pts[i], pts[i + 1]);
  out.push(closed ? out[0] : pts[n - 1]);
  return out;
}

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
      trace(g, smoothLine(r.pts)); g.lineWidth = r.width + 0.4; g.stroke();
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
    surfaceAt: (x, y) => campus.terrain.heightAt(x, y),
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
  const off = layer ? { polygonOffset: true, polygonOffsetFactor: -0.4 * layer.order, polygonOffsetUnits: -4 * layer.order } : {};
  const mat = new THREE.MeshLambertMaterial({ ...off, ...extra });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vMap;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 gw = modelMatrix * vec4(transformed, 1.0); vMap = vec2(gw.x, -gw.z);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vMap;\n${FIELD_GLSL}\n${GRASS_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 map = vMap; vec4 land = gLand(map);
        float fine = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition)); // small detail fades out before it can shimmer
        ${colorGLSL}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight(diffuseColor.rgb, land.b);');
  };
  mat.customProgramCacheKey = () => 'ground:' + colorGLSL;
  return mat;
}

const GLSL_BASE = 'diffuseColor.rgb = grassColor(map, land); diffuseColor.rgb *= 1.0 - 0.10 * fine * gNoise(map * vec2(6.0, 4.0));';
// packed stone dust: broad worn patches plus fine grit
const GLSL_PATH = 'diffuseColor.rgb *= 0.90 + 0.13 * gNoise(map / 2.6) + fine * 0.10 * (gNoise(map * 5.0) - 0.4);';
const GLSL_ASPHALT = 'diffuseColor.rgb *= 0.88 + 0.16 * gNoise(map / 5.0) + fine * 0.14 * (gNoise(map * 6.0) - 0.5);';
// running-bond pavers, 0.6 x 0.3 m so the courses stay visible through the pixel filter
const GLSL_PAVER = `vec2 pv = map / vec2(0.6, 0.3); pv.x += 0.5 * mod(floor(pv.y), 2.0);
  vec2 pf = abs(fract(pv) - 0.5); float joint = max(step(0.46, pf.x), step(0.42, pf.y));
  diffuseColor.rgb *= 0.92 + 0.14 * gNoise(map / 3.0) + fine * (0.22 * (gHash(floor(pv)) - 0.5) - 0.24 * joint);`;
// thin painted lines melt into the surface before they get narrower than a pixel
const glslFade = (hex, near, far) => `diffuseColor.rgb = mix(diffuseColor.rgb, ${v3(hex)}, 0.2 + 0.8 * smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, length(vViewPosition)));`;
// The narrow edging takes on the color of the surface it borders before it breaks up into dashes.
const glslLip = (surface) => `diffuseColor.rgb = mix(diffuseColor.rgb * (0.95 + 0.1 * gNoise(map * 1.5)), ${v3(surface)}, smoothstep(14.0, 38.0, length(vViewPosition)));`;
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

// ---- geometry ----

function shapeGeometry(pts, y) {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2); // (x, y, 0) -> (x, 0, -y)
  g.translate(0, y, 0);
  return g;
}

// Collects flat, upward-facing triangles in map space.
class FlatMesh {
  constructor(y) { this.y = y; this.pos = []; }
  tri(a, b, c) {
    if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0) [b, c] = [c, b];
    this.pos.push(a.x, this.y, -a.y, b.x, this.y, -b.y, c.x, this.y, -c.y);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  disc(p, r) {
    const n = r > 2 ? 18 : 12;
    let q = { x: p.x + r, y: p.y };
    for (let i = 1; i <= n; i++) {
      const t = (i / n) * Math.PI * 2, e = { x: p.x + r * Math.cos(t), y: p.y + r * Math.sin(t) };
      this.tri(p, q, e); q = e;
    }
  }
  // Mitered ribbon along a polyline.
  ribbon(pts, width) {
    const hw = width / 2, n = pts.length;
    let pl = null, pr = null;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const la = Math.hypot(p.x - a.x, p.y - a.y) || 1, lb = Math.hypot(b.x - p.x, b.y - p.y) || 1;
      let dx = (p.x - a.x) / la + (b.x - p.x) / lb, dy = (p.y - a.y) / la + (b.y - p.y) / lb;
      const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      const cos = i > 0 && i < n - 1 ? (dx * (b.x - p.x) + dy * (b.y - p.y)) / lb : 1; // half-angle of the bend
      const k = hw * Math.min(1.6, 1 / Math.max(0.6, cos));
      const l = { x: p.x - dy * k, y: p.y + dx * k }, r = { x: p.x + dy * k, y: p.y - dx * k };
      if (i) this.quad(pr, r, l, pl);
      pl = l; pr = r;
    }
  }
  mesh(mat, name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const nrm = new Float32Array(this.pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.name = name;
    return m;
  }
}

// Point and direction at regular distances along a polyline.
export function walkLine(pts, start, step, fn) {
  let s = start, base = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-6) continue;
    const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
    for (; s <= base + L; s += step) fn(a.x + dx * (s - base), a.y + dy * (s - base), dx, dy, s);
    base += L;
  }
  return base;
}

export function buildGround(campus) {
  const group = new THREE.Group();
  group.name = 'ground';
  const { bounds } = campus;
  const field = groundField(campus);

  // base terrain, oversized so the horizon is never empty
  const w = bounds.maxX - bounds.minX + 3000, d = bounds.maxY - bounds.minY + 3000;
  const baseGeo = new THREE.PlaneGeometry(w, d, 1, 1);
  baseGeo.rotateX(-Math.PI / 2);
  baseGeo.translate((bounds.minX + bounds.maxX) / 2, 0, -(bounds.minY + bounds.maxY) / 2);
  const base = new THREE.Mesh(baseGeo, groundMaterial(field, GLSL_BASE));
  base.receiveShadow = true; base.name = 'terrain';
  base.onBeforeRender = () => { field.uniforms.uGTime.value = (performance.now() / 1000) % 3600; };
  group.add(base);

  // land-use areas with their own surface (lawns, woods and wetland are blended into the terrain shader)
  const byKind = {};
  const lines = new FlatMesh(LAYER.line.y);
  for (const a of campus.areas) {
    if (!/^(pitch|track|parking|water)$/.test(a.kind)) continue;
    (byKind[a.sport === 'tennis' ? 'tennis' : a.kind] ??= []).push(shapeGeometry(a.pts, LAYER[a.kind].y));
    if (a.kind === 'pitch' && a.area > 600) lines.ribbon([...a.pts, a.pts[0]], 0.32);
  }
  const stripes = stripeTexture(); stripes.repeat.set(1 / 12, 1 / 12);
  const mats = {
    pitch: () => groundMaterial(field, GLSL_PITCH, LAYER.pitch, { color: PALETTE.pitch, map: stripes }),
    tennis: () => groundMaterial(field, GLSL_PITCH, LAYER.pitch, { color: 0x3d7f6d }),
    track: () => groundMaterial(field, GLSL_PATH, LAYER.track, { color: PALETTE.track }),
    parking: () => groundMaterial(field, GLSL_ASPHALT, LAYER.parking, { color: PALETTE.parking }),
    water: () => groundMaterial(field, GLSL_WATER, LAYER.water, { color: PALETTE.water }),
  };
  for (const [kind, geos] of Object.entries(byKind)) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mats[kind]());
    m.receiveShadow = true; m.name = kind;
    group.add(m);
  }

  // roads & paths: a flat top with a slightly wider, lower band underneath that shows as the edging
  const top = { road: new FlatMesh(LAYER.road.y), footway: new FlatMesh(LAYER.path.y), path: new FlatMesh(LAYER.path.y - 0.002), plaza: new FlatMesh(LAYER.plaza.y) };
  const lip = { road: new FlatMesh(LAYER.roadLip.y), path: new FlatMesh(LAYER.pathLip.y) };
  const smooth = new Map();
  const plazaGeos = [];
  const lots = campus.areas.filter((a) => a.kind === 'parking');
  for (const r of campus.roads) {
    if (isGlobePlaza(campus, r)) continue;
    if (isPlaza(r)) {
      plazaGeos.push(shapeGeometry(r.pts.slice(0, -1), LAYER.plaza.y));
      lip.path.ribbon(r.pts, LIP * 2);
      continue;
    }
    const pts = smoothLine(r.pts, r.kind === 'road' ? 7 : 4);
    smooth.set(r, pts);
    const edge = r.kind === 'road' ? lip.road : lip.path;
    top[r.kind].ribbon(pts, r.width);
    // woodland trails have soft, unedged sides, and aisles have no kerb where they cross a parking lot
    if (r.highway === 'service') for (const run of splitOutside(pts, lots)) edge.ribbon(run, r.width + LIP * 2);
    else if (r.kind !== 'path') edge.ribbon(pts, r.width + LIP * 2);
    for (const p of [pts[0], pts.at(-1)]) {
      top[r.kind].disc(p, r.width / 2);
      if (r.kind !== 'path' && !lots.some((a) => pointInPolygon(p.x, p.y, a.pts))) edge.disc(p, r.width / 2 + LIP);
    }
  }
  group.add(lip.path.mesh(groundMaterial(field, glslLip(PALETTE.path), LAYER.pathLip, { color: PALETTE.stone }), 'path-lip'));
  group.add(top.path.mesh(groundMaterial(field, GLSL_PATH, LAYER.path, { color: PALETTE.path }), 'trails'));
  group.add(top.footway.mesh(groundMaterial(field, GLSL_PATH, LAYER.path, { color: PALETTE.path }), 'walkways'));
  if (plazaGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(plazaGeos, false), groundMaterial(field, GLSL_PAVER, LAYER.plaza, { color: PALETTE.paver }));
    m.receiveShadow = true; m.name = 'plazas';
    group.add(m);
  }
  group.add(lip.road.mesh(groundMaterial(field, glslLip(PALETTE.asphalt), LAYER.roadLip, { color: PALETTE.granite }), 'kerbs'));
  group.add(top.road.mesh(groundMaterial(field, GLSL_ASPHALT, LAYER.road, { color: PALETTE.asphalt }), 'roads'));

  const { yellow, white, stalls } = buildMarkings(campus, smooth);
  group.add(lines.mesh(groundMaterial(field, glslFade(PALETTE.pitch, 120, 320), LAYER.line, { color: PALETTE.trim }), 'pitch-lines'));
  group.add(yellow.mesh(groundMaterial(field, '', LAYER.mark, { color: PALETTE.gold }), 'centre-lines'));
  group.add(white.mesh(groundMaterial(field, '', LAYER.mark, { color: PALETTE.trim }), 'white-lines'));
  group.add(stalls.mesh(groundMaterial(field, glslFade(PALETTE.parking, 35, 110), LAYER.mark, { color: PALETTE.trim }), 'stalls'));

  // streams
  const brook = new FlatMesh(LAYER.water.y);
  for (const s of campus.streams) brook.ribbon(smoothLine(s.pts, 6), s.width);
  if (brook.pos.length) group.add(brook.mesh(mats.water(), 'streams'));

  return group;
}

// The parts of a polyline that lie outside every given area, cut to about 2 m precision.
function splitOutside(pts, areas) {
  const runs = [];
  let run = [];
  const step = (p) => {
    if (!areas.some((a) => pointInPolygon(p.x, p.y, a.pts))) { run.push(p); return; }
    if (run.length > 1) runs.push(run);
    run = [];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2));
    for (let k = 0; k < n; k++) step({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  step(pts.at(-1));
  if (run.length > 1) runs.push(run);
  return runs.filter((r) => r.length > 3); // no crumbs between neighboring lots
}

// Dashed centre lines, zebra crossings where walkways cross streets, and parking stalls.
function buildMarkings(campus, smooth) {
  const yellow = new FlatMesh(LAYER.mark.y), white = new FlatMesh(LAYER.mark.y), stalls = new FlatMesh(LAYER.mark.y);
  const bar = (mesh, x, y, dx, dy, len, wid) => {
    const ax = (dx * len) / 2, ay = (dy * len) / 2, bx = (-dy * wid) / 2, by = (dx * wid) / 2;
    mesh.quad({ x: x - ax - bx, y: y - ay - by }, { x: x + ax - bx, y: y + ay - by }, { x: x + ax + bx, y: y + ay + by }, { x: x - ax + bx, y: y - ay + by });
  };
  const roads = campus.roads.filter((r) => r.kind === 'road' && smooth.has(r)).map((r) => ({ r, pts: smooth.get(r), bb: bbox(r.pts) }));
  const near = (bb, x, y, m) => x > bb.minX - m && x < bb.maxX + m && y > bb.minY - m && y < bb.maxY + m;

  const crossings = [];
  for (const [f, pts] of smooth) {
    if (f.kind !== 'footway') continue;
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
