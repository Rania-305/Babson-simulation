// Pixel filter (DESIGN.md §2.3): the 3D scene is drawn into a small HDR target, bloomed and
// tone mapped at that size, then enlarged by a whole number of device pixels.
// Everything upstream works in linear HDR. Tone mapping and sRGB encoding happen once, in GRADE.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { daylight } from './daylight.js';

export const PIXEL_DEFAULTS = {
  height: 540, // target internal height in low-res pixels
  exposure: 1,
  bloom: true,
  bloomLevels: 3, // half-size blur steps; each one roughly doubles the glow radius
  // By day only very bright pixels bloom, so white trim and clouds stay clean.
  // After dark, emission up to 0.85 (strongest linear channel) stays flat, 1.05 and up glows fully.
  bloomThreshold: { day: 1.35, night: 0.85 },
  bloomStrength: { day: 0.12, night: 0.65 },
};

// Whole-number enlargement whose internal height lands closest to the target.
export function pickScale(deviceHeight, target) {
  const lo = Math.max(1, Math.floor(deviceHeight / target)), hi = lo + 1;
  return Math.abs(deviceHeight / hi - target) < Math.abs(deviceHeight / lo - target) ? hi : lo;
}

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
#include <packing>
uniform sampler2D tDepth, tShadow;
uniform mat4 inverseProjection, viewToShadow;
uniform vec3 sunView, scatter;
uniform float night;
uniform sampler2D tScene; uniform sampler2D tBloom; uniform float strength; varying vec2 vUv;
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
  vec3 stride = mat3(viewToShadow) * dir * (reach / 12.0);
  vec3 p = viewToShadow[3].xyz + stride * (0.125 + bayer2(gl_FragCoord.xy));
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    float depth = unpackRGBAToDepth(texture2D(tShadow, p.xy));
    lit += step(p.z, depth);
    p += stride;
  }
  return scatter * (0.12 + forwardLight) * lit * (reach / 720.0);
}
void main() {
  vec3 c = texelFetch(tScene, ivec2(gl_FragCoord.xy), 0).rgb;
  if (strength > 0.0) c += texture2D(tBloom, vUv).rgb * strength;
  c = NeutralToneMapping(c + sunlightInAir());
  // Split tones after highlight compression, still in linear light.
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 shade = mix(vec3(0.965, 1.0, 1.055), vec3(0.94, 1.02, 1.12), night);
  c *= mix(shade, vec3(1.035, 1.005, 0.965), smoothstep(0.025, 0.46, luma));
  vec3 s = sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb;
  // under one 8-bit step of ordered dither, to break up banding in dark skies
  float d = bayer2(gl_FragCoord.xy) + bayer2(gl_FragCoord.xy * 0.5) * 0.25 - 0.47;
  gl_FragColor = vec4(s + d / 255.0, 1.0);
}`;

const ENLARGE = `
uniform sampler2D tLow; uniform float scale; uniform float bottom;
void main() {
  gl_FragColor = texelFetch(tLow, ivec2(floor((gl_FragCoord.xy + vec2(0.0, bottom)) / scale)), 0);
}`;

export class PixelPipeline {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.options = { ...PIXEL_DEFAULTS, ...options };
    this.scale = 1; this.width = 1; this.height = 1; // low-res size
    this.deviceWidth = 1; this.deviceHeight = 1;
    const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, hdr);
    this.sceneTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.gradeTarget = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    const blurTarget = () => new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
    this.down = []; this.up = [];
    for (let i = 0; i <= this.options.bloomLevels; i++) this.down.push(blurTarget());
    for (let i = 0; i < this.options.bloomLevels; i++) this.up.push(blurTarget());

    const u = (value) => ({ value });
    this.bright = pass({ tSrc: u(this.sceneTarget.texture), threshold: u(1) }, BRIGHT);
    this.downPass = pass({ tSrc: u(null), texel: u(new THREE.Vector2()) }, DOWN);
    this.upPass = pass({ tSrc: u(null), tBase: u(null), texel: u(new THREE.Vector2()) }, UP);
    this.grade = pass({
      tScene: u(this.sceneTarget.texture), tBloom: u((this.up[0] ?? this.down[0]).texture),
      strength: u(0), toneMappingExposure: u(1), night: daylight.night,
      tDepth: u(this.sceneTarget.depthTexture), tShadow: u(null),
      inverseProjection: u(new THREE.Matrix4()), viewToShadow: u(new THREE.Matrix4()),
      sunView: u(new THREE.Vector3()), scatter: u(new THREE.Color(0)),
    }, GRADE);
    this.enlarge = pass({ tLow: u(this.gradeTarget.texture), scale: u(1), bottom: u(0) }, ENLARGE);
  }

  // Canvas size in physical device pixels.
  setSize(deviceWidth, deviceHeight) {
    this.deviceWidth = deviceWidth; this.deviceHeight = deviceHeight;
    this.scale = pickScale(deviceHeight, this.options.height);
    // round up: the last row and column may be cut off by the canvas edge, but no block is ever squeezed
    this.width = Math.ceil(deviceWidth / this.scale);
    this.height = Math.ceil(deviceHeight / this.scale);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(deviceWidth, deviceHeight, false);
    this.sceneTarget.setSize(this.width, this.height);
    this.gradeTarget.setSize(this.width, this.height);
    let w = this.width, h = this.height;
    this.down.forEach((t, i) => {
      w = Math.max(1, Math.ceil(w / 2)); h = Math.max(1, Math.ceil(h / 2));
      t.setSize(w, h); this.up[i]?.setSize(w, h);
    });
    this.enlarge.material.uniforms.scale.value = this.scale;
    // anchor blocks to the top-left corner (GL counts rows from the bottom)
    this.enlarge.material.uniforms.bottom.value = this.height * this.scale - deviceHeight;
  }

  // Change { height, bloom, exposure, … } at runtime.
  setOptions(options) {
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
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera); // fog is applied by the scene's materials
    const s = options.bloomStrength, dark = Math.min(1, daylight.night.value / 0.6); // full night bloom from dusk on
    const strength = options.bloom ? THREE.MathUtils.lerp(s.day, s.night, dark) : 0;
    if (strength > 0) this.renderBloom(dark);
    const g = this.grade.material.uniforms;
    const sun = scene.userData.sunlight;
    g.scatter.value.setScalar(0);
    if (sun?.up.value && sun.light.shadow.map && camera.isPerspectiveCamera) {
      const { light, direction } = sun;
      g.tShadow.value = light.shadow.map.texture;
      g.inverseProjection.value.copy(camera.projectionMatrixInverse);
      g.viewToShadow.value.multiplyMatrices(light.shadow.matrix, camera.matrixWorld);
      g.sunView.value.copy(direction.value).transformDirection(camera.matrixWorldInverse);
      const lowSun = 1 - THREE.MathUtils.smoothstep(direction.value.y, 0.1, 0.7);
      g.scatter.value.copy(light.color).multiplyScalar(light.intensity * (0.022 + 0.065 * lowSun));
    }
    g.strength.value = strength; g.toneMappingExposure.value = options.exposure;
    this.draw(this.grade, this.gradeTarget);
    this.draw(this.enlarge, null);
  }
}
