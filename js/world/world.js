// Assembles the full campus scene from loaded map data.
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { CollisionWorld } from '../game/collision.js';
import { buildBuildings } from './buildings.js';
import { buildGround } from './ground.js';
import { buildTrees } from './trees.js';
import { buildGlobe, buildSky, buildLabels } from './props.js';

// Yield so the loading text can paint. rAF doesn't fire in background tabs, so fall back to a timer.
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 60); });

export function createRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(container.clientWidth, container.clientHeight);
  labelRenderer.domElement.className = 'label-layer';
  container.appendChild(labelRenderer.domElement);

  // keep everything sized to the container (window resizes, devtools, fullscreen…)
  const listeners = [];
  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    for (const fn of listeners) fn(w, h);
  };
  new ResizeObserver(resize).observe(container);
  window.addEventListener('resize', resize);
  return { renderer, labelRenderer, onResize: (fn) => { listeners.push(fn); resize(); } };
}

export async function buildWorld(campus, onProgress = () => {}) {
  const scene = new THREE.Scene();
  const collision = new CollisionWorld();

  onProgress('Laying paths and lawns…'); await nextFrame();
  scene.add(buildGround(campus));

  onProgress(`Raising ${campus.buildings.length} buildings…`); await nextFrame();
  const { group: bgroup, tops } = buildBuildings(campus.buildings);
  scene.add(bgroup);
  for (const b of campus.buildings) collision.addPolygon(b.pts, tops.get(b.id) ?? b.height);

  onProgress('Planting trees…'); await nextFrame();
  const trees = buildTrees(campus, collision);
  scene.add(trees.group);

  const globe = campus.globe ? buildGlobe(campus.globe, collision) : null;
  if (globe) scene.add(globe.group);

  const sky = buildSky(scene);
  const labels = buildLabels(campus.labels);
  scene.add(labels.group);

  onProgress('Almost there…'); await nextFrame();
  return {
    scene, collision, sky, labels, treeCount: trees.count,
    update(dt, focus, cameraPos, labelDist) {
      globe?.update(dt);
      sky.follow(focus);
      labels.update(cameraPos, labelDist);
    },
  };
}
