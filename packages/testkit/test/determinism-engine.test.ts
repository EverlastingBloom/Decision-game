import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { engineProbeHash } from '@mandate/core';
import { loadContent } from '../src';

const golden = JSON.parse(
  readFileSync(new URL('../../core/test/golden/determinism.json', import.meta.url), 'utf8'),
) as {
  engine: { contentHash: string; seed: number; cycles: number; hash: string };
};

describe('engine determinism golden', () => {
  it('golden was generated from the current content (run `pnpm determinism:golden` after content changes)', () => {
    expect(golden.engine.contentHash).toBe(loadContent().contentHash);
  });

  it('same seed -> same final state hash, twice in a row and versus the golden', () => {
    const a = engineProbeHash(loadContent(), golden.engine.seed, golden.engine.cycles);
    const b = engineProbeHash(loadContent(), golden.engine.seed, golden.engine.cycles);
    expect(a).toBe(b);
    expect(a).toBe(golden.engine.hash);
  });
});
