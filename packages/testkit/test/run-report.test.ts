/**
 * The Run Report and section 1A test 3 (M11 slice 7e, D-143): nothing happens without a cause
 * that can be named, and the report is the same however the run was played or stored.
 */
import {
  createEngine,
  DECLARED,
  recordReplay,
  RunRecorder,
  type Command,
  type GameEvent,
  type RunReport,
  type WorldState,
} from '@mandate/core';
import { describe, expect, it } from 'vitest';
import { defaultSetup, loadContent, makeBot } from '../src';
import { gateIt } from './tier';

const content = loadContent();
const engine = createEngine(content, { validate: false });

interface Play {
  bot: string;
  seed: number;
  cycles: number;
  /** Store the recorder as text and read it back at every new cycle. */
  stored?: boolean;
  setup?: Parameters<typeof defaultSetup>[1];
}

function play({ bot, seed, cycles, stored = false, setup = {} }: Play): RunReport {
  const start = defaultSetup(seed, setup);
  const rec = recordReplay(engine, start);
  const b = makeBot(bot, seed);
  let r = new RunRecorder(content, { state: rec.state, tally: null, fresh: true });
  const send = (cmd: Command): boolean => {
    const before = rec.state;
    const { errors, events } = rec.dispatch(cmd);
    if (errors.length > 0) return false;
    r.note(before, cmd, events, rec.state);
    if (stored && before.tick !== rec.state.tick)
      r = new RunRecorder(content, {
        state: rec.state,
        tally: JSON.parse(JSON.stringify(r.tally())) as ReturnType<typeof r.tally>,
        fresh: false,
      });
    return true;
  };
  while (rec.state.phase !== 'GameOver' && rec.state.tick <= cycles)
    if (!send(b.choose(engine.view(rec.state, 'player'), rec.state, content)))
      send({ t: 'AdvancePhase' });
  return r.report(rec.state, start, 'test');
}

const ADVANCE: Command = { t: 'AdvancePhase' };
const event = (n: number, kind: string, causedBy: number | null, data: object = {}): GameEvent =>
  ({
    id: `ev:${n}`,
    tick: 1,
    kind,
    actors: [],
    causedBy: causedBy === null ? null : `ev:${causedBy}`,
    data,
    depth: 0,
  }) as unknown as GameEvent;

/** What the recorder says about these events, in one dispatch of a fresh run. */
function unexplained(events: GameEvent[], cmd: Command = ADVANCE): Record<string, number> {
  const s = engine.init(defaultSetup(1, {}));
  s.log.nextSeq = 1;
  const r = new RunRecorder(content, { state: s, tally: null, fresh: true });
  r.note(s, cmd, events, s);
  return r.report(s, null, 'test').fafo.unexplained;
}

describe('what counts as a cause', () => {
  const clock = event(1, 'PhaseAdvanced', null);

  it('finds exactly the one missing link in a chain', () => {
    const chain = [
      clock,
      event(2, 'VerbApplied', 1, { actor: 'act:x' }),
      event(3, 'StatusChanged', 2),
      event(4, 'StatusChanged', 1), // nobody did this one
      event(5, 'OfficeChanged', 3),
    ];
    expect(unexplained(chain)).toEqual({ StatusChanged: 1 });
  });

  it('does not take the clock, a missing event or an empty name for a cause', () => {
    expect(unexplained([clock, event(2, 'GameOver', 1)])).toEqual({ GameOver: 1 });
    expect(unexplained([clock, event(2, 'StatusChanged', 9)])).toEqual({ StatusChanged: 1 });
    expect(unexplained([event(1, 'StatusChanged', null)])).toEqual({ StatusChanged: 1 });
    expect(unexplained([clock, event(2, 'VerbApplied', 1, { actor: '' })])).toEqual({
      VerbApplied: 1,
    });
    expect(unexplained([clock, event(2, 'SproutFired', 1, { breakdown: [] })])).toEqual({
      SproutFired: 1,
    });
    // What follows from something unexplained is unexplained too.
    expect(
      unexplained([clock, event(2, 'StatusChanged', 1), event(3, 'OfficeChanged', 2)]),
    ).toEqual({ StatusChanged: 1, OfficeChanged: 1 });
  });

  it('takes your own command, and something earlier about the same subject', () => {
    expect(unexplained([event(1, 'AgendaSet', null)], { t: 'SetAgenda', items: [] })).toEqual({});
    const plot = event(2, 'PlotStarted', 1, { plotId: 'p1', actor: 'act:x' });
    const next = (id: string): GameEvent => event(3, 'PlotAdvanced', 1, { plotId: id });
    expect(unexplained([clock, plot, next('p1')])).toEqual({});
    expect(unexplained([clock, plot, next('p2')])).toEqual({ PlotAdvanced: 1 });
  });

  it('gives a reason for every declared cause, and never declares the end of a run', () => {
    for (const [kind, d] of Object.entries(DECLARED)) expect(d.reason, kind).toMatch(/\w{3}/);
    expect(DECLARED.GameOver).toBeUndefined();
    expect(DECLARED.GovernmentFell).toBeUndefined();
  });
});

describe('the Run Report', () => {
  it('is the same for the same seed, and for a run stored and read back every cycle', () => {
    const a = play({ bot: 'random', seed: 3, cycles: 14 });
    expect(play({ bot: 'random', seed: 3, cycles: 14 })).toEqual(a);
    expect(play({ bot: 'random', seed: 3, cycles: 14, stored: true })).toEqual(a);
  });

  it('has one row of true values for each cycle, and what the run was', () => {
    const r = play({ bot: 'competent', seed: 5, cycles: 10 });
    expect(r).toMatchObject({ format: 'mandate-run-report', v: 1, complete: true });
    expect(r.rulesHash).toBe(content.rulesHash);
    expect(r.setup).toMatchObject({ seed: 5, tier: 'Statesman', nation: 'valdoria', pack: null });
    expect(r.cycles.map((c) => c.tick)).toEqual(r.cycles.map((_, i) => i + 1));
    expect(Object.keys(r.cycles[0]?.metrics ?? {})).toEqual(
      expect.arrayContaining(['society.approval', 'econ.debtToGdp', 'capital.military']),
    );
    expect(r.fafo.novelActionRateEarly).toBeGreaterThan(0);
  });

  it('says when it does not reach back to the start', () => {
    const s: WorldState = engine.init(defaultSetup(1, {}));
    const r = new RunRecorder(content, { state: s, tally: null, fresh: false });
    expect(r.report(s, null, 'test').complete).toBe(false);
  });

  it('counts three failures in a row with one verb on one sort of target, once', () => {
    const s = engine.init(defaultSetup(1, {}));
    const actors = Object.values(s.actors);
    const target = `actor:${actors[0]!.id}`;
    const tries = (tiers: string[]): number => {
      const r = new RunRecorder(content, { state: s, tally: null, fresh: true });
      const data = (tier: string): object => ({ side: 'player', verb: 'persuade', target, tier });
      tiers.forEach((t, i) => r.note(s, ADVANCE, [event(i + 1, 'VerbApplied', null, data(t))], s));
      return r.report(s, null, 'test').fafo.repeatFailures;
    };
    const F = 'failure';
    expect(tries([F, F])).toBe(0);
    expect(tries([F, F, 'critical_failure'])).toBe(1);
    expect(tries([F, F, 'partial', F, F])).toBe(0);
    expect(tries([F, F, F, F, F, F])).toBe(2);
  });
});

describe('section 1A test 3: no unexplained outcomes', () => {
  const setups: [string, Play['setup']][] = [
    ['Valdoria', {}],
    ['Lunmark', { templateId: 'lunmark' }],
    ['Fragile Republic', { packId: 'fragile_republic' }],
    ['presidential', { constitutionId: 'presidential_republic' }],
  ];
  const check = (runs: number, cycles: number): void => {
    for (const [name, setup] of setups)
      for (const bot of ['random', 'habitual:force'])
        for (let seed = 1; seed <= runs; seed++)
          expect(
            play({ bot, seed, cycles, ...(setup ? { setup } : {}) }).fafo.unexplained,
            `${name}, ${bot}, seed ${seed}`,
          ).toEqual({});
  };
  it('in a few short runs', () => check(1, 12));
  gateIt('in whole terms over four setups', () => check(4, 32), 600_000);
});
