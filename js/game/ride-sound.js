// Sounds of a ride: the e-scooter's motor, the bike's chain and freewheel, a car's engine and squealing tyres, and
// tyre roll, brakes and wind for all of them.
// They run through MovementSound (sound.js), so its volume, mute and pause apply here too.
// Unlike footsteps these are steady loops: they start with the ride and are only retuned as it moves.

const VOLUME = { scooter: 0.45, bike: 0.32, car: 0.5 }; // of the ride itself, next to footsteps at 1; the bell and the horn have their own
const EASE = 0.06; // time constant (s) of every change, so nothing clicks
const LOOK = 9; // the ground is looked up once in this many frames
const TICKS = 20; // freewheel clicks in the one-second loop

// tyres on the ground: [filter Hz, gain]
const SMOOTH = [520, 0.3];
const TYRES = { concrete: SMOOTH, asphalt: [430, 0.32], track: [320, 0.28], brick: [760, 0.42], grass: [900, 0.38], woods: [1300, 0.42], wetland: [600, 0.42], trail: [1700, 0.46], water: [1500, 0.42] };
const SOFT = new Set(['grass', 'woods', 'wetland', 'trail', 'water']); // sliding tyres dig in here instead of squealing

// The bike's bell: two quick strikes, each a few high tones that don't line up, as in a real bell.
const BELL = { gain: 0.16, strikes: [0, 0.17], tones: [[2090, 1, 0.42], [2106, 0.6, 0.42], [4370, 0.4, 0.2], [6480, 0.18, 0.1]] }; // [Hz, level, decay s]
// A car's horn: two notes at once, a major third apart.
const HORN = { gain: 0.2, seconds: 0.4, notes: [392, 494] };

// The gearbox. Shares of a gear's top speed at which it shifts up, and at which the gear above drops back into it.
// The space between them is what keeps it from hunting between two gears, whatever the throttle does.
const UP = 0.97, DOWN = 0.8, DOWN_COASTING = 0.55;
const FIRST = 0.21; // top speed of first gear, as a share of the car's; reversing stays below it
const SLIP = 0.2; // revs the slipping clutch adds when setting off, as a share of the range
const SHIFT = 0.09; // the throttle closes this long (s) for an upshift

const share = (v, full) => Math.min(1, Math.max(0, v / full));
export const motorHz = (v) => 95 + 21 * v; // pitch of the motor at v m/s

// Speed (m/s) at which a car reaches the red line in a gear, counted from 1
export const gearTop = ({ top, engine }, gear) => top * (FIRST + (1 - FIRST) * (gear - 1) / (engine.gears - 1));

// The gear a car is in at v m/s, coming from the given one
export function gearAt(spec, v, gear = 1, drive = 1) {
  while (gear < spec.engine.gears && v > UP * gearTop(spec, gear)) gear++;
  while (gear > 1 && v < (drive ? DOWN : DOWN_COASTING) * gearTop(spec, gear - 1)) gear--;
  return gear;
}

// Firing note of a car's engine (Hz): from idle to the red line within each gear
export function firingHz(spec, v, gear = gearAt(spec, v), drive = 1) {
  const { idle, red } = spec.engine, revs = share(v, gearTop(spec, gear));
  return idle + (red - idle) * (drive > 0 && gear === 1 ? SLIP + (1 - SLIP) * revs : revs);
}

// How loud each part is at speed v (m/s). drive: 1 under power or pedalling, 0 coasting, -1 braking.
const MIX = {
  scooter: (v, drive) => ({ motor: drive > 0 ? 0.09 + 0.09 * share(v, 11) : 0.07 * share(v, 6) }),
  bike: (v, drive) => ({ chain: drive > 0 ? 0.32 * share(v, 4) : 0, ticks: drive > 0 ? 0 : 0.5 * share(v, 1.5) }),
};

// The same for a car. revs: 0 at idle, 1 at the red line; throttle: open or not; skid: tyres sliding, 0 to 1
function carMix(v, { drive, grounded, skid = 0 }, { growl }, [, rough], { revs, throttle, soft }) {
  const slide = grounded ? share(skid, 1) * share(v, 5) : 0;
  return {
    engine: (0.7 + 0.3 * growl) * (throttle ? 0.2 + 0.18 * revs : 0.075 + 0.12 * revs),
    crackle: throttle ? 0 : 0.9 * growl * share(revs - 0.3, 0.5), // unburnt fuel in the exhaust off the throttle
    tyre: grounded ? 1.1 * rough * share(v, 32) : 0,
    brake: grounded && drive < 0 ? 0.1 * share(v, 14) : 0,
    wind: 0.32 * share(v, 40) ** 2,
    squeal: soft ? 0 : 0.5 * slide ** 1.5,
    scrabble: soft ? 0.9 * slide : 0,
  };
}

// Soft clipping: rounds off a hushed engine a little and squares up a raw one
function clipCurve(growl) {
  const hard = 0.8 + 3.2 * growl;
  return Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(hard * (i / 512 - 1)) / Math.tanh(hard));
}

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
    if (voice.frame++ % LOOK === 0) {
      const kind = kindAt();
      voice.tyre = TYRES[kind] ?? SMOOTH;
      voice.soft = SOFT.has(kind);
    }
    if (ride.spec?.car) return this.updateCar(voice, player);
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

  updateCar(voice, player) {
    const { ctx } = this.sound, { spec } = voice.ride, { engine } = spec, v = player.moved, { drive, skid = 0 } = player;
    const now = ctx.currentTime, set = (param, value) => param.setTargetAtTime(value, now, EASE);
    const gear = gearAt(spec, v, voice.gear || 1, drive);
    if (voice.gear && gear > voice.gear) voice.shifted = now + SHIFT;
    voice.gear = gear;

    const hz = firingHz(spec, v, gear, drive), throttle = drive > 0 && now >= voice.shifted;
    const revs = (hz - engine.idle) / (engine.red - engine.idle);
    for (const [name, gain] of Object.entries(carMix(v, player, engine, voice.tyre, { revs, throttle, soft: voice.soft }))) set(voice.gains[name].gain, gain);
    for (const [osc, times] of voice.oscillators) set(osc.frequency, hz * times);
    set(voice.filters.engine.frequency, throttle ? 320 + hz * (3 + 6 * engine.growl) : 240 + hz * (1.5 + 2 * engine.growl)); // duller off the throttle
    set(voice.filters.tyre.frequency, voice.tyre[0] * (0.65 + 0.55 * share(v, 32)));
    set(voice.filters.wind.frequency, 280 + 20 * v);
    for (const [osc, hz] of voice.squeal) set(osc.frequency, hz * (0.92 + 0.16 * share(skid, 1))); // tighter when they slide harder
  }

  start(ride) {
    const { ctx, master, buffers } = this.sound, car = !!ride.spec?.car;
    const voice = { ride, out: ctx.createGain(), sources: [], gains: {}, filters: {}, oscillators: [], tyre: SMOOTH, soft: false, frame: 0 };
    voice.out.gain.value = VOLUME[car ? 'car' : ride.kind];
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
    loop(buffers.hiss, filter('brake', 'bandpass', car ? 1300 : 2100, 3, gain('brake')));

    if (car) this.startCar(voice, { gain, filter, run, loop });
    else if (ride.kind === 'scooter') {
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

  startCar(voice, { gain, filter, run, loop }) {
    const { ctx, buffers } = this.sound, { engine } = voice.ride.spec, { growl } = engine;
    voice.gear = voice.shifted = 0;
    const part = (level, to) => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(to);
      return g;
    };
    const tone = (type, hz, level, to) => {
      const osc = ctx.createOscillator();
      osc.type = type; osc.frequency.value = hz;
      wander.connect(osc.detune);
      return run(osc, part(level, to));
    };
    // very slow noise that pulls every pitch a few cents about, or a steady speed would sound like an organ
    const wander = ctx.createBiquadFilter();
    wander.type = 'lowpass'; wander.frequency.value = 9;
    loop(buffers.hiss, part(900, wander));

    // The firing note, its body and octave, and half orders (uneven cylinders), which make the growl. The clipping
    // mixes them with a little noise, so they beat and rasp instead of sounding side by side.
    const clip = ctx.createWaveShaper();
    clip.curve = clipCurve(growl);
    clip.oversample = '2x';
    clip.connect(filter('engine', 'lowpass', 300, 0.7, gain('engine')));
    for (const [type, times, level] of [['sawtooth', 1, 0.3], ['sine', 1, 0.25], ['triangle', 0.5, 0.12 + 0.2 * growl], ['sawtooth', 1.5, 0.13 * growl], ['sawtooth', 2.004, 0.06 + 0.1 * growl]]) {
      voice.oscillators.push([tone(type, engine.idle * times, level, clip), times]);
    }
    loop(buffers.hiss, filter('rasp', 'lowpass', 450, 0.6, part(0.4 + 1.6 * growl, clip)));
    loop(buffers.grit, filter('crackle', 'lowpass', 900, 1, gain('crackle')));

    // Sliding tyres: a few unrelated tones, shaken by the noise, over a hiss of the same color; on soft ground just grit
    const squeal = filter('squeal', 'bandpass', 1050, 1.1, gain('squeal'));
    voice.squeal = [];
    for (const [hz, level] of [[830, 0.5], [1090, 0.45], [1710, 0.2]]) {
      const osc = tone('triangle', hz, level, squeal);
      loop(buffers.hiss, filter('shake', 'lowpass', 40, 0.7, part(1600, osc.detune)));
      voice.squeal.push([osc, hz]);
    }
    loop(buffers.hiss, part(0.35, squeal));
    loop(buffers.grit, filter('scrabble', 'bandpass', 800, 0.6, gain('scrabble')));
  }

  // Rings the bell or sounds the horn; doing it again cuts the last one short. Rides with neither stay silent.
  ring(ride) {
    const { ctx, master, audible } = this.sound;
    const car = !!ride?.spec?.car;
    if ((!car && ride?.kind !== 'bike') || !ctx || !audible || (ctx.state !== 'running' && !ctx.startRendering)) return false;
    const now = ctx.currentTime, out = ctx.createGain(), oscillators = [];
    this.bell?.gain.setTargetAtTime(0, now, 0.015);
    this.bell = out;
    out.gain.value = car ? HORN.gain : BELL.gain;
    out.connect(master);
    if (car) {
      const tone = ctx.createBiquadFilter(), env = ctx.createGain();
      tone.type = 'lowpass'; tone.frequency.value = 2200;
      env.gain.value = 0;
      env.gain.setTargetAtTime(0.5, now, 0.006);
      env.gain.setTargetAtTime(0, now + HORN.seconds - 0.05, 0.012);
      tone.connect(env).connect(out);
      for (const hz of HORN.notes) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth'; osc.frequency.value = hz;
        osc.connect(tone);
        osc.start(now); osc.stop(now + HORN.seconds + 0.1);
        oscillators.push(osc);
      }
    } else for (const [hz, level, decay] of BELL.tones) {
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
    if (voice.ride.spec?.car) this.bell?.gain.setTargetAtTime(0, t, EASE); // the horn stays with the car
    voice.sources[0].onended = () => voice.out.disconnect();
    for (const source of voice.sources) source.stop(t + EASE * 8);
  }
}
