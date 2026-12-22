import { describe, expect, it } from 'vitest';
import {
  brand,
  createEngine,
  Emitter,
  EventBusError,
  stateHash,
  SUBSCRIBER_ORDER,
  validateState,
  type DecisionId,
  type FactionId,
  type GameEvent,
} from '@mandate/core';
import { buildWorld, defaultSetup, diffState, loadContent, scenario, testEngine } from '../src';

const factionTarget = (id: string) => ({
  kind: 'focus' as const,
  target: { kind: 'faction' as const, id: brand<FactionId>(id) },
});

describe('term cycle state machine', () => {
  it('walks Briefing -> Agenda -> Negotiation -> Resolution -> Aftermath -> Briefing(tick+1)', () => {
    const w = buildWorld();
    const seen: string[] = [w.state.phase];
    let s = w.state;
    for (let i = 0; i < 5; i++) {
      s = w.engine.dispatch(s, { t: 'AdvancePhase' }).state;
      seen.push(`${s.phase}@${s.tick}`);
    }
    expect(seen).toEqual([
      'Briefing',
      'Agenda@1',
      'Negotiation@1',
      'Resolution@1',
      'Aftermath@1',
      'Briefing@2',
    ]);
  });

  it('inserts an Election phase at the end of each 16-cycle term', () => {
    // A passive run can lose office before or at the first vote (about half do since D-139), so
    // this looks at several seeds and needs some of them to come through it.
    let through = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sc = scenario(buildWorld({ seed })).advance(15);
      const over = (): boolean => sc.state.phase === 'GameOver';
      if (over()) continue;
      expect(sc.state.tick).toBe(16);
      for (let i = 0; i < 4; i++) sc.do({ t: 'AdvancePhase' });
      expect(sc.state.phase).toBe('Aftermath');
      sc.do({ t: 'AdvancePhase' });
      if (over()) continue;
      expect(sc.state.phase).toBe('Election');
      expect(sc.events.some((e) => e.kind === 'TermEnded')).toBe(true);
      sc.do({ t: 'AdvancePhase' });
      if (over()) continue;
      expect(sc.state.phase).toBe('Briefing');
      expect(sc.state.tick).toBe(17);
      through++;
    }
    expect(through).toBeGreaterThan(0);
  });

  // A passive run can also end early (a scenario's ending, losing office), so one fixed seed is
  // not enough (D-127: a new cast made seed 1 end as 'usurped'). No run outlives the limit, and
  // a run that reaches it ends with termLimit on exactly the last cycle.
  it('ends the run with GameOver(termLimit) after the configured number of terms', () => {
    const limit = loadContent().tunables.run.terms * loadContent().tunables.engine.cyclesPerTerm;
    let reached = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sc = scenario(buildWorld({ seed })).advance(200);
      expect(sc.state.phase).toBe('GameOver');
      expect(sc.state.tick).toBeLessThanOrEqual(limit);
      if (sc.state.gameOver?.cause === 'termLimit') {
        expect(sc.state.tick).toBe(limit);
        reached++;
      } else expect(sc.state.tick).toBeLessThan(limit);
    }
    expect(reached).toBeGreaterThan(0);
  });

  it('refills attention and capital income at each Briefing, clamped to caps', () => {
    const sc = scenario(buildWorld())
      .do({ t: 'AdvancePhase' })
      .do({ t: 'SetAgenda', items: [factionTarget('faction:military')] });
    expect(sc.state.player.attention).toBe(sc.state.player.attentionMax - 1);
    sc.advance(1);
    const p = sc.state.player;
    expect(p.attention).toBe(p.attentionMax);
    expect(p.capitals.public).toBeLessThanOrEqual(p.capitalCaps.public);
    expect(p.capital).toBe(p.capitals.public + p.capitals.elite);
    expect(p.agenda).toEqual([]);
  });
});

describe('command validation', () => {
  it('rejects SetAgenda outside the Agenda phase and leaves state unchanged', () => {
    const w = buildWorld();
    const r = w.engine.dispatch(w.state, { t: 'SetAgenda', items: [] });
    expect(r.errors[0]?.code).toBe('WrongPhase');
    expect(r.state).toBe(w.state);
    expect(r.events).toEqual([]);
  });

  it('rejects an agenda that costs more attention than available', () => {
    const w = buildWorld();
    const s = w.engine.dispatch(w.state, { t: 'AdvancePhase' }).state;
    const items = ['faction:military', 'faction:unions', 'faction:church', 'faction:press'].map(
      factionTarget,
    );
    const r = w.engine.dispatch(s, { t: 'SetAgenda', items });
    expect(r.errors[0]?.code).toBe('InsufficientAttention');
    expect(stateHash(r.state)).toBe(stateHash(s));
  });

  it('rejects unknown targets and unknown decisions', () => {
    const w = buildWorld();
    const s = w.engine.dispatch(w.state, { t: 'AdvancePhase' }).state;
    expect(
      w.engine.dispatch(s, { t: 'SetAgenda', items: [factionTarget('faction:nope')] }).errors[0]
        ?.code,
    ).toBe('UnknownTarget');
    expect(
      w.engine.dispatch(s, {
        t: 'ResolveDecision',
        decisionId: brand<DecisionId>('d:x'),
        optionId: 'a',
      }).errors[0]?.code,
    ).toBe('UnknownDecision');
  });

  it('validates negotiation commands by phase and session (M5) instead of ignoring them', () => {
    const w = buildWorld();
    const offer = { issue: 'x', position: 1 };
    const early = w.engine.dispatch(w.state, { t: 'Negotiate', session: brand('neg:x'), offer });
    expect(early.errors[0]?.code).toBe('WrongPhase');
    let s = w.engine.dispatch(w.state, { t: 'AdvancePhase' }).state;
    s = w.engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const unknown = w.engine.dispatch(s, { t: 'Negotiate', session: brand('neg:x'), offer });
    expect(unknown.errors[0]?.code).toBe('InvalidPayload');
  });

  it('disables Debug commands unless allowDebug is set, and rejects all commands after GameOver', () => {
    const plain = createEngine(loadContent());
    const s0 = plain.init(defaultSetup(3));
    expect(
      plain.dispatch(s0, { t: 'Debug', payload: { op: 'forceGameOver' } }).errors[0]?.code,
    ).toBe('DebugDisabled');
    const w = buildWorld();
    const over = w.engine.dispatch(w.state, { t: 'Debug', payload: { op: 'forceGameOver' } }).state;
    expect(over.phase).toBe('GameOver');
    expect(validateState(over)).toEqual([]);
    expect(w.engine.dispatch(over, { t: 'AdvancePhase' }).errors[0]?.code).toBe('GameOver');
  });

  it('never mutates the input state (dispatch is pure)', () => {
    const w = buildWorld();
    const before = JSON.stringify(w.state);
    w.engine.dispatch(w.state, { t: 'AdvancePhase' });
    expect(JSON.stringify(w.state)).toBe(before);
  });
});

describe('event bus', () => {
  it('emits typed events with sequential ids and causedBy chains', () => {
    const w = buildWorld();
    const r = w.engine.dispatch(w.state, { t: 'AdvancePhase' });
    const ids = r.events.map((e) => Number(e.id.slice(3)));
    expect(ids).toEqual(ids.map((_, i) => ids[0]! + i));
    let s = r.state;
    let all: GameEvent[] = [];
    for (let i = 0; i < 4; i++) {
      const rr = w.engine.dispatch(s, { t: 'AdvancePhase' });
      s = rr.state;
      all = all.concat(rr.events);
    }
    const root = all.find((e) => e.kind === 'PhaseAdvanced' && e.data.to === 'Briefing');
    const refill = all.find((e) => e.kind === 'ResourcesRefilled');
    expect(root).toBeDefined();
    expect(refill?.causedBy).toBe(root?.id);
    expect(s.log.count).toBe(s.log.nextSeq);
  });

  it('documents subscriber order and caps follow-up depth', () => {
    expect(SUBSCRIBER_ORDER).toEqual(['flags', 'actorMemory', 'dossier', 'press', 'log']);
    const { state } = buildWorld();
    const em = new Emitter(JSON.parse(JSON.stringify(state)), 8);
    let ev: GameEvent = em.emit('BriefingIssued', { reports: 0 });
    for (let d = 1; d <= 8; d++) ev = em.emitFollowUp(ev, 'BriefingIssued', { reports: d });
    expect(ev.depth).toBe(8);
    expect(() => em.emitFollowUp(ev, 'BriefingIssued', { reports: 9 })).toThrow(EventBusError);
  });
});

describe('testkit helpers', () => {
  it('diffState reports path-level differences', () => {
    expect(diffState({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [1, 3] } })).toEqual([
      'b.c.1: 2 -> 3',
    ]);
  });

  it('testEngine validates after every dispatch', () => {
    const e = testEngine();
    expect(() => e.init(defaultSetup(11))).not.toThrow();
  });
});
