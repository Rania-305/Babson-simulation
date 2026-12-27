// Early-fall trees and foundation planting: instanced Blender models (assets/nature/trees.glb) with four LODs.
// On campus every tree stands where the aerial survey found one (campus.survey), scaled from its measured crown
// and height; around campus, and without a survey, a rule plants mixed woods (oak/maple + white pine) and trees
// along paths. Building foundations get loose shrubs and mixed beds with only a few clipped hedges.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PALETTE } from '../config.js';
import { DOOR_LANES } from '../map/campus.js';
import { pointInPolygon, distToPolygon, distToSegment, bbox, mulberry32 } from '../map/geom.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundField, parkingStalls, smoothLine, FIELD_GLSL, isPlaza } from './ground.js';
import { pavement } from './pavement.js';
import { Surface } from './drape.js';

const RES = 2; // occupancy raster resolution (m)
const LOD_DIST = [30, 88, 230]; // meters at which trees step down to the next, cheaper model
const FADE = 0.78; // the step starts at this share of the distance: leaves swap one by one between the two
const LEAF_SIZES = [0.145, 0.23, 0.46, 0.95]; // grid size of single leaves per LOD (m), about 2-4 filter pixels
const HEDGE_HEIGHT = 1.0, HEDGE_OFFSET = 0.85; // meters; offset is wall to hedge centre
const BARK = 0x4e3b2b, BIRCH = 0xd9d5c8, MULCH = 0x3a2b22; // general/32 and 15
const CATMINT = 0x8d7a96; // purple perennials along the quad walks, general/03

// Entrances with a wide, formal approach that must stay open: building number -> compass-style
// directions in degrees (0 = east, 90 = north) from the building centre.
const APPROACHES = { 51: [45, 225] }; // Tomasso Hall: both projecting bays
const FALL_SHOW = new Set(['51']); // buildings with extra fall color around them, besides the Globe

class Raster {
  constructor(b) {
    this.minX = b.minX; this.minY = b.minY;
    this.w = Math.ceil((b.maxX - b.minX) / RES); this.h = Math.ceil((b.maxY - b.minY) / RES);
    this.data = new Uint8Array(this.w * this.h);
  }
  idx(x, y) {
    const i = Math.floor((x - this.minX) / RES), j = Math.floor((y - this.minY) / RES);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }
  get(x, y) { const k = this.idx(x, y); return k < 0 ? 1 : this.data[k]; }
  fillPolygon(pts, margin = 0) {
    const b = bbox(pts);
    for (let y = b.minY - margin; y <= b.maxY + margin; y += RES) {
      for (let x = b.minX - margin; x <= b.maxX + margin; x += RES) {
        const k = this.idx(x, y);
        if (k < 0 || this.data[k]) continue;
        if (pointInPolygon(x, y, pts) || (margin > 0 && (pointInPolygon(x + margin, y, pts) || pointInPolygon(x - margin, y, pts) || pointInPolygon(x, y + margin, pts) || pointInPolygon(x, y - margin, pts)))) this.data[k] = 1;
      }
    }
  }
  fillLine(pts, halfWidth) {
    for (let s = 0; s < pts.length - 1; s++) {
      const a = pts[s], b = pts[s + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(L / (RES * 0.75)));
      for (let t = 0; t <= steps; t++) {
        const cx = a.x + ((b.x - a.x) * t) / steps, cy = a.y + ((b.y - a.y) * t) / steps;
        for (let dy = -halfWidth; dy <= halfWidth; dy += RES) for (let dx = -halfWidth; dx <= halfWidth; dx += RES) {
          if (dx * dx + dy * dy > halfWidth * halfWidth) continue;
          const k = this.idx(cx + dx, cy + dy);
          if (k >= 0) this.data[k] = 1;
        }
      }
    }
  }
}

// smooth value noise in [0,1] for natural groves
function valueNoise(seed) {
  const h = (i, j) => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + seed;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

// ---- models ----

// Loads a GLB of named meshes into { name: BufferGeometry }.
export async function loadGeometries(file) {
  const gltf = await new GLTFLoader().loadAsync(new URL(`../../assets/nature/${file}`, import.meta.url).href);
  const out = {};
  gltf.scene.traverse((o) => { if (o.isMesh) out[o.name] = o.geometry; });
  return out;
}

// Per-instance placement: iPlace = (x, z, scale, rotation), iLook = (color A, color B, share of B, height scale),
// iBase = scene y of the ground it stands on
const PLACE_PARS = /* glsl */ `
attribute vec4 iPlace; attribute vec4 iLook; attribute float iBase;
vec3 spin(vec3 v) { float c = cos(iPlace.w), s = sin(iPlace.w); return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x); }
vec3 place(vec3 v) { return spin(v * vec3(iPlace.z, iPlace.z * iLook.w, iPlace.z)) + vec3(iPlace.x, iBase, iPlace.y); }
`;

// Lambert material for models placed by InstanceLod. Colors are computed per vertex in vertGLSL,
// which must set vTint and may set vGlow (emissive); up-to-date lamp light is available as `pool`.
// fragPars and tintGLSL run per pixel and may change `tint` or discard.
export function instancedMaterial(field, { pars = '', vertGLSL, fragPars = '', tintGLSL = '', uniforms = {}, side = THREE.FrontSide }) {
  const mat = new THREE.MeshLambertMaterial({ side });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${PLACE_PARS}\n${FIELD_GLSL}\n${pars}\nvarying vec3 vTint; varying vec3 vGlow;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = spin(normal);')
      .replace('#include <begin_vertex>', `vec3 transformed = place(position);
        float pool = gLand(vec2(iPlace.x, -iPlace.y)).b * (1.0 - smoothstep(1.5, 9.0, transformed.y - iBase));
        vTint = vec3(1.0); vGlow = vec3(0.0);
        ${vertGLSL}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTint; varying vec3 vGlow;\n${fragPars}`)
      .replace('#include <color_fragment>', `float tint = 1.0; ${tintGLSL} diffuseColor.rgb = vTint * tint;`)
      // leaf cards carry canopy normals, so both faces of a card must shade the same
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vGlow * tint;');
  };
  mat.customProgramCacheKey = () => 'inst:' + vertGLSL + tintGLSL;
  return mat;
}

// Cuts single leaves out of the spray cards. vCard = (u, v, half size) in meters, see build_trees.py.
const LEAF_CUT_PARS = /* glsl */ `
varying vec3 vCard; varying vec2 vLeafSeed; uniform float uLeafSize;
float leafHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// one grid of leaves: brightness of the leaf at g (grid units), or -1 between the leaves
float leafLayer(vec2 g, vec2 seed, float gone, float shown, mat2 turn) {
  vec2 id = floor(g), key = id + seed;
  float a = leafHash(key), b = leafHash(key + 47.0);
  if (a < gone || a >= shown) return -1.0;
  if (vCard.z < 0.0) return 0.72 + 0.5 * b; // solid core: leaf colors, no gaps
  vec2 c = (id + 0.5) * turn * uLeafSize / vCard.z; // a round spray, ragged by whole leaves
  if (dot(c, c) > 0.45 + 0.75 * b) return -1.0;
  float t = b * 6.2832, co = cos(t), si = sin(t);
  vec2 f = g - id - 0.5 - 0.22 * vec2(si, a - 0.5);
  f = abs(vec2(co * f.x + si * f.y, co * f.y - si * f.x)) / (vec2(0.62, 0.40) * (0.8 + 0.4 * a));
  return 0.5 * (f.x + f.y + dot(f, f)) > 1.0 ? -1.0 : 0.72 + 0.54 * a;
}
// two grids at an angle, so no rows show; gone / shown = shares of leaves that have faded out / in
float leafAt(float gone, float shown) {
  vec2 g = vCard.xy / uLeafSize;
  float l = leafLayer(g, vLeafSeed, gone, shown, mat2(1.0));
  if (l >= 0.0) return l;
  const mat2 turn = mat2(0.7986, 0.6018, -0.6018, 0.7986);
  return leafLayer(turn * g + 0.37, vLeafSeed + 131.0, gone, shown, turn) * (vCard.z < 0.0 ? 1.0 : 0.88);
}`;
const LEAF_CUT_VERT = `vCard = _card; vLeafSeed = floor(vec2(_leaf.y * 977.0, _leaf.x * 463.0));`;

function instancedDepth(side, leafSize) {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${PLACE_PARS}`)
      .replace('#include <begin_vertex>', `vec3 transformed = place(position);${leafSize ? LEAF_CUT_VERT : ''}`);
    if (!leafSize) return;
    s.uniforms.uLeafSize = { value: leafSize };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 _card; attribute vec3 _leaf; varying vec3 vCard; varying vec2 vLeafSeed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${LEAF_CUT_PARS}`)
      .replace('#include <alphatest_fragment>', 'if (vCard.z > 0.0 && leafAt(0.0, 2.0) < 0.0) discard;');
  };
  mat.customProgramCacheKey = () => (leafSize ? 'inst-depth-leaf' : 'inst-depth');
  return mat;
}

const CHUNK = 48; // meters; unit of frustum culling
const FLOATS = 9; // per instance: iPlace + iLook + iBase

// Draws thousands of instances of a few models with one draw call per model and LOD.
// Whenever the camera has moved or turned, visible instances are copied into the buffer of the
// LOD they need. It drives itself from render callbacks, so nobody has to pass it the camera.
export class InstanceLod {
  // kinds: [{ geos: [near … far], reach, max }]; items: [{ kind, x, y, base, s, rot, look: [a, b, share, sy] }]
  // reach scales the LOD distances for a kind, max hides it beyond that distance, small: one model casts all its shadows.
  // material may be a function (lod, near, far) => material; then neighboring LODs overlap between
  // near * FADE and near, and between far * FADE and far, and the material has to blend them.
  constructor(name, kinds, items, material, { side = THREE.FrontSide, leafSizes = null } = {}) {
    this.group = new THREE.Group(); this.group.name = name;
    this.kinds = kinds;
    const cell = (v) => Math.floor(v / CHUNK);
    const byChunk = new Map();
    for (const it of items) {
      const k = `${cell(it.x)},${cell(-it.y)}`;
      if (!byChunk.has(k)) byChunk.set(k, []);
      byChunk.get(k).push(it);
    }
    this.data = new Float32Array(items.length * FLOATS);
    this.chunks = [];
    let n = 0;
    for (const [k, list] of byChunk) {
      const [cx, cz] = k.split(',').map(Number);
      const lo = Math.min(...list.map((it) => it.base)), hi = Math.max(...list.map((it) => it.base));
      const chunk = { sphere: new THREE.Sphere(new THREE.Vector3((cx + 0.5) * CHUNK, (lo + hi) / 2 + 7, (cz + 0.5) * CHUNK), CHUNK * 0.71 + 9 + (hi - lo) / 2), runs: [] };
      list.sort((a, b) => a.kind - b.kind);
      list.forEach((it, i) => {
        if (!i || list[i - 1].kind !== it.kind) chunk.runs.push({ kind: it.kind, start: n, end: n });
        this.data.set([it.x, -it.y, it.s, it.rot, ...it.look, it.base], n * FLOATS);
        chunk.runs.at(-1).end = ++n;
      });
      this.chunks.push(chunk);
    }
    const counts = kinds.map((_, i) => items.reduce((c, it) => c + (it.kind === i), 0));
    const blend = typeof material === 'function';
    // [near, far] of every LOD; far of the last one is where the kind disappears
    this.ranges = kinds.map((k) => k.geos.map((_, l) => [l ? LOD_DIST[l - 1] * (k.reach ?? 1) : 0, l < k.geos.length - 1 ? LOD_DIST[l] * (k.reach ?? 1) : k.max ?? Infinity]));
    this.slack = blend ? FADE : 1;
    const depths = [0, 1, 2, 3].map((l) => instancedDepth(side, leafSizes?.[l]));
    const bin = (kind, lod, shadow) => {
      const src = kinds[kind].geos[lod], g = new THREE.InstancedBufferGeometry();
      g.index = src.index;
      for (const [a, attr] of Object.entries(src.attributes)) g.setAttribute(a, attr);
      const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(counts[kind] * FLOATS), FLOATS);
      buf.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iPlace', new THREE.InterleavedBufferAttribute(buf, 4, 0));
      g.setAttribute('iLook', new THREE.InterleavedBufferAttribute(buf, 4, 4));
      g.setAttribute('iBase', new THREE.InterleavedBufferAttribute(buf, 1, 8));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      const mesh = new THREE.Mesh(g, blend ? material(lod, ...this.ranges[kind][lod]) : material);
      mesh.name = `${name}-${kind}-lod${lod}${shadow ? '-shadow' : ''}`;
      mesh.renderOrder = 1 + lod; // after walls and ground, near models before far ones
      mesh.frustumCulled = false; mesh.visible = false; mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = !shadow; mesh.castShadow = shadow; mesh.customDepthMaterial = depths[lod];
      const b = { mesh, g, buf, n: 0 };
      if (shadow) { // casts only: draws nothing in the color pass
        mesh.onBeforeRender = () => { g.instanceCount = 0; };
        mesh.onBeforeShadow = () => { g.instanceCount = b.n; };
      }
      this.group.add(mesh);
      return b;
    };
    this.view = kinds.map((k, i) => k.geos.map((_, l) => bin(i, l, false)));
    // shadows come from the two middle LODs; at shadow-map resolution they look like the full model
    this.shade = kinds.map((k, i) => (k.geos.length > 2 && !k.small ? [bin(i, 1, true), bin(i, 2, true)] : [bin(i, Math.min(2, k.geos.length - 1), true)]));

    const driver = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3)), new THREE.MeshBasicMaterial());
    driver.geometry.boundingSphere = new THREE.Sphere();
    driver.frustumCulled = false; driver.castShadow = true; driver.name = `${name}-driver`;
    driver.onBeforeRender = (r, s, camera) => this.refreshView(camera);
    driver.onBeforeShadow = (r, o, camera, shadowCamera) => this.refreshShadow(shadowCamera);
    this.group.add(driver);
    this.lastPos = new THREE.Vector3(Infinity); this.lastDir = new THREE.Vector3(); this.lastProj = 0;
    this.lastShade = new THREE.Vector3(Infinity);
  }

  put(bin, from, to) {
    bin.buf.array.set(this.data.subarray(from * FLOATS, to * FLOATS), bin.n * FLOATS);
    bin.n += to - from;
  }

  flush(bins) {
    for (const b of bins.flat()) {
      b.mesh.visible = b.n > 0;
      b.g.instanceCount = b.n;
      if (!b.n) continue;
      b.buf.clearUpdateRanges(); b.buf.addUpdateRange(0, b.n * FLOATS); b.buf.needsUpdate = true;
    }
  }

  refreshView(camera) {
    const e = camera.matrixWorld.elements;
    _pos.set(e[12], e[13], e[14]); _dir.set(-e[8], -e[9], -e[10]);
    const proj = camera.projectionMatrix.elements[0] + camera.projectionMatrix.elements[5] * 7;
    if (_pos.distanceToSquared(this.lastPos) < 1 && _dir.dot(this.lastDir) > 0.9998 && proj === this.lastProj) return;
    this.lastPos.copy(_pos); this.lastDir.copy(_dir); this.lastProj = proj;
    _frustum.setFromProjectionMatrix(_mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // LOD distances are tuned for a 50 degree lens; an orthographic camera is always "far"
    const zoom = camera.isPerspectiveCamera ? 2.1445 / camera.projectionMatrix.elements[5] : 1e3;
    for (const b of this.view.flat()) b.n = 0;
    // near chunks first: what they cover is skipped before the costly leaf shader runs
    for (const c of this.chunks) c.d = _pos.distanceTo(c.sphere.center);
    this.chunks.sort((a, b) => a.d - b.d);
    for (const c of this.chunks) {
      const d = c.d;
      // refreshed lists show up one frame later, so keep a margin for a turning camera
      _sphere.center.copy(c.sphere.center); _sphere.radius = c.sphere.radius + 4 + d * 0.08;
      if (!_frustum.intersectsSphere(_sphere)) continue;
      const lo = Math.max(0, d - c.sphere.radius) * zoom, hi = (d + c.sphere.radius) * zoom;
      for (const run of c.runs) {
        const bins = this.view[run.kind], ranges = this.ranges[run.kind];
        for (let l = 0; l < bins.length; l++) {
          // the lists are rebuilt only once per meter of movement, so reach a little past the exact range
          const near = l ? ranges[l][0] * this.slack - 1.5 * zoom : -1, far = ranges[l][1] + (this.slack < 1 ? 1.5 * zoom : 0);
          if (hi < near || lo >= far) continue;
          if (lo >= near && hi < far) { this.put(bins[l], run.start, run.end); continue; }
          for (let i = run.start; i < run.end; i++) {
            const x = this.data[i * FLOATS] - _pos.x, y = this.data[i * FLOATS + 8] - _pos.y, z = this.data[i * FLOATS + 1] - _pos.z;
            const dist = Math.sqrt(x * x + y * y + z * z) * zoom;
            if (dist >= near && dist < far) this.put(bins[l], i, i + 1);
          }
        }
      }
    }
    this.flush(this.view);
  }

  // Gathers casters around the point the light is aimed at.
  refreshShadow(cam) {
    if (this.light?.shadow.camera !== cam) {
      let root = this.group;
      while (root.parent) root = root.parent;
      root.traverse((o) => { if (o.isLight && o.shadow?.camera === cam) this.light = o; });
    }
    _pos.setFromMatrixPosition(this.light.target.matrixWorld).setY(0);
    if (_pos.distanceToSquared(this.lastShade) < 9) return;
    this.lastShade.copy(_pos);
    const R = Math.min(160, (cam.right ?? 90) * 1.25 + 6);
    for (const b of this.shade.flat()) b.n = 0;
    for (const c of this.chunks) {
      if (Math.hypot(_pos.x - c.sphere.center.x, _pos.z - c.sphere.center.z) > R + c.sphere.radius) continue;
      for (const run of c.runs) for (let i = run.start; i < run.end; i++) {
        const d = Math.hypot(this.data[i * FLOATS] - _pos.x, this.data[i * FLOATS + 1] - _pos.z);
        const bins = this.shade[run.kind];
        if (d < R) this.put(bins[d < 24 ? 0 : bins.length - 1], i, i + 1);
      }
    }
    this.flush(this.shade);
  }
}
const _pos = new THREE.Vector3(), _dir = new THREE.Vector3(), _mat = new THREE.Matrix4();
const _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();

// ---- foliage colors ----

const GREENS = PALETTE.foliage.slice(0, 5);
const COLORS = [...GREENS, PALETTE.fallRed, PALETTE.fallOrange, PALETTE.fallGold, PALETTE.pine, CATMINT];
const RED = 5, ORANGE = 6, GOLD = 7, PINE = 8, PURPLE = 9;
const SPECIES = ['maple_a', 'maple_b', 'oak_a', 'oak_b', 'pine_a', 'pine_b', 'hedge_a', 'birch_a', 'crab_a', 'young_a', 'arbor_a', 'shrub_a'];
const HEDGE = 6, BIRCH_CLUMP = 7, CRAB = 8, YOUNG = 9, ARBOR = 10, SHRUB = 11;
const SIZE = [[3.9, 10], [4.3, 9.2], [4.9, 14.6], [5.4, 13.3], [3.7, 16.5], [3.3, 14], null, [2.6, 11], [2.4, 4.5], [1.3, 5.6], [0.62, 3.2]]; // crown radius and height of the models, m
const SMALL = { reach: 0.6, small: true }; // small things swap to cheaper models sooner
const LODS = { ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((k) => [k, { reach: 0.6 }])), [HEDGE]: { reach: 0.6, max: 420 }, [SHRUB]: { reach: 0.5, max: 300, small: true }, [CRAB]: SMALL, [YOUNG]: SMALL, [ARBOR]: SMALL };

const LEAF_PARS = `attribute vec3 _leaf; attribute vec3 _card; attribute float _ao; uniform vec3 uFoliage[${COLORS.length}]; uniform vec3 uBark[3];
varying vec3 vCard; varying vec2 vLeafSeed; varying vec2 vFade; uniform vec2 uRange;`;
// Each leaf cluster picks color A or B, so a tree can be green with a few red or gold boughs.
const LEAF_VERT = `
  float seed = iPlace.x * 0.37 + iPlace.y * 0.73;
  float pick = step(gHash(vec2(_leaf.x * 91.7, seed)), fract(iLook.z));
  if (_leaf.y > 0.93) pick = 1.0 - pick; // a few stray sprays of the other color
  vec3 leafC = mix(uFoliage[int(iLook.x + 0.5)], uFoliage[int(iLook.y + 0.5)], pick);
  leafC *= 0.88 + 0.24 * gHash(vec2(_leaf.y * 57.3, 3.1)) + 0.10 * (gHash(vec2(_leaf.x * 13.0, seed + 5.0)) - 0.5);
  vTint = (_leaf.z > 0.5 ? leafC : uBark[_leaf.x < 0.25 && iLook.z >= 1.0 ? 2 : int(_leaf.x * 2.0 + 0.5)]) * _ao; // brown bark, mulch or birch bark
  vGlow = lampLight(vTint, pool) * (0.5 - 0.3 * objectNormal.y);
  float backlight = max(0.0, dot(normalize(transformed - cameraPosition), uSunDir));
  vGlow += vTint * vec3(0.28, 0.22, 0.12) * backlight * backlight * uSunUp * step(0.5, _leaf.z);
  ${LEAF_CUT_VERT}
  // same distance as refreshView: scaled to a 50 degree lens, huge for orthographic cameras
  float lodDist = distance(vec3(iPlace.x, iBase, iPlace.y), cameraPosition) * (projectionMatrix[3][3] > 0.5 ? 1e3 : 2.1445 / projectionMatrix[1][1]);
  float a0 = uRange.x * ${FADE}, b0 = uRange.y * ${FADE};
  // the new model's leaves are in place before the old ones start to go, so the canopy never thins out
  vFade = vec2(smoothstep(mix(b0, uRange.y, 0.35), uRange.y, lodDist), uRange.x > 0.0 ? smoothstep(a0, mix(a0, uRange.x, 0.65), lodDist) : 1.0);`;
const LEAF_FRAG_PARS = `${LEAF_CUT_PARS}\nvarying vec2 vFade;`;
const LEAF_TINT = `
  if (vCard.z != 0.0) { tint = leafAt(vFade.x, vFade.y >= 1.0 ? 2.0 : vFade.y); if (tint < 0.0) discard; }
  else if (vFade.x >= 1.0 || vFade.y <= 0.0) discard;`;

// Picks [color A, color B, share of B, height scale] for a tree. c is uniform in 0-1.
function treeLook(t, rand) {
  const a = rand(), b = rand(), vary = 0.92 + rand() * 0.2, sy = t.sy ?? vary;
  if (t.look) return [...t.look, sy];
  if (t.conifer) return [PINE, PINE, 0, sy];
  const green = Math.floor(a * GREENS.length), fall = [RED, ORANGE, GOLD, ORANGE][Math.floor(b * 4)];
  // early fall: most trees green, some with a turning bough or two, a few fully turned;
  // t.show (0-1) adds red and orange around the landmarks
  const turned = (t.forest ? 0.09 : 0.13) + 0.08 * t.show, mixed = (t.forest ? 0.27 : 0.36) + 0.2 * t.show;
  if (t.show > 0.3 && !t.forest && t.c < turned) { const warm = t.warm ?? (b < 0.55 ? RED : ORANGE); return [warm, warm === RED ? ORANGE : a < 0.5 ? RED : GOLD, 0.35, sy]; }
  if (t.c < turned) {
    const other = a < 0.7 ? { [RED]: ORANGE, [ORANGE]: a < 0.35 ? RED : GOLD, [GOLD]: ORANGE }[fall] : green;
    return [fall, other, 0.4, sy];
  }
  if (t.c < mixed) return [green, fall, 0.16 + b * 0.2, sy];
  return [green, (green + 2) % GREENS.length, 0.35, sy];
}

const models = loadGeometries('trees.glb'); // start fetching while the map data downloads
models.catch(() => {}); // reported where it is used
// doors and glazed walls of the building models (assets/nature/build_openings.py); hedges stay clear of them
const openings = fetch(new URL('../../assets/nature/openings.json', import.meta.url)).then((r) => (r.ok ? r.json() : [])).catch(() => []);
// Solid doors, which that list of glass misses: [x, y] just outside the step.
const SOLID_DOORS = [[-687.7, 221.6], [-139.6, 449.1]]; // Woodland Hill 8, Knight Auditorium west

export async function buildTrees(campus, collision) {
  const rand = mulberry32(20261201);
  const noise = valueNoise(77);
  const { bounds, boundary } = campus;
  const field = groundField(campus);
  const occ = new Raster(bounds); // hard no-go
  const nearPath = new Raster(bounds); // band alongside paths/roads
  const nearBldg = new Raster(bounds);
  const wall = new Raster(bounds); // close enough for a full-size canopy to grow into the facade
  for (const b of campus.buildings) { occ.fillPolygon(b.pts, 3); if (b.campus) nearBldg.fillPolygon(b.pts, 12); wall.fillPolygon(b.pts, 6); }
  for (const r of campus.roads) {
    occ.fillLine(r.pts, r.width / 2 + (r.kind === 'road' ? 2.5 : 1.5));
    if (isPlaza(r)) occ.fillPolygon(r.pts, 1);
    nearPath.fillLine(r.pts, r.width / 2 + (r.kind === 'road' ? 9 : 7));
  }
  for (const s of campus.streams) occ.fillLine(s.pts, s.width / 2 + 0.5);
  for (const a of campus.areas) if (a.kind === 'pitch' || a.kind === 'parking' || a.kind === 'water' || a.kind === 'track') occ.fillPolygon(a.pts, 3);
  if (campus.globe) occ.fillLine([campus.globe, campus.globe], 13);
  const entrances = clearEntrances(campus, occ);
  const glazed = nearby([...await openings, ...SOLID_DOORS]);
  const survey = campus.survey && surveyTrees(campus, collision, entrances, glazed);

  const zones = campus.areas.filter((a) => a.kind === 'wood' || a.kind === 'wetland' || a.kind === 'grass').map((a) => ({ ...a, bb: bbox(a.pts) }));
  const zoneAt = (x, y) => {
    for (let i = zones.length - 1; i >= 0; i--) {
      const z = zones[i];
      if (x < z.bb.minX || x > z.bb.maxX || y < z.bb.minY || y > z.bb.maxY) continue;
      if (pointInPolygon(x, y, z.pts)) return z.kind;
    }
    return null;
  };

  const trees = [];
  const STEP = 6.5;
  if (survey) trees.push(...survey.trees);
  for (let y = bounds.minY; y < bounds.maxY; y += STEP) {
    for (let x = bounds.minX; x < bounds.maxX; x += STEP) {
      const px = x + (rand() - 0.5) * STEP * 0.95, py = y + (rand() - 0.5) * STEP * 0.95;
      const r0 = rand(), r1 = rand(), r2 = rand(), r3 = rand();
      if (occ.get(px, py) || field.grassAt(px, py) < 0.5) continue; // the raster is coarse, the field is exact
      if (survey?.covers(px, py)) {
        // the survey has the real trees; the rule only closes holes in the canopy of the dense woods
        if (r0 > 0.7 || survey.crowded(px, py, 4.5) || !survey.inWood(px, py) || taken(collision, px, py, 1.6)) continue;
        trees.push(woodTree(px, py, r1 < 0.2, r2, r3, wall.get(px, py)));
        continue;
      }
      if (survey?.crowded(px, py, 2)) continue;
      const zone = zoneAt(px, py);
      // campus land past the edge of the survey continues the woods around it
      const inCampus = !survey && (boundary ? pointInPolygon(px, py, boundary) : true);
      const grove = noise(px / 70, py / 70);
      let p, forest = false;
      if (zone === 'wood') { p = 0.92; forest = true; }
      else if (zone === 'wetland') p = 0.35;
      else if (!inCampus) { p = zone === 'grass' ? 0.1 : 0.55 + grove * 0.35; forest = p > 0.75; }
      else {
        // campus lawns: trees along path edges and in occasional groves, lawns open
        const edge = nearPath.get(px, py);
        p = edge ? 0.2 : 0.025;
        if (grove > 0.68) p = Math.max(p, 0.55);
        if (zone === 'grass') p *= 0.6;
        if (nearBldg.get(px, py)) p *= 0.5;
      }
      if (survey && zone !== 'grass') { p = Math.min(p, 0.8) * 0.48; forest = true; } // the surveyed woods are tall and fairly open; match them across the edge
      if (r0 > p || taken(collision, px, py, 1.6)) continue;
      const conifer = r1 < (forest ? 0.3 : 0.18) + (grove > 0.6 ? 0.1 : 0);
      if (survey && forest) { trees.push(woodTree(px, py, conifer, r2, r3, wall.get(px, py))); continue; }
      const s = ((forest ? 0.85 : 0.8) + r2 * 0.5) * (wall.get(px, py) ? 0.68 : 1);
      trees.push({ x: px, y: py, s, conifer, c: r3, rot: r2 * Math.PI * 2, forest });
    }
  }

  // red and orange maples framing the landmark fronts, as in the reference renders
  if (!survey) for (const b of campus.buildings) if (FALL_SHOW.has(b.num)) for (const deg of APPROACHES[b.num] ?? []) {
    const a = (deg * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
    for (const [out, side] of [[27, 17], [27, -17], [36, 25], [36, -25], [17, 33], [17, -33]]) {
      const x = b.centroid.x + dx * out - dy * side, y = b.centroid.y + dy * out + dx * side;
      if (occ.get(x, y) || field.grassAt(x, y) < 0.5 || trees.some((t) => Math.hypot(t.x - x, t.y - y) < 6.5)) continue;
      trees.push({ x, y, s: 0.82 + 0.004 * side, conifer: false, c: 0, rot: out + side, forest: false, warm: Math.abs(side) === 25 ? ORANGE : RED });
    }
  }

  // `cut` trees hold their place until the looks are drawn, so nothing fills the gap and no other tree changes color
  for (const t of trees) if (!t.cut) collision.addCircle(t.x, t.y, t.trunk ?? 0.45 * t.s, t.height ? Math.min(6, t.height) : 6);

  const look = mulberry32(4711); // separate stream, so colors never disturb placement
  const marks = [campus.globe, ...campus.buildings.filter((b) => FALL_SHOW.has(b.num)).map((b) => b.centroid)].filter(Boolean);
  const items = trees.map((t) => {
    const near = Math.min(...marks.map((m) => Math.hypot(m.x - t.x, m.y - t.y)));
    t.show = 1 - THREE.MathUtils.smoothstep(near, 45, 95);
    // oaks gather in the woods, maples on the lawns
    const kind = t.kind ?? (t.conifer ? 4 : look() < (t.forest ? 0.6 : 0.3) ? 2 : 0) + (look() < 0.5 ? 1 : 0);
    // on a slope the trunk sinks to the lowest ground around it, so no root hangs in the air
    const r = t.kind === ARBOR ? 0.3 : 0.5 * t.s, soil = campus.terrain.heightAt;
    // only a fill (the hill at the chapel) lifts a trunk off the terrain, never the edge of a walk or a step
    const under = collision.groundAt(t.x, t.y) - soil(t.x, t.y) > 0.2 ? collision.groundAt : soil;
    const base = Math.min(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dy]) => under(t.x + dx, t.y + dy)));
    return { kind, x: t.x, y: t.y, base, s: t.s, rot: t.rot, look: treeLook(t, look) };
  }).filter((_, i) => !trees[i].cut);
  const beds = plantBeds(campus, entrances, glazed, collision);
  items.push(...beds);

  const group = new THREE.Group();
  group.name = 'trees';
  if (survey) group.add(...appleBed(campus), ...islandBeds(survey.islands, collision));
  clearTurf(field, bounds, [...trees.filter((t) => t.kind === YOUNG).map((t) => [t.x, t.y, 0.8]), ...beds.filter((i) => i.kind === SHRUB).map((i) => [i.x, i.y, 0.8 * i.s])]);
  await models.then((geos) => {
    const kinds = SPECIES.map((n) => ({ geos: [0, 1, 2, 3].map((l) => geos[`${n}_${l}`]) }));
    for (const [k, o] of Object.entries(LODS)) Object.assign(kinds[k], o);
    const foliage = { uFoliage: { value: COLORS.map((c) => new THREE.Color(c)) }, uBark: { value: [BARK, MULCH, BIRCH].map((c) => new THREE.Color(c)) } };
    const material = (lod, near, far) => instancedMaterial(field, {
      pars: LEAF_PARS, vertGLSL: LEAF_VERT, fragPars: LEAF_FRAG_PARS, tintGLSL: LEAF_TINT, side: THREE.DoubleSide,
      uniforms: { ...foliage, uLeafSize: { value: LEAF_SIZES[lod] }, uRange: { value: new THREE.Vector2(near, Math.min(far, 1e8)) } },
    });
    group.add(new InstanceLod('foliage', kinds, items, material, { side: THREE.DoubleSide, leafSizes: LEAF_SIZES }).group);
  }).catch((e) => console.error('Tree models failed to load', e));
  return { group, count: trees.length, occupancy: occ };
}

// Fast "is one of these points within r of (x, y)?" for r up to 4 m.
function nearby(points) {
  const cells = new Map(), key = (x, y) => Math.floor(x / 4) * 4096 + Math.floor(y / 4);
  for (const p of points) for (let i = -4; i <= 4; i += 4) for (let j = -4; j <= 4; j += 4) {
    const k = key(p[0] + i, p[1] + j);
    if (cells.has(k)) cells.get(k).push(p); else cells.set(k, [p]);
  }
  return (x, y, r) => !!cells.get(key(x, y))?.some(([px, py]) => Math.hypot(px - x, py - y) < r);
}

// Keeps doorways open: marks the ground where walkways meet campus buildings, and the
// formal approaches in APPROACHES. Returns a raster of just those openings for the hedges.
function clearEntrances(campus, occ) {
  const open = new Raster(campus.bounds);
  const mark = (a, b, r) => { occ.fillLine([a, b], r); open.fillLine([a, b], r); };
  const halls = campus.buildings.filter((b) => b.campus && b.area > 120).map((b) => ({ b, bb: bbox(b.pts) }));
  for (const r of campus.roads) {
    if (r.kind === 'road') continue;
    for (const p of [r.pts[0], r.pts.at(-1)]) {
      for (const { b, bb } of halls) {
        if (p.x < bb.minX - 3 || p.x > bb.maxX + 3 || p.y < bb.minY - 3 || p.y > bb.maxY + 3) continue;
        if (distToPolygon(p.x, p.y, b.pts) < 3) mark(p, p, 5);
      }
    }
  }
  for (const { a, b, clear } of DOOR_LANES) mark(a, b, clear);
  for (const { b } of halls) for (const deg of APPROACHES[b.num] ?? []) {
    const a = (deg * Math.PI) / 180, c = b.centroid;
    const e = { x: c.x + Math.cos(a) * 42, y: c.y + Math.sin(a) * 42 };
    occ.fillLine([c, e], 9); open.fillLine([c, e], 4); // hedges may come right up to the steps
  }
  return open;
}

// ---- surveyed trees ----

const CELL = 12; // grid for neighbor tests, m; twice the largest crown is still within one cell around
const MAX_CROWN = 1.75, MAX_HEIGHT = 27; // caps for the largest scale of a model and the tallest tree
const OLIN = { minX: -60, maxX: 440, minY: -430, maxY: -135 }; // neighbors the survey covers beyond the campus boundary
const ISLAND = 1.15; // radius of the kerbed bed around a tree in a parking lot or plaza
const BIRCHES = { x: -258, y: 172, r: 14 }; // island in the conference center's drive (general/32, aerial/17)
// young trees at the chapel (27/04, 27/06): three maples in their red leaves and slim white-stemmed birches
const CHAPEL_MAPLES = [[104.5, 174.5, 5.4], [108.2, 174.9, 5.2], [101.6, 170.2, 6.4]], CHAPEL_BIRCHES = [[110.3, 180.4, 4], [110.3, 186.6, 4.2], [106.5, 174.2, 3.6], [101.9, 173.2, 3.9], [99.8, 172.6, 4.1]];
const WHITE_BARK = 1; // added to a tree's color share, see LEAF_VERT
const ORNAMENTALS = [{ x: 171, y: 210, r: 12 }, { x: 150, y: 475, r: 12 }]; // Reynolds front; dogwoods at Tomasso
// Newton's apple trees: photo position on Wikimedia Commons, mulch bed from aerial/06
const APPLES = { x: 106.5, y: 488.5, w: 6.2, h: 7.6 };
// surveyed trees left out because their crowns hide the wall letters: Canfield (Johnson House, sigma phi epsilon, sigma kappa), Keith (FIRST GEN, chi omega, kappa kappa gamma)
const LETTER_VIEWS = [[172.2, 105.7], [165.2, 91.3], [172.3, 36], [178.6, 25.8], [162.3, 55.4], [175.3, 111.3]];
// arborvitae screens between Forest Street and the Nichols lot, read off aerial/18
const SCREENS = [{ from: [380.5, 382.5], to: [404.3, 366.7], n: 25 }, { from: [353.9, 376], to: [365.6, 370], n: 11 }];

// Does anything solid stand within c of (x, y)?
function taken(collision, x, y, c) {
  for (const o of collision.query(x - c, y - c, x + c, y + c)) {
    if (o.type === 'circle' ? Math.hypot(o.x - x, o.y - y) < o.r + c : o.type === 'poly' && distToPolygon(x, y, o.pts) < c) return true;
  }
  return false;
}

// Picks the model and stretch that come closest to a measured crown radius and height.
function fit(r, h, kinds, noise = 0) {
  let best = null;
  kinds.forEach((kind, i) => {
    const [R, H] = SIZE[kind], miss = Math.abs(Math.log((h * R) / (H * r))) + (i % 2 ? noise : 1 - noise) * 0.25;
    if (best && miss >= best.miss) return;
    // a very slim crown grows a little wider instead of being stretched into a pole
    const s = Math.min(MAX_CROWN, Math.max(r / R, h / (1.6 * H), 0.3));
    best = { miss, kind, s, sy: Math.min(1.7, Math.max(0.72, h / (H * s))) };
  });
  return best;
}
const LEAFY = [0, 1, 2, 3], PINES = [4, 5];

// A tree of the surveyed woods' typical size, for places without measurements.
function woodTree(x, y, conifer, a, c, tight) {
  const r = (3.9 + a * 2.6) * (tight ? 0.7 : 1), h = 15 + ((a * 7.3) % 1) * 9;
  const { kind, s, sy } = fit(r, h, conifer ? PINES : LEAFY.slice(2), c * 7 % 1);
  return { x, y, s, sy, kind, conifer, c, rot: a * Math.PI * 2, forest: true };
}

// Trees of campus.survey as { trees, covers, crowded, inWood }. Positions are crown centers and the map is
// about 1 m off, so a trunk that would stand on something moves a little; if that doesn't help the tree is left out.
function surveyTrees(campus, collision, entrances, glazed) {
  const { survey, boundary, spawn } = campus, field = groundField(campus), rand = mulberry32(20261226);
  const [x0, y0, x1, y1] = survey.extent;
  const covers = (x, y) => x > x0 && x < x1 && y > y0 && y < y1
    && ((boundary && pointInPolygon(x, y, boundary)) || (x > OLIN.minX && x < OLIN.maxX && y > OLIN.minY && y < OLIN.maxY));

  // things to keep clear of, as boxes: center, unit direction, half length, half width
  const boxes = [];
  const box = (x, y, dx, dy, hl, hw) => boxes.push({ x, y, dx, dy, hl, hw, r: Math.hypot(hl, hw) });
  const strip = (e, hw) => { const dx = e.x2 - e.x1, dy = e.y2 - e.y1, L = Math.hypot(dx, dy) || 1; box((e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2, dx / L, dy / L, L / 2 + 0.6, hw); };
  for (const s of survey.stairs) { const a = (s.bearingDeg * Math.PI) / 180; box(s.x, s.y, Math.sin(a), Math.cos(a), s.length / 2 + 1.2, s.width / 2 + 0.9); }
  for (const s of survey.seating) if (s.x1 !== undefined) strip(s, 1.1); else box(s.x, s.y, 1, 0, 1.8, 1.8);
  for (const p of survey.parkingRows) {
    const a = (p.stallAngleDeg * Math.PI) / 180, o = p.sides === 2 ? 0 : 2.7, dx = Math.cos(a) * o, dy = Math.sin(a) * o;
    strip({ x1: p.x1 + dx, y1: p.y1 + dy, x2: p.x2 + dx, y2: p.y2 + dy }, p.sides === 2 ? 5.6 : 3);
  }
  // c: clear radius on the ground, solid: distance to anything built; byHand skips the rules about doors
  const free = (x, y, c, solid, byHand) => {
    if (field.grassAt(x, y) < 0.5 || (!byHand && entrances.get(x, y))) return false;
    for (let k = 0; k < 8; k++) if (field.grassAt(x + Math.cos(k * 0.785) * c, y + Math.sin(k * 0.785) * c) < 0.5) return false;
    for (const b of boxes) {
      const dx = x - b.x, dy = y - b.y;
      if (Math.abs(dx) < b.r && Math.abs(dy) < b.r && Math.abs(dx * b.dx + dy * b.dy) < b.hl && Math.abs(dy * b.dx - dx * b.dy) < b.hw) return false;
    }
    if (!byHand && glazed(x, y, 2.6)) return false;
    return !taken(collision, x, y, solid);
  };
  const settle = (x, y, c, reach, solid = c, byHand = false) => {
    if (free(x, y, c, solid, byHand)) return { x, y };
    for (let d = 0.8; d <= reach; d += 0.8) for (let k = 0; k < 8; k++) {
      const p = { x: x + Math.cos(k * 0.785 + d) * d, y: y + Math.sin(k * 0.785 + d) * d };
      if (free(p.x, p.y, c, solid, byHand)) return p;
    }
    return null;
  };

  const grid = new Map(), key = (i, j) => i * 4096 + j;
  const crowded = (x, y, m, share = 0.75) => {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const t of grid.get(key(a, b)) ?? []) if (Math.hypot(t.x - x, t.y - y) < t.r * share + m) return true;
    return false;
  };
  const trees = [];
  const add = (t) => {
    trees.push(t);
    const k = key(Math.floor(t.x / CELL), Math.floor(t.y / CELL));
    if (grid.has(k)) grid.get(k).push(t); else grid.set(k, [t]);
  };
  const within = (a, x, y) => Math.hypot(a.x - x, a.y - y) < a.r;
  const inBed = (x, y) => Math.abs(x - APPLES.x) < APPLES.w && Math.abs(y - APPLES.y) < APPLES.h;
  const tall = campus.buildings.map((b) => ({ pts: b.pts, bb: bbox(b.pts) }));

  // the screens come first: the survey sees parts of them as single conifers
  for (const { from: [ax, ay], to: [bx, by], n } of SCREENS) for (let i = 0; i < n; i++) {
    const t = i / (n - 1), s = 0.95 + rand() * 0.2, p = settle(ax + (bx - ax) * t, ay + (by - ay) * t, 0.4, 1.7);
    if (p) add({ ...p, r: 0.6, s, sy: 0.95 + rand() * 0.1, kind: ARBOR, look: [PINE, 3, 0.3], c: 0, rot: rand() * 6.28, trunk: 0.5 * s, height: 3 });
  }
  // Trees in planted islands of parking lots and plazas, which the map doesn't draw: they get a small kerbed bed of
  // their own where it fits between the stalls, aisles and walks.
  const islands = [], paved = campus.areas.filter((a) => a.kind === 'parking').concat(campus.roads.filter(isPlaza)).map((a) => ({ pts: a.pts, bb: bbox(a.pts) }));
  const lanes = campus.roads.filter((r) => !isPlaza(r)).map((r) => ({ r, bb: bbox(r.pts) })), stalls = parkingStalls(campus).filter((s) => s.open);
  const island = (x, y) => {
    const lot = paved.find(({ pts, bb }) => x > bb.minX && x < bb.maxX && y > bb.minY && y < bb.maxY && pointInPolygon(x, y, pts));
    if (!lot) return null;
    const near = lanes.filter(({ bb }) => x > bb.minX - 9 && x < bb.maxX + 9 && y > bb.minY - 9 && y < bb.maxY + 9), cars = stalls.filter((s) => Math.hypot(s.x - x, s.y - y) < 11);
    const fits = (px, py) => {
      if (campus.globe && Math.hypot(px - campus.globe.x, py - campus.globe.y) < 14) return false;
      for (const s of cars) {
        const dx = px - s.x, dy = py - s.y, w = Math.hypot(s.wx, s.wy);
        const u = dx * s.ux + dy * s.uy, v = Math.abs(dx * s.uy - dy * s.ux);
        if (u > -ISLAND && u < 5.2 + ISLAND && v < w / 2 + ISLAND) return false;
      }
      for (const { r } of near) for (let i = 1; i < r.pts.length; i++) if (distToSegment(px, py, r.pts[i - 1].x, r.pts[i - 1].y, r.pts[i].x, r.pts[i].y) < r.width / 2 + ISLAND + 0.2) return false;
      return !entrances.get(px, py) && !glazed(px, py, 3.5) && !taken(collision, px, py, ISLAND + 0.6) && !islands.some((o) => Math.hypot(o.x - px, o.y - py) < 3);
    };
    for (let d = 0; d <= 2; d += 0.5) for (let k = 0; k < (d ? 8 : 1); k++) {
      const p = { x: x + Math.cos(k * 0.785) * d, y: y + Math.sin(k * 0.785) * d };
      if (pointInPolygon(p.x, p.y, lot.pts) && fits(p.x, p.y)) { islands.push(p); return p; }
    }
    return null;
  };
  for (const [list, look] of [[CHAPEL_MAPLES, [RED, 3, 0.35]], [CHAPEL_BIRCHES, [4, 1, 0.4 + WHITE_BARK]]]) for (const [x, y, h] of list) {
    const p = settle(x, y, 0.4, 0.8, 0.45, true), s = look[0] === RED ? 0.9 : 0.66;
    if (p) add({ ...p, r: 1.2 * s, s, sy: h / (5.6 * s), kind: YOUNG, look, c: 0, rot: rand() * 6.28, trunk: 0.12, height: 4 });
  }
  const plant = ([x, y, r, h, type], forest) => {
    const c = rand(), a = rand(), n = rand();
    if (crowded(x, y, 1.4, 0)) return;
    // the first view, from the spawn point past the Globe, stays open
    if (spawn && Math.hypot(x - spawn.x, y - spawn.y) < 24 && Math.abs(Math.atan2(x - spawn.x, y - spawn.y)) < 0.75) return;
    // room for the trunk, and for the low boughs of conifers and small trees, next to cars, containers and walls
    const trunk = Math.min(0.8, 0.45 * Math.max(r / 4.4, h / 20)), solid = type === 1 ? Math.min(2.4, Math.max(1.2, r * 0.6)) : h < 7 ? 1.3 : trunk + 0.7;
    const p = settle(x, y, type === 2 || h < 5 ? 0.6 : 0.9, Math.max(1.7, Math.min(3.4, r * 0.6)), solid) ?? island(x, y);
    if (!p) return;
    const t = { ...p, r, c, rot: a * Math.PI * 2, forest, conifer: type === 1, cut: LETTER_VIEWS.some(([a, b]) => Math.hypot(a - x, b - y) < 0.1) };
    // crowns stop at the walls of buildings
    let wall = 12;
    for (const { pts, bb } of tall) if (p.x > bb.minX - 11 && p.x < bb.maxX + 11 && p.y > bb.minY - 11 && p.y < bb.maxY + 11) wall = Math.min(wall, distToPolygon(p.x, p.y, pts));
    if (wall < 11) r = Math.min(r, Math.max(1.2, wall * 1.05));
    h = Math.min(h, MAX_HEIGHT);
    if (forest) r *= 0.86; // crowns in the woods share their edges; less overlap also draws faster
    const use = (kind, look, trunk) => { const f = fit(r, h, [kind]); Object.assign(t, { kind, look, s: f.s, sy: f.sy, trunk: trunk * f.s, height: h }); };
    if (type === 2) { h = 4 + n * 0.9; r = 1; use(YOUNG, null, 0.12); }
    else if (type === 1) Object.assign(t, fit(r, h, PINES, n));
    else if (within(BIRCHES, x, y)) { r = Math.max(2.6, r * 0.8); use(BIRCH_CLUMP, [4, n < 0.4 ? GOLD : 0, 0.3], 0.35); }
    else if (inBed(x, y)) { h = Math.max(h, 4.2); use(CRAB, [0, 4, 0.35], 0.3); }
    else if (h < 10 && ORNAMENTALS.some((o) => within(o, x, y))) use(CRAB, [n < 0.5 ? 1 : 3, RED, 0.16], 0.3);
    // on lawns: young shade trees with a mulch ring, or low ornamentals
    else if (!forest && h < 7 && r < 2.8) { if (r < 2.4 && n < 0.7) use(YOUNG, null, 0.12); else use(CRAB, n < 0.5 ? [1, RED, 0.12] : n < 0.62 ? [RED, 2, 0.4] : [2, 4, 0.4], 0.3); }
    else Object.assign(t, fit(r, h, forest && h > 14 ? LEAFY.slice(2) : LEAFY, n));
    delete t.miss;
    add(t);
  };
  for (const t of survey.trees) plant(t, false);
  for (const t of survey.woodTrees) plant(t, true);

  const pts = (ring) => ring.map(([x, y]) => ({ x, y }));
  const woods = survey.denseWood.map((w) => { const outer = pts(w.outer); return { outer, bb: bbox(outer), holes: (w.holes ?? []).map(pts) }; });
  const inWood = (x, y) => woods.some(({ outer, bb, holes }) => x > bb.minX && x < bb.maxX && y > bb.minY && y < bb.maxY && pointInPolygon(x, y, outer) && !holes.some((h) => pointInPolygon(x, y, h)));
  paintWoods(field, campus.bounds, woods);
  return { trees, covers, crowded, inWood, islands };
}

// Granite rings filled with mulch around the trees that stand in paved ground.
function islandBeds(islands, collision) {
  if (!islands.length) return [];
  const paint = (g, hex) => {
    const c = new THREE.Color(hex), n = g.attributes.position.count;
    return g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => c.toArray()[i % 3]), 3));
  };
  const profile = [[ISLAND, -0.25], [ISLAND, 0.14], [ISLAND - 0.16, 0.14], [ISLAND - 0.16, 0.05]].map(([r, y]) => new THREE.Vector2(r, y));
  const kerb = paint(new THREE.LatheGeometry(profile, 14), PALETTE.granite).toNonIndexed(), fill = paint(new THREE.ConeGeometry(ISLAND - 0.1, 0.12, 14, 1, true), MULCH).toNonIndexed();
  kerb.computeVertexNormals(); fill.translate(0, 0.13, 0);
  const mesh = new THREE.Mesh(mergeGeometries(islands.flatMap(({ x, y }) => [kerb, fill].map((g) => g.clone().translate(x, collision.groundAt(x, y), -y)))), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = 'tree-islands'; mesh.receiveShadow = true;
  return [mesh];
}

// Gives the ground under the surveyed woods its woodland floor: the G channel of the shared land texture (ground.js).
function paintWoods(field, bounds, woods) {
  const tex = field.uniforms.uGLand.value, { data, width, height } = tex.image, c = document.createElement('canvas');
  c.width = width; c.height = height;
  const g = c.getContext('2d', { willReadFrequently: true }), sx = width / (bounds.maxX - bounds.minX), sy = height / (bounds.maxY - bounds.minY);
  g.setTransform(sx, 0, 0, sy, -bounds.minX * sx, -bounds.minY * sy);
  g.filter = 'blur(2px)'; g.fillStyle = '#fff';
  for (const w of woods) {
    g.beginPath();
    for (const ring of [w.outer, ...w.holes]) { ring.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); }
    g.fill('evenodd');
  }
  const px = g.getImageData(0, 0, width, height).data;
  for (let i = 0; i < px.length; i += 4) data[i + 1] = Math.max(data[i + 1], px[i + 3]);
  tex.needsUpdate = true;
}

// The mulch under Newton's apple trees.
function appleBed(campus) {
  const bed = new Surface(pavement(campus).drape, { lift: 0.03 }), ring = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2, wave = 1 + 0.05 * Math.sin(3 * a + 1) + 0.03 * Math.sin(5 * a);
    ring.push({ x: APPLES.x + Math.cos(a) * APPLES.w * 1.12 * wave, y: APPLES.y + Math.sin(a) * APPLES.h * 1.12 * wave });
  }
  bed.shape(ring);
  const f = groundField(campus);
  clearTurf(f, campus.bounds, null, (x, y) => pointInPolygon(x, y, ring), bbox(ring));
  return bed.meshes(new THREE.MeshLambertMaterial({ color: MULCH, polygonOffset: true, polygonOffsetFactor: -0.4, polygonOffsetUnits: -16 }), 'apple-bed');
}

// Marks mulched ground in the shared grass mask, so no tufts grow through it. spots: [x, y, radius].
function clearTurf(field, bounds, spots, inside, area) {
  const tex = field.uniforms.uGMask.value, { data, width, height } = tex.image;
  const sx = width / (bounds.maxX - bounds.minX), sy = height / (bounds.maxY - bounds.minY);
  const wipe = (b, hit) => {
    for (let j = Math.max(0, Math.floor((b.minY - bounds.minY) * sy)); j <= Math.min(height - 1, (b.maxY - bounds.minY) * sy); j++)
      for (let i = Math.max(0, Math.floor((b.minX - bounds.minX) * sx)); i <= Math.min(width - 1, (b.maxX - bounds.minX) * sx); i++)
        if (hit((i + 0.5) / sx + bounds.minX, (j + 0.5) / sy + bounds.minY)) data[j * width + i] = 0;
  };
  if (inside) wipe(area, inside);
  else for (const [x, y, r] of spots) wipe({ minX: x - r, minY: y - r, maxX: x + r, maxY: y + r }, (a, b) => Math.hypot(a - x, b - y) < r);
  tex.needsUpdate = true;
}

// ---- foundation planting ----

const CLIPPED = new Set(['15', '54']); // halls with trimmed hedges: Coleman (15/03), Park Manor Central (general/03)
// [color A, color B, share of B, size]: yew, rhododendron, light green shrubs, burning bush
const BUSHES = [[PINE, 3, 0.35, 1], [3, 0, 0.3, 1.2], [1, 4, 0.4, 0.95], [RED, 0, 0.12, 1]];
const EDGING = [[PURPLE, 0, 0.35, 0.62], [4, GOLD, 0.15, 0.5], [GOLD, 4, 0.4, 0.45], [2, 4, 0.5, 0.55]]; // catmint, hosta, mums, ground cover

// Beds along campus building walls: every wall is split into stretches of loose shrubs, mixed beds, open lawn
// or, here and there, a clipped hedge. Doors, steps, paths and neighboring buildings stay clear.
function plantBeds(campus, entrances, glazed, collision) {
  const paths = new Raster(campus.bounds), field = groundField(campus), surfaceAt = collision.groundAt;
  for (const r of campus.roads) paths.fillLine(smoothLine(r.pts), r.width / 2 + 0.6);
  let solids = []; // around the building at hand
  const blocked = (x, y, m = 0.55) => {
    if (paths.get(x, y) || entrances.get(x, y)) return true;
    if (glazed(x, y, 1.6)) return true;
    // steps, porches and other walls, including the extra solids that building models bring along
    for (const o of solids) {
      if (x < o.bb.minX - 1.3 || x > o.bb.maxX + 1.3 || y < o.bb.minY - 1.3 || y > o.bb.maxY + 1.3) continue;
      if (o.pts ? pointInPolygon(x, y, o.pts) || distToPolygon(x, y, o.pts) < m : Math.hypot(o.x - x, o.y - y) < o.r + 0.5) return true;
    }
    return false;
  };
  const items = [], STEP = 0.25;
  for (const b of campus.buildings) {
    if (!b.campus || b.style === 'house' || b.area < 120 || b.num === '27') continue; // the chapel's walls stand bare, 27/06
    const rand = mulberry32(Math.round(b.area * 100)), n = b.pts.length, bb = bbox(b.pts);
    solids = [...collision.query(bb.minX - 4, bb.minY - 4, bb.maxX + 4, bb.maxY + 4)].filter((o) => o.type !== 'seg')
      .map((o) => ({ pts: o.pts, x: o.x, y: o.y, r: o.r, bb: o.pts ? bbox(o.pts) : { minX: o.x - o.r, maxX: o.x + o.r, minY: o.y - o.r, maxY: o.y + o.r } }))
      .filter((o) => o.bb.maxX > bb.minX - 4 && o.bb.minX < bb.maxX + 4 && o.bb.maxY > bb.minY - 4 && o.bb.minY < bb.maxY + 4);
    // one plant list per building, like a real planting plan
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const bushes = [BUSHES[0], pick(BUSHES), pick(BUSHES)], edging = [pick(EDGING), pick(EDGING)], trimmed = CLIPPED.has(b.num) ? 0.6 : 0.12;
    // the footprint's edges moved out and joined at the corners
    const line = b.pts.map((p, i) => {
      const a = b.pts[(i + n - 1) % n], c = b.pts[(i + 1) % n];
      const l1 = Math.hypot(p.x - a.x, p.y - a.y), l2 = Math.hypot(c.x - p.x, c.y - p.y);
      const n1 = { x: (p.y - a.y) / l1, y: -(p.x - a.x) / l1 }, n2 = { x: (c.y - p.y) / l2, y: -(c.x - p.x) / l2 };
      const k = HEDGE_OFFSET / Math.max(0.35, 1 + n1.x * n2.x + n1.y * n2.y); // miter, limited at sharp corners
      return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k };
    });
    for (let i = 0; i < n; i++) {
      const a = line[i], c = line[(i + 1) % n], L = Math.hypot(c.x - a.x, c.y - a.y);
      const wall = { x: b.pts[(i + 1) % n].x - b.pts[i].x, y: b.pts[(i + 1) % n].y - b.pts[i].y };
      const dx = (c.x - a.x) / (L || 1), dy = (c.y - a.y) / (L || 1);
      if (L < 1.5 || dx * wall.x + dy * wall.y <= 0) continue; // an edge that vanished in a tight inner corner
      const at = (t, out) => ({ x: a.x + dx * t + dy * out, y: a.y + dy * t - dx * out }); // out: meters beyond the hedge line
      const hedge = (from, to) => {
        const len = to - from, count = Math.max(1, Math.round(len)), s = len / count;
        for (let k = 0; k < count; k++) {
          const { x, y } = at(from + (k + 0.5) * s, 0);
          const base = Math.min(...[-s / 2, 0, s / 2].map((o) => surfaceAt(x + dx * o, y + dy * o)));
          // the model is 1 m of hedge along +x; turning every other one hides the repetition
          items.push({ kind: HEDGE, x, y, base, s, rot: Math.atan2(dy, dx) + (rand() < 0.5 ? Math.PI : 0), look: [3, 0, 0.3, HEDGE_HEIGHT / s] });
        }
      };
      const shrub = (t, out, [c1, c2, share, size]) => {
        const { x, y } = at(t, out), s = size * (0.85 + rand() * 0.35), rot = rand() * 6.28, sy = 0.85 + rand() * 0.3;
        if (out > 0.3 && (field.grassAt(x + dy * 0.4, y - dx * 0.4) < 0.5 || blocked(x, y))) return;
        items.push({ kind: SHRUB, x, y, base: surfaceAt(x, y), s, rot, look: [c1, c2, share, sy] });
      };
      const row = (from, to, gap, out, plants) => {
        let left = 0, plant = plants[0];
        for (let t = from + gap * 0.45; t < to - gap * 0.3; t += gap * (0.85 + rand() * 0.3)) {
          if (left-- <= 0) { plant = pick(plants); left = 2 + Math.floor(rand() * 4); } // drifts of a few of a kind
          shrub(t, out + (rand() - 0.5) * 0.25, plant);
        }
      };
      const plant = (from, to) => {
        while (to - from >= 1.6) {
          let end = from + 4 + rand() * 8;
          if (to - end < 3) end = to;
          const kind = rand();
          if (kind < trimmed) hedge(from, end - 0.3);
          else if (kind < trimmed + 0.36 * (1 - trimmed)) row(from, end, 1.15, 0, bushes);
          else if (kind < trimmed + 0.80 * (1 - trimmed)) {
            row(from, end, 1.4, 0, bushes);
            row(from + 0.3, end - 0.3, 0.8, 0.95, edging);
            const t = (from + end) / 2, p = at(t, 1.5); // a small ornamental tree in some of the longer beds
            if (end - from > 6 && rand() < 0.35 && field.grassAt(p.x + dy, p.y - dx) > 0.5 && !blocked(p.x, p.y, 1.2)) {
              const s = 0.55 + rand() * 0.15;
              items.push({ kind: CRAB, x: p.x, y: p.y, base: surfaceAt(p.x, p.y) - 0.05, s, rot: rand() * 6.28, look: [pick([1, 2, RED]), 4, 0.3, 1.1] });
              collision.addCircle(p.x, p.y, 0.25, 3);
              solids.push({ x: p.x, y: p.y, r: 0.25, bb: bbox([p]) });
            }
          } // otherwise the lawn runs up to the wall
          from = end;
        }
      };
      let start = null;
      const steps = Math.ceil(L / STEP);
      for (let k = 0; k <= steps; k++) {
        const t = (k / steps) * L, bad = blocked(a.x + dx * t, a.y + dy * t);
        if (bad && start !== null) { plant(start, t - STEP); start = null; }
        if (!bad && start === null) start = t;
      }
      if (start !== null) plant(start, L);
    }
  }
  return items;
}
