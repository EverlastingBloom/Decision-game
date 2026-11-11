/**
 * Determinism probe (M0 gate): a fixed bundle of RNG draws, hashes, and math values.
 * Computed in Node (tests, golden file) and in a browser (client page); all must match.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { createEngine } from './engine';
import { hash32, hash64Hex, hashToUnit } from './hash';
import { detExp, detLn, logistic, logisticTable, pow15 } from './math';
import { detachedStream, sequenceSample } from './rng';
import { canonicalJson } from './save/canonical';
import { stateHash } from './save';

export interface DeterminismProbe {
  rng: Record<string, number[]>;
  forks: number[];
  hashes: Record<string, string | number>;
  math: Record<string, number>;
  logisticTableHash: string;
  probeHash: string;
}

const PROBE_POINTS = [-20, -3.5, -1, -0.25, 0, 0.1, 0.5, 1, 1.3222222222222222, 2.5, 7, 15.9];

export function computeDeterminismProbe(): DeterminismProbe {
  const rng: Record<string, number[]> = {};
  for (const seed of [1, 42, 4294967295]) {
    for (const name of ['checks', 'economy', 'events', 'npc.act:ilsa_varenko']) {
      rng[`${seed}/${name}`] = sequenceSample(seed, name, 8);
    }
  }
  const parent = detachedStream(42, 'checks');
  const forks = [
    parent.fork('tick:3|actor:a|verb:pressure|seq:7').next(),
    parent.fork(12345).next(),
    parent.next(),
  ];
  const math: Record<string, number> = {};
  for (const x of PROBE_POINTS) {
    math[`exp(${x})`] = detExp(x);
    math[`logistic(${x})`] = logistic(x);
    if (x > 0) math[`ln(${x})`] = detLn(x);
    if (x >= 0) math[`pow15(${x})`] = pow15(x);
  }
  const hashes: Record<string, string | number> = {
    'hash32(mandate)': hash32('mandate'),
    'hash32()': hash32(''),
    'hash64(mandate)': hash64Hex('mandate'),
    'unit(a,1,true)': hashToUnit('a', 1, true),
  };
  const logisticTableHash = hash64Hex(canonicalJson(logisticTable()));
  const body = { rng, forks, hashes, math, logisticTableHash };
  return { ...body, probeHash: hash64Hex(canonicalJson(body)) };
}

/** Run the engine headless for `cycles` with AdvancePhase only; returns the final state hash. */
export function engineProbeHash(content: ContentBundle, seed: number, cycles: number): string {
  const engine = createEngine(content, { validate: false });
  let s = engine.init({
    seed,
    templateId: content.nations[0]?.id ?? 'valdoria',
    difficulty: {
      tier: 'Statesman',
      adaptation: 'Observant',
      chaosMode: false,
      consequenceSpeed: 1,
    },
    constitutionId: null,
  });
  const target = s.tick + cycles;
  let guard = 0;
  while (s.tick < target && s.phase !== 'GameOver' && guard++ < cycles * 10) {
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
  }
  return stateHash(s);
}
