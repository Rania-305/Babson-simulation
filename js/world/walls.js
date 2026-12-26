// Outer seat walls at the Globe, fieldstone terrace walls with flat stone caps, and the cheek walls of the quad steps.
import * as THREE from 'three';
import { FIELD_GLSL, groundField } from './ground.js';

// Building-refs/photos/53/06 and general/24 (quad), general/16 (Greek-hall circle), aerial/05 and aerial/14
const FIELDSTONE = 0x8f8d80, BLUESTONE = 0x848b91, GRANITE = 0x9b9c99, PALE = 0xb4b1a8;
const BLOCK = 2; // longest piece with one level top; the next piece may stand higher or lower
const CAP = 0.07, LIP = 0.04; // thickness of the cap stones and how far they stand out

// Low walls at the plaza by the Greek halls; the aerial shows the first, the second is read off the photo alone.
const CIRCLE = [
  [[163.7, 110.2], [164.8, 109.4], [166.2, 109.1], [167.7, 109.2], [169.2, 109.8]],
  [[160, 104.3], [157.4, 104.5], [154.8, 104.8]],
];
// Retaining walls at the way down to the tennis courts
const TENNIS = [[[5.3, -105.5], [9.5, -101.4], [6.7, -98.6]], [[8.2, -108.4], [12.3, -104.3], [14.4, -106.2]]];

export function buildWalls(campus, collision) {
  const group = new THREE.Group();
  group.name = 'walls';
  if (!campus.survey) return { group, count: 0 };
  const field = groundField(campus), ground = collision.groundAt, soil = campus.terrain.heightAt;
  const pos = [], nrm = [], col = [], stone = [], color = new THREE.Color();
  let count = 0;

  const quad = (p, uv, hex, kind) => {
    const u = new THREE.Vector3().subVectors(p[1], p[0]), v = new THREE.Vector3().subVectors(p[3], p[0]), n = u.cross(v).normalize();
    color.set(hex);
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(p[i].x, p[i].y, p[i].z); nrm.push(n.x, n.y, n.z); col.push(color.r, color.g, color.b); stone.push(uv[i][0], uv[i][1], kind); }
  };
  // Straight piece from a to b with its own foot and top height at each end. kind 1 is coursed fieldstone.
  const piece = (a, b, w, foot, top, hex, kind, s = 0) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y), nx = (-(b.y - a.y) / L) * w / 2, ny = ((b.x - a.x) / L) * w / 2;
    const at = (p, side, h) => new THREE.Vector3(p.x + nx * side, h, -(p.y + ny * side));
    const side = (p, q, l, r, f0, f1, t0, t1, u0, u1) => quad([at(p, l, f0), at(q, r, f1), at(q, r, t1), at(p, l, t0)], [[u0, f0], [u1, f1], [u1, t1], [u0, t0]], hex, kind);
    side(a, b, -1, -1, foot[0], foot[1], top[0], top[1], s, s + L);
    side(b, a, 1, 1, foot[1], foot[0], top[1], top[0], s + L + 5, s + 5);
    side(b, b, -1, 1, foot[1], foot[1], top[1], top[1], s + 9, s + 9 + w);
    side(a, a, 1, -1, foot[0], foot[0], top[0], top[0], s + 3, s + 3 + w);
    quad([at(a, -1, top[0]), at(b, -1, top[1]), at(b, 1, top[1]), at(a, 1, top[0])], [[0, 0], [L, 0], [L, w], [0, w]], hex, 0);
  };
  const outline = (a, b, w) => { // counterclockwise
    const L = Math.hypot(b.x - a.x, b.y - a.y), nx = (-(b.y - a.y) / L) * w / 2, ny = ((b.x - a.x) / L) * w / 2;
    return [{ x: a.x - nx, y: a.y - ny }, { x: b.x - nx, y: b.y - ny }, { x: b.x + nx, y: b.y + ny }, { x: a.x + nx, y: a.y + ny }];
  };
  // A wall with a level top on each piece. topOf(low, high) gives it from the ground under the piece.
  // Pieces that would stand on a walk of the map are left out, unless the wall is `placed` by hand.
  const wall = (pts, w, topOf, { hex = FIELDSTONE, cap = BLUESTONE, kind = 1, solid = true, onPaving = false, placed = onPaving } = {}) => {
    let s = 0, some = false;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(L / BLOCK - 0.2));
      for (let k = 0; k < n; k++, s += L / n) {
        const p = (t) => ({ x: ax + ((bx - ax) * t) / n, y: ay + ((by - ay) * t) / n }), a = p(k), b = p(k + 1), m = p(k + 0.5);
        if (!placed && field.grassAt(m.x, m.y) < 0.5) continue; // a walk of the map runs here
        const feet = outline(a, b, w), under = [...feet, m].map((q) => (onPaving ? ground : soil)(q.x, q.y)), low = Math.min(...under), high = Math.max(...under), top = topOf(low, high);
  
        const body = cap ? top - CAP : top;
        piece(a, b, w, [low - 0.15, low - 0.15], [body, body], hex, kind, s);
        if (cap) {
          const dx = ((b.x - a.x) / (L / n)) * LIP, dy = ((b.y - a.y) / (L / n)) * LIP;
          piece({ x: a.x - dx, y: a.y - dy }, { x: b.x + dx, y: b.y + dy }, w + LIP * 2, [body, body], [top, top], cap, 0);
        }
        if (solid) collision.addPolygon(feet, top - low, low);
        some = true;
      }
    }
    if (some) count++;
  };

  // ---- seat walls around the Globe ----
  // The Globe model has the three inner benches; the two outer ones stand in the grass behind them.
  // The block benches on the Tomasso lawn are in seating.js.
  for (const o of campus.survey.seating) if (/N outer|SE outer/.test(o.what)) arc(o.points);
  function arc(points) {
    const [a, m, b] = points, c = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2], pts = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10, u = 1 - t; pts.push([0, 1].map((k) => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k])); }
    const base = Math.max(...pts.map(([x, y]) => soil(x, y)));
    wall(pts, 0.5, () => base + 0.4, { hex: PALE, cap: null, kind: 0, solid: false });
    for (const [x, y] of pts) collision.addCircle(x, y, 0.28, base + 0.4 - soil(x, y), soil(x, y)); // posts and lamps keep clear of circles
  }

  // ---- the quad steps ----
  const steps = campus.roads.find((r) => r.cheeks);
  if (steps) {
    const [a, b] = steps.pts, L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, hw = steps.width / 2;
    const at = (s, o) => ({ x: a.x + ux * s - uy * o, y: a.y + uy * s + ux * o }), level = (s) => { const p = at(s, 0); return ground(p.x, p.y); };
    for (const { a: p, b: q, landing } of steps.terraces) {
      const top = level(steps.flights[landing][1] + 0.8) + 0.12;
      wall([p, q], 0.45, (low, high) => Math.min(Math.max(top, high + 0.4), low + 1.2), { placed: true });
    }
    // the upper flights lie between walls that climb with them
    for (const k of steps.cheeks) for (const side of [-1, 1]) {
      const [s0, s1] = steps.flights[k], from = at(s0 - 0.1, side * (hw + 0.2)), to = at(s1 + 0.2, side * (hw + 0.2));
      const t0 = level(s0 - 0.3) + 0.3, t1 = level(s1 + 0.3) + 0.3, foot = [soil(from.x, from.y) - 0.2, soil(to.x, to.y) - 0.2];
      piece(from, to, 0.4, foot, [t0 - CAP, t1 - CAP], FIELDSTONE, 1);
      piece(from, to, 0.46, [t0 - CAP, t1 - CAP], [t0, t1], GRANITE, 0);
      collision.addPolygon(outline(from, to, 0.4), t1 - foot[1], foot[1]);
      count++;
    }
  }

  for (const pts of CIRCLE) wall(pts, 0.45, (low, high) => high + 0.5, { onPaving: true });
  for (const pts of TENNIS) wall(pts, 0.4, (low, high) => high + 0.15, { hex: PALE, cap: null, kind: 0, placed: true });

  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aStone', new THREE.Float32BufferAttribute(stone, 3));
    const mesh = new THREE.Mesh(g, stoneMaterial(field));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, count };
}

// Rows of flat stones in greys and tans. Joints fade before they get narrower than a pixel.
function stoneMaterial(field) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aStone; varying vec3 vStone; varying vec2 vMap;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvStone = aStone; vMap = vec2(position.x, -position.z);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vStone; varying vec2 vMap;\n${FIELD_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vStone.z > 0.5) {
          float row = floor(vStone.y / 0.15), shift = gHash(vec2(row, 3.0)), len = 0.34 + 0.22 * gHash(vec2(row, 8.0));
          vec2 cell = vec2(vStone.x / len + shift, vStone.y / 0.15), f = fract(cell);
          float pick = gHash(vec2(floor(cell.x), row)), px = max(max(fwidth(vStone.x), fwidth(vStone.y)), 0.001);
          vec3 c = mix(diffuseColor.rgb * 0.82, diffuseColor.rgb * 1.3, pick);
          c = mix(c, c * vec3(1.2, 1.0, 0.82), step(0.68, fract(pick * 7.3)));
          float joint = max(step(f.x * len, 0.025), step(f.y * 0.15, 0.022));
          diffuseColor.rgb = mix(c * (1.0 - 0.5 * joint), diffuseColor.rgb * 0.88, smoothstep(0.03, 0.12, px));
        } else diffuseColor.rgb *= 0.94 + 0.12 * gNoise(vMap * 2.3 + vStone.y);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight(diffuseColor.rgb, gLand(vMap).b);');
  };
  return mat;
}
