// Background music: a small lo-fi tune (music box, electric piano, bass, soft drums) synthesized with Web Audio, no audio files.
// By day it is bright and bouncy. After dark it slows down, drops the drums and moves the melody down an octave.

const VOLUME = 0.11; // kept low so footsteps (much quieter than they seem) stay audible over it
const AHEAD = 0.6; // schedule this many seconds early, so a slow frame doesn't leave a gap
const TEMPO = { day: 88, night: 70 }; // beats per minute
const SWING = 0.58; // share of each beat taken by its first eighth note (0.5 = straight)

// Notes are MIDI numbers (60 = middle C). bass: root, then the notes of the electric piano chord.
const CHORDS = {
  C: { bass: 48, keys: [52, 55, 59, 62] },
  C6: { bass: 48, keys: [52, 55, 57, 60] },
  Am: { bass: 45, keys: [55, 57, 60, 64] },
  F: { bass: 41, keys: [53, 57, 60, 64] },
  G: { bass: 43, keys: [55, 59, 62, 64] },
  Dm: { bass: 50, keys: [53, 57, 60, 62] },
  Em: { bass: 40, keys: [52, 55, 59, 62] },
};

// One line per bar: chord, then eight eighth notes of melody (. = rest)
const parse = (text) => text.trim().split('\n').map((line) => {
  const [chord, ...notes] = line.trim().split(/\s+/);
  return { chord: CHORDS[chord], tune: notes.map((n) => (n === '.' ? 0 : +n)) };
});
const VERSE = parse(`
  C   76 .  79 .  .  81 79 .
  Am  76 .  72 .  .  .  74 76
  F   77 .  81 .  .  79 77 .
  G   74 .  .  76 74 .  .  .
  C   76 .  79 .  .  81 84 .
  Am  83 .  79 .  .  .  76 79
  Dm  81 .  79 .  77 .  74 .
  C6  72 .  .  .  .  .  .  .`);
const BRIDGE = parse(`
  F   81 .  .  84 .  .  81 .
  Em  79 .  .  83 .  .  79 .
  Dm  77 .  .  81 .  .  77 76
  G   74 .  79 .  .  .  .  .
  F   81 .  84 .  86 .  84 .
  Em  83 .  79 .  .  .  76 .
  Dm  77 .  76 .  74 .  76 77
  G   79 .  .  .  74 .  .  .`);
// a breather: the bridge's chords with only a stray note now and then, so the tune doesn't wear out
const BREAK = BRIDGE.map(({ chord }, i) => ({ chord, tune: i % 2 ? [0, 0, 0, 0, chord.keys[2] + 24, 0, chord.keys[3] + 24, 0] : Array(8).fill(0) }));
const SONG = [...VERSE, ...BRIDGE, ...VERSE, ...BREAK];
export const SONG_SECONDS = (SONG.length * 4 * 60) / TEMPO.day;

const hertz = (note) => 440 * 2 ** ((note - 69) / 12);
const mix = (a, b, t) => a + (b - a) * t;

export class Music {
  // sound: the MovementSound that owns (and unlocks) the audio context
  constructor(sound, { muted = false } = {}) {
    this.sound = sound;
    this.muted = muted;
    this.level = 1;
    this.setting = 50; // the volume slider, 0 to 100
    this.at = 0; // position in the song, in eighth notes
    this.next = 0; // when that note is due, in context time
    this.ctx = null;
  }

  setMuted(muted) { this.muted = !!muted; this.refresh(); }
  setVolume(setting) { this.setting = setting; this.refresh(0.05); }
  // set by the game, not the player: 0 = silent, 1 = as loud as the slider says
  setLevel(level) { this.level = level; this.refresh(); }

  // squared, because ears judge loudness by ratio: the middle of the slider is VOLUME and the top is 4 times that
  get volume() { return this.muted ? 0 : VOLUME * (this.setting / 50) ** 2 * this.level; }

  refresh(fade = 0.12) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, { gain } = this.master;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(this.volume, t, fade);
  }

  setup(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.tone = ctx.createBiquadFilter(); // takes the edge off, more so at night
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.3;
    this.tone.connect(this.master).connect(ctx.destination);
    // echo for the melody: each repeat is quieter and duller
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.42;
    const feedback = ctx.createGain(), dull = ctx.createBiquadFilter();
    feedback.gain.value = 0.32;
    dull.type = 'lowpass';
    dull.frequency.value = 1800;
    this.echo.connect(dull).connect(feedback).connect(this.echo);
    dull.connect(this.tone);
    this.refresh(1.2); // ease in
  }

  // Call every frame. night: 0 = day, 1 = night.
  update(night = 0, ahead = AHEAD) {
    const { ctx } = this.sound;
    // a suspended context has a stopped clock (offline ones are fine)
    if (!ctx || !this.volume || (ctx.state !== 'running' && !ctx.startRendering)) return;
    if (!this.ctx) this.setup(ctx);
    const now = ctx.currentTime;
    this.tone.frequency.setTargetAtTime(mix(5200, 2000, night), now, 0.5);
    if (this.next < now) this.next = now + 0.05; // after a mute or a hidden tab: carry on from here, don't catch up
    while (this.next < now + ahead) {
      this.playStep(this.at, this.next, night);
      const beat = 60 / mix(TEMPO.day, TEMPO.night, night);
      this.next += beat * (this.at % 2 ? 1 - SWING : SWING);
      this.at = (this.at + 1) % (SONG.length * 8);
    }
  }

  playStep(at, t, night) {
    const { chord, tune } = SONG[Math.floor(at / 8)], i = at % 8, day = 1 - night;

    if (tune[i] && (i === 0 || Math.random() > 0.08)) { // now and then a note is left out
      const f = hertz(tune[i] - (night > 0.5 ? 12 : 0)), loud = 0.24 * (0.85 + 0.3 * Math.random());
      this.note('sine', f, t, loud, 0.004, 0.32, this.echo);
      this.note('sine', f * 4, t, loud * 0.16, 0.002, 0.07); // the "tink" of a music box
    }

    if (i === 0 || (i === 3 && day > 0.5)) chord.keys.forEach((n, k) => { // lightly strummed
      const f = hertz(n), start = t + k * 0.014, loud = i ? 0.055 : 0.085;
      this.note('sine', f, start, loud, 0.012, i ? 0.22 : mix(0.6, 1, night));
      this.note('triangle', f * 2, start, loud * 0.18, 0.006, 0.16);
    });

    if (i === 0) this.note('triangle', hertz(chord.bass), t, 0.24, 0.015, 0.34);
    if (i === 5 && day > 0.5) this.note('triangle', hertz(chord.bass + 7), t, 0.14, 0.015, 0.2);

    if (day > 0.05) {
      if (i === 0 || i === 4) this.note('sine', 95, t, 0.3 * day, 0.004, 0.06, null, 48); // kick
      if (i === 2 || i === 6) this.brush(t, 1900, 0.13 * day, 0.035); // snap
      this.brush(t, 6500, (i % 2 ? 0.05 : 0.025) * day, 0.018); // shaker
    }
  }

  // decay is a time constant; slide: Hz to fall to
  note(type, hz, t, gain, attack, decay, send = null, slide = 0) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + 0.09);
    this.shape(osc, [osc], t, gain, attack, decay, send);
  }

  brush(t, hz, gain, decay) {
    const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter();
    source.buffer = this.sound.buffers.hiss;
    source.loop = true;
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = 0.8;
    source.connect(filter);
    this.shape(source, [source, filter], t, gain, 0.004, decay, null, Math.random());
  }

  // Quick attack, exponential decay, then clean up
  shape(source, nodes, t, gain, attack, decay, send, offset) {
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + attack);
    env.gain.setTargetAtTime(0, t + attack, decay);
    nodes.at(-1).connect(env).connect(this.tone);
    if (send) env.connect(send);
    source.onended = () => { for (const node of [...nodes, env]) node.disconnect(); };
    if (offset === undefined) source.start(t); else source.start(t, offset);
    source.stop(t + attack + decay * 7);
  }
}
