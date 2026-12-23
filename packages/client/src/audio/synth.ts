/**
 * Every sound the game makes, built from oscillators and noise (section 18: procedural sound is
 * fine for v1; nothing is recorded or licensed). Music is written bar by bar, effects play once.
 * All of it works on an offline context too, which is how the tests listen.
 */
import type { CueId } from './cues';
import { LAYERS, type Layer, type Mix } from './mix';

const BPM = 76;
/** One sixteenth, in seconds. */
export const STEP = 60 / BPM / 4;
const STEPS = 16;
export const BAR = STEP * STEPS;

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** D minor, B flat, F, C: the roots and their chords, one a bar. */
const CHORDS: readonly { root: number; tones: readonly number[] }[] = [
  { root: 38, tones: [62, 65, 69] },
  { root: 34, tones: [58, 62, 65] },
  { root: 41, tones: [60, 65, 69] },
  { root: 36, tones: [60, 64, 67] },
];
/** Which chord tone the soft bell plays on each step, by bar; -1 is a rest. */
const BELLS: readonly (readonly number[])[] = [
  [0, -1, -1, 1, -1, -1, 2, -1, -1, -1, 1, -1, -1, -1, -1, -1],
  [2, -1, -1, -1, 1, -1, -1, -1, 0, -1, -1, 1, -1, -1, -1, -1],
  [0, -1, 1, -1, -1, -1, 2, -1, -1, -1, -1, -1, 1, -1, -1, -1],
  [1, -1, -1, -1, -1, -1, 0, -1, -1, 2, -1, -1, -1, -1, -1, -1],
];

interface Tone {
  at: number;
  length: number;
  freq: number;
  /** Where the pitch ends, for a slide. */
  to?: number;
  type: OscillatorType;
  gain: number;
  attack?: number;
  /** Lets only what lies under this through. */
  low?: number;
}

function tone(ctx: BaseAudioContext, out: AudioNode, s: Tone): void {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  const end = s.at + s.length;
  const attack = Math.min(s.attack ?? 0.005, s.length / 2);
  osc.type = s.type;
  osc.frequency.setValueAtTime(s.freq, s.at);
  if (s.to !== undefined) osc.frequency.exponentialRampToValueAtTime(s.to, end);
  amp.gain.setValueAtTime(0, s.at);
  amp.gain.linearRampToValueAtTime(s.gain, s.at + attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  let last: AudioNode = osc;
  if (s.low !== undefined) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = s.low;
    last = last.connect(f);
  }
  last.connect(amp).connect(out);
  osc.start(s.at);
  osc.stop(end + 0.02);
}

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
/** Two seconds of white noise, made once for each context. */
function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  let b = noises.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noises.set(ctx, b);
  }
  return b;
}

interface Hiss {
  at: number;
  length: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  to?: number;
  q?: number;
  attack?: number;
}

function hiss(ctx: BaseAudioContext, out: AudioNode, s: Hiss): AudioParam {
  const src = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  const end = s.at + s.length;
  src.buffer = noiseOf(ctx);
  src.loop = true;
  f.type = s.filter;
  f.Q.value = s.q ?? 0.8;
  f.frequency.setValueAtTime(s.freq, s.at);
  if (s.to !== undefined) f.frequency.exponentialRampToValueAtTime(s.to, end);
  amp.gain.setValueAtTime(0, s.at);
  amp.gain.linearRampToValueAtTime(s.gain, s.at + Math.min(s.attack ?? 0.002, s.length / 2));
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  src.connect(f).connect(amp).connect(out);
  src.start(s.at, Math.random());
  src.stop(end + 0.02);
  return f.frequency;
}

// ---------------------------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------------------------

type Voice = (ctx: BaseAudioContext, out: AudioNode, at: number, bar: number) => void;

const VOICES: Readonly<Record<Layer, Voice>> = {
  base: (ctx, out, at, bar) => {
    const c = CHORDS[bar % CHORDS.length];
    const bells = BELLS[bar % BELLS.length] ?? [];
    if (!c) return;
    tone(ctx, out, {
      at,
      length: BAR * 0.95,
      freq: hz(c.root),
      type: 'triangle',
      gain: 0.28,
      attack: 0.08,
    });
    for (const m of c.tones)
      for (const detune of [-0.06, 0.06])
        tone(ctx, out, {
          at,
          length: BAR * 1.15,
          freq: hz(m - 12 + detune),
          type: 'sawtooth',
          gain: 0.038,
          attack: BAR * 0.35,
          low: 700,
        });
    bells.forEach((n, i) => {
      const m = c.tones[n];
      if (m === undefined) return;
      tone(ctx, out, {
        at: at + i * STEP,
        length: 0.9,
        freq: hz(m + 12),
        type: 'triangle',
        gain: 0.11,
      });
    });
  },
  tension: (ctx, out, at, bar) => {
    const root = (CHORDS[bar % CHORDS.length]?.root ?? 38) + 12;
    // A pulse that leans on the note next door.
    [0, 0, 1, 0, 0, 0, 1, -1].forEach((n, i) =>
      tone(ctx, out, {
        at: at + i * 2 * STEP,
        length: STEP * 1.5,
        freq: hz(root + n),
        type: 'square',
        gain: 0.13,
        low: 900,
      }),
    );
    for (let i = 2; i < STEPS; i += 4)
      hiss(ctx, out, {
        at: at + i * STEP,
        length: 0.05,
        gain: 0.05,
        filter: 'highpass',
        freq: 7000,
      });
  },
  crisis: (ctx, out, at, bar) => {
    const c = CHORDS[bar % CHORDS.length];
    if (!c) return;
    for (let i = 0; i < STEPS; i++) {
      const m = (c.tones[i % 3] ?? 62) + (i % 8 === 7 ? 13 : 12);
      tone(ctx, out, {
        at: at + i * STEP,
        length: STEP * 0.8,
        freq: hz(m),
        type: 'square',
        gain: i % 4 === 0 ? 0.15 : 0.09,
        low: 2600,
      });
    }
  },
  heartbeat: (ctx, out, at) => {
    for (const i of [0, 8])
      for (const [late, gain] of [
        [0, 0.5],
        [0.19, 0.32],
      ] as const)
        tone(ctx, out, {
          at: at + i * STEP + late,
          length: 0.2,
          freq: 72,
          to: 38,
          type: 'sine',
          gain,
        });
  },
};

/** Write one bar of every layer that can be heard. `outs` carry the layers' own levels. */
export function playBar(
  ctx: BaseAudioContext,
  outs: Readonly<Record<Layer, AudioNode>>,
  mix: Mix,
  at: number,
  bar: number,
): void {
  for (const l of LAYERS) if (mix[l] > 0) VOICES[l](ctx, outs[l], at, bar);
}

// ---------------------------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------------------------

/** A crowd: voices without words, swelling. */
function crowd(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  length: number,
  gain: number,
): void {
  for (const [freq, q] of [
    [420, 1.4],
    [820, 1.8],
    [1500, 2],
  ] as const)
    hiss(ctx, out, {
      at,
      length,
      gain: gain * (420 / freq) ** 0.4,
      filter: 'bandpass',
      freq,
      q,
      attack: length * 0.35,
    });
}

/** Plays from `at` into `out`; returns how long it takes. */
export const EFFECTS: Readonly<
  Record<CueId, (ctx: BaseAudioContext, out: AudioNode, at: number) => number>
> = {
  phone: (ctx, out, at) => {
    for (const ring of [0, 0.75])
      for (let i = 0; i < 12; i++)
        tone(ctx, out, {
          at: at + ring + i * 0.042,
          length: 0.05,
          freq: i % 2 === 0 ? 880 : 1100,
          type: 'triangle',
          gain: 0.28,
        });
    return 1.3;
  },
  stamp: (ctx, out, at) => {
    tone(ctx, out, { at, length: 0.16, freq: 150, to: 48, type: 'sine', gain: 0.75 });
    hiss(ctx, out, { at, length: 0.07, gain: 0.5, filter: 'lowpass', freq: 1600 });
    return 0.25;
  },
  gavel: (ctx, out, at) => {
    for (const late of [0, 0.34]) {
      tone(ctx, out, {
        at: at + late,
        length: 0.13,
        freq: 420,
        to: 130,
        type: 'triangle',
        gain: 0.6,
      });
      hiss(ctx, out, {
        at: at + late,
        length: 0.05,
        gain: 0.5,
        filter: 'bandpass',
        freq: 1900,
        q: 1.2,
      });
    }
    return 0.6;
  },
  camera: (ctx, out, at) => {
    for (const [late, gain] of [
      [0, 0.5],
      [0.09, 0.35],
      [0.42, 0.45],
      [0.5, 0.3],
    ] as const)
      hiss(ctx, out, { at: at + late, length: 0.03, gain, filter: 'highpass', freq: 3200 });
    tone(ctx, out, {
      at: at + 0.12,
      length: 0.7,
      freq: 2400,
      to: 5200,
      type: 'sine',
      gain: 0.03,
      attack: 0.2,
    });
    return 0.9;
  },
  door: (ctx, out, at) => {
    hiss(ctx, out, {
      at,
      length: 0.35,
      gain: 0.12,
      filter: 'bandpass',
      freq: 500,
      to: 900,
      q: 6,
      attack: 0.15,
    });
    tone(ctx, out, { at: at + 0.38, length: 0.22, freq: 110, to: 42, type: 'sine', gain: 0.8 });
    hiss(ctx, out, { at: at + 0.38, length: 0.1, gain: 0.45, filter: 'lowpass', freq: 900 });
    return 0.7;
  },
  paper: (ctx, out, at) => {
    for (const [late, length] of [
      [0, 0.16],
      [0.2, 0.26],
    ] as const)
      hiss(ctx, out, {
        at: at + late,
        length,
        gain: 0.3,
        filter: 'bandpass',
        freq: 2400,
        to: 5200,
        q: 0.7,
        attack: 0.05,
      });
    return 0.5;
  },
  typewriter: (ctx, out, at) => {
    let when = at;
    for (const gap of [0, 0.11, 0.08, 0.15, 0.09, 0.12, 0.08, 0.17]) {
      when += gap;
      hiss(ctx, out, {
        at: when,
        length: 0.025,
        gain: 0.45,
        filter: 'bandpass',
        freq: 2600,
        q: 1.5,
      });
      tone(ctx, out, { at: when, length: 0.03, freq: 240, to: 120, type: 'triangle', gain: 0.25 });
    }
    tone(ctx, out, { at: when + 0.2, length: 0.6, freq: 2090, type: 'sine', gain: 0.14 });
    return when - at + 0.85;
  },
  murmur: (ctx, out, at) => {
    crowd(ctx, out, at, 3.2, 0.6);
    return 3.2;
  },
  chant: (ctx, out, at) => {
    crowd(ctx, out, at, 3.6, 0.3);
    // Three beats and a rest, twice, from many throats.
    for (const beat of [0, 1, 2, 4, 5, 6])
      for (const f of [146, 151, 219, 294]) {
        tone(ctx, out, {
          at: at + 0.4 + beat * 0.42,
          length: 0.32,
          freq: f * 1.04,
          to: f,
          type: 'sawtooth',
          gain: 0.13,
          attack: 0.06,
          low: 950,
        });
      }
    return 3.7;
  },
  siren: (ctx, out, at) => {
    for (let i = 0; i < 4; i++) {
      const up = i % 2 === 0;
      tone(ctx, out, {
        at: at + i * 0.7,
        length: 0.78,
        freq: up ? 520 : 780,
        to: up ? 780 : 520,
        type: 'triangle',
        gain: 0.2,
        attack: 0.1,
        low: 1200,
      });
    }
    return 2.9;
  },
  gunfire: (ctx, out, at) => {
    // Far away: the crack is gone, the thud is left.
    for (const late of [0, 0.13, 0.27, 0.95, 1.06, 1.75]) {
      hiss(ctx, out, {
        at: at + late,
        length: 0.28,
        gain: 0.5,
        filter: 'lowpass',
        freq: 620,
        to: 160,
      });
      tone(ctx, out, { at: at + late, length: 0.12, freq: 95, to: 45, type: 'sine', gain: 0.3 });
    }
    return 2.1;
  },
};

/** The small click of a button, on the interface bus. */
export function tick(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  tone(ctx, out, { at, length: 0.035, freq: 1250, to: 760, type: 'triangle', gain: 0.22 });
}
