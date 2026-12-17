/**
 * M11 slice 4b (D-128): bill templates (section 9, "pick a template or start empty"). Every
 * template drafts through the engine exactly as the draft screen sends it: no error, its title,
 * its clauses with their parameters and enforcement, and its sunset.
 */
import { describe, expect, it } from 'vitest';
import type { Command } from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();

describe('bill templates (section 9)', () => {
  it('there are at least the MVP 8, each with a title string', () => {
    expect(content.billTemplates.length).toBeGreaterThanOrEqual(8);
    for (const b of content.billTemplates) expect(content.strings['en']?.[b.labelKey]).toBeTruthy();
  });

  it('every template drafts as the draft screen sends it', () => {
    for (const tpl of content.billTemplates) {
      const w = buildWorld({ seed: 3 });
      const title = content.strings['en']?.[tpl.labelKey] ?? tpl.id;
      const cmd: Command = {
        t: 'DraftBill',
        title,
        clauses: tpl.clauses.map((c) => ({
          def: c.def,
          params: c.params,
          enforcementLevel: c.enforcementLevel,
        })),
        ...(tpl.sunsetCycles !== undefined ? { sunsetCycles: tpl.sunsetCycles } : {}),
      };
      const r = w.engine.dispatch(w.state, cmd);
      expect(r.errors, tpl.id).toEqual([]);
      const bill = r.state.laws.pipeline.at(-1)!;
      expect(bill.title).toBe(title);
      expect(bill.clauses.map((c) => c.def)).toEqual(tpl.clauses.map((c) => c.def));
      bill.clauses.forEach((c, i) => {
        const want = tpl.clauses[i]!;
        expect(c.enforcementLevel).toBe(want.enforcementLevel);
        for (const [k, v] of Object.entries(want.params)) expect(c.params[k]).toBeCloseTo(v, 9);
      });
      if (tpl.sunsetCycles !== undefined)
        expect(bill.sunsetTick).toBe(w.state.tick + tpl.sunsetCycles);
      else expect(bill.sunsetTick).toBeNull();
    }
  });
});
