/**
 * FAFO knowledge (M8 slice 5): the Lab Notebook, the Hypothesis Board, Field Manual v1, all five
 * probe verbs, the dev truth overlay, and section 14 test 4 (fog is deterministic).
 */
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  truthOverlay,
  type ActorId,
  type Engine,
  type NotebookEntry,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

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

function firstActor(s: WorldState): ActorId {
  const id = Object.keys(s.actors)
    .sort()
    .find((k) => k !== s.player.actorId && s.actors[k as ActorId]?.alive);
  if (!id) throw new Error('no actor');
  return id as ActorId;
}

function lines(verb: string, archetype: string | null, tiers: string[]): NotebookEntry[] {
  return tiers.map((tier, i) => ({
    seq: 1000 + i,
    tick: 1,
    verb,
    targetKind: 'actor',
    archetype,
    level: archetype === null ? 1 : 3,
    tier,
  }));
}

describe('the Lab Notebook', () => {
  it('records each player action with the outcome seen and what was known of the target', () => {
    const { engine, state } = buildWorld({ seed: 14 });
    const s0 = cloneJson(state);
    const who = firstActor(s0);
    const a = s0.actors[who];
    if (a) a.observation = 3;
    const q = engine.dispatch(s0, {
      t: 'ApplyVerb',
      verb: 'persuade' as VerbId,
      actor: { kind: 'player' },
      target: { kind: 'actor', id: who },
      params: {},
    });
    expect(q.errors).toEqual([]);
    const s = advance(engine, q.state, 3);
    const line = s.info.notebook.find((e) => e.verb === 'persuade');
    expect(line).toBeDefined();
    expect(line?.archetype).toBe(a?.archetype);
    expect(s.player.knowledge.entries[`archetype:${a?.archetype}`]).toBeDefined();
    const tally = engine.view(s, 'player').knowledge.notebook.find((x) => x.verb === 'persuade');
    expect(tally?.tries).toBeGreaterThanOrEqual(1);
  });

  it('leaves the type blank when the player did not know the target well', () => {
    const { engine, state } = buildWorld({ seed: 14 });
    const s0 = cloneJson(state);
    const who = firstActor(s0);
    const a = s0.actors[who];
    if (a) a.observation = 1;
    const q = engine.dispatch(s0, {
      t: 'ApplyVerb',
      verb: 'persuade' as VerbId,
      actor: { kind: 'player' },
      target: { kind: 'actor', id: who },
      params: {},
    });
    const s = advance(engine, q.state, 3);
    expect(s.info.notebook.find((e) => e.verb === 'persuade')?.archetype).toBeNull();
  });
});

describe('the Hypothesis Board', () => {
  it('tallies evidence, never a verdict, and allows confirmation only after enough consistent cases', () => {
    const { engine, state } = buildWorld({ seed: 15 });
    let s = engine.dispatch(state, {
      t: 'PinHypothesis',
      verb: 'bribe',
      archetype: 'zealot',
      expect: 'fails',
    }).state;
    const id = 'hyp:bribe:zealot:fails';
    s = cloneJson(s);
    s.info.notebook.push(
      ...lines('bribe', 'zealot', ['failure', 'critical_failure', 'failure', 'partial']),
    );
    s.info.notebook.push(...lines('bribe', null, ['success']));
    let h = engine.view(s, 'player').knowledge.hypotheses.find((x) => x.id === id);
    expect(h).toMatchObject({ supporting: 3, contradicting: 0, unrelated: 2, canConfirm: false });
    expect(JSON.stringify(h)).not.toMatch(/true"|false"|verdict/i);
    expect(engine.dispatch(s, { t: 'ConfirmHypothesis', id }).errors).not.toEqual([]);
    s.info.notebook.push(...lines('bribe', 'zealot', ['failure', 'failure']));
    h = engine.view(s, 'player').knowledge.hypotheses.find((x) => x.id === id);
    expect(h?.canConfirm).toBe(true);
    const c = engine.dispatch(s, { t: 'ConfirmHypothesis', id });
    expect(c.errors).toEqual([]);
    expect(c.state.player.knowledge.entries[id]?.category).toBe('hypothesis');
  });

  it('one contradicting case blocks confirmation', () => {
    const { engine, state } = buildWorld({ seed: 15 });
    const s = cloneJson(
      engine.dispatch(state, {
        t: 'PinHypothesis',
        verb: 'bribe',
        archetype: null,
        expect: 'fails',
      }).state,
    );
    s.info.notebook.push(
      ...lines('bribe', null, ['failure', 'failure', 'failure', 'failure', 'failure', 'success']),
    );
    const h = engine.view(s, 'player').knowledge.hypotheses[0];
    expect(h).toMatchObject({ supporting: 5, contradicting: 1, canConfirm: false });
  });

  it('refuses unknown verbs and types, duplicates, and a full board', () => {
    const { engine, state } = buildWorld({ seed: 15 });
    expect(
      engine.dispatch(state, { t: 'PinHypothesis', verb: 'nope', archetype: null, expect: 'works' })
        .errors,
    ).not.toEqual([]);
    expect(
      engine.dispatch(state, {
        t: 'PinHypothesis',
        verb: 'bribe',
        archetype: 'ghost',
        expect: 'works',
      }).errors,
    ).not.toEqual([]);
    let s = state;
    const verbs = content.verbs.map((v) => v.id).slice(0, content.info.knowledge.maxPinned);
    for (const v of verbs)
      s = engine.dispatch(s, {
        t: 'PinHypothesis',
        verb: v,
        archetype: null,
        expect: 'works',
      }).state;
    const extra = content.verbs[content.info.knowledge.maxPinned]?.id ?? 'poll';
    expect(
      engine.dispatch(s, { t: 'PinHypothesis', verb: extra, archetype: null, expect: 'works' })
        .errors,
    ).not.toEqual([]);
  });
});

describe('the Field Manual', () => {
  it('notes a lie you saw through: a tell surfaced and you did not take the advice', () => {
    const { engine, state } = buildWorld({ seed: 16 });
    const s = cloneJson(state);
    const adv = firstActor(s);
    s.actorSys.advice.push({
      id: 'advice:test',
      tick: s.tick,
      advisor: adv,
      topic: 'econ.inflation',
      trueValue: 3,
      claimValue: 1,
      recommended: { verb: 'declare', target: { kind: 'public', id: 'public' } },
      confidence: 0.9,
      spin: 'understate',
      blame: null,
      tell: { kind: 'portrait', surfaced: true },
      omitted: false,
      followed: null,
    });
    const after = advance(engine, s, 4);
    expect(after.player.knowledge.entries['tell:portrait']?.category).toBe('tell');
  });
});

describe('probes (section 1A: all five by M8)', () => {
  it('ships five probe verbs, each with a cost and a catch', () => {
    const probes = content.verbs.filter((v) => v.probe);
    expect(probes.map((v) => v.id).sort()).toEqual(
      ['pilot_program', 'poll', 'sound_out', 'tabletop_exercise', 'trial_balloon'].sort(),
    );
    for (const v of probes) {
      const cost =
        v.cost.attention +
        v.cost.capital +
        Object.values(v.cost.capitals ?? {}).reduce((n, x) => n + x, 0);
      expect(cost, v.id).toBeGreaterThan(0);
      expect(v.exposure?.base ?? 0, v.id).toBeGreaterThan(0);
    }
  });

  it('a pilot program returns a fogged reading on the region', () => {
    const { engine, state } = buildWorld({ seed: 17 });
    const region = Object.keys(state.nation.society.regions).sort()[0];
    const q = engine.dispatch(state, {
      t: 'ApplyVerb',
      verb: 'pilot_program' as VerbId,
      actor: { kind: 'player' },
      target: { kind: 'region', id: region as never },
      params: {},
    });
    expect(q.errors).toEqual([]);
    const s = advance(engine, q.state, 3);
    expect(engine.view(s, 'player').verbs.probes.length).toBeGreaterThan(0);
  });
});

describe('fog (section 14 test 4) and the truth overlay', () => {
  it('view() is byte-identical twice at one tick and differs at the next', () => {
    const { engine, state } = buildWorld({ seed: 18 });
    const s = advance(engine, state, 5);
    const a = JSON.stringify(engine.view(s, 'player'));
    const b = JSON.stringify(engine.view(s, 'player'));
    expect(a).toBe(b);
    const next = advance(engine, s, 5);
    expect(JSON.stringify(engine.view(next, 'player'))).not.toBe(a);
  });

  it('the dev overlay shows what the view hides', () => {
    const { engine, state } = buildWorld({ seed: 18 });
    const s = advance(engine, state, 5);
    const truth = truthOverlay(s, content);
    expect(truth.sources.every((x) => typeof x.reliability === 'number')).toBe(true);
    expect(Object.keys(truth.telemetry).length).toBeGreaterThan(0);
    const view = JSON.stringify(engine.view(s, 'player'));
    expect(view).not.toContain('"reliability"');
  });
});

describe('fogged odds (section 5, M8 gate)', () => {
  it('shows a word to a stranger, a band or point as you learn more, and never changes state', () => {
    const { engine, state } = buildWorld({ seed: 19 });
    const s = cloneJson(state);
    const who = firstActor(s);
    const a = s.actors[who];
    if (!a) throw new Error('no actor');
    const before = JSON.stringify(s);
    const original = a.observation;
    a.observation = 0;
    const cold = engine.odds(s, 'persuade', { kind: 'actor', id: who });
    a.observation = 2;
    const warm = engine.odds(s, 'persuade', { kind: 'actor', id: who });
    expect(cold?.odds.kind).toBe('word');
    expect(['band', 'point', 'exact']).toContain(warm?.odds.kind);
    a.observation = original;
    expect(JSON.stringify(s)).toBe(before);
    // The same question twice gives the same answer (hashed noise).
    a.observation = 2;
    expect(JSON.stringify(engine.odds(s, 'persuade', { kind: 'actor', id: who }))).toBe(
      JSON.stringify(warm),
    );
  });
});
