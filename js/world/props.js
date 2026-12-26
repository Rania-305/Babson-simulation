// Landmark props (the Babson Globe) and building name labels. Sky and lights live in sky.js.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { PALETTE } from '../config.js';
import { globeTexture } from './textures.js';

export function buildGlobe(pos, collision) {
  const g = new THREE.Group();
  g.name = 'babson-globe';
  g.position.set(pos.x, pos.base, -pos.y);
  const stone = new THREE.MeshStandardMaterial({ color: 0xbdb3a4, roughness: 0.9, flatShading: true });
  // red-brick paver plaza with a granite inner ring (as seen from the air)
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 0.12, 48), new THREE.MeshStandardMaterial({ color: PALETTE.brickPaver, roughness: 0.95 }));
  plaza.position.y = 0.13; plaza.receiveShadow = true; g.add(plaza); // sits above the OSM footway ring
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 0.14, 40), new THREE.MeshStandardMaterial({ color: PALETTE.plaza, roughness: 0.95 }));
  inner.position.y = 0.15; inner.receiveShadow = true; g.add(inner);
  const curb = new THREE.Mesh(new THREE.TorusGeometry(11, 0.18, 4, 64), new THREE.MeshStandardMaterial({ color: 0xbdb5a6, roughness: 0.9 }));
  curb.rotation.x = Math.PI / 2; curb.position.y = 0.17; g.add(curb);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 1.4, 12), stone);
  base.position.y = 0.7; base.castShadow = base.receiveShadow = true; g.add(base);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 1.6, 10), new THREE.MeshStandardMaterial({ color: 0x6d5a3a, metalness: 0.6, roughness: 0.4 }));
  post.position.y = 2.2; g.add(post);
  const tilt = new THREE.Group();
  tilt.position.y = 6.6; tilt.rotation.z = THREE.MathUtils.degToRad(23.4);
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(3.8, 48, 32), new THREE.MeshStandardMaterial({ map: globeTexture(), roughness: 0.45, metalness: 0.05 }));
  sphere.castShadow = true;
  tilt.add(sphere);
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, metalness: 0.8, roughness: 0.35 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.12, 8, 64), brass);
  ring.castShadow = true;
  tilt.add(ring);
  const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 9.4, 6), brass);
  tilt.add(axis);
  g.add(tilt);
  collision.addCircle(pos.x, pos.y, 2.9, 11, pos.base);
  return { group: g, update: (dt) => { sphere.rotation.y += dt * 0.12; } };
}

// groundAt(x, y): scene y of the ground, for labels that belong to no building
export function buildLabels(labels, groundAt = () => 0) {
  const group = new THREE.Group();
  group.name = 'labels';
  const items = labels.map((l) => {
    const el = document.createElement('div');
    el.className = 'bldg-label';
    if (l.num) {
      const n = document.createElement('span');
      n.className = 'num'; n.textContent = l.num; el.appendChild(n);
    }
    el.appendChild(document.createTextNode(l.name));
    const obj = new CSS2DObject(el);
    obj.position.set(l.x, (l.building?.base ?? groundAt(l.x, l.y)) + (l.height || 6) + 3, -l.y);
    group.add(obj);
    return { obj, el, l };
  });
  return {
    group,
    update(cameraPos, maxDist = 120) {
      for (const it of items) {
        const d = it.obj.position.distanceTo(cameraPos);
        const o = d > maxDist ? 0 : Math.min(1, (maxDist - d) / 30);
        it.obj.visible = o > 0.01;
        if (it.obj.visible) it.el.style.opacity = o.toFixed(2);
      }
    },
  };
}
