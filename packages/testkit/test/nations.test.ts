/**
 * M11 slice 4e (D-131): every nation template generates a valid world, starts under its own
 * constitution, and plays through a term with a bot. Valdoria stays the default (the loader puts
 * the one marked default first, whatever the file names), so goldens and the new-game screen keep
 * starting there.
 */
import { describe, expect, it } from 'vitest';
import { lintContent } from '@mandate/content/loader';
import type { ContentData } from '@mandate/content/schema';
import {
  cloneJson,
  evaluate,
  parseCondition,
  tensionUpkeep,
  validateState,
  type GameEvent,
} from '@mandate/core';
import { defaultSetup, loadContent, randomBot, testEngine } from '../src';

const content = loadContent();

describe('nation templates', () => {
  it('has four, with Valdoria first as the default', () => {
    expect(content.nations.map((n) => n.id).sort()).toEqual([
      'ardesh',
      'lunmark',
      'sarvenia',
      'valdoria',
    ]);
    expect(content.nations[0]?.id).toBe('valdoria');
    expect(content.nations.filter((n) => n.default === true)).toHaveLength(1);
  });

  it('lint asks for exactly one default', () => {
    const d = cloneJson(content) as unknown as ContentData;
    for (const n of d.nations) n.default = true;
    expect(lintContent(d).errors.map((e) => e.rule)).toContain('nation-default');
    for (const n of d.nations) delete n.default;
    expect(lintContent(d).errors.map((e) => e.rule)).toContain('nation-default');
  });

  it('demand lines (D-137): known demands, conditions that parse, and they replace the shared line', () => {
    const d = cloneJson(content) as unknown as ContentData;
    d.nations[0]!.demandLines = { no_such_demand: 'society.unrest > 1' };
    expect(lintContent(d).errors.map((e) => e.rule)).toContain('dangling-ref');
    const engine = testEngine();
    for (const n of content.nations) {
      const s = engine.init(defaultSetup(1, { templateId: n.id }));
      for (const when of Object.values(n.demandLines))
        expect(typeof evaluate(parseCondition(when), { state: s, events: [], plan: null })).toBe(
          'boolean',
        );
    }
    // Ardesh's press has never been free: 45 of 100 is normal there and a scandal in Valdoria.
    const demands = (templateId: string): string[] => {
      const s = engine.init(defaultSetup(1, { templateId }));
      s.nation.society.mediaFreedom = 45;
      tensionUpkeep(s, engine.content, null, null);
      return Object.values(s.tension).flatMap((m) => m.demands.map((x) => x.id));
    };
    expect(demands('valdoria')).toContain('free_press');
    expect(demands('ardesh')).not.toContain('free_press');
  });

  for (const template of content.nations) {
    it(`${template.id}: a valid world under its own constitution that plays a term`, () => {
      const engine = testEngine();
      for (const seed of [5, 6]) {
        let s = engine.init(defaultSetup(seed, { templateId: template.id }));
        expect(s.templateId).toBe(template.id);
        expect(s.nation.name).toBe(template.name);
        expect(s.constitution.id).toBe(template.constitution);
        expect(Object.keys(s.world.nations).sort()).toEqual(
          template.neighbors.map((n) => `nation:${n.id}`).sort(),
        );
        expect(validateState(s)).toEqual([]);
        const bot = randomBot(seed);
        const seen = new Set<string>();
        let n = 0;
        while (s.phase !== 'GameOver' && s.tick < 12 && n++ < 3000) {
          let r = engine.dispatch(s, bot.choose(engine.view(s, 'player'), s, engine.content));
          if (r.errors.length > 0) r = engine.dispatch(s, { t: 'AdvancePhase' });
          s = r.state;
          r.events.forEach((e: GameEvent) => seen.add(e.kind));
        }
        expect(n).toBeLessThan(3000);
        expect(validateState(s)).toEqual([]);
        expect(seen.size).toBeGreaterThan(10);
      }
    });
  }
});
