/**
 * Decision cards (section 16: a bait MUST have a visible tell, D-153): the tell is printed, and
 * nothing about the card says that this decision is a bait and that one is not.
 */
import { describe, expect, it } from 'vitest';
import bundle from '@mandate/content/bundle.json';
import { art } from '../src/art';
import { decisionPicture } from '../src/picture';
import { hasText, t } from '../src/session';
import { decisionDetail } from '../src/slice';

interface Interrupt {
  generator?: { interrupt?: { promptKey: string } };
}
const prompts = (bundle.events as Interrupt[]).flatMap(
  (e) => e.generator?.interrupt?.promptKey ?? [],
);
const tells = new Map(bundle.baits.map((b) => [`decision.${b.template}`, b.tellKey]));
const ultimatums = Object.keys(bundle.difficulty.tension.byKind).map(
  (k) => `decision.ultimatum.${k}`,
);

describe('decision cards', () => {
  it('print a bait’s tell', () => {
    expect(tells.size).toBeGreaterThan(0);
    for (const [promptKey, tellKey] of tells)
      expect(decisionDetail({ promptKey, tellKey })).toBe(t(tellKey));
  });

  it('have one detail each, so an extra line never means a bait', () => {
    expect(prompts.length).toBeGreaterThan(tells.size);
    for (const promptKey of [...prompts, ...ultimatums]) {
      const tellKey = tells.get(promptKey);
      if (tellKey) expect(hasText(tellKey), tellKey).toBe(true);
      else expect(hasText(`${promptKey}.detail`), promptKey).toBe(true);
      const text = decisionDetail({ promptKey, ...(tellKey ? { tellKey } : {}) });
      expect(text.length, text).toBeGreaterThan(20);
      expect(text.length, text).toBeLessThan(80);
    }
  });

  it('have a picture each', () => {
    for (const promptKey of [...prompts, ...ultimatums])
      expect(art(decisionPicture(promptKey)), promptKey).not.toBeNull();
  });
});
