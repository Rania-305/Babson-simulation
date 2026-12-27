// Time of day (DESIGN.md §3): sky, clouds, stars, hills, fog and lights blended from five keyframes.
// This is the only writer of the shared values in daylight.js.
import * as THREE from 'three';
import { PALETTE } from '../config.js';
import { daylight } from './daylight.js';

// The hour at which each keyframe is reached exactly.
export const HOURS = { dawn: 6.4, day: 12, golden: 17.6, dusk: 19.2, night: 22 };
export const DAY_MINUTES = { game: 20, home: 4 }; // real minutes per in-game day

const SUNRISE = 5.8, SUNSET = 18.8, SUN_MAX = 48;
const MOONRISE = 19, MOONSET = 29.4, MOON_MAX = 46; // hours past midnight count on from 24
const { clamp, lerp, smoothstep, degToRad } = THREE.MathUtils;
const SUN_TINT = new THREE.Color(1.09, 1.01, 0.91);
const SKY_TINT = new THREE.Color(0.96, 1.02, 1.14);
const GROUND_FILL = new THREE.Color(0.32, 0.34, 0.42);

// key: sun or moon light · sky/rim: fill light · fog: 0 = horizon color, 1 = top color
// fill: how much of the top color the sky light takes · cloud/white: cloud cover and how pale it is
// haze/curve: how high and how abruptly the horizon color gives way to the top color
const KEYS = {
  dawn: { top: 0x3b4a7a, horizon: 0xe8a98c, key: 0xffc49a, keyI: 1.7, skyI: 1.0, rimI: 0.15, fill: 0.6, fog: 0.25, near: 90, far: 1250, haze: 0.26, curve: 1.5, cloud: 0.6, white: 0.2, stars: 0.12, night: 0.3, window: 0.3, lamp: 0.25 },
  day: { top: 0x5b9fd8, horizon: 0xcfe4ef, key: 0xfff3dc, keyI: 2.7, skyI: 1.1, rimI: 0, fill: 0.5, fog: 0.08, near: 260, far: 1650, haze: 0.27, curve: 1.2, cloud: 1, white: 0.7, stars: 0, night: 0, window: 0, lamp: 0 },
  golden: { top: 0x5a6fb0, horizon: 0xf6b26b, key: 0xffb35c, keyI: 3.0, skyI: 1.0, rimI: 0.1, fill: 0.6, fog: 0.12, near: 120, far: 1300, haze: 0.28, curve: 1.4, cloud: 0.75, white: 0.2, stars: 0, night: 0.2, window: 0.35, lamp: 0.1 },
  dusk: { top: 0x161a49, horizon: 0xb0629a, key: 0xffb35c, keyI: 0, skyI: 1.0, rimI: 0.45, fill: 0.85, fog: 0.92, near: 80, far: 1300, haze: 0.045, curve: 1.0, cloud: 0, white: 0.05, stars: 0.55, night: 0.75, window: 0.85, lamp: 1 },
  night: { top: 0x14163a, horizon: 0x3d3270, key: 0x9fb2ff, keyI: 0.5, skyI: 0.65, rimI: 0.06, fill: 0.85, fog: 0.4, near: 80, far: 1200, haze: 0.16, curve: 1.5, cloud: 0.08, white: 0.05, stars: 1, night: 1, window: 1, lamp: 1 },
};
for (const k of Object.values(KEYS)) for (const c of ['top', 'horizon', 'key']) k[c] = new THREE.Color(k[c]);

// Day and night hold for a while; the other three are passing moments.
const TIMELINE = [
  [4.7, 'night'], [HOURS.dawn, 'dawn'], [8.6, 'day'], [15.8, 'day'],
  [HOURS.golden, 'golden'], [HOURS.dusk, 'dusk'], [20.8, 'night'], [28.7, 'night'],
];

export const CLOUD_GLSL = `
float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; }
  return s;
}
float cloudDensity(vec3 d, float drift) {
  vec2 p = d.xz / (d.y + 0.14) * vec2(0.85, 1.15) + vec2(drift, drift * 0.35);
  p += 0.55 * vec2(noise(p * 0.9 + 3.1), noise(p * 0.9 + 11.7));
  return fbm(p);
}`;

// Depth is forced to the far plane so the dome only fills pixels nothing else covered.
const DOME_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.999999;
}`;

const DOME_FRAG = `
uniform vec3 top, horizon, fogColor, sunDir, sunColor, moonDir, moonColor, cloudLit, cloudShade, hillNear, hillFar;
uniform float haze, curve, cloud, drift, sunUp, moonUp;
varying vec3 vDir;
${CLOUD_GLSL}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 c = mix(horizon, top, 1.0 - exp(-pow(h / haze, curve)));

  float s = dot(d, sunDir), m = dot(d, moonDir);
  float glow = pow(max(s, 0.0), 24.0) * 0.35 + pow(max(s, 0.0), 5.0) * 0.12;
  c += sunColor * sunUp * (glow + 6.0 * step(0.99965, s));
  c = mix(c, moonColor * 1.5, moonUp * step(0.99965, m));
  c += moonColor * moonUp * (pow(max(m, 0.0), 900.0) * 0.35 + pow(max(m, 0.0), 60.0) * 0.10);

  // clouds on a flat layer overhead, stretched by perspective toward the horizon
  if (cloud > 0.0 && d.y > 0.02) {
    float n = cloudDensity(d, drift);
    float cover = smoothstep(0.45, 0.60, n) * smoothstep(0.02, 0.13, d.y) * cloud;
    vec3 body = mix(cloudLit, cloudShade, smoothstep(0.55, 0.85, n) * 0.5);
    c = mix(c, body + sunColor * sunUp * glow * 0.8, cover);
  }

  // two soft ridgelines; sampled around a circle so they join up
  float flat_ = length(d.xz);
  vec2 r = d.xz / max(flat_, 0.001);
  float t = d.y / max(flat_, 0.001);
  vec3 haze_ = mix(fogColor, hillNear, 0.55); // foot of the hills, between ridge and fog
  float far_ = 0.028 + 0.05 * noise(r * 3.1 + 5.0) + 0.012 * noise(r * 9.0);
  float near_ = 0.010 + 0.042 * noise(r * 4.3 + 21.0) + 0.008 * noise(r * 15.0);
  if (t < far_) c = mix(haze_, hillFar, smoothstep(0.0, 0.05, t));
  if (t < near_) c = mix(haze_, hillNear, smoothstep(0.0, 0.035, t));
  if (t < 0.0) c = mix(haze_, fogColor, smoothstep(0.0, 0.05, -t));
  gl_FragColor = vec4(c, 1.0);
}`;

// A point of size 1 is exactly one low-res pixel.
const STAR_VERT = `
attribute vec2 star; // brightness, twinkle phase
uniform float time, amount; varying float vB;
void main() {
  float tw = 0.75 + 0.25 * sin(time * (0.5 + star.y) + star.y * 40.0);
  vB = star.x * tw * smoothstep(1.0 - amount, 1.0 - amount * 0.55, star.x + 0.05);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.999998;
  gl_PointSize = 1.0;
}`;
const STAR_FRAG = 'varying float vB; uniform vec3 color; void main() { gl_FragColor = vec4(color * vB, 1.0); }';

function buildStars(radius) {
  // small seeded generator so the sky is the same every night
  let seed = 7351;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const N = 520, pos = new Float32Array(N * 3), star = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const y = 0.11 + 0.89 * rnd(), a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius], i * 3);
    star.set([0.4 + 0.75 * rnd() ** 2, rnd()], i * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('star', new THREE.BufferAttribute(star, 2));
  const mat = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: { time: { value: 0 }, amount: { value: 0 }, color: { value: new THREE.Color(PALETTE.trim) } },
  });
  const stars = new THREE.Points(geo, mat);
  stars.frustumCulled = false;
  return stars;
}

// Direction toward a body rising in the east, peaking in the south and setting in the west.
function arc(out, t, maxElevation) {
  const el = degToRad(maxElevation) * Math.sin(Math.PI * clamp(t, 0, 1)), az = Math.PI * (0.5 + clamp(t, 0, 1));
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

// Shadow box half-sizes in meters. Closer cameras get a smaller box and finer shadows.
const SHADOW_BOXES = [70, 140, 280, 560];
const SHADOW_MAP = 2048;
const SHADOW_REACH = 200; // extra meters toward the light, so hills and trees well above the focus still cast when the sun is low

export function buildSky(scene, { hour = 10, dayMinutes = DAY_MINUTES.game, running = true } = {}) {
  const R = 2600;
  const color = () => ({ value: new THREE.Color() });
  const num = (value = 0) => ({ value });
  const u = {
    top: daylight.top, horizon: daylight.horizon, fogColor: color(), sunColor: color(), moonColor: { value: KEYS.night.key },
    cloudLit: color(), cloudShade: color(), hillNear: color(), hillFar: color(),
    sunDir: daylight.sunDir, moonDir: { value: new THREE.Vector3() },
    haze: num(1), curve: num(1), cloud: daylight.cloud, drift: daylight.drift, sunUp: daylight.sunUp, moonUp: num(),
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: u, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG,
  }));
  dome.renderOrder = 1000; // last of the opaque objects, so hidden sky is never shaded
  dome.frustumCulled = false;
  const stars = buildStars(R * 0.98);
  dome.add(stars);
  scene.add(dome);
  scene.fog = new THREE.Fog(PALETTE.fog, 300, 1700);

  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight(); // the sun by day, the moon by night
  scene.userData.sunlight = { light: sun, up: u.sunUp, direction: u.sunDir };
  const rim = new THREE.DirectionalLight(); // afterglow from the horizon where the sun went down
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  scene.add(hemi, sun, sun.target, rim, rim.target);

  const now = {}; // current blend of two keyframes
  for (const [k, v] of Object.entries(KEYS.day)) now[k] = v.isColor ? v.clone() : v;
  const keyDir = new THREE.Vector3(), white = new THREE.Color(1, 1, 1), trim = new THREE.Color(PALETTE.trim), wood = new THREE.Color(PALETTE.wood);
  const grass = new THREE.Color(PALETTE.grass);
  const light = new THREE.Color(), fill = new THREE.Color();
  let box = 0, time = 0;

  function apply() {
    const h = daylight.hour.value;
    const late = h < TIMELINE[0][0] ? h + 24 : h;
    let i = 0;
    while (i < TIMELINE.length - 2 && late > TIMELINE[i + 1][0]) i++;
    const [h0, k0] = TIMELINE[i], [h1, k1] = TIMELINE[i + 1];
    const a = KEYS[k0], b = KEYS[k1], t = clamp((late - h0) / (h1 - h0), 0, 1);
    for (const k in a) { if (a[k].isColor) now[k].lerpColors(a[k], b[k], t); else now[k] = lerp(a[k], b[k], t); }

    daylight.night.value = now.night;
    // One fade for every pane. Reach full brightness before sunset and hold it through sunrise.
    daylight.windowGlow.value = smoothstep(now.window, 0.12, 0.54);
    daylight.lampGlow.value = now.lamp;

    // The light moves in quarter-degree steps, so shadow edges rest between steps instead of crawling.
    const step = Math.round(h * 60) / 60;
    const sunT = (step - SUNRISE) / (SUNSET - SUNRISE);
    const moonT = ((step < 12 ? step + 24 : step) - MOONRISE) / (MOONSET - MOONRISE);
    arc(u.sunDir.value, sunT, SUN_MAX);
    arc(u.moonDir.value, moonT, MOON_MAX);
    u.sunUp.value = sunT > 0 && sunT < 1 ? smoothstep(u.sunDir.value.y, 0, 0.09) : 0;
    u.moonUp.value = moonT > 0 && moonT < 1 ? smoothstep(u.moonDir.value.y, 0.02, 0.2) : 0;
    const day = sunT > 0 && sunT < 1;
    keyDir.copy(day ? u.sunDir.value : u.moonDir.value);
    sun.color.copy(day && now.night > 0.5 ? KEYS.golden.key : now.key);
    sun.intensity = now.keyI * (day ? u.sunUp.value : u.moonUp.value);
    sun.shadow.autoUpdate = sun.intensity > 0.01;
    // keep very low light from stretching shadows across the whole box
    keyDir.y = Math.max(keyDir.y, 0.12); keyDir.normalize();

    u.top.value.copy(now.top); u.horizon.value.copy(now.horizon); u.sunColor.value.copy(now.key);
    u.haze.value = now.haze; u.curve.value = now.curve; u.cloud.value = now.cloud;
    const fog = scene.fog;
    fog.color.lerpColors(now.horizon, now.top, now.fog);
    // Bring out successive layers of trees and roofs when the sun is low.
    const amber = u.sunUp.value * (1 - smoothstep(u.sunDir.value.y, 0.08, 0.52));
    fog.near = now.near * (0.5 - 0.16 * amber) * api.fogScale;
    fog.far = now.far * (0.74 - 0.14 * amber) * api.fogScale;
    u.fogColor.value.copy(fog.color);

    // sky fill: the sky's own hue at full brightness, softened toward white
    hemi.color.lerpColors(now.horizon, now.top, now.fill);
    hemi.color.multiplyScalar(1 / Math.max(hemi.color.r, hemi.color.g, hemi.color.b)).lerp(white, 0.3);
    hemi.groundColor.copy(grass).multiply(hemi.color).multiplyScalar(1.6);
    hemi.intensity = now.skyI;
    rim.color.copy(now.horizon).multiplyScalar(1 / Math.max(now.horizon.r, now.horizon.g, now.horizon.b));
    rim.intensity = now.rimI;
    rim.position.set(h > 3 && h < 12 ? 1 : -1, 0.35, 0.25).add(rim.target.position);

    // clouds and hills take their light from the same sky
    u.cloudLit.value.lerpColors(now.horizon, trim, now.white);
    u.cloudShade.value.lerpColors(now.horizon, now.top, 0.45);
    light.copy(sun.color).multiplyScalar(sun.intensity * 0.5).add(fill.copy(hemi.color).multiplyScalar(hemi.intensity)).multiplyScalar(1 / Math.PI);
    light.multiply(wood);
    const veil = lerp(0.22, 0.7, now.night);
    u.hillNear.value.lerpColors(light, fog.color, veil);
    u.hillFar.value.lerpColors(light, fog.color, veil + 0.2);
    stars.material.uniforms.amount.value = now.stars;
    stars.visible = now.stars > 0.01;

    // Tint the existing lights after computing the backdrop. Keep moonlight cool.
    if (api.refined) {
      if (day) sun.color.multiply(SUN_TINT).lerp(KEYS.golden.key, 0.28 * amber);
      hemi.groundColor.lerp(GROUND_FILL, 0.55);
      hemi.color.multiply(SKY_TINT);
      rim.intensity *= 1.25 + 0.65 * amber;
    }
  }

  // Fit the shadow box around what the camera sees, moving only in whole shadow texels.
  const ahead = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function placeShadow(focus, cameraPos) {
    const dist = focus.distanceTo(cameraPos);
    const want = Math.max(0, SHADOW_BOXES.findIndex((s) => dist < s * 0.75));
    if (dist >= SHADOW_BOXES.at(-1) * 0.75) box = SHADOW_BOXES.length - 1;
    else if (want > box || dist < SHADOW_BOXES[want] * 0.6) box = want; // hysteresis
    const S = SHADOW_BOXES[box];
    const cam = sun.shadow.camera;
    if (cam.right !== S) {
      Object.assign(cam, { left: -S, right: S, top: S, bottom: -S, near: 1, far: S * 4 + 200 + SHADOW_REACH });
      cam.updateProjectionMatrix();
      sun.shadow.bias = (-0.0004 * (S * 4 + 200)) / cam.far; // the bias counts in depth ranges, so undo the extra reach
      sun.shadow.normalBias = (4 * S) / SHADOW_MAP;
    }
    ahead.subVectors(focus, cameraPos).setY(0);
    if (ahead.lengthSq() > 0) ahead.setLength(S * (box === 0 ? 0.45 : 0.1));
    ahead.add(focus);
    ax.crossVectors(UP, keyDir).normalize(); ay.crossVectors(keyDir, ax);
    const texel = (2 * S) / SHADOW_MAP;
    const px = ahead.dot(ax), py = ahead.dot(ay);
    ahead.addScaledVector(ax, Math.round(px / texel) * texel - px).addScaledVector(ay, Math.round(py / texel) * texel - py);
    sun.target.position.copy(ahead);
    sun.position.copy(ahead).addScaledVector(keyDir, S * 2 + 100 + SHADOW_REACH);
  }

  const api = {
    sky: dome, sun, hemi, rim,
    refined: true,
    running, dayMinutes, // clock speed; set running = false to freeze the hour
    fogScale: 1, // raise to thin the fog for map-like views
    get hour() { return daylight.hour.value; },
    setHour(h) { daylight.hour.value = ((h % 24) + 24) % 24; apply(); },
    update(dt, focus, cameraPos = focus) {
      time += dt;
      if (api.running) daylight.hour.value = (daylight.hour.value + (dt * 24) / (api.dayMinutes * 60)) % 24;
      apply();
      u.drift.value = time * 0.004;
      stars.material.uniforms.time.value = time;
      dome.position.copy(cameraPos);
      placeShadow(focus, cameraPos);
    },
  };
  api.setHour(hour);
  return api;
}
