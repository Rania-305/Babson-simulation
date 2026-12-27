// Sounds of a ride: the e-scooter's motor, the bike's chain and freewheel, and tyres, brakes and wind for both.
// They run through MovementSound (sound.js), so its volume, mute and pause apply here too.
// Unlike footsteps these are steady loops: they start with the ride and are only retuned as it moves.

const VOLUME = { scooter: 0.45, bike: 0.32 }; // of the ride itself, next to footsteps at 1; the bell has its own
const EASE = 0.06; // time constant (s) of every change, so nothing clicks
const LOOK = 9; // the ground is looked up once in this many frames
const TICKS = 20; // freewheel clicks in the one-second loop

// tyres on the ground: [filter Hz, gain]
const SMOOTH = [520, 0.3];
const TYRES = { concrete: SMOOTH, asphalt: [430, 0.32], track: [320, 0.28], brick: [760, 0.42], grass: [900, 0.38], woods: [1300, 0.42], wetland: [600, 0.42], trail: [1700, 0.46], water: [1500, 0.42] };

// The bike's bell: two quick strikes, each a few high tones that don't line up, as in a real bell.
const BELL = { gain: 0.16, strikes: [0, 0.17], tones: [[2090, 1, 0.42], [2106, 0.6, 0.42], [4370, 0.4, 0.2], [6480, 0.18, 0.1]] }; // [Hz, level, decay s]

const share = (v, full) => Math.min(1, Math.max(0, v / full));
export const motorHz = (v) => 95 + 21 * v; // pitch of the motor at v m/s

// How loud each part is at speed v (m/s). drive: 1 under power or pedalling, 0 coasting, -1 braking.
const MIX = {
  scooter: (v, drive) => ({ motor: drive > 0 ? 0.09 + 0.09 * share(v, 11) : 0.07 * share(v, 6) }),
  bike: (v, drive) => ({ chain: drive > 0 ? 0.32 * share(v, 4) : 0, ticks: drive > 0 ? 0 : 0.5 * share(v, 1.5) }),
};

function tickLoop(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), data = buffer.getChannelData(0), gap = ctx.sampleRate / TICKS;
  for (let k = 0; k < TICKS; k++) for (let i = 0; i < 0.006 * ctx.sampleRate; i++) {
    data[Math.floor(k * gap) + i] = (k % 2 ? 0.8 : 1) * (Math.random() * 2 - 1) * Math.exp(-i / (0.0012 * ctx.sampleRate));
  }
  return buffer;
}

export class RideSound {
  constructor(sound) {
    this.sound = sound;
    this.voice = null;
    this.bell = null;
  }

  // Every frame. kindAt() names the ground under the player.
  update(player, kindAt) {
    const { ctx } = this.sound, { ride } = player;
    if (!ctx || (ctx.state !== 'running' && !ctx.startRendering)) return; // see MovementSound.play()
    if (this.voice && this.voice.ride !== ride) this.stop();
    if (!ride) return;
    const voice = this.voice ??= this.start(ride), v = player.moved, { drive, grounded } = player;
    if (voice.frame++ % LOOK === 0) voice.tyre = TYRES[kindAt()] ?? SMOOTH;
    const [hz, rough] = voice.tyre, set = (param, value) => param.setTargetAtTime(value, ctx.currentTime, EASE);

    const levels = {
      tyre: grounded ? rough * share(v, 14) : 0,
      brake: grounded && drive < 0 ? 0.12 * share(v, 6) : 0,
      wind: 0.22 * share(v, 17) ** 2,
      ...MIX[ride.kind](v, drive),
    };
    for (const [name, gain] of Object.entries(levels)) set(voice.gains[name].gain, gain);
    set(voice.filters.tyre.frequency, hz * (0.7 + 0.3 * share(v, 10)));
    set(voice.filters.wind.frequency, 350 + 25 * v);
    if (ride.kind === 'scooter') {
      const f = motorHz(v);
      for (const [osc, times] of voice.oscillators) set(osc.frequency, f * times);
      set(voice.filters.motor.frequency, 350 + f * (drive > 0 ? 3 : 1.8)); // duller off the throttle
    } else {
      set(voice.ticks.playbackRate, Math.max(0.05, (v * 3.5) / TICKS)); // 3.5 clicks a meter
      set(voice.gains.stroke.gain, 0.75 + 0.25 * Math.cos(ride.phase * 2)); // pulls harder twice a turn
    }
  }

  start(ride) {
    const { ctx, master, buffers } = this.sound;
    const voice = { ride, out: ctx.createGain(), sources: [], gains: {}, filters: {}, oscillators: [], tyre: SMOOTH, frame: 0 };
    voice.out.gain.value = VOLUME[ride.kind];
    voice.out.connect(master);
    const gain = (name, to = voice.out) => {
      const g = voice.gains[name] = ctx.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };
    const filter = (name, type, hz, q, to) => {
      const f = voice.filters[name] = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = hz; f.Q.value = q;
      f.connect(to);
      return f;
    };
    const run = (source, to, offset = 0) => { source.connect(to); if (offset) source.start(0, offset); else source.start(); voice.sources.push(source); return source; };
    const loop = (buffer, to) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer; source.loop = true;
      return run(source, to, Math.random() * buffer.duration); // different places in the noise, so layers don't match
    };
    loop(buffers.hiss, filter('tyre', 'lowpass', 500, 0.6, gain('tyre')));
    loop(buffers.hiss, filter('wind', 'bandpass', 400, 0.5, gain('wind')));
    loop(buffers.hiss, filter('brake', 'bandpass', 2100, 3, gain('brake')));

    if (ride.kind === 'scooter') {
      const motor = filter('motor', 'lowpass', 400, 0.8, gain('motor'));
      // hum, its slightly sharp octave, and the faint whine of the controller
      for (const [type, times, level] of [['sawtooth', 1, 0.6], ['triangle', 2.01, 0.5], ['sine', 7, 0.12]]) {
        const osc = ctx.createOscillator(), part = ctx.createGain();
        osc.type = type; osc.frequency.value = motorHz(0) * times; part.gain.value = level;
        part.connect(motor);
        voice.oscillators.push([run(osc, part), times]);
      }
    } else {
      loop(buffers.grit, filter('chain', 'bandpass', 2400, 1.2, gain('stroke', gain('chain'))));
      this.ticks ??= tickLoop(ctx);
      voice.ticks = loop(this.ticks, filter('ticks', 'bandpass', 3300, 1.5, gain('ticks')));
    }
    return voice;
  }

  // Rings the bell; ringing again cuts the last ring short. Rides without a bell stay silent.
  ring(ride) {
    const { ctx, master, audible } = this.sound;
    if (ride?.kind !== 'bike' || !ctx || !audible || (ctx.state !== 'running' && !ctx.startRendering)) return false;
    const now = ctx.currentTime, out = ctx.createGain(), oscillators = [];
    this.bell?.gain.setTargetAtTime(0, now, 0.015);
    this.bell = out;
    out.gain.value = BELL.gain;
    out.connect(master);
    for (const [hz, level, decay] of BELL.tones) {
      const osc = ctx.createOscillator(), env = ctx.createGain();
      osc.frequency.value = hz;
      env.gain.value = 0;
      for (const strike of BELL.strikes) env.gain.setTargetAtTime(level, now + strike, 0.0015), env.gain.setTargetAtTime(0, now + strike + 0.008, decay);
      osc.connect(env).connect(out);
      osc.start(now); osc.stop(now + BELL.strikes.at(-1) + decay * 7);
      oscillators.push(osc);
    }
    oscillators[0].onended = () => { // the longest tone
      out.disconnect();
      if (this.bell === out) this.bell = null;
    };
    return true;
  }

  stop() {
    const { voice } = this, { ctx } = this.sound, t = ctx.currentTime;
    this.voice = null;
    voice.out.gain.setTargetAtTime(0, t, EASE);
    voice.sources[0].onended = () => voice.out.disconnect();
    for (const source of voice.sources) source.stop(t + EASE * 8);
  }
}
