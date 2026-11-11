import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { computeDeterminismProbe, type DeterminismProbe } from '../src/determinism';
import { hash32, hash64Hex } from '../src/hash';

const here = dirname(fileURLToPath(import.meta.url));

describe('determinism harness (M0 gate)', () => {
  it('matches the committed golden probe (same seed -> same PRNG sequence, hashes, math)', () => {
    const golden = JSON.parse(
      readFileSync(join(here, 'golden', 'determinism.json'), 'utf8'),
    ) as DeterminismProbe;
    const now = computeDeterminismProbe();
    expect(now.rng).toEqual(golden.rng);
    expect(now.forks).toEqual(golden.forks);
    expect(now.hashes).toEqual(golden.hashes);
    expect(now.math).toEqual(golden.math);
    expect(now.logisticTableHash).toBe(golden.logisticTableHash);
    expect(now.probeHash).toBe(golden.probeHash);
  });

  it('hashes are stable across calls and known-answer', () => {
    expect(hash32('mandate')).toBe(hash32('mandate'));
    expect(hash64Hex('mandate')).toMatch(/^[0-9a-f]{16}$/);
    expect(hash64Hex('a')).not.toBe(hash64Hex('b'));
  });
});

/** Banned in core (determinism rules 2 and 5). Comments are stripped before scanning. */
const BANNED: { re: RegExp; why: string }[] = [
  { re: /\bMath\.random\b/, why: 'Math.random' },
  { re: /\bDate\.now\b/, why: 'Date.now' },
  { re: /\bnew\s+Date\b/, why: 'new Date' },
  { re: /\bperformance\.now\b/, why: 'performance.now' },
  { re: /\bcrypto\.getRandomValues\b/, why: 'crypto.getRandomValues' },
  {
    re: /\bMath\.(exp|pow|log|log2|log10|log1p|expm1|sin|cos|tan|sinh|cosh|tanh|asin|acos|atan|atan2|cbrt|hypot)\b/,
    why: 'platform-variant Math',
  },
  { re: /\bfrom\s+['"](node:|fs|path|os)/, why: 'I/O import' },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('banned globals in core', () => {
  it('core/src never uses wall clock, Math.random, platform-variant math, or I/O', () => {
    const offenders: string[] = [];
    for (const file of walk(join(here, '..', 'src'))) {
      const src = stripComments(readFileSync(file, 'utf8'));
      for (const b of BANNED) if (b.re.test(src)) offenders.push(`${file}: ${b.why}`);
    }
    expect(offenders).toEqual([]);
  });

  it('the scanner itself catches a planted violation', () => {
    const planted = 'const x = Math' + '.random();';
    expect(BANNED.some((b) => b.re.test(stripComments(planted)))).toBe(true);
    expect(BANNED.some((b) => b.re.test(stripComments('// Math' + '.random() in a comment')))).toBe(
      false,
    );
  });
});
