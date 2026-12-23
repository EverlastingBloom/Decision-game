/** What a screen reader hears, and how focus moves in a dialog (D-148). */
import type { FoggedView } from '@mandate/core';
import { describe, expect, it } from 'vitest';
import { nextInTrap } from '../src/dialog';
import { announcements } from '../src/say';
import { content, GameSession } from '../src/session';
import { metricText } from '../src/textview';

describe('announcements', () => {
  it('name the cycle and phase each time the game moves on', () => {
    const s = new GameSession({ seed: 7 });
    let before = s.snapshot().view;
    for (let i = 0; i < 6; i++) {
      const after = s.send({ t: 'AdvancePhase' }).view;
      const lines = announcements(before, after);
      expect(lines.join(' ')).toContain(
        `Cycle ${after.cycleInTerm}, ${content.strings['en']?.[`phase.${after.phase}`]}.`,
      );
      expect(lines.join(' ')).not.toMatch(/[{}@]/);
      expect(announcements(after, after)).toEqual([]);
      before = after;
    }
  });

  it('tell how an action went, once, before the phase it led to', () => {
    const s = new GameSession({ seed: 7 });
    const target = s.snapshot().view.verbs.targets.find((t) => t.kind === 'party')!;
    s.send({
      t: 'ApplyVerb',
      verb: 'sound_out' as never,
      actor: { kind: 'player' },
      target,
      params: {},
    });
    const heard: string[] = [];
    let before = s.snapshot().view;
    for (let i = 0; i < 5; i++) {
      const after = s.send({ t: 'AdvancePhase' }).view;
      heard.push(...announcements(before, after));
      before = after;
    }
    const name = before.parties.find((p) => p.id === String(target.id))?.name;
    const at = heard.findIndex((l) => l.startsWith(`Sound out, ${name}: `));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(heard.filter((l) => l.startsWith('Sound out'))).toHaveLength(1);
    expect(heard[at + 1]).toMatch(/^Cycle 1, Resolution/);
  });

  it('say that a decision waits, once', () => {
    const v = new GameSession({ seed: 7 }).snapshot().view;
    const promptKey = content.events.find((e) => e.generator?.interrupt)?.generator?.interrupt
      ?.promptKey;
    const asked: FoggedView = {
      ...v,
      pendingDecisions: [
        { id: 'd1', promptKey: promptKey ?? 'x', options: [], actionsRemaining: 1 },
      ],
    };
    expect(announcements(v, asked)).toHaveLength(1);
    expect(announcements(v, asked)[0]).toContain('A decision waits');
    expect(announcements(asked, asked)).toEqual([]);
  });
});

describe('a figure as text', () => {
  const m = { shown: 42.46, band: 2, lag: 0, series: [] } as never;
  it('keeps the margin, and says when it is not known', () => {
    expect(metricText(m, '%')).toBe('42.5 ± 2 %');
    expect(metricText({ ...(m as object), band: 0 } as never)).toBe('42.5');
    expect(metricText({ ...(m as object), shown: null } as never, '%')).toBe('unknown');
  });
});

describe('Tab in a dialog', () => {
  const all = ['a', 'b', 'c'];
  it('goes round, and leaves the middle to the browser', () => {
    expect(nextInTrap(all, 'c', false)).toBe('a');
    expect(nextInTrap(all, 'a', true)).toBe('c');
    expect(nextInTrap(all, 'b', false)).toBeNull();
    expect(nextInTrap(all, 'b', true)).toBeNull();
  });
  it('comes back in from outside', () => {
    expect(nextInTrap(all, 'x', false)).toBe('a');
    expect(nextInTrap(all, null, true)).toBe('c');
    expect(nextInTrap([], null, false)).toBeNull();
  });
});
