/** M11 slice 7a (D-121): the rules hash, saves across content patches, deprecated ids, the lock. */
import {
  extendLock,
  lintContent,
  lintIdLock,
  saveableIds,
  unlockedIds,
  type IdLock,
} from '@mandate/content/loader';
import type { ContentBundle, ContentData } from '@mandate/content/schema';
import { readFileSync } from 'node:fs';
import {
  contentHashes,
  createEngine,
  deserializeSave,
  playReplay,
  replayContentFault,
  SaveError,
  serializeSave,
  startScenario,
  STATE_VERSION,
  stateHash,
  type Engine,
  type ReplayFile,
  type WorldState,
} from '@mandate/core';
import { describe, expect, it } from 'vitest';
import { defaultSetup, loadContent } from '../src';

const content = loadContent();
const dataOf = (b: ContentBundle): ContentData => {
  const { contentHash: _h, rulesHash: _r, stringsHash: _s, ...rest } = b;
  return rest;
};
/** The content after `edit`, rehashed, as the next build of the game would have it. */
const patched = (edit: (d: ContentData) => void): ContentBundle => {
  const d = structuredClone(dataOf(content));
  edit(d);
  return { ...d, ...contentHashes(d) };
};
const engineOf = (c: ContentBundle): Engine => createEngine(c, { validate: true });
const start = (seed = 5): WorldState => engineOf(content).init(defaultSetup(seed));
const cycle = (engine: Engine, s: WorldState): WorldState => {
  const tick = s.tick;
  while (s.tick === tick && s.phase !== 'GameOver')
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
  return s;
};
const shout = (d: ContentData): void => {
  for (const table of Object.values(d.strings))
    for (const k of Object.keys(table)) table[k] = `${table[k]} (edited)`;
};
const retune = (d: ContentData): void => {
  d.tunables.player.incomePerCycle.public += 1;
};

describe('the rules hash', () => {
  it('ignores strings and sees everything else', () => {
    const text = patched(shout);
    expect(text.rulesHash).toBe(content.rulesHash);
    expect(text.stringsHash).not.toBe(content.stringsHash);
    expect(text.contentHash).not.toBe(content.contentHash);
    const numbers = patched(retune);
    expect(numbers.rulesHash).not.toBe(content.rulesHash);
    expect(numbers.stringsHash).toBe(content.stringsHash);
  });

  it('no string reaches the simulation: every sentence edited, the golden replay still matches', () => {
    const replay = JSON.parse(
      readFileSync('packages/testkit/replays/golden-seed1-c20.json', 'utf8'),
    ) as ReplayFile;
    const text = patched(shout);
    expect(replayContentFault(replay, text)).toBeNull();
    expect(playReplay(engineOf(text), replay).matches).toBe(true);
    expect(replayContentFault(replay, patched(retune))).toMatch(/rules changed/);
  });

  it('a replay that never recorded its rules cannot be trusted to reproduce', () => {
    const { rulesHash: _r, ...old } = {
      rulesHash: content.rulesHash,
      contentHash: 'x',
    };
    expect(replayContentFault(old as ReplayFile, content)).toMatch(/not recorded/);
  });
});

describe('saves across content patches', () => {
  it('loads without a word after a string edit', () => {
    const r = deserializeSave(serializeSave(start(), content), { content: patched(shout) });
    expect(r.warnings).toEqual([]);
  });

  it('loads with one warning after a retuned number, and plays on', () => {
    const next = patched(retune);
    const text = serializeSave(start(), content);
    const r = deserializeSave(text, { content: next });
    expect(r.warnings).toHaveLength(1);
    const s = cycle(engineOf(next), r.save.state);
    expect(s.tick).toBe(r.save.state.tick + 1);
    expect(() => deserializeSave(text, { content: next, onContentMismatch: 'refuse' })).toThrow(
      SaveError,
    );
  });

  it('treats a save that never recorded its rules as an earlier version: one warning', () => {
    const file = JSON.parse(serializeSave(start(), content)) as Record<string, unknown>;
    delete file['rulesHash'];
    const r = deserializeSave(JSON.stringify(file), { content });
    expect(r.warnings).toHaveLength(1);
    expect(r.save.rulesHash).toBeNull();
  });

  it('refuses a save from a newer state version', () => {
    const file = JSON.parse(serializeSave(start(), content)) as Record<string, unknown>;
    file['version'] = STATE_VERSION + 1;
    expect(() => deserializeSave(JSON.stringify(file), { content })).toThrow(/newer/);
  });

  it('refuses a save that needs a removed id, and names it', () => {
    const s = structuredClone(start());
    startScenario(s, content, null, null, 'bank_run');
    const text = serializeSave(s, content);
    const without = patched((d) => {
      d.scenarios = d.scenarios.filter((x) => x.id !== 'bank_run');
    });
    expect(() => deserializeSave(text, { content: without })).toThrow(/scenario "bank_run"/);
    const noNation = patched((d) => {
      d.nations = d.nations.filter((x) => x.id !== 'valdoria');
    });
    expect(() => deserializeSave(text, { content: noNation })).toThrow(/nation "valdoria"/);
  });

  it('loads a save whose ended scenario is gone: only live ids count', () => {
    const s = structuredClone(start());
    startScenario(s, content, null, null, 'bank_run');
    for (const x of s.butterfly.scenarios) x.outcome = 'calmed';
    const without = patched((d) => {
      d.scenarios = d.scenarios.filter((x) => x.id !== 'bank_run');
    });
    expect(() => deserializeSave(serializeSave(s, content), { content: without })).not.toThrow();
  });
});

describe('deprecated ids', () => {
  const next = patched((d) => {
    for (const x of d.scenarios) if (x.id === 'bank_run') x.deprecated = true;
    for (const x of d.verbs) if (x.id === 'persuade') x.deprecated = true;
    for (const x of d.clauses) if (x.id === d.clauses[0]?.id) x.deprecated = true;
    for (const x of d.events) if (x.generator) x.deprecated = true;
  });

  it('a save that holds one loads, and the scenario still runs', () => {
    const s = structuredClone(start());
    startScenario(s, content, null, null, 'bank_run');
    const r = deserializeSave(serializeSave(s, content), { content: next });
    const after = cycle(engineOf(next), r.save.state);
    expect(after.butterfly.scenarios.some((x) => x.def === 'bank_run')).toBe(true);
  });

  it('is never offered or spawned', () => {
    const engine = engineOf(next);
    let s = engine.init(defaultSetup(5));
    const view = engine.view(s, 'player');
    expect(view.verbs.catalog.map((v) => v.id)).not.toContain('persuade');
    expect(view.laws.catalog.map((c) => c.id)).not.toContain(next.clauses[0]?.id);
    for (let i = 0; i < 6; i++) s = cycle(engine, s);
    const dead = new Set(next.events.filter((e) => e.deprecated).map((e) => e.id));
    expect(dead.size).toBeGreaterThan(0);
    // The generator picks nothing; other systems may still announce by template.
    expect(s.butterfly.events.open.filter((e) => dead.has(e.template))).toEqual([]);
  });

  it('the linter refuses new content that points at one', () => {
    const rules = lintContent(
      patched((d) => {
        for (const x of d.nations) if (x.id === 'sarvenia') x.deprecated = true;
        for (const x of d.scenarios) if (x.id === 'mass_protest_wave') x.deprecated = true;
      }),
    ).errors.filter((e) => e.rule === 'deprecated-ref');
    expect(rules.map((e) => e.file)).toContain('packs/fragile_republic');
    expect(rules.some((e) => e.file === 'difficulty')).toBe(true);
    expect(rules.some((e) => e.file.startsWith('clauses/'))).toBe(true);
  });
});

describe('the id lock', () => {
  const lock: IdLock = { enforced: false, ids: saveableIds(content) };

  it('reports a removed id, and adds new ones without dropping old ones', () => {
    expect(lintIdLock(content, lock)).toEqual([]);
    const renamed = patched((d) => {
      for (const x of d.sprouts) if (x.id === d.sprouts[0]?.id) x.id = 'renamed_sprout';
    });
    const was = content.sprouts[0]?.id as string;
    expect(lintIdLock(renamed, lock).map((e) => e.path)).toEqual([`sprouts.${was}`]);
    expect(unlockedIds(renamed, lock)).toEqual(['sprouts.renamed_sprout']);
    const grown = extendLock(renamed, lock);
    expect(grown.ids['sprouts']).toContain(was);
    expect(grown.ids['sprouts']).toContain('renamed_sprout');
  });

  it('the committed lock holds every id the content has', () => {
    const file = JSON.parse(readFileSync('packages/content/ids.lock.json', 'utf8')) as IdLock;
    expect(unlockedIds(content, file)).toEqual([]);
    expect(lintIdLock(content, file)).toEqual([]);
  });
});

it('stateHash is unchanged by a save and load', () => {
  const s = start();
  expect(stateHash(deserializeSave(serializeSave(s, content), { content }).save.state)).toBe(
    stateHash(s),
  );
});
