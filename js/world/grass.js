// Short grass tufts and scattered fallen leaves around the camera. Tufts live at fixed spots in
// the world; only the tiles that hold them are recycled as the view moves. Each tuft shrinks to
// nothing at its own distance, so density thins out gradually and nothing pops.
import * as THREE from 'three';
import { PALETTE } from '../config.js';
import { mulberry32 } from '../map/geom.js';
import { groundField, FIELD_GLSL, GRASS_GLSL } from './ground.js';

const RADIUS = 46; // meters of grass around the camera
const FULL = 13; // full density up to this distance
const SPARSE = 0.24; // share of tufts that survives to the edge
const TILE = 10;
const SPACING = 0.36;
const MAX_HEIGHT = 40; // no tufts for cameras flying higher than this above the ground

function tuftGeometry() {
  const rand = mulberry32(9), pos = [], tip = [], first = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + rand(), r = 0.03 + rand() * 0.07, h = 0.17 + rand() * 0.17, w = 0.034;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, lean = 0.05 + rand() * 0.07;
    pos.push(x - Math.sin(a) * w, 0, z + Math.cos(a) * w, x + Math.sin(a) * w, 0, z - Math.cos(a) * w, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
    tip.push(0, 0, 1);
    first.push(...(k ? [0, 0, 0] : [1, 1, 1]));
  }
  return { pos, tip, first };
}

// The hill at the chapel (sites.js) lies on top of the terrain and has its own grass: no tufts under it.
function clearFill(campus, collision, field) {
  const chapel = campus.buildings.find((b) => b.num === '27');
  if (!chapel) return;
  const tex = field.uniforms.uGMask.value, { data, width: w, height: h } = tex.image, r = field.uniforms.uGRect.value, { x: cx, y: cy } = chapel.centroid, R = 32;
  const i0 = Math.floor(((cx - R - r.x) * w) / r.z), j0 = Math.floor(((cy - R - r.y) * h) / r.w), n = Math.ceil((2 * R * w) / r.z);
  for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) {
    const x = r.x + ((i + 0.5) * r.z) / w, y = r.y + ((j + 0.5) * r.w) / h;
    if (data[j * w + i] > 200 && collision.groundAt(x, y) - campus.terrain.heightAt(x, y) > 0.15) data[j * w + i] = 0;
  }
  tex.needsUpdate = true;
}

export function buildGrass(campus, collision) {
  const field = groundField(campus);
  if (collision) clearFill(campus, collision, field);
  const group = new THREE.Group();
  group.name = 'grass';

  // one shared tile of tufts: iTuft = (x, z, rank, random), sorted by rank so far tiles draw a prefix
  const rand = mulberry32(20261202), n = Math.floor(TILE / SPACING), count = n * n;
  const spots = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) spots.push([(i + rand()) * (TILE / n), (j + rand()) * (TILE / n), rand(), rand()]);
  spots.sort((a, b) => a[2] - b[2]);
  const inst = new THREE.InstancedBufferAttribute(new Float32Array(spots.flat()), 4);
  const { pos, tip, first } = tuftGeometry();
  const position = new THREE.Float32BufferAttribute(pos, 3), tips = new THREE.Float32BufferAttribute(tip, 1), firsts = new THREE.Float32BufferAttribute(first, 1);
  const geoFor = (share) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', position); g.setAttribute('aTip', tips); g.setAttribute('aFirst', firsts); g.setAttribute('iTuft', inst);
    g.instanceCount = Math.ceil(count * share);
    return g;
  };
  const shares = [1, 0.8, 0.6, 0.42, 0.3], geos = shares.map(geoFor);

  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const uniforms = {
    ...field.uniforms,
    uLeaves: { value: [PALETTE.fallRed, PALETTE.fallOrange, PALETTE.fallGold].map((c) => new THREE.Color(c)) },
    uSway: { value: still ? 0 : 0.035 },
  };
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aTip; attribute float aFirst; attribute vec4 iTuft; uniform vec3 uLeaves[3]; uniform float uSway;
        varying vec3 vTint; varying vec3 vGlow;\n${FIELD_GLSL}\n${GRASS_GLSL}`)
      .replace('#include <beginnormal_vertex>', `
        vec3 root = (modelMatrix * vec4(iTuft.x, 0.0, iTuft.y, 1.0)).xyz; // tiles sit at y = 0
        vec2 map = vec2(root.x, -root.z);
        root.y = terrainY(map);
        // shaded like the slope: a plane through three points of the ground, 3 m away
        float hn = terrainY(map + vec2(0.0, 3.0)), he = terrainY(map + vec2(2.6, -1.5)), hw = terrainY(map + vec2(-2.6, -1.5));
        vec3 objectNormal = normalize(vec3((hw - he) / 5.2, 1.0, (hn - 0.5 * (he + hw)) / 4.5));`)
      .replace('#include <begin_vertex>', `
        vec4 land = gLand(map);
        float r1 = gHash(floor(map * 10.0)), r2 = gHash(floor(map * 10.0) + 17.0);
        float isLeaf = step(r1, 0.028);
        float d = distance(root, cameraPosition);
        float reach = iTuft.z < ${SPARSE} ? ${RADIUS.toFixed(1)} : mix(${RADIUS.toFixed(1)}, ${FULL.toFixed(1)}, (iTuft.z - ${SPARSE}) / ${(1 - SPARSE).toFixed(2)});
        // the mask runs from 1 (lawn) to 0 (paving): each tuft stops at its own value, so the edge of a walk is ragged
        float size = (1.0 - smoothstep(reach * 0.72, reach, d)) * step(mix(0.12, 0.8, r2), texture2D(uGMask, gUv(map)).r);
        size *= mix(step(land.g * 0.6, r2), aFirst, isLeaf); // thin grass under the woods; a fallen leaf is a single blade
        float a = iTuft.w * 6.2832, c = cos(a), sn = sin(a);
        float wide = 1.0 + 1.3 * d / ${RADIUS.toFixed(1)}; // keeps far blades about a pixel wide
        vec3 p = vec3(c * position.x + sn * position.z, position.y, c * position.z - sn * position.x);
        p *= mix(vec3(wide, 0.62 + 0.62 * r2, wide), vec3(1.5 * wide, 0.55, 1.5 * wide), isLeaf);
        p.xz += aTip * (1.0 - isLeaf) * uSway * vec2(sin(uGTime * 1.3 + root.x * 0.35 + root.z * 0.2), cos(uGTime * 1.1 + root.z * 0.4));
        p *= size;
        p.y += terrainY(map + vec2(p.x, -p.z)); // every blade starts on the slope
        vec3 transformed = vec3(iTuft.x, 0.0, iTuft.y) + p;
        vec3 blade = grassColor(map, land) * mix(0.86, 1.22 + 0.32 * r2, aTip);
        vTint = mix(blade, uLeaves[int(r2 * 2.999)], isLeaf);
        float backlight = max(0.0, dot(normalize(root - cameraPosition), uSunDir));
        vGlow = lampLight(vTint, land.b) + vTint * (0.22 * backlight * backlight * aTip * uSunUp);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying vec3 vGlow;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vGlow;');
  };

  // a square of tiles that wraps around the viewer
  const N = Math.ceil((RADIUS * 2) / TILE) + 1;
  const tiles = [];
  for (let i = 0; i < N * N; i++) {
    const t = new THREE.Mesh(geos[0], mat);
    t.receiveShadow = true; t.visible = false; t.position.x = NaN;
    t.boundingSphere = new THREE.Sphere(); // its own, because the tiles share geometries
    tiles.push(t); group.add(t);
  }

  // Moves a tile and measures how low and high its ground reaches: grid points decide, cells between them are flat.
  const { x0, y0, step, heightAt } = campus.terrain;
  const settle = (t, x, z) => {
    t.position.set(x, 0, z); t.updateMatrixWorld(true);
    t.lo = Infinity; t.hi = -Infinity;
    const snap = (v, o) => o + Math.floor((v - o) / step) * step;
    for (let mx = snap(x, x0); mx < x + TILE + step; mx += step) for (let my = snap(-z - TILE, y0); my < -z + step; my += step) {
      const h = heightAt(mx, my);
      t.lo = Math.min(t.lo, h); t.hi = Math.max(t.hi, h);
    }
    t.boundingSphere.center.set(TILE / 2, (t.lo + t.hi) / 2 + 0.2, TILE / 2);
    t.boundingSphere.radius = TILE * 0.72 + 0.4 + (t.hi - t.lo) / 2;
  };

  const eye = new THREE.Vector3(NaN);
  const follow = (p) => {
    if (eye.distanceToSquared(p) < 0.25) return;
    eye.copy(p);
    const low = p.y - heightAt(p.x, -p.z) < MAX_HEIGHT;
    const i0 = Math.floor((p.x - RADIUS) / TILE), j0 = Math.floor((p.z - RADIUS) / TILE);
    const mod = (v) => ((v % N) + N) % N;
    for (let i = i0; i < i0 + N; i++) for (let j = j0; j < j0 + N; j++) {
      const t = tiles[mod(i) * N + mod(j)];
      const x = i * TILE, z = j * TILE;
      if (low && (t.position.x !== x || t.position.z !== z)) settle(t, x, z);
      // nearest point of the tile decides whether it shows and how many tufts it can need
      const d = Math.hypot(Math.max(x - p.x, 0, p.x - x - TILE), Math.max(t.lo - p.y, 0, p.y - t.hi), Math.max(z - p.z, 0, p.z - z - TILE)) - 0.6;
      t.visible = low && d < RADIUS;
      if (!t.visible) continue;
      const need = SPARSE + ((RADIUS - d) / (RADIUS - FULL)) * (1 - SPARSE);
      let k = 0;
      while (k < shares.length - 1 && shares[k + 1] >= need) k++;
      t.geometry = geos[k];
    }
  };

  // Follow the real camera: with a third-person view, grass around the player alone would end in front of the lens.
  let sawCamera = false;
  const driver = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3)), new THREE.MeshBasicMaterial());
  driver.geometry.boundingSphere = new THREE.Sphere();
  driver.frustumCulled = false; driver.name = 'grass-driver';
  const camPos = new THREE.Vector3();
  driver.onBeforeRender = (r, s, camera) => { sawCamera = true; follow(camPos.setFromMatrixPosition(camera.matrixWorld)); };
  group.add(driver);

  return { group, update(dt, focus) { if (!sawCamera && focus) follow(focus); } };
}
