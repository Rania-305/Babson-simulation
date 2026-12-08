// Landmark props (the Babson Globe), sky, lighting, and building name labels.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { PALETTE } from '../config.js';
import { globeTexture } from './textures.js';

export function buildGlobe(pos, collision) {
  const g = new THREE.Group();
  g.name = 'babson-globe';
  g.position.set(pos.x, 0, -pos.y);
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
  collision.addCircle(pos.x, pos.y, 2.9, 11);
  return { group: g, update: (dt) => { sphere.rotation.y += dt * 0.12; } };
}

export function buildSky(scene) {
  scene.background = new THREE.Color(PALETTE.sky);
  scene.fog = new THREE.Fog(PALETTE.fog, 300, 1700);
  const skyGeo = new THREE.SphereGeometry(2600, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x4f93cf) }, horizon: { value: new THREE.Color(PALETTE.fog) }, sunDir: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir; void main(){ float h = max(vDir.y, 0.0); vec3 c = mix(horizon, top, pow(h, 0.55)); float s = max(dot(normalize(vDir), sunDir), 0.0); c += vec3(1.0,0.9,0.7) * pow(s, 64.0) * 0.6 + vec3(1.0,0.85,0.6) * pow(s, 6.0) * 0.12; gl_FragColor = vec4(c, 1.0); }',
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xdcebff, 0x55603a, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.9);
  // early-fall mid-afternoon sun from the south-west
  const sunDir = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();
  skyMat.uniforms.sunDir.value.copy(sunDir);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const S = 90;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 600 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);

  return {
    sky, sun,
    follow(target) {
      // keep the shadow frustum centered on what the camera is looking at
      sky.position.copy(target).setY(0);
      const snap = 4;
      const tx = Math.round(target.x / snap) * snap, tz = Math.round(target.z / snap) * snap;
      sun.target.position.set(tx, 0, tz);
      sun.position.set(tx + sunDir.x * 300, sunDir.y * 300, tz + sunDir.z * 300);
    },
  };
}

export function buildLabels(labels) {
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
    obj.position.set(l.x, (l.height || 6) + 3, -l.y);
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
