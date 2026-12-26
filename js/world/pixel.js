// Adaptive HDR rendering. Grade once in linear light, then anti-alias in display space.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { daylight } from './daylight.js';

export const PIXEL_DEFAULTS = {
  height: 900, adaptive: true,
  exposure: 1,
  bloom: true,
  bloomLevels: 3, // half-size blur steps; each one roughly doubles the glow radius
  // By day only very bright pixels bloom, so white trim and clouds stay clean.
  // After dark, emission up to 0.85 (strongest linear channel) stays flat, 1.05 and up glows fully.
  bloomThreshold: { day: 1.35, night: 0.85 },
  bloomStrength: { day: 0.15, night: 0.49 },
};

const HEIGHTS = [720, 900, 1080];

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const pass = (uniforms, fragmentShader) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms, fragmentShader, vertexShader: VERT, depthTest: false, depthWrite: false, toneMapped: false,
}));

const BRIGHT = `
uniform sampler2D tSrc; uniform float threshold; varying vec2 vUv;
void main() {
  vec3 c = min(texture2D(tSrc, vUv).rgb, vec3(8.0));
  float peak = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(threshold, threshold + 0.2, peak), 1.0);
}`;

// Dual-filter blur: 5 taps down, 8 taps up.
const DOWN = `
uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += texture2D(tSrc, vUv + texel * vec2(1.0, 1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + texel * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv - texel).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;
const UP = `
uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + texel * vec2(2.0, 0.0)).rgb + texture2D(tSrc, vUv - texel * vec2(2.0, 0.0)).rgb;
  c += texture2D(tSrc, vUv + texel * vec2(0.0, 2.0)).rgb + texture2D(tSrc, vUv - texel * vec2(0.0, 2.0)).rgb;
  c += 2.0 * (texture2D(tSrc, vUv + texel).rgb + texture2D(tSrc, vUv - texel).rgb);
  c += 2.0 * (texture2D(tSrc, vUv + texel * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(-1.0, 1.0)).rgb);
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb + c / 12.0, 1.0);
}`;

const GRADE = `
#include <tonemapping_pars_fragment>
uniform float night, historyWeight;
uniform sampler2D tLighting, tHistory;
uniform sampler2D tScene; uniform sampler2D tBloom; uniform float strength; varying vec2 vUv;
float bayer2(vec2 p) { p = mod(floor(p), 2.0); return mod(2.0 * p.x + 3.0 * p.y, 4.0) / 4.0; }
void main() {
  vec3 c = texelFetch(tScene, ivec2(gl_FragCoord.xy), 0).rgb;
  vec4 lighting = texture2D(tLighting, vUv);
  c = c * lighting.a + lighting.rgb;
  if (strength > 0.0) {
    vec3 glow = texture2D(tBloom, vUv).rgb * strength;
    c += glow / (1.0 + 0.32 * max(glow.r, max(glow.g, glow.b)));
  }
  c = NeutralToneMapping(c);
  // Keep a little cool fill in shade and warm the midtones without tinting whites.
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float light = smoothstep(0.025, 0.38, luma);
  float white = smoothstep(0.48, 0.97, luma);
  vec3 shade = mix(vec3(0.98, 1.035, 1.105), vec3(0.955, 1.025, 1.11), night);
  c *= mix(mix(shade, vec3(1.085, 1.018, 0.935), light), vec3(1.0), 0.85 * white);
  c += vec3(0.0014, 0.0021, 0.0032) * (1.0 - light) * (1.0 - 0.65 * night);
  // Pull yellow-green lawns toward richer greens while leaving autumn reds alone.
  float foliage = smoothstep(0.0, 0.09, c.g - max(c.r, c.b));
  c *= mix(vec3(1.0), vec3(0.81, 0.955, 1.14), foliage);
  // Compress the brightest channel smoothly, scaling all three to preserve hue.
  float peak = max(c.r, max(c.g, c.b));
  float shoulder = max(peak - 0.72, 0.0);
  c *= (0.28 + 0.72 * shoulder) / (0.28 + peak * shoulder);
  vec2 frame = vUv * 2.0 - 1.0;
  c *= 1.0 - mix(0.145, 0.085, night) * smoothstep(0.27, 1.95, dot(frame, frame));
  vec3 s = sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb;
  if (historyWeight > 0.0) {
    vec3 prev = texture2D(tHistory, vUv).rgb;
    float change = length(s - prev);
    s = mix(s, prev, historyWeight * (1.0 - smoothstep(0.12, 0.42, change)));
  }
  // under one 8-bit step of ordered dither, to break up banding in dark skies
  float d = bayer2(gl_FragCoord.xy) + bayer2(gl_FragCoord.xy * 0.5) * 0.25 - 0.47;
  gl_FragColor = vec4(s + d / 255.0, 1.0);
}`;

const LIGHTING = `
#include <packing>
uniform sampler2D tDepth, tShadow;
uniform bool useOcclusion;
uniform int steps;
uniform mat4 inverseProjection, viewToShadow;
uniform vec3 sunView, scatter;
uniform vec2 planes, pixel;
uniform float focal;
varying vec2 vUv;
float bayer2(vec2 p) { p = mod(floor(p), 2.0); return mod(2.0 * p.x + 3.0 * p.y, 4.0) / 4.0; }
vec3 sunlightInAir() {
  if (scatter.r <= 0.0) return vec3(0.0);
  float z = texture2D(tDepth, vUv).r;
  vec4 endPoint = inverseProjection * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  vec3 ray = endPoint.xyz / endPoint.w;
  float reach = min(length(ray), 60.0);
  vec3 dir = normalize(ray);
  float forwardLight = pow(max(dot(dir, sunView), 0.0), 5.0);
  // March only through visible air. The directional shadow projection is orthographic.
  vec3 stride = mat3(viewToShadow) * dir * (reach / float(steps));
  vec3 p = viewToShadow[3].xyz + stride * (0.125 + bayer2(gl_FragCoord.xy));
  float lit = 0.0;
  for (int i = 0; i < steps; i++) {
    float depth = unpackRGBAToDepth(texture2D(tShadow, p.xy));
    lit += step(p.z, depth);
    p += stride;
  }
  return scatter * (0.12 + forwardLight) * lit * (reach / (60.0 * float(steps)));
}
float distanceAt(vec2 uv) {
  return planes.x * planes.y / mix(planes.y, planes.x, texture2D(tDepth, uv).r);
}
void main() {
  float z = distanceAt(vUv);
  float occlusion = 0.0;
  if (useOcclusion && z < 65.0) {
    // Opposing taps cancel a flat slope. Reject distant silhouettes across depth breaks.
    vec2 axis = vec2(1.0, 0.0);
    for (int i = 0; i < 4; i++) {
      vec2 offset = axis * pixel * clamp(focal * (0.10 + 0.055 * float(i)) / z, 1.5, 22.0);
      float a = z - distanceAt(vUv + offset), b = z - distanceAt(vUv - offset);
      occlusion += smoothstep(0.015, 0.24, a+b) * (1.0 - smoothstep(0.35, 1.1, max(abs(a), abs(b))));
      axis = mat2(0.707, 0.707, -0.707, 0.707) * axis;
    }
  }
  gl_FragColor = vec4(sunlightInAir(), 1.0 - 0.065 * occlusion * (1.0 - smoothstep(35.0, 65.0, z)));
}`;

// FXAA follows the local luminance edge and rejects samples outside its contrast range.
const RESOLVE = `
uniform sampler2D tLow;
uniform vec2 pixel;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 center = texture2D(tLow, vUv).rgb;
  float m = luma(center);
  vec2 d = pixel * 0.5;
  float a = luma(texture2D(tLow, vUv - d).rgb);
  float b = luma(texture2D(tLow, vUv + vec2(d.x,-d.y)).rgb);
  float c = luma(texture2D(tLow, vUv + vec2(-d.x,d.y)).rgb);
  float e = luma(texture2D(tLow, vUv + d).rgb);
  float lo = min(m, min(min(a,b), min(c,e))), hi = max(m, max(max(a,b), max(c,e)));
  if (hi - lo > max(0.035, hi * 0.12)) {
    vec2 dir = vec2(c + e - a - b, a + c - b - e);
    float bias = max(0.008, (a+b+c+e) * 0.03125);
    dir = pixel * clamp(dir / (min(abs(dir.x), abs(dir.y)) + bias), -6.0, 6.0);
    vec3 inner = 0.5 * (texture2D(tLow, vUv - dir / 6.0).rgb + texture2D(tLow, vUv + dir / 6.0).rgb);
    vec3 outer = inner * 0.5 + 0.25 * (texture2D(tLow, vUv - dir * 0.5).rgb + texture2D(tLow, vUv + dir * 0.5).rgb);
    center = luma(outer) < lo || luma(outer) > hi ? inner : outer;
  }
  gl_FragColor = vec4(center, 1.0);
}`;

export class PixelPipeline {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.options = { ...PIXEL_DEFAULTS, ...options };
    this.tier = options.height >= 1080 ? 2 : options.height <= 720 ? 0 : 1;
    this.retryAfter = 0;
    this.last = this.elapsed = this.frames = this.fast = 0;
    if (options.height !== undefined) this.options.adaptive = false;
    this.width = 1; this.height = 1; // low-res size
    this.deviceWidth = 1; this.deviceHeight = 1;
    const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, hdr);
    this.sceneTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.gradeTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.history = this.gradeTarget.clone();
    this.previous = new THREE.Matrix4();
    this.projection = new THREE.Matrix4();
    this.samples = 0;
    this.lighting = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
    const blurTarget = () => new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
    this.down = []; this.up = [];
    for (let i = 0; i <= this.options.bloomLevels; i++) this.down.push(blurTarget());
    for (let i = 0; i < this.options.bloomLevels; i++) this.up.push(blurTarget());

    const u = (value) => ({ value });
    this.bright = pass({ tSrc: u(this.sceneTarget.texture), threshold: u(1) }, BRIGHT);
    this.downPass = pass({ tSrc: u(null), texel: u(new THREE.Vector2()) }, DOWN);
    this.upPass = pass({ tSrc: u(null), tBase: u(null), texel: u(new THREE.Vector2()) }, UP);
    const pixel = u(new THREE.Vector2());
    this.lightPass = pass({
      pixel, planes: u(new THREE.Vector2()), focal: u(1), useOcclusion: u(false), steps: u(8),
      tDepth: u(this.sceneTarget.depthTexture), tShadow: u(null),
      inverseProjection: u(new THREE.Matrix4()), viewToShadow: u(new THREE.Matrix4()),
      sunView: u(new THREE.Vector3()), scatter: u(new THREE.Color(0)),
    }, LIGHTING);
    this.grade = pass({
      tLighting: u(this.lighting.texture), tHistory: u(null), historyWeight: u(0),
      tScene: u(this.sceneTarget.texture), tBloom: u((this.up[0] ?? this.down[0]).texture),
      strength: u(0), toneMappingExposure: u(1), night: daylight.night,
    }, GRADE);
    this.resolve = pass({ tLow: u(this.gradeTarget.texture), pixel }, RESOLVE);
  }

  // Canvas size in physical device pixels.
  setSize(deviceWidth, deviceHeight) {
    this.deviceWidth = deviceWidth; this.deviceHeight = deviceHeight;
    this.renderer.setPixelRatio(1);

    this.resizeTargets();
  }

  resizeTargets() {
    const target = this.options.adaptive ? HEIGHTS[this.tier] : this.options.height;
    this.height = Math.max(1, Math.min(this.deviceHeight, target));
    this.width = Math.max(1, Math.round(this.deviceWidth * this.height / this.deviceHeight));
    // Let the browser scale the filtered image on Retina displays.
    this.renderer.setSize(this.width, this.height, false);
    this.samples = 0;
    const divisor = [4, 2, 1][this.tier];
    this.lighting.setSize(Math.ceil(this.width / divisor), Math.ceil(this.height / divisor));
    this.resolve.material.uniforms.pixel.value.set(1 / this.width, 1 / this.height);
    this.sceneTarget.setSize(this.width, this.height);
    this.history.setSize(this.width, this.height);
    this.gradeTarget.setSize(this.width, this.height);
    let w = this.width, h = this.height;
    this.down.forEach((t, i) => {
      w = Math.max(1, Math.ceil(w / 2)); h = Math.max(1, Math.ceil(h / 2));
      t.setSize(w, h); this.up[i]?.setSize(w, h);
    });
  }

  // Slow frames lower quality quickly. Require sustained headroom to raise it again.
  adapt(now) {
    const dt = now - this.last;
    this.last = now;
    if (!this.options.adaptive || document.hidden || dt <= 0 || dt > 500) return;
    this.elapsed += dt;
    if (++this.frames < 45) return;
    const mean = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;
    this.fast = mean < 17.2 ? this.fast + 1 : 0;
    const promote = this.fast >= 5 && now >= this.retryAfter;
    const next = THREE.MathUtils.clamp(this.tier + (mean > 19 ? -1 : promote ? 1 : 0), 0, 2);
    if (next === this.tier) return;
    if (next < this.tier) this.retryAfter = now + 30000;
    this.tier = next;
    this.fast = 0;
    this.resizeTargets();
  }

  // Change { height, bloom, exposure, … } at runtime.
  setOptions(options) {
    if (options.height !== undefined) {
      this.options.adaptive = false;
      this.tier = options.height >= 1080 ? 2 : options.height <= 720 ? 0 : 1;
    }
    Object.assign(this.options, options);
    this.setSize(this.deviceWidth, this.deviceHeight);
  }

  draw(quad, target) {
    this.renderer.setRenderTarget(target);
    quad.render(this.renderer);
  }

  renderBloom(dark) {
    const { down, up } = this, limit = this.options.bloomThreshold;
    this.bright.material.uniforms.threshold.value = THREE.MathUtils.lerp(limit.day, limit.night, dark);
    this.draw(this.bright, down[0]);
    const d = this.downPass.material.uniforms, p = this.upPass.material.uniforms;
    for (let i = 1; i < down.length; i++) {
      d.tSrc.value = down[i - 1].texture; d.texel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
      this.draw(this.downPass, down[i]);
    }
    for (let i = up.length - 1; i >= 0; i--) {
      const src = i === up.length - 1 ? down[i + 1] : up[i + 1];
      p.tSrc.value = src.texture; p.tBase.value = down[i].texture; p.texel.value.set(0.5 / src.width, 0.5 / src.height);
      this.draw(this.upPass, up[i]);
    }
  }

  render(scene, camera) {
    const { renderer, options } = this;
    this.adapt(performance.now());
    // Accumulate four subpixel phases only at rest. Motion immediately returns to FXAA.
    camera.updateWorldMatrix(true, false);
    const temporal = this.tier === 2 && camera.isPerspectiveCamera &&
      this.previous.equals(camera.matrixWorld) && this.projection.equals(camera.projectionMatrix);
    if (!temporal) this.samples = 0;
    this.previous.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
    if (temporal) {
      const phase = this.samples % 4, p = camera.projectionMatrix.elements;
      p[8] += ((phase & 1) ? 0.5 : -0.5) / this.width;
      p[9] += ((phase & 2) ? 0.5 : -0.5) / this.height;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera); // fog is applied by the scene's materials
    const s = options.bloomStrength, dark = Math.min(1, daylight.night.value / 0.6); // full night bloom from dusk on
    const strength = options.bloom ? THREE.MathUtils.lerp(s.day, s.night, dark) : 0;
    if (strength > 0) this.renderBloom(dark);
    const g = this.lightPass.material.uniforms;
    g.steps.value = [4, 8, 12][this.tier];
    g.useOcclusion.value = this.tier > 0 && camera.isPerspectiveCamera;
    g.planes.value.set(camera.near, camera.far);
    g.focal.value = camera.projectionMatrix.elements[5] * this.height * 0.5;
    const sun = scene.userData.sunlight;
    g.scatter.value.setScalar(0);
    if (sun?.up.value && sun.light.shadow.map && camera.isPerspectiveCamera) {
      const { light, direction } = sun;
      g.tShadow.value = light.shadow.map.texture;
      g.inverseProjection.value.copy(camera.projectionMatrixInverse);
      g.viewToShadow.value.multiplyMatrices(light.shadow.matrix, camera.matrixWorld);
      g.sunView.value.copy(direction.value).transformDirection(camera.matrixWorldInverse);
      const lowSun = 1 - THREE.MathUtils.smoothstep(direction.value.y, 0.1, 0.7);
      g.scatter.value.copy(light.color).multiplyScalar(light.intensity * (0.022 + 0.079 * lowSun));
    }
    if (temporal) {
      camera.projectionMatrix.copy(this.projection);
      camera.projectionMatrixInverse.copy(this.projection).invert();
    }
    this.draw(this.lightPass, this.lighting);
    const grade = this.grade.material.uniforms;
    grade.strength.value = strength;
    grade.toneMappingExposure.value = options.exposure;
    grade.historyWeight.value = temporal ? Math.min(0.75, this.samples / (this.samples + 1)) : 0;
    if (temporal) {
      this.samples++;
      [this.gradeTarget, this.history] = [this.history, this.gradeTarget];
    }
    grade.tHistory.value = this.history.texture;
    this.resolve.material.uniforms.tLow.value = this.gradeTarget.texture;
    this.draw(this.grade, this.gradeTarget);
    this.draw(this.resolve, null);
  }
}
