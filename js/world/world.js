// Assembles the full campus scene from loaded map data.
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { CollisionWorld } from '../game/collision.js';
import { buildBuildings, buildFoundations } from './buildings.js';
import { buildModelBuildings, buildGlobeModel } from './models.js';
import { buildHouses } from './houses.js';
import { buildGround, groundField } from './ground.js';
import { buildTrees } from './trees.js';
import { buildGrass } from './grass.js';
import { buildFurniture } from './furniture.js';
import { buildFlags } from './flags.js';
import { buildLamps } from './lamps.js';
import { buildSpirit } from './spirit.js';
import { buildTraffic } from './traffic.js';
import { buildWalkers } from './walkers.js';
import { buildVehicles } from './vehicles.js';
import { buildWalls } from './walls.js';
import { buildFences } from './fences.js';
import { buildSites } from './sites.js';
import { layTerraces } from './seating.js';
import { buildGlobe, buildLabels } from './props.js';
import { buildSky } from './sky.js';
import { PixelPipeline } from './pixel.js';

// Yield so the loading text can paint. rAF doesn't fire in background tabs, so fall back to a timer.
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 60); });

// Canvas plus label layer. Draw with view.render(scene, camera), never renderer.render directly:
// the pixel filter owns the canvas, tone mapping and sRGB output. `pixel` overrides PIXEL_DEFAULTS.
export function createRenderer(container, { pixel: pixelOptions } = {}) {
  // no antialiasing and no canvas depth: the scene is drawn in the pixel filter's own target
  const renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false; // count a whole frame, not just the last filter pass
  container.appendChild(renderer.domElement);
  const pixel = new PixelPipeline(renderer, pixelOptions);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'label-layer';
  container.appendChild(labelRenderer.domElement);

  // Keep everything sized to the container (window resizes, devtools, fullscreen, moving between screens…).
  // Sizes are only recorded here and applied at the next render, because resizing clears the canvas.
  const listeners = [];
  let exact = null; // container size in device pixels, straight from the browser where supported
  let dirty = true;
  const applySize = () => {
    const ratio = window.devicePixelRatio || 1;
    const w = exact?.w ?? Math.round(container.clientWidth * ratio), h = exact?.h ?? Math.round(container.clientHeight * ratio);
    if (!w || !h) return;
    dirty = false;
    pixel.setSize(w, h);
    renderer.domElement.style.width = `${w / ratio}px`;
    renderer.domElement.style.height = `${h / ratio}px`;
    const cssW = w / ratio, cssH = h / ratio;
    labelRenderer.setSize(cssW, cssH);
    for (const fn of listeners) fn(cssW, cssH);
  };
  const observer = new ResizeObserver((entries) => {
    const box = entries.at(-1).devicePixelContentBoxSize?.[0];
    exact = box ? { w: box.inlineSize, h: box.blockSize } : null;
    dirty = true;
  });
  try { observer.observe(container, { box: 'device-pixel-content-box' }); } catch { observer.observe(container); }
  window.addEventListener('resize', () => { dirty = true; }); // also fires when only the pixel ratio changes
  applySize();

  return {
    renderer, labelRenderer, pixel,
    onResize: (fn) => { listeners.push(fn); applySize(); },
    render(scene, camera) {
      if (dirty) applySize();
      renderer.info.reset();
      pixel.render(scene, camera);
    },
  };
}

// `sky` is passed to buildSky: { hour, dayMinutes, running }.
export async function buildWorld(campus, onProgress = () => {}, { sky: skyOptions } = {}) {
  const scene = new THREE.Scene();
  const collision = new CollisionWorld();
  collision.groundAt = groundField(campus).surfaceAt; // first, because everything inserted later stands on it
  // Anything shaped { group, update?(dt, focus) } can be added, now or after an await.
  const parts = [];
  const add = (part) => { scene.add(part.group); if (part.update) parts.push(part); return part; };

  const sky = buildSky(scene, skyOptions);

  onProgress('Laying paths and lawns…'); await nextFrame();
  scene.add(buildGround(campus));

  onProgress(`Raising ${campus.buildings.length} buildings…`); await nextFrame();
  // Blender models first; every building without one (or whose file failed to load) keeps the old look
  const models = add(await buildModelBuildings(campus.buildings, collision));
  const houses = add(buildHouses(campus.buildings, models.replaced)); // neighborhood houses and small sheds
  const { group: bgroup, tops } = buildBuildings(campus.buildings.filter((b) => !models.replaced.has(b.id) && !houses.replaced.has(b.id)));
  scene.add(bgroup, buildFoundations(campus));
  for (const [id, top] of models.tops) tops.set(id, top);
  for (const [id, top] of houses.tops) tops.set(id, top);
  for (const b of campus.buildings) collision.addPolygon(models.outlines.get(b.id) ?? b.pts, tops.get(b.id) ?? b.height, b.base);

  // before the trees and furniture, which keep clear of them
  const vehicles = add(buildVehicles(campus, collision));
  const walls = add(buildWalls(campus, collision));
  const fences = add(buildFences(campus, collision));
  const sites = add(buildSites(campus, collision));
  layTerraces(campus); // marks the paved terraces, so no tree stands in one

  onProgress('Planting trees…'); await nextFrame();
  const trees = add(await buildTrees(campus, collision));

  if (campus.globe) add(await buildGlobeModel(campus.globe, collision).catch(() => buildGlobe(campus.globe, collision)));
  if (campus.globe) add(buildFlags(campus, collision));
  const lamps = add(buildLamps(campus, collision)); // after the trees, so posts avoid the trunks
  const furniture = add(buildFurniture(campus, collision)); // and after the lamps
  const spirit = add(buildSpirit(campus, collision, lamps.positions)); // banners hang on the lamp posts
  add(buildGrass(campus, collision));
  // What moves shares one list, so cars, people and the player can keep out of each other's way.
  // player is { x, y } in map meters once the game sets it; running is false while the game is paused.
  const street = { cars: [], people: [], player: null, running: true };
  const traffic = add(buildTraffic(campus, collision, street));
  const walkers = add(buildWalkers(campus, collision, street));

  const labels = buildLabels(campus.labels, campus.terrain.heightAt);
  scene.add(labels.group);

  onProgress('Almost there…'); await nextFrame();
  return {
    scene, collision, sky, labels, treeCount: trees.count, furnitureCount: furniture.count, racks: furniture.racks, vehicleCount: vehicles.count, stalls: vehicles.spots, wallCount: walls.count, fenceCount: fences.count, siteCount: sites.count, spirit, street, traffic, walkers, add,
    update(dt, focus, cameraPos, labelDist) {
      sky.update(dt, focus, cameraPos); // first, so the parts read this frame's daylight
      for (const p of parts) p.update(dt, focus);
      labels.update(cameraPos, labelDist);
    },
  };
}
