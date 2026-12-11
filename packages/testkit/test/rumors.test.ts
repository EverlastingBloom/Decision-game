/**
 * Section 14 rumors (M8 slice 2): spread and fade, drift, rumors the world starts, the
 * self-fulfilling bank run (section 14 test 3 over 500 seeded runs), and the player's responses.
 */
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  createEngine,
  getFlag,
  plantFlag,
  type Engine,
  type Rumor,
  type WorldState,
} from '@mandate/core';
import type { ContentBundle } from '@mandate/content/schema';
import { buildWorld, defaultSetup, loadContent } from '../src';
import { gateIt } from './tier';

const content = loadContent();

function advance(engine: Engine, s: WorldState, n: number): WorldState {
  let st = s;
  for (let i = 0; i < n; i++) {
    let r = engine.dispatch(st, { t: 'AdvancePhase' });
    if (r.errors[0]?.code === 'DecisionPending') {
      let cur = r.state;
      for (const d of cur.pendingDecisions)
        cur = engine.dispatch(cur, {
          t: 'ResolveDecision',
          decisionId: d.id,
          optionId: d.options[0]?.id ?? '',
        }).state;
      r = engine.dispatch(cur, { t: 'AdvancePhase' });
    }
    st = r.state;
  }
  return st;
}

function withRumor(
  s: WorldState,
  topic: string,
  strength: number,
  truth: Rumor['truth'],
  origin: string | null = null,
): WorldState {
  const st = cloneJson(s);
  const rule = content.info.rumors.selfFulfilling.find((x) => x.topic === topic);
  st.info.rumors.push({
    id: 'rumor:test',
    claim: { topic, subject: st.nation.id, value: true },
    origin: origin as never,
    truth,
    strength,
    credibilityByGroup: {},
    mutation: 0,
    selfFulfilling: rule ? { ruleId: rule.id, threshold: rule.threshold } : null,
    bornTick: st.tick,
    denials: 0,
    originKnown: false,
    mutated: false,
  });
  return st;
}

const strengthOf = (s: WorldState, id = 'rumor:test'): number | undefined =>
  s.info.rumors.find((r) => r.id === id)?.strength;

describe('spread and fade', () => {
  it('a fresh rumor grows at first, then fades and dies out', () => {
    const { engine, state } = buildWorld({ seed: 3 });
    let s = withRumor(state, 'something_afoot', 0.4, 'true');
    const seen: number[] = [];
    for (let c = 0; c < 14; c++) {
      s = advance(engine, s, 5);
      seen.push(strengthOf(s) ?? 0);
    }
    expect(seen[0]).toBeGreaterThan(0.4);
    expect(Math.max(...seen)).toBeLessThan(1);
    expect(seen[seen.length - 1]).toBe(0);
  });

  it('false rumors burn out sooner than true ones', () => {
    const { engine, state } = buildWorld({ seed: 3 });
    const life = (truth: Rumor['truth']): number => {
      let s = withRumor(state, 'something_afoot', 0.4, truth);
      let n = 0;
      while (strengthOf(s) !== undefined && n < 30) {
        s = advance(engine, s, 5);
        n++;
      }
      return n;
    };
    expect(life('false')).toBeLessThanOrEqual(life('true'));
  });
});

describe('self-fulfilling rumors (section 14 test 3)', () => {
  gateIt(
    'a bank-insolvency rumor above threshold starts the bank run in the documented band',
    () => {
      const rule = content.info.rumors.selfFulfilling.find((x) => x.topic === 'bank_insolvent');
      expect(rule).toBeDefined();
      const engine = createEngine(content, { validate: false });
      const RUNS = 500;
      let started = 0;
      for (let seed = 1; seed <= RUNS; seed++) {
        const s0 = withRumor(engine.init(defaultSetup(seed)), 'bank_insolvent', 0.75, 'false');
        // Briefing -> Agenda -> Negotiation -> Resolution -> Aftermath.
        const s = advance(engine, s0, 4);
        if (s.butterfly.scenarios.some((i) => i.def === 'bank_run')) started++;
      }
      const p = started / RUNS;
      // Documented band (D-081): the rule's chance, plus or minus 0.07 for sampling and the rare
      // natural trigger.
      expect(p).toBeGreaterThan((rule?.chance ?? 0) - 0.07);
      expect(p).toBeLessThan((rule?.chance ?? 0) + 0.07);
    },
  );

  it('below the threshold nothing happens', () => {
    const { engine, state } = buildWorld({ seed: 4 });
    const s = advance(engine, withRumor(state, 'bank_insolvent', 0.2, 'false'), 4);
    expect(s.butterfly.scenarios.some((i) => i.def === 'bank_run')).toBe(false);
  });
});

describe('the world starts rumors', () => {
  it('a failed bond auction can start an insolvency rumor', () => {
    const always: ContentBundle = cloneJson(content);
    for (const seed of always.info.rumors.seeds) seed.chance = 1;
    const engine = createEngine(always, { validate: false });
    let s = engine.init(defaultSetup(9));
    plantFlag(
      s.flags,
      {
        key: 'rollover:shortfall',
        subjects: [s.nation.id],
        strength: 1,
        visible: true,
        ttl: null,
        halfLife: 8,
        source: null,
      },
      s.tick,
      always.tunables.flags.replantGain,
    );
    s = advance(engine, s, 5);
    expect(s.info.rumors.some((r) => r.claim.topic === 'bank_insolvent')).toBe(true);
  });

  it('rumors about a person may drift to someone in the same party', () => {
    const drift: ContentBundle = cloneJson(content);
    drift.info.rumors.mutationChance = 1;
    const engine = createEngine(drift, { validate: false });
    const s0 = engine.init(defaultSetup(12));
    const who = Object.keys(s0.actors)
      .sort()
      .find((k) => {
        const a = s0.actors[k as keyof typeof s0.actors];
        return a?.partyId && k !== s0.player.actorId;
      });
    if (!who) throw new Error('no actor');
    const s1 = withRumor(s0, 'something_afoot', 0.5, 'true');
    const rumor = s1.info.rumors.find((r) => r.id === 'rumor:test');
    if (rumor) rumor.claim.subject = `actor:${who}`;
    const s = advance(engine, s1, 5);
    const after = s.info.rumors.find((r) => r.id === 'rumor:test');
    expect(after?.mutated).toBe(true);
    const moved = String(after?.claim.subject).slice('actor:'.length);
    expect(moved).not.toBe(who);
    expect(s.actors[moved as keyof typeof s.actors]?.partyId).toBe(
      s.actors[who as keyof typeof s.actors]?.partyId,
    );
  });
});

describe('player responses', () => {
  it('denying a false rumor knocks it down', () => {
    const { engine, state } = buildWorld({ seed: 5 });
    const s = withRumor(state, 'something_afoot', 0.6, 'false');
    const r = engine.dispatch(s, { t: 'RespondRumor', rumorId: 'rumor:test', action: 'deny' });
    expect(r.errors).toEqual([]);
    expect(strengthOf(r.state)).toBeCloseTo(0.6 - content.info.rumors.responses.deny.drop, 5);
    expect(r.state.player.attention).toBe(s.player.attention - 1);
  });

  it('denying a true rumor backfires and is remembered', () => {
    const { engine, state } = buildWorld({ seed: 5 });
    const s = withRumor(state, 'something_afoot', 0.6, 'true');
    const r = engine.dispatch(s, { t: 'RespondRumor', rumorId: 'rumor:test', action: 'deny' });
    expect(strengthOf(r.state)).toBeGreaterThan(0.6);
    expect(getFlag(r.state.flags, `caught_denying:${s.player.actorId}`)).not.toBeNull();
  });

  it('finding the source reveals it in the view; a counter-rumor plants a decoy', () => {
    const { engine, state } = buildWorld({ seed: 5 });
    const origin = Object.keys(state.actors).sort()[0] ?? '';
    const s = withRumor(state, 'something_afoot', 0.6, 'false', origin);
    const before = engine.view(s, 'player').rumors.find((x) => x.id === 'rumor:test');
    expect(before?.origin).toBeNull();
    const r = engine.dispatch(s, {
      t: 'RespondRumor',
      rumorId: 'rumor:test',
      action: 'investigate',
    });
    const after = engine.view(r.state, 'player').rumors.find((x) => x.id === 'rumor:test');
    expect(after?.origin).toBe(origin);
    const c = engine.dispatch(r.state, {
      t: 'RespondRumor',
      rumorId: 'rumor:test',
      action: 'counter',
    });
    expect(c.errors).toEqual([]);
    expect(c.state.info.rumors.length).toBe(r.state.info.rumors.length + 1);
  });

  it('the view shows spread in bands, never truth or strength', () => {
    const { engine, state } = buildWorld({ seed: 5 });
    const s = withRumor(state, 'something_afoot', 0.7, 'false');
    const json = JSON.stringify(engine.view(s, 'player').rumors);
    expect(json).not.toContain('truth');
    expect(json).not.toContain('strength');
    expect(engine.view(s, 'player').rumors.find((x) => x.id === 'rumor:test')?.spread).toBe(3);
  });
});
