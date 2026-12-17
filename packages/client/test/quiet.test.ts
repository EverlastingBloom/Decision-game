/**
 * Skip quiet phases (D-109): End Phase advances through phases with nothing to act on, stops
 * where the player has something to do, never takes more than QUIET_SKIP_CAP phases, and leads to
 * exactly the same game as pressing End Phase once per phase.
 */
import { describe, expect, it } from 'vitest';
import type { FoggedView } from '@mandate/core';
import { isQuiet, QUIET_SKIP_CAP } from '../src/quiet';
import { GameSession } from '../src/session';

const PHASES = ['Briefing', 'Agenda', 'Negotiation', 'Resolution', 'Aftermath'];

function quietView(phase: string): FoggedView {
  const s = new GameSession({ seed: 3 });
  const v = s.snapshot().view;
  return {
    ...v,
    phase: phase as FoggedView['phase'],
    pendingDecisions: [],
    negotiations: [],
    formation: null,
    gameOver: null,
    legislature: { ...v.legislature, bills: [] },
    world: { ...v.world, summits: [] },
  };
}

describe('isQuiet', () => {
  it('Briefing, Agenda and Election always stop; empty later phases are quiet', () => {
    for (const p of ['Briefing', 'Agenda', 'Election']) expect(isQuiet(quietView(p))).toBe(false);
    for (const p of ['Negotiation', 'Resolution', 'Aftermath'])
      expect(isQuiet(quietView(p))).toBe(true);
  });

  it('a pending decision stops any phase; talks and debate stop only Negotiation', () => {
    const decision = { pendingDecisions: [{} as FoggedView['pendingDecisions'][number]] };
    const talks = { negotiations: [{ status: 'open' } as FoggedView['negotiations'][number]] };
    const closed = { negotiations: [{ status: 'agreed' } as FoggedView['negotiations'][number]] };
    for (const p of ['Negotiation', 'Resolution', 'Aftermath'])
      expect(isQuiet({ ...quietView(p), ...decision })).toBe(false);
    expect(isQuiet({ ...quietView('Negotiation'), ...talks })).toBe(false);
    expect(isQuiet({ ...quietView('Negotiation'), ...closed })).toBe(true);
    expect(isQuiet({ ...quietView('Aftermath'), ...talks })).toBe(true);
    const v = quietView('Negotiation');
    const bill = (status: string, amendment: string | null) =>
      ({
        ...v,
        legislature: {
          ...v.legislature,
          bills: [
            {
              id: 'b',
              title: 'b',
              status,
              tiedToConfidence: false,
              amendments: amendment ? [{ id: 'a', by: 'x', kind: 'k', status: amendment }] : [],
              budget: null,
              repeals: null,
            } as unknown as FoggedView['legislature']['bills'][number],
          ],
        },
      }) as FoggedView;
    expect(isQuiet(bill('Debate', null))).toBe(false);
    expect(isQuiet(bill('Committee', 'proposed'))).toBe(false);
    expect(isQuiet(bill('Committee', 'accepted'))).toBe(true);
    expect(isQuiet({ ...bill('Debate', null), phase: 'Aftermath' })).toBe(true);
  });

  it('an open summit stops Negotiation (its moves are played only there; D-122)', () => {
    const v = quietView('Negotiation');
    const summit = (status: string) =>
      ({
        ...v,
        world: { ...v.world, summits: [{ status } as FoggedView['world']['summits'][number]] },
      }) as FoggedView;
    expect(isQuiet(summit('open'))).toBe(false);
    expect(isQuiet(summit('agreed'))).toBe(true);
    expect(isQuiet({ ...summit('open'), phase: 'Resolution' })).toBe(true);
  });

  it('formation and the end of the run always stop', () => {
    const v = quietView('Aftermath');
    expect(isQuiet({ ...v, formation: { formateur: 'x', deadline: 1, options: [] } })).toBe(false);
    expect(isQuiet({ ...v, gameOver: {} as NonNullable<FoggedView['gameOver']> })).toBe(false);
  });
});

describe('GameSession.advance', () => {
  it('stops only on a phase that is not quiet, within the cap, the same game as one press per phase', () => {
    const skip = new GameSession({ seed: 11 });
    const plain = new GameSession({ seed: 11 });
    let presses = 0;
    let phases = 0;
    while (skip.snapshot().view.tick < 8 && skip.snapshot().view.phase !== 'GameOver') {
      const before = skip.snapshot().view;
      const after = skip.advance(true);
      presses++;
      // How many phases this press went through, replayed one press at a time on the twin.
      let n = 0;
      let p = plain.snapshot().view;
      while (n < QUIET_SKIP_CAP && (p.tick !== after.view.tick || p.phase !== after.view.phase)) {
        p = plain.send({ t: 'AdvancePhase' }).view;
        n++;
      }
      expect(n, `press ${presses} from ${before.phase}`).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(QUIET_SKIP_CAP);
      phases += n;
      // It stopped because the phase it reached has something to do (or the cap or an error).
      if (n < QUIET_SKIP_CAP && after.lastErrors.length === 0)
        expect(isQuiet(after.view)).toBe(false);
      // Resolve decisions the same way on both, so the two games stay in step.
      for (const s of [skip, plain]) {
        const d = s.snapshot().view.pendingDecisions[0];
        if (d && d.options[0])
          s.send({ t: 'ResolveDecision', decisionId: d.id as never, optionId: d.options[0].id });
      }
      expect(JSON.stringify(skip.snapshot().view)).toBe(JSON.stringify(plain.snapshot().view));
    }
    expect(phases).toBeGreaterThan(presses);
  });

  it('with skipping off, one press is one phase', () => {
    const s = new GameSession({ seed: 4 });
    const from = PHASES.indexOf(s.snapshot().view.phase);
    const v = s.advance(false).view;
    expect(PHASES.indexOf(v.phase)).toBe((from + 1) % PHASES.length);
  });
});
