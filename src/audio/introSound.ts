/*
 * Sound for the first-visit build intro, made in the browser with the Web Audio API: no sound files to
 * download, and nothing plays until the visitor presses (browsers only allow sound after a gesture).
 *
 *   charge*   a soft swell that fills out while the ring is held (Preloader)
 *   enter     a deep hit when the ring fills, then the build's bed: an airy sweep as the lines
 *             spread, digital ticks as tiles land, a low drone under it all
 *   lamp      a relay clack and a short buzz as each light bar flickers on (construct.tsx)
 *   logo      a glassy chime as the logo's halo comes up
 *   screen    a quick power-on blip per screen
 *   resolve   a warm chord as the room's light comes up, fading to silence
 *
 * Every call is a no-op until `unlockSound` has run inside a gesture, and while the visitor has
 * turned the sound off (the gate's toggle, kept in localStorage).
 */

const PREF_KEY = "intro-sound";

type Graph = { ctx: AudioContext; master: GainNode; verb: GainNode; noise: AudioBuffer };
let graph: Graph | null = null;
/** Nodes that keep sounding until stopped: the charge swell and the lamps' buzz */
let charge: { gain: GainNode; stop: () => void; set: (p: number) => void } | null = null;
let hums: GainNode[] = [];
/** Everything the build scheduled, so a skip can silence it */
let live: GainNode[] = [];

// ───────────────────────────── preference ─────────────────────────────

const listeners = new Set<() => void>();
export function soundOn(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}
export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(PREF_KEY, on ? "on" : "off");
  } catch {
    // storage blocked: the choice lasts for this page only
  }
  if (!on) stopIntroSound(0.15);
  listeners.forEach((l) => l());
}
export function subscribeSound(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ───────────────────────────── graph ─────────────────────────────

/** Creates (or resumes) the audio graph. Call it from inside a pointer or key handler. */
export function unlockSound() {
  if (typeof window === "undefined" || !soundOn()) return;
  if (graph) {
    if (graph.ctx.state === "suspended") void graph.ctx.resume();
    return;
  }
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  comp.connect(ctx.destination);
  const master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(comp);

  // a small room's reverb from decaying stereo noise
  const len = Math.floor(ctx.sampleRate * 2.6);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  const verb = ctx.createGain();
  verb.gain.value = 0.5;
  verb.connect(conv).connect(master);

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  graph = { ctx, master, verb, noise };
}

/** A gain stage routed to the mix (dry) and the reverb (wet), optionally panned. */
function bus(g: Graph, wet: number, pan = 0, track = true) {
  const gain = g.ctx.createGain();
  gain.gain.value = 0;
  const p = g.ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  gain.connect(p);
  p.connect(g.master);
  if (wet > 0) {
    const send = g.ctx.createGain();
    send.gain.value = wet;
    p.connect(send).connect(g.verb);
  }
  if (track) live.push(gain);
  return gain;
}

function noiseSource(g: Graph) {
  const s = g.ctx.createBufferSource();
  s.buffer = g.noise;
  s.loop = true;
  return s;
}

function tone(g: Graph, type: OscillatorType, freq: number) {
  const o = g.ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}

/** A short attack and exponential decay on `gain` from `t`. */
function pluck(gain: GainNode, t: number, peak: number, attack: number, decay: number) {
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + attack);
  gain.gain.setTargetAtTime(0, t + attack, decay / 4);
}

// ───────────────────────────── the gate ─────────────────────────────

/**
 * The hold has started: a soft swell in A (the key of the resolve chord) that `chargeLevel` fills
 * out. Steady pitch and no tremolo or buzz, so it builds anticipation without tension: as the
 * ring fills, higher chord tones fade in, the filter opens and a little air rises over it.
 */
export function chargeStart() {
  const g = graph;
  if (!g || charge) return;
  const t = g.ctx.currentTime;
  const gain = bus(g, 0.45, 0, false);
  const lp = g.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 700;
  lp.Q.value = 0.5;
  lp.connect(gain);

  const sources: AudioScheduledSourceNode[] = [];
  // the chord: each tone is two sines a few cents apart, a slow shimmer rather than a beat
  const voice = (freq: number, level: number) => {
    const vg = g.ctx.createGain();
    vg.gain.value = level;
    vg.connect(lp);
    for (const cents of [-4, 4]) {
      const o = tone(g, "sine", freq);
      o.detune.value = cents;
      o.connect(vg);
      sources.push(o);
    }
    return vg;
  };
  voice(55, 0.35); // A1, weight
  voice(110, 0.5); // A2
  voice(164.81, 0.32); // E3
  // fade in as the ring fills
  const upper = [voice(220, 0), voice(329.63, 0), voice(440, 0), voice(554.37, 0)];
  const upperPeak = [0.28, 0.2, 0.14, 0.08];
  const upperFrom = [0.1, 0.3, 0.5, 0.7];

  // air: soft high noise that rises in pitch and level
  const n = noiseSource(g);
  const bp = g.ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2500;
  bp.Q.value = 0.8;
  const ng = g.ctx.createGain();
  ng.gain.value = 0;
  n.connect(bp).connect(ng).connect(gain);
  sources.push(n);

  sources.forEach((src) => src.start(t));
  gain.gain.setTargetAtTime(0.09, t, 0.12);
  charge = {
    gain,
    set: (p) => {
      const now = g.ctx.currentTime;
      const k = p * p;
      lp.frequency.setTargetAtTime(700 + 3300 * k, now, 0.08);
      upper.forEach((vg, i) => {
        const u = Math.min(1, Math.max(0, (p - upperFrom[i]) / 0.25));
        vg.gain.setTargetAtTime(upperPeak[i] * u, now, 0.08);
      });
      bp.frequency.setTargetAtTime(2500 + 4500 * k, now, 0.08);
      ng.gain.setTargetAtTime(0.05 * k, now, 0.08);
      gain.gain.setTargetAtTime(0.09 + 0.1 * p, now, 0.08);
    },
    stop: () => sources.forEach((src) => src.stop(g.ctx.currentTime + 0.8)),
  };
}

export function chargeLevel(p: number) {
  charge?.set(p);
}

/** The hold ended without entering: the swell fades away. */
export function chargeStop() {
  const g = graph;
  if (!g || !charge) return;
  charge.gain.gain.setTargetAtTime(0, g.ctx.currentTime, 0.15);
  charge.stop();
  charge = null;
}

// ───────────────────────────── the build ─────────────────────────────

/** Inverse of easeInOutSine: spreads ticks the way the tiles arrive (most in the middle). */
const easeInv = (u: number) => Math.acos(1 - 2 * u) / Math.PI;

/**
 * The ring filled and the build starts: the hit, then the bed for the whole build, timed against
 * the build's own windows (seconds from now).
 */
export function enter(windows: { wire: [number, number]; solid: [number, number] }) {
  const g = graph;
  if (!g) return;
  if (charge) {
    charge.gain.gain.setTargetAtTime(0, g.ctx.currentTime, 0.04);
    charge.stop();
    charge = null;
  }
  const t0 = g.ctx.currentTime + 0.02;

  // the hit: a falling sub and a dull thud of filtered noise
  {
    const gain = bus(g, 0.3);
    const o = tone(g, "sine", 120);
    o.frequency.setValueAtTime(120, t0);
    o.frequency.exponentialRampToValueAtTime(34, t0 + 0.6);
    o.connect(gain);
    pluck(gain, t0, 0.9, 0.005, 1.4);
    o.start(t0);
    o.stop(t0 + 2);

    const ng = bus(g, 0.5);
    const lp = g.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, t0);
    lp.frequency.exponentialRampToValueAtTime(90, t0 + 0.7);
    const n = noiseSource(g);
    n.connect(lp).connect(ng);
    pluck(ng, t0, 0.5, 0.003, 0.9);
    n.start(t0);
    n.stop(t0 + 1.5);
  }

  // the lines spreading: band-passed air rising in pitch, sweeping across the stereo field
  {
    const [ws, wd] = windows.wire;
    const gain = bus(g, 0.45, 0);
    const bp = g.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(350, t0 + ws);
    bp.frequency.exponentialRampToValueAtTime(5200, t0 + ws + wd);
    const sweep = g.ctx.createStereoPanner();
    sweep.pan.setValueAtTime(-0.6, t0 + ws);
    sweep.pan.linearRampToValueAtTime(0.6, t0 + ws + wd);
    const n = noiseSource(g);
    n.connect(bp).connect(sweep).connect(gain);
    gain.gain.setValueAtTime(0, t0 + ws);
    gain.gain.linearRampToValueAtTime(0.16, t0 + ws + wd * 0.45);
    gain.gain.linearRampToValueAtTime(0, t0 + ws + wd + 0.3);
    n.start(t0 + ws);
    n.stop(t0 + ws + wd + 0.5);

    // a faint shimmer of high partials over it
    const sh = bus(g, 0.9);
    [1760, 2637, 3520].forEach((f, i) => {
      const o = tone(g, "sine", f);
      o.detune.value = (i - 1) * 6;
      o.connect(sh);
      o.start(t0 + ws);
      o.stop(t0 + ws + wd + 1);
    });
    sh.gain.setValueAtTime(0, t0 + ws);
    sh.gain.linearRampToValueAtTime(0.012, t0 + ws + wd * 0.6);
    sh.gain.linearRampToValueAtTime(0, t0 + ws + wd + 0.8);
  }

  // the tiles landing: short digital ticks, densest where the fill is fastest
  {
    const [ss, sd] = windows.solid;
    const N = 90;
    for (let i = 0; i < N; i++) {
      const t = t0 + ss + sd * easeInv((i + Math.random()) / N);
      const gain = bus(g, 0.35, Math.random() * 1.6 - 0.8);
      const o = tone(g, Math.random() < 0.7 ? "sine" : "square", 1800 + Math.random() * 3600);
      o.connect(gain);
      const len = 0.008 + Math.random() * 0.02;
      pluck(gain, t, 0.025 + Math.random() * 0.035, 0.001, len);
      o.start(t);
      o.stop(t + len + 0.1);
    }
  }

  // a low drone under the build, fading as the lights take over
  {
    const gain = bus(g, 0.3);
    const lp = g.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(160, t0);
    lp.frequency.linearRampToValueAtTime(700, t0 + 2.6);
    lp.connect(gain);
    [55, 82.41].forEach((f, i) => {
      const o = tone(g, "sawtooth", f);
      o.detune.value = i ? -5 : 5;
      o.connect(lp);
      o.start(t0);
      o.stop(t0 + 4.2);
    });
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(0.06, t0 + 1.2);
    gain.gain.linearRampToValueAtTime(0.05, t0 + 2.6);
    gain.gain.linearRampToValueAtTime(0, t0 + 3.8);
  }
}

/** A light bar switches on: relay clack, a flickering buzz, then a faint steady hum. `pan`: -1..1. */
export function lamp(pan: number) {
  const g = graph;
  if (!g) return;
  const t = g.ctx.currentTime + 0.01;
  // clack
  const cg = bus(g, 0.35, pan);
  const hp = g.ctx.createBiquadFilter();
  hp.type = "bandpass";
  hp.frequency.value = 2400;
  hp.Q.value = 0.9;
  const n = noiseSource(g);
  n.connect(hp).connect(cg);
  pluck(cg, t, 0.35, 0.001, 0.05);
  n.start(t);
  n.stop(t + 0.2);
  const tok = bus(g, 0.2, pan);
  const o = tone(g, "sine", 190);
  o.connect(tok);
  pluck(tok, t, 0.25, 0.002, 0.07);
  o.start(t);
  o.stop(t + 0.2);
  // buzz: mains harmonics, gated like the bar's flicker
  const hum = bus(g, 0.15, pan);
  const bp = g.ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 600;
  bp.Q.value = 0.7;
  bp.connect(hum);
  const s = tone(g, "sawtooth", 100);
  s.connect(bp);
  s.start(t);
  s.stop(t + 6);
  const flick = [0.07, 0, 0.06, 0.065, 0, 0.055];
  flick.forEach((v, i) => hum.gain.setValueAtTime(v, t + i * 0.04));
  hum.gain.setTargetAtTime(0.008, t + flick.length * 0.04, 0.08);
  hums.push(hum);
}

/** The logo's halo comes up: a glassy chime with a long tail. */
export function logo() {
  const g = graph;
  if (!g) return;
  const t = g.ctx.currentTime + 0.01;
  [659.25, 987.77, 1318.51, 1975.5].forEach((f, i) => {
    const gain = bus(g, 0.8, (i - 1.5) * 0.25);
    const o = tone(g, "sine", f);
    o.detune.value = (Math.random() - 0.5) * 8;
    o.connect(gain);
    pluck(gain, t + i * 0.035, 0.07 / (1 + i * 0.4), 0.004, 2.8 - i * 0.4);
    o.start(t);
    o.stop(t + 4);
  });
}

/** A screen powers on: a soft thunk and a quick rising blip. `pan`: -1..1. */
export function screen(pan: number) {
  const g = graph;
  if (!g) return;
  const t = g.ctx.currentTime + 0.01;
  const gain = bus(g, 0.4, pan);
  const o = tone(g, "triangle", 320);
  o.frequency.setValueAtTime(320, t);
  o.frequency.exponentialRampToValueAtTime(1280, t + 0.12);
  o.connect(gain);
  pluck(gain, t, 0.06, 0.004, 0.25);
  o.start(t);
  o.stop(t + 0.5);
  const th = bus(g, 0.2, pan);
  const s = tone(g, "sine", 90);
  s.connect(th);
  pluck(th, t, 0.2, 0.002, 0.12);
  s.start(t);
  s.stop(t + 0.3);
}

/** The room's light comes up: a warm A major chord that swells and fades out. */
export function resolve() {
  const g = graph;
  if (!g) return;
  const t = g.ctx.currentTime + 0.01;
  const gain = bus(g, 0.6);
  const lp = g.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(500, t);
  lp.frequency.linearRampToValueAtTime(1800, t + 1.2);
  lp.connect(gain);
  [55, 110, 164.81, 220, 277.18, 329.63].forEach((f, i) => {
    const o = tone(g, i < 2 ? "sine" : "triangle", f);
    o.detune.value = (Math.random() - 0.5) * 10;
    o.connect(lp);
    o.start(t);
    o.stop(t + 5.5);
  });
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.07, t + 0.9);
  gain.gain.setTargetAtTime(0, t + 1.6, 0.9);
  // the lamps' hum settles away with it
  hums.forEach((h) => h.gain.setTargetAtTime(0, t + 1.2, 0.5));
  hums = [];
}

/** Silences everything the intro started (a skip, or the scene going away mid-build). */
export function stopIntroSound(fade = 0.3) {
  const g = graph;
  if (!g) return;
  const t = g.ctx.currentTime;
  if (charge) {
    charge.gain.gain.setTargetAtTime(0, t, fade / 3);
    charge.stop();
    charge = null;
  }
  [...live, ...hums].forEach((n) => {
    n.gain.cancelScheduledValues(t);
    n.gain.setTargetAtTime(0, t, fade / 3);
  });
  live = [];
  hums = [];
}
