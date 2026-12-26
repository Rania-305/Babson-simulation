// Lantern posts along campus walkways (assets/nature/lamp.glb). Their amber light is not a real
// light: each lamp paints a soft pool into the ground field, which the ground, grass and tree
// shaders add on top of the scene lighting, scaled by daylight.lampGlow.
import * as THREE from 'three';
import { PALETTE } from '../config.js';
import { pointInPolygon } from '../map/geom.js';
import { groundField, smoothLine, walkLine, isPlaza } from './ground.js';
import { InstanceLod, instancedMaterial, loadGeometries } from './trees.js';

const SPACING = 25; // meters between lamps along one path
const MIN_GAP = 16; // and between any two lamps
const POOL_RADIUS = 12;

const models = loadGeometries('lamp.glb');
models.catch(() => {}); // reported where it is used

export function buildLamps(campus, collision) {
  const field = groundField(campus);
  const lamps = placeLamps(campus, collision, field);
  for (const l of lamps) {
    collision.addCircle(l.x, l.y, 0.2, 4);
    field.addPool(l.x, l.y, POOL_RADIUS);
  }

  const group = new THREE.Group();
  group.name = 'lamps';
  const ready = models.then((geos) => {
    const mat = instancedMaterial(field, {
      pars: 'attribute float _glass; uniform vec3 uIron; uniform vec3 uPane;',
      // panes are amber glass by day and burn toward white at the top of the evening
      vertGLSL: `vTint = mix(uIron, uPane * 0.55, _glass); // dim enough not to bloom in full sun
        vGlow = mix(uIron * uLampColor * uLampGlow * 0.3, uPane * 0.22 + (uLampColor + 0.35) * 1.5 * uLampGlow, _glass);`,
      uniforms: { uIron: { value: new THREE.Color(PALETTE.shutter) }, uPane: { value: new THREE.Color(PALETTE.lampGlow) } },
    });
    const items = lamps.map((l) => ({ kind: 0, x: l.x, y: l.y, base: field.surfaceAt(l.x, l.y), s: 1, rot: l.rot, look: [0, 0, 0, 1] }));
    group.add(new InstanceLod('lamps', [{ geos: [geos.lamp_0, geos.lamp_1], reach: 1.2 }], items, mat).group);
  }).catch((e) => console.error('Lamp model failed to load', e));
  return { group, count: lamps.length, positions: lamps, ready, update() {} };
}

function placeLamps(campus, collision, field) {
  const lamps = [];
  const clear = (x, y) => {
    if (campus.boundary && !pointInPolygon(x, y, campus.boundary)) return false;
    if (campus.globe && Math.hypot(campus.globe.x - x, campus.globe.y - y) < 24) return false; // also keeps the opening view of the Globe free
    if (lamps.some((l) => Math.hypot(l.x - x, l.y - y) < MIN_GAP)) return false;
    // the post and its base stand on open grass, not on another path, road or lot
    for (const [dx, dy] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) if (field.grassAt(x + dx, y + dy) < 0.4) return false;
    for (let k = 0; k < 8; k++) if (collision.isInsideBuilding(x + Math.cos(k * 0.785) * 2.6, y + Math.sin(k * 0.785) * 2.6)) return false;
    for (const it of collision.query(x - 2, y - 2, x + 2, y + 2)) if (it.type === 'circle' && Math.hypot(it.x - x, it.y - y) < it.r + 1.2) return false;
    return true;
  };
  for (const r of campus.roads) {
    if (r.kind !== 'footway' || isPlaza(r)) continue;
    let side = 1;
    const off = r.width / 2 + 0.85;
    walkLine(smoothLine(r.pts), 6, 3, (x, y, dx, dy, s) => {
      // try every few meters; the gap rule turns this into even spacing that skips blocked spots
      const last = lamps.at(-1);
      if (last?.path === r && s - last.s < SPACING) return;
      for (const k of [side, -side]) {
        const lx = x - dy * k * off, ly = y + dx * k * off;
        if (!clear(lx, ly)) continue;
        lamps.push({ x: lx, y: ly, rot: Math.atan2(dy, dx), path: r, s });
        side = -k;
        return;
      }
    });
  }
  return lamps;
}
