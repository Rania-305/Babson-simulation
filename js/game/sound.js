// Movement sounds: footsteps, jumps and landings, all synthesized with Web Audio (no audio files).
// Each surface is a recipe of short filtered noise bursts plus a low sine thump under the foot.

const VOLUME = 0.4; // master volume of all movement sounds
const MAX_VOICES = 6; // one voice = one footfall; the oldest is faded out to make room
const FADE = 0.012; // time constant (s) for mute, pause and voice stealing: quick, but no click
const LOOP = 1.2; // length of the shared noise buffers (s)

// thump: [Hz, gain, decay s]
// layers: [buffer, playback rate, filter, Hz, Q, gain, attack s, decay s, delay s]; decays are time constants
// level evens out the perceived loudness between surfaces
const RECIPES = {
  grass: { level: 1.05, thump: [95, 0.2, 0.022], layers: [
    ['hiss', 1, 'lowpass', 1900, 0.4, 0.3, 0.02, 0.034, 0],
    ['hiss', 1, 'lowpass', 420, 0.5, 0.5, 0.01, 0.024, 0]] },
  woods: { level: 1.03, thump: [90, 0.2, 0.022], layers: [
    ['hiss', 1, 'lowpass', 1500, 0.4, 0.2, 0.02, 0.032, 0],
    ['leaf', 1, 'bandpass', 2300, 0.9, 1, 0.01, 0.05, 0.01]] },
  wetland: { level: 0.83, thump: [80, 0.22, 0.03], layers: [
    ['hiss', 1, 'lowpass', 480, 3, 0.6, 0.016, 0.032, 0],
    ['drops', 0.5, 'lowpass', 900, 1, 0.35, 0.02, 0.045, 0.025]] },
  trail: { level: 0.82, thump: [100, 0.25, 0.018], layers: [
    ['grit', 1, 'bandpass', 1700, 0.8, 1.5, 0.007, 0.036, 0],
    ['hiss', 1, 'lowpass', 700, 0.5, 0.4, 0.006, 0.02, 0]] },
  concrete: { level: 1.1, thump: [150, 0.3, 0.016], layers: [
    ['hiss', 1, 'lowpass', 1300, 0.6, 0.6, 0.004, 0.012, 0]] },
  brick: { level: 1.15, thump: [185, 0.25, 0.018], layers: [
    ['hiss', 1, 'bandpass', 640, 5, 0.9, 0.004, 0.018, 0],
    ['hiss', 1, 'lowpass', 2600, 0.5, 0.25, 0.004, 0.01, 0],
    ['grit', 1, 'bandpass', 2300, 0.8, 0.5, 0.005, 0.022, 0.008]] },
  asphalt: { level: 1.26, thump: [115, 0.28, 0.018], layers: [
    ['hiss', 1, 'lowpass', 520, 0.5, 0.65, 0.005, 0.02, 0],
    ['grit', 0.6, 'lowpass', 1000, 0.6, 0.8, 0.008, 0.032, 0]] },
  track: { level: 0.75, thump: [130, 0.5, 0.032], layers: [
    ['hiss', 1, 'lowpass', 360, 2, 0.8, 0.006, 0.024, 0]] },
  water: { level: 0.55, thump: [85, 0.12, 0.025], layers: [
    ['hiss', 1, 'bandpass', 1500, 0.6, 0.4, 0.016, 0.042, 0],
    ['drops', 1, 'bandpass', 1300, 0.5, 0.45, 0.015, 0.055, 0.03]] },
};
export const SURFACES = Object.keys(RECIPES);

const WALK = { gain: 1, thump: 1, pitch: 1, length: 1, toe: 0.38 };
const RUN = { gain: 1.4, thump: 1.2, pitch: 1.22, length: 0.72, toe: 0 };
const JUMP = { gain: 0.85, thump: 0.3, pitch: 1.1, length: 1.15, toe: 0 };

const vary = (amount) => 1 + (Math.random() * 2 - 1) * amount;

// Mono loop filled by scattering `rate` grains per second. makeGrain() returns one grain as a function of time.
function scatter(ctx, rate, seconds, makeGrain) {
  const buffer = ctx.createBuffer(1, Math.ceil(LOOP * ctx.sampleRate), ctx.sampleRate), data = buffer.getChannelData(0);
  const n = Math.ceil(seconds * ctx.sampleRate);
  for (let g = 0; g < rate * LOOP; g++) {
    const start = Math.floor(Math.random() * data.length), size = 0.3 + 0.7 * Math.random(), sample = makeGrain();
    for (let i = 0; i < n; i++) data[(start + i) % data.length] += size * sample(i / ctx.sampleRate);
  }
  return buffer;
}

function makeBuffers(ctx) {
  const noise = () => Math.random() * 2 - 1;
  const crumb = (decay) => () => (t) => noise() * Math.min(1, t / 0.0005) * Math.exp(-t / decay);
  const hiss = ctx.createBuffer(1, Math.ceil(LOOP * ctx.sampleRate), ctx.sampleRate), data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = noise();
  return {
    hiss,
    grit: scatter(ctx, 420, 0.008, crumb(0.0014)), // small stones
    leaf: scatter(ctx, 130, 0.018, crumb(0.003)), // fewer, longer crackles
    // bubbles: short sines that rise in pitch as they close
    drops: scatter(ctx, 180, 0.07, () => {
      const f = 500 + 900 * Math.random();
      return (t) => 0.6 * Math.sin(2 * Math.PI * f * t * (1 + 6 * t)) * Math.min(1, t / 0.002) * Math.exp(-t / 0.013);
    }),
  };
}

export class MovementSound {
  constructor({ muted = false, context = null } = {}) {
    this.muted = muted;
    this.active = true;
    this.ctx = null;
    this.voices = [];
    if (context) this.setup(context);
  }

  // Call from a user gesture: browsers keep audio off until then.
  unlock() {
    try {
      const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!this.ctx && Context) this.setup(new Context({ latencyHint: 'interactive' }));
      if (this.ctx && this.ctx.state !== 'running') this.ctx.resume()?.catch(() => {});
    } catch (e) {
      console.warn('No movement sounds.', e);
    }
  }

  setup(ctx) {
    this.master = ctx.createGain();
    this.master.gain.value = this.audible ? VOLUME : 0;
    const limiter = ctx.createDynamicsCompressor(); // only touches hard landings and pile-ups
    limiter.threshold.value = -10; limiter.knee.value = 8; limiter.ratio.value = 8;
    limiter.attack.value = 0.003; limiter.release.value = 0.12;
    this.master.connect(limiter).connect(ctx.destination);
    this.buffers = makeBuffers(ctx);
    this.ctx = ctx;
  }

  get audible() { return this.active && !this.muted; }

  setMuted(muted) { this.muted = !!muted; this.refresh(); }
  setActive(active) { this.active = !!active; this.refresh(); }

  refresh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, { gain } = this.master;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(this.audible ? VOLUME : 0, t, FADE);
    if (!this.audible) while (this.voices.length) this.release(this.voices[0]);
  }

  step(surface, { run = false, foot = 0 } = {}) { this.play(surface, run ? RUN : WALK, foot ? 1 : -1); }

  jump(surface) {
    const voice = this.play(surface, JUMP, 0);
    // cloth whoosh, sweeping up as the body rises
    if (voice) this.burst(voice, ['hiss', 1, 'bandpass', 600, 0.8, 0.11, 0.07, 0.06, 0.02], 1, 1, 1, 1.8);
  }

  land(surface, impact = 0.5) {
    const i = Math.min(1, Math.max(0, impact || 0));
    this.play(surface, { gain: 1.2 + 0.6 * i, thump: 1.3 + 0.7 * i, pitch: 0.95 - 0.12 * i, length: 1.2 + 0.4 * i, toe: 0 }, 0);
  }

  // side: -1 left, 1 right, 0 both feet
  play(surface, how, side) {
    const { ctx } = this;
    // a suspended context has a stopped clock, so sounds would pile up and all play on resume (offline ones are fine)
    if (!ctx || !this.audible || (ctx.state !== 'running' && !ctx.startRendering)) return null;
    const { level, thump, layers } = Object.hasOwn(RECIPES, surface) ? RECIPES[surface] : RECIPES.grass;
    while (this.voices.length >= MAX_VOICES) this.release(this.voices[0]);

    const voice = { out: ctx.createGain(), start: ctx.currentTime + 0.002 + Math.random() * 0.008, sources: new Set(), nodes: [] };
    voice.out.gain.value = level * how.gain * vary(0.12);
    voice.nodes.push(voice.out);
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = side * 0.12;
      voice.out.connect(pan).connect(this.master);
      voice.nodes.push(pan);
    } else voice.out.connect(this.master);
    this.voices.push(voice);

    const pitch = how.pitch * (1 + side * 0.025) * vary(0.07);
    for (const layer of layers) this.burst(voice, layer, vary(0.15), pitch * vary(0.05), how.length * vary(0.1));
    // walking rolls from heel to toe: a fainter, brighter second touch
    if (how.toe) this.burst(voice, layers[0], how.toe * vary(0.25), pitch * 1.15, how.length * 0.8, 1, 0.07 * vary(0.15));

    const osc = ctx.createOscillator(), [hz, gain, decay] = thump, f = hz * (1 + (pitch - 1) * 0.5);
    osc.frequency.setValueAtTime(f * 1.35, voice.start);
    osc.frequency.exponentialRampToValueAtTime(f * 0.8, voice.start + 0.06);
    this.shape(voice, osc, osc, gain * how.thump, 0.005, decay * how.length, voice.start);
    return voice;
  }

  burst(voice, [name, rate, type, hz, q, gain, attack, decay, delay], loud, pitch, length, sweep = 1, late = 0) {
    const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), t = voice.start + delay * length + late;
    source.buffer = this.buffers[name];
    source.loop = true;
    source.playbackRate.value = rate * pitch;
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(hz * pitch, t);
    if (sweep !== 1) filter.frequency.exponentialRampToValueAtTime(hz * pitch * sweep, t + attack + decay);
    voice.nodes.push(filter);
    this.shape(voice, source, source.connect(filter), gain * loud, attack, decay * length, t, Math.random() * LOOP);
  }

  // Soft attack, exponential decay, then clean up once the last source of the voice has ended
  shape(voice, source, from, gain, attack, decay, t, offset) {
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + attack);
    env.gain.setTargetAtTime(0, t + attack, decay);
    from.connect(env).connect(voice.out);
    voice.nodes.push(source, env);
    voice.sources.add(source);
    source.onended = () => {
      voice.sources.delete(source);
      if (voice.sources.size) return;
      for (const node of voice.nodes) node.disconnect();
      this.voices = this.voices.filter((v) => v !== voice);
    };
    if (offset === undefined) source.start(t); else source.start(t, offset);
    source.stop(t + attack + decay * 8);
  }

  release(voice) {
    const t = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v !== voice);
    voice.out.gain.setTargetAtTime(0, t, FADE);
    for (const source of voice.sources) source.stop(t + FADE * 6);
  }
}
