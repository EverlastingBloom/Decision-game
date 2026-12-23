/** Words on screen (D-147): counts, labels from the engine, and a sentence for every key. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isLabel, label, parseLabel, renderDeep, renderText, type TargetRef } from '@mandate/core';
import { content, GameSession, pluralKey, t, tn } from '../src/session';

const en = content.strings['en'] ?? {};
const read = (dir: URL): string[] =>
  readdirSync(dir, { recursive: false })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && f !== 'desk.ts')
    .map((f) => readFileSync(new URL(f, dir), 'utf8'));
const client = read(new URL('../src/', import.meta.url));

describe('counts', () => {
  it('use the right form in English', () => {
    expect([0, 1, 2, 5].map((n) => tn('ui.seatCount', n))).toEqual([
      '0 seats',
      '1 seat',
      '2 seats',
      '5 seats',
    ]);
  });

  it('can use the forms of a language that has more of them', () => {
    const polish = new Intl.PluralRules('pl');
    expect([0, 1, 2, 5, 22, 25].map((n) => pluralKey('x', n, polish))).toEqual([
      'x.many',
      'x.one',
      'x.few',
      'x.many',
      'x.few',
      'x.many',
    ]);
  });
});

describe('every key the screens ask for', () => {
  const asked = (fn: string): string[] =>
    client.flatMap((src) =>
      [...src.matchAll(new RegExp(`\\b${fn}\\(\\s*'([^']+)'`, 'g'))].map((m) => m[1] ?? ''),
    );
  it('has a sentence', () => {
    const keys = asked('t');
    expect(keys.length).toBeGreaterThan(300);
    expect([...new Set(keys)].filter((k) => !(k in en))).toEqual([]);
  });
  it('and both forms when it counts', () => {
    const keys = asked('tn');
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((k) => !(`${k}.one` in en) || !(`${k}.other` in en))).toEqual([]);
  });
});

describe('names built from an id', () => {
  /** Flag kinds the content can plant: `scandal:{a}` is a `scandal`. */
  const flags = (function walk(x: unknown): string[] {
    if (!x || typeof x !== 'object') return [];
    return Object.entries(x).flatMap(([k, v]) => {
      const key = k === 'plantFlag' ? (typeof v === 'string' ? v : (v as { key: string }).key) : '';
      return [...(key ? [key.split(':')[0] ?? ''] : []), ...walk(v)];
    });
  })({ ...content, strings: null });
  const families: [string, string[]][] = [
    ['flag', flags],
    ['event', content.events.map((x) => x.id)],
    ['scenario', content.scenarios.map((x) => x.id)],
    ['archetype', content.archetypes.map((x) => x.id)],
    ['area', content.clauses.map((x) => x.area)],
    ['category', content.verbs.map((x) => x.category)],
    ['param', content.clauses.flatMap((c) => c.params.map((p) => p.name))],
    ['intel.topic', content.info.topics.map((x) => x.id)],
    ['treaty', content.diplomacy.treaties.map((x) => x.id)],
  ];
  it.each(families)('%s: every id has words', (family, ids) => {
    expect(ids.length).toBeGreaterThan(0);
    expect([...new Set(ids)].filter((id) => !(`${family}.${id}` in en))).toEqual([]);
  });
});

describe('labels', () => {
  it('survive any name in them, and a label inside a label', () => {
    for (const name of ["O'Neil", 'a|b=c%d', '100%', '%7C', 'x = y', '{n}']) {
      const inner = label('bill.repeal', { law: name });
      expect(parseLabel(inner).values).toEqual({ law: name });
      expect(renderText(label('bill.repeal', { law: inner }), t)).toBe(
        `Repeal of Repeal of ${name}`,
      );
    }
    expect(renderText('Cut fuel subsidy', t)).toBe('Cut fuel subsidy'); // an old save's title
  });

  it('are put in words wherever they stand, and nothing else is copied', () => {
    const plain = { n: 1, list: [1, 2] };
    const from = { a: [label('mod.capital'), 'x'], plain };
    const to = renderDeep(from, t);
    expect(to).toEqual({ a: ['Capital spent', 'x'], plain });
    expect(to.plain).toBe(plain);
    expect(from.a[0]).toBe('@mod.capital');
  });

  it('have a sentence for every key the engine writes', () => {
    const core = (function walk(dir: URL): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? walk(new URL(`${e.name}/`, dir))
          : [readFileSync(new URL(e.name, dir), 'utf8')],
      );
    })(new URL('../../core/src/', import.meta.url));
    const keys = core.flatMap((src) =>
      [...src.matchAll(/'((?:mod|bill|postmortem|ui|target)\.[A-Za-z.]+)'/g)].map(
        (m) => m[1] ?? '',
      ),
    );
    expect(keys.length).toBeGreaterThan(25);
    expect([...new Set(keys)].filter((k) => !(k in en))).toEqual([]);
  });

  it('never reach a screen as they are, over a run, its odds and its end', () => {
    const s = new GameSession({ seed: 4 });
    const loose = (x: unknown): string[] =>
      [...JSON.stringify(x).matchAll(/"(@[^"]+)"/g)].map((m) => m[1] ?? '').filter(isLabel);
    const missing = (x: unknown): string[] =>
      [
        ...JSON.stringify(x).matchAll(
          /"((?:mod|verb|clause|bill|postmortem|trait|skill)\.[\w.]+)"/g,
        ),
      ]
        .map((m) => m[1] ?? '')
        .filter((k) => !(k in en));
    for (let i = 0; i < 40; i++) {
      const { view } = s.send({ t: 'AdvancePhase' });
      expect(loose(view)).toEqual([]);
      if (i % 10 === 0)
        for (const target of view.verbs.targets.slice(0, 25) as TargetRef[]) {
          const odds = s.odds('persuade', target);
          expect(loose(odds)).toEqual([]);
          expect(missing(odds)).toEqual([]);
        }
    }
    const { view } = s.send({ t: 'Resign' });
    expect(view.postMortem).not.toBeNull();
    expect(loose(view)).toEqual([]);
  });
});
