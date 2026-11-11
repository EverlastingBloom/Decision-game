/**
 * Seeded PRNG (sfc32) with named streams and stable forks.
 *
 * - All persisted RNG state lives in plain JSON (`RngState`), so saves round-trip.
 * - Each named stream is seeded from `hash(master, name)`, so adding draws to one
 *   system never shifts the draws of another (determinism rule 3).
 * - `fork(key)` derives an ephemeral stream from the stream's *base seed* plus a stable key.
 *   Forks never advance the parent. This powers anti-save-scumming (section 17):
 *   the same command in the same situation always yields the same roll.
 */
import { fmix32, hashParts } from '../hash';

/** Four uint32 words of sfc32 state. */
export type Sfc32State = [number, number, number, number];

/** Persisted RNG state (JSON-serializable). */
export interface RngState {
  master: number;
  /** Current state per named stream, created lazily on first use. */
  streams: Record<string, Sfc32State>;
  /** Number of draws per stream (feeds the RNG stream inspector). */
  draws: Record<string, number>;
  /**
   * Test-only forced values per stream (consumed FIFO before real draws).
   * Release code never writes this; `testkit.forceRoll` does. See docs/DECISIONS.md.
   */
  forced: Record<string, number[]>;
}

/** A source of deterministic randomness. */
export interface RngStream {
  readonly name: string;
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** Uniform float in [min, max). */
  range(min: number, max: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** Uniformly pick one element. Throws on empty arrays. */
  pick<T>(items: readonly T[]): T;
  /** Deterministic in-place-free shuffle (returns a new array). */
  shuffle<T>(items: readonly T[]): T[];
  /** Ephemeral child stream derived from stable inputs; does not advance this stream. */
  fork(key: string | number): RngStream;
}

const TWO_POW_32 = 4294967296;
/** sfc32 warm-up rounds after seeding, to decorrelate nearby seeds. */
const WARMUP_ROUNDS = 15;

/** Advance sfc32 state in place and return a uint32. */
function sfc32Next(s: Sfc32State): number {
  const a = s[0];
  const b = s[1];
  const c = s[2];
  const d = s[3];
  const t = (((a + b) | 0) + d) | 0;
  s[3] = (d + 1) | 0;
  s[0] = b ^ (b >>> 9);
  s[1] = (c + (c << 3)) | 0;
  const rotated = (c << 21) | (c >>> 11);
  s[2] = (rotated + t) | 0;
  return t >>> 0;
}

/** Build a warmed-up sfc32 state from a 32-bit seed using a splitmix-style expansion. */
export function seedSfc32(seed: number): Sfc32State {
  let x = seed >>> 0;
  const words: number[] = [];
  for (let i = 0; i < 4; i++) {
    x = (x + 0x9e3779b9) >>> 0;
    words.push(fmix32(x));
  }
  const s: Sfc32State = [words[0] ?? 0, words[1] ?? 0, words[2] ?? 0, words[3] ?? 1];
  for (let i = 0; i < WARMUP_ROUNDS; i++) sfc32Next(s);
  return s;
}

/** Create a fresh RNG state for a master seed. */
export function createRngState(master: number): RngState {
  return { master: master >>> 0, streams: {}, draws: {}, forced: {} };
}

/** Base seed of a named stream (stable; independent of how many draws happened). */
export function streamSeed(master: number, name: string): number {
  return hashParts('stream', master >>> 0, name);
}

function makeStream(
  name: string,
  draw: () => number,
  forkSeedBase: number,
  forced: number[] | null,
): RngStream {
  const nextFloat = (): number => {
    if (forced !== null && forced.length > 0) {
      const v = forced.shift() ?? 0;
      return v;
    }
    return draw() / TWO_POW_32;
  };
  const stream: RngStream = {
    name,
    next: nextFloat,
    int(maxExclusive: number): number {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new RangeError(
          `rng.int: maxExclusive must be a positive integer, got ${maxExclusive}`,
        );
      }
      return Math.floor(nextFloat() * maxExclusive);
    },
    range(min: number, max: number): number {
      return min + (max - min) * nextFloat();
    },
    chance(p: number): boolean {
      return nextFloat() < p;
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('rng.pick: empty array');
      const item = items[stream.int(items.length)];
      return item as T;
    },
    shuffle<T>(items: readonly T[]): T[] {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = stream.int(i + 1);
        const tmp = out[i] as T;
        out[i] = out[j] as T;
        out[j] = tmp;
      }
      return out;
    },
    fork(key: string | number): RngStream {
      const seed = hashParts('fork', forkSeedBase, key);
      const s = seedSfc32(seed);
      return makeStream(`${name}#${String(key)}`, () => sfc32Next(s), seed, forced);
    },
  };
  return stream;
}

/**
 * Open a named stream over a mutable `RngState` draft. Draws advance `state.streams[name]`.
 * Call only on a draft you own (the engine clones state before dispatch).
 */
export function rngStream(state: RngState, name: string): RngStream {
  const base = streamSeed(state.master, name);
  let s = state.streams[name];
  if (s === undefined) {
    s = seedSfc32(base);
    state.streams[name] = s;
  }
  const live = s;
  const forced = state.forced[name] ?? null;
  return makeStream(
    name,
    () => {
      state.draws[name] = (state.draws[name] ?? 0) + 1;
      return sfc32Next(live);
    },
    base,
    forced,
  );
}

/** Stateless stream for tooling (not persisted): seeded purely from (seed, name). */
export function detachedStream(seed: number, name: string): RngStream {
  const base = streamSeed(seed, name);
  const s = seedSfc32(base);
  return makeStream(name, () => sfc32Next(s), base, null);
}

/** First `count` uint32-derived floats of a stream from a fresh seed (golden tests, browser check). */
export function sequenceSample(seed: number, name: string, count: number): number[] {
  const st = detachedStream(seed, name);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(st.next());
  return out;
}
