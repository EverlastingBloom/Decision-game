/**
 * M11 slice 5 (D-132): scenario packs (section 23 Y12) and the fictionality lint. Acceptance from
 * the spec: each pack loads and runs headless (the 500-seed soak per pack is `sim:soak --pack`),
 * and the fictionality lint fails a fixture containing a blocklisted name.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONTENT_ROOT,
  lintContent,
  lintFictionality,
  parseBlocklist,
} from '@mandate/content/loader';
import type { ContentData } from '@mandate/content/schema';
import {
  cloneJson,
  deserializeSave,
  eventCandidates,
  readMetric,
  serializeSave,
  STATE_VERSION,
  validateState,
  type GameEvent,
} from '@mandate/core';
import { defaultSetup, loadContent, randomBot, testEngine } from '../src';

const content = loadContent();

describe('scenario packs', () => {
  it('ships Fragile Republic and Brinkmanship', () => {
    expect(content.packs.map((p) => p.id).sort()).toEqual(['brinkmanship', 'fragile_republic']);
  });

  for (const pack of content.packs) {
    describe(pack.id, () => {
      const engine = testEngine();
      const seed = 4;
      const plain = engine.init(
        defaultSetup(seed, { templateId: pack.nation, constitutionId: pack.constitution }),
      );
      // The setup's own nation and constitution are ignored: the pack picks them.
      const s = engine.init(
        defaultSetup(seed, { packId: pack.id, templateId: 'valdoria', constitutionId: null }),
      );

      it('picks its nation and constitution and is remembered in the state', () => {
        const own = content.nations.find((n) => n.id === pack.nation)!.constitution;
        expect(s.packId).toBe(pack.id);
        expect(s.templateId).toBe(pack.nation);
        expect(s.constitution.id).toBe(pack.constitution ?? own);
        expect(plain.packId).toBeNull();
        expect(validateState(s)).toEqual([]);
      });

      it('starts its crises, flags and numbers', () => {
        const running = s.butterfly.scenarios.filter((x) => x.outcome === null).map((x) => x.def);
        for (const id of pack.start.scenarios) expect(running).toContain(id);
        for (const f of pack.start.flags) expect(s.flags.byKey[f.key]).toBeDefined();
        for (const m of pack.start.metrics) {
          const moved = readMetric(s, m.path) - readMetric(plain, m.path);
          // Exact unless the range clamps it.
          expect(Math.sign(moved)).toBe(Math.sign(m.delta));
          expect(Math.abs(moved)).toBeLessThanOrEqual(Math.abs(m.delta) + 1e-9);
        }
      });

      it('reweights its events, and only its events', () => {
        const without = cloneJson(s);
        without.packId = null;
        const w = new Map(eventCandidates(s, content).map((c) => [c.template.id, c.weight]));
        const base = new Map(
          eventCandidates(without, content).map((c) => [c.template.id, c.weight]),
        );
        for (const [id, wt] of base) {
          const factor = pack.eventWeights[id] ?? 1;
          expect(w.get(id)).toBeCloseTo(wt * factor, 9);
        }
      });

      it('plays a term headless with a bot', () => {
        let x = s;
        const bot = randomBot(seed);
        const seen = new Set<string>();
        let n = 0;
        while (x.phase !== 'GameOver' && x.tick < 12 && n++ < 3000) {
          let r = engine.dispatch(x, bot.choose(engine.view(x, 'player'), x, engine.content));
          if (r.errors.length > 0) r = engine.dispatch(x, { t: 'AdvancePhase' });
          x = r.state;
          r.events.forEach((e: GameEvent) => seen.add(e.kind));
        }
        expect(n).toBeLessThan(3000);
        expect(validateState(x)).toEqual([]);
        expect(x.packId).toBe(pack.id);
      });
    });
  }

  it(`migrates a v17 save to v${STATE_VERSION} (no pack)`, () => {
    const s = cloneJson(testEngine().init(defaultSetup(2)));
    delete (s as { packId?: unknown }).packId;
    s.version = 17;
    const { save } = deserializeSave(serializeSave(s, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.state.packId).toBeNull();
    expect(validateState(save.state)).toEqual([]);
  });

  it('lint catches a pack that names what does not exist', () => {
    const d = cloneJson(content) as unknown as ContentData;
    const p = d.packs[0]!;
    p.nation = 'atlantis';
    p.start.scenarios = ['no_such_crisis'];
    p.start.metrics = [{ path: 'military.morale', delta: 1 }];
    p.eventWeights = { no_such_event: 2 };
    const rules = lintContent(d).errors.map((e) => `${e.rule} ${e.path}`);
    expect(rules).toContain('pack-ref nation');
    expect(rules).toContain('pack-ref start.scenarios.0');
    expect(rules).toContain('pack-metric start.metrics.0');
    expect(rules).toContain('pack-ref eventWeights.no_such_event');
  });
});

describe('fictionality lint', () => {
  const list = parseBlocklist('# real names\nFreedonia\nKim Jong\n\nNazi  # a comment\n');

  it('reads names, skipping comments and blank lines', () => {
    expect(list).toEqual(['Freedonia', 'Kim Jong', 'Nazi']);
  });

  it('fails a fixture containing a blocklisted name, in text, keys and ids', () => {
    const fixture = {
      nations: [{ id: 'kim_jong_state', name: 'Valdoria' }],
      strings: { en: { 'event.x': 'Troops cross from FREEDONIA at dawn.' } },
      parties: { nazi: 'x' },
    };
    const hits = lintFictionality(fixture, list).map((e) => e.path);
    expect(hits).toContain('nations.0.id');
    expect(hits).toContain('strings.en.event.x');
    expect(hits).toContain('parties.nazi');
  });

  it('matches whole words only', () => {
    const fixture = { a: 'Freedonian', b: 'unnazified', c: 'Westminster-style' };
    expect(lintFictionality(fixture, list)).toEqual([]);
  });

  it('passes the shipped content against the shipped list', () => {
    // compileContent already fails on any hit; this pins that the list is read at all.
    const real = parseBlocklist(readFileSync(join(CONTENT_ROOT, 'blocklist.txt'), 'utf8'));
    expect(real.length).toBeGreaterThan(200);
    expect(lintFictionality(content, real)).toEqual([]);
  });
});
