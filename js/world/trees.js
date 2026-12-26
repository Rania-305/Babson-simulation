// Early-fall trees and foundation hedges: instanced Blender models (assets/nature/trees.glb) with four LODs.
// Matches what the aerials and photos show: campus sits inside dense mixed
// woods (oak/maple + white pine); inside campus, big shade trees line the
// paths and lawn edges while the lawns themselves stay open; trimmed hedges line
// building foundations.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PALETTE } from '../config.js';
import { pointInPolygon, distToPolygon, bbox, mulberry32 } from '../map/geom.js';
import { groundField, smoothLine, FIELD_GLSL, isPlaza } from './ground.js';

const RES = 2; // occupancy raster resolution (m)
const LOD_DIST = [30, 88, 230]; // meters at which trees step down to the next, cheaper model
const FADE = 0.78; // the step starts at this share of the distance: leaves swap one by one between the two
const LEAF_SIZES = [0.145, 0.23, 0.46, 0.95]; // grid size of single leaves per LOD (m), about 2-4 filter pixels
const HEDGE_HEIGHT = 1.0, HEDGE_OFFSET = 0.85; // meters; offset is wall to hedge centre
const BARK = 0x4e3b2b;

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
  // reach scales the LOD distances for a kind, max hides it beyond that distance.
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
    this.shade = kinds.map((k, i) => (k.geos.length > 2 ? [bin(i, 1, true), bin(i, 2, true)] : [bin(i, k.geos.length - 1, true)]));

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
    for (const c of this.chunks) {
      const d = _pos.distanceTo(c.sphere.center);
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
        if (d < R) this.put(bins[d < 40 ? 0 : bins.length - 1], i, i + 1);
      }
    }
    this.flush(this.shade);
  }
}
const _pos = new THREE.Vector3(), _dir = new THREE.Vector3(), _mat = new THREE.Matrix4();
const _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();

// ---- foliage colors ----

const GREENS = PALETTE.foliage.slice(0, 5);
const COLORS = [...GREENS, PALETTE.fallRed, PALETTE.fallOrange, PALETTE.fallGold, PALETTE.pine];
const RED = 5, ORANGE = 6, GOLD = 7, PINE = 8;
const SPECIES = ['maple_a', 'maple_b', 'oak_a', 'oak_b', 'pine_a', 'pine_b', 'hedge_a'];
const HEDGE = 6;

const LEAF_PARS = `attribute vec3 _leaf; attribute vec3 _card; attribute float _ao; uniform vec3 uFoliage[${COLORS.length}]; uniform vec3 uBark;
varying vec3 vCard; varying vec2 vLeafSeed; varying vec2 vFade; uniform vec2 uRange;`;
// Each leaf cluster picks color A or B, so a tree can be green with a few red or gold boughs.
const LEAF_VERT = `
  float seed = iPlace.x * 0.37 + iPlace.y * 0.73;
  float pick = step(gHash(vec2(_leaf.x * 91.7, seed)), iLook.z);
  if (_leaf.y > 0.93) pick = 1.0 - pick; // a few stray sprays of the other color
  vec3 leafC = mix(uFoliage[int(iLook.x + 0.5)], uFoliage[int(iLook.y + 0.5)], pick);
  leafC *= 0.88 + 0.24 * gHash(vec2(_leaf.y * 57.3, 3.1)) + 0.10 * (gHash(vec2(_leaf.x * 13.0, seed + 5.0)) - 0.5);
  vTint = mix(uBark, leafC, _leaf.z) * _ao;
  vGlow = lampLight(vTint, pool) * (0.5 - 0.3 * objectNormal.y);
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
  const a = rand(), b = rand(), sy = 0.92 + rand() * 0.2;
  if (t.conifer) return [PINE, PINE, 0, sy];
  const green = Math.floor(a * GREENS.length), fall = [RED, ORANGE, GOLD, ORANGE][Math.floor(b * 4)];
  // early fall: most trees green, some with a turning bough or two, a few fully turned;
  // t.show (0-1) adds red and orange around the landmarks
  const turned = (t.forest ? 0.13 : 0.22) + 0.4 * t.show, mixed = (t.forest ? 0.32 : 0.46) + 0.36 * t.show;
  if (t.show > 0.3 && t.c < turned) { const warm = t.warm ?? (b < 0.55 ? RED : ORANGE); return [warm, warm === RED ? ORANGE : a < 0.5 ? RED : GOLD, 0.35, sy]; }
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
  const glazed = await openings;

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
  for (let y = bounds.minY; y < bounds.maxY; y += STEP) {
    for (let x = bounds.minX; x < bounds.maxX; x += STEP) {
      const px = x + (rand() - 0.5) * STEP * 0.95, py = y + (rand() - 0.5) * STEP * 0.95;
      const r0 = rand(), r1 = rand(), r2 = rand(), r3 = rand();
      if (occ.get(px, py) || field.grassAt(px, py) < 0.5) continue; // the raster is coarse, the field is exact
      const zone = zoneAt(px, py);
      const inCampus = boundary ? pointInPolygon(px, py, boundary) : true;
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
      if (r0 > p) continue;
      const conifer = r1 < (forest ? 0.3 : 0.18) + (grove > 0.6 ? 0.1 : 0);
      const s = ((forest ? 0.85 : 0.8) + r2 * 0.5) * (wall.get(px, py) ? 0.68 : 1);
      trees.push({ x: px, y: py, s, conifer, c: r3, rot: r2 * Math.PI * 2, forest });
    }
  }

  // red and orange maples framing the landmark fronts, as in the reference renders
  for (const b of campus.buildings) if (FALL_SHOW.has(b.num)) for (const deg of APPROACHES[b.num] ?? []) {
    const a = (deg * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a);
    for (const [out, side] of [[27, 17], [27, -17], [36, 25], [36, -25], [17, 33], [17, -33]]) {
      const x = b.centroid.x + dx * out - dy * side, y = b.centroid.y + dy * out + dx * side;
      if (occ.get(x, y) || field.grassAt(x, y) < 0.5 || trees.some((t) => Math.hypot(t.x - x, t.y - y) < 6.5)) continue;
      trees.push({ x, y, s: 0.82 + 0.004 * side, conifer: false, c: 0, rot: out + side, forest: false, warm: Math.abs(side) === 25 ? ORANGE : RED });
    }
  }

  for (const t of trees) collision.addCircle(t.x, t.y, 0.45 * t.s, 6);

  const look = mulberry32(4711); // separate stream, so colors never disturb placement
  const marks = [campus.globe, ...campus.buildings.filter((b) => FALL_SHOW.has(b.num)).map((b) => b.centroid)].filter(Boolean);
  const items = trees.map((t) => {
    const near = Math.min(...marks.map((m) => Math.hypot(m.x - t.x, m.y - t.y)));
    t.show = 1 - THREE.MathUtils.smoothstep(near, 45, 95);
    // oaks gather in the woods, maples on the lawns
    const kind = (t.conifer ? 4 : look() < (t.forest ? 0.6 : 0.3) ? 2 : 0) + (look() < 0.5 ? 1 : 0);
    // on a slope the trunk sinks to the lowest ground around it, so no root hangs in the air
    const r = 0.5 * t.s, base = Math.min(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dy]) => campus.terrain.heightAt(t.x + dx, t.y + dy)));
    return { kind, x: t.x, y: t.y, base, s: t.s, rot: t.rot, look: treeLook(t, look) };
  });
  items.push(...placeHedges(campus, entrances, glazed, collision));

  const group = new THREE.Group();
  group.name = 'trees';
  await models.then((geos) => {
    const kinds = SPECIES.map((n) => ({ geos: [0, 1, 2, 3].map((l) => geos[`${n}_${l}`]) }));
    Object.assign(kinds[HEDGE], { reach: 0.6, max: 420 });
    const foliage = { uFoliage: { value: COLORS.map((c) => new THREE.Color(c)) }, uBark: { value: new THREE.Color(BARK) } };
    const material = (lod, near, far) => instancedMaterial(field, {
      pars: LEAF_PARS, vertGLSL: LEAF_VERT, fragPars: LEAF_FRAG_PARS, tintGLSL: LEAF_TINT, side: THREE.DoubleSide,
      uniforms: { ...foliage, uLeafSize: { value: LEAF_SIZES[lod] }, uRange: { value: new THREE.Vector2(near, Math.min(far, 1e6)) } },
    });
    group.add(new InstanceLod('foliage', kinds, items, material, { side: THREE.DoubleSide, leafSizes: LEAF_SIZES }).group);
  }).catch((e) => console.error('Tree models failed to load', e));
  return { group, count: trees.length, occupancy: occ };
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
  for (const { b } of halls) for (const deg of APPROACHES[b.num] ?? []) {
    const a = (deg * Math.PI) / 180, c = b.centroid;
    const e = { x: c.x + Math.cos(a) * 42, y: c.y + Math.sin(a) * 42 };
    occ.fillLine([c, e], 9); open.fillLine([c, e], 4); // hedges may come right up to the steps
  }
  return open;
}

// Foundation plantings: trimmed hedges that run unbroken along campus building walls,
// opening only for doors, steps, paths and neighboring buildings.
function placeHedges(campus, entrances, glazed, collision) {
  const paths = new Raster(campus.bounds);
  for (const r of campus.roads) paths.fillLine(smoothLine(r.pts), r.width / 2 + 0.6);
  const blocked = (x, y) => {
    if (paths.get(x, y) || entrances.get(x, y)) return true;
    if (glazed.some(([gx, gy]) => Math.abs(gx - x) < 1.6 && Math.hypot(gx - x, gy - y) < 1.6)) return true;
    // steps, porches and other walls, including the extra solids that building models bring along
    for (const o of collision.query(x - 0.8, y - 0.8, x + 0.8, y + 0.8)) if (o.type === 'poly' && (pointInPolygon(x, y, o.pts) || distToPolygon(x, y, o.pts) < 0.55)) return true;
    return false;
  };
  const items = [], STEP = 0.25, { surfaceAt } = groundField(campus);
  for (const b of campus.buildings) {
    if (!b.campus || b.style === 'house' || b.area < 120) continue;
    const rand = mulberry32(Math.round(b.area * 100)), n = b.pts.length;
    // one mix per building, like a real planting plan
    const look = [3, rand() < 0.3 ? RED : 0], share = look[1] === RED ? 0.09 : 0.3;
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
      const plant = (from, to) => {
        const len = to - from;
        if (len < 2) return;
        const count = Math.max(1, Math.round(len)), s = len / count;
        for (let k = 0; k < count; k++) {
          const t = from + (k + 0.5) * s, x = a.x + dx * t, y = a.y + dy * t;
          const base = Math.min(...[-s / 2, 0, s / 2].map((o) => surfaceAt(x + dx * o, y + dy * o)));
          // the model is 1 m of hedge along +x; turning every other one hides the repetition
          items.push({ kind: HEDGE, x, y, base, s, rot: Math.atan2(dy, dx) + (rand() < 0.5 ? Math.PI : 0), look: [look[0], look[1], share, HEDGE_HEIGHT / s] });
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
