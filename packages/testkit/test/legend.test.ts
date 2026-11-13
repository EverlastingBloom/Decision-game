/**
 * Sections 16 and 17 (M9 slice 5): the run end writes the KnowledgeBase, a new run starts from
 * the legend prior (and sheds it quickly), and the full Post-Mortem. Section 17 test 4: given a
 * scripted coup run, the pardon is a top-5 pivotal choice and the true coup odds of that cycle
 * are revealed.
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  buildPostMortem,
  cloneJson,
  learn,
  startScenario,
  type ActorId,
  type Command,
  type GameEvent,
  type KnowledgeBase,
  type TargetRef,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();
const engine = testEngine();

function topUp(s: WorldState): void {
  s.player.attention = s.player.attentionMax;
  const caps = s.player.capitalCaps as unknown as Record<string, number>;
  const have = s.player.capitals as unknown as Record<string, number>;
  for (const k of Object.keys(have)) have[k] = caps[k] ?? have[k] ?? 0;
}

/** Play cycles; in each Agenda `pick` may name one player verb. */
function play(
  s0: WorldState,
  cycles: number,
  pick: (s: WorldState, c: number) => { verb: string; target: TargetRef } | null = () => null,
): { s: WorldState; events: GameEvent[] } {
  let s = s0;
  const events: GameEvent[] = [];
  const run = (cmd: Command): void => {
    const r = engine.dispatch(s, cmd);
    s = r.state;
    events.push(...r.events);
  };
  for (let c = 0; c < cycles && s.phase !== 'GameOver'; c++) {
    const start = s.tick;
    let acted = false;
    let guard = 0;
    while (s.tick === start && s.phase !== 'GameOver' && guard++ < 30) {
      const d = s.pendingDecisions[0];
      if (d && d.options[0]) {
        run({ t: 'ResolveDecision', decisionId: d.id, optionId: d.options[0].id });
        continue;
      }
      if (s.phase === 'Agenda' && !acted) {
        acted = true;
        const p = pick(s, c);
        if (p) {
          s = cloneJson(s);
          topUp(s);
          run({
            t: 'ApplyVerb',
            verb: brand<VerbId>(p.verb),
            actor: { kind: 'player' },
            target: p.target,
            params: {},
          });
        }
      }
      run({ t: 'AdvancePhase' });
    }
  }
  return { s, events };
}

const region = (s: WorldState): TargetRef => ({
  kind: 'region',
  id: Object.keys(s.nation.society.regions).sort()[0] as never,
});

/** A run that deploys every cycle, then ends: its KnowledgeBase. */
function forcefulRun(seed = 21): { s: WorldState; kb: KnowledgeBase } {
  const w = cloneJson(buildWorld({ seed }).state);
  w.difficulty.adaptation = 'Ruthless';
  const { s } = play(w, 8, (x) => ({ verb: 'deploy', target: region(x) }));
  const r = engine.dispatch(s, { t: 'Debug', payload: { op: 'forceGameOver' } });
  expect(r.state.phase).toBe('GameOver');
  const kb = engine.view(r.state, 'player').carryOver;
  expect(kb).not.toBeNull();
  return { s: r.state, kb: kb! };
}

describe('the KnowledgeBase across runs (section 17)', () => {
  it('the run end records the legend, the counters that fired, and the run', () => {
    const { s, kb } = forcefulRun();
    expect(kb.runsCompleted).toBe(1);
    expect(kb.legendProfile?.axes.force).toBe(s.dossier.truth.axes.force);
    expect(kb.legendProfile!.axes.force).toBeGreaterThan(50);
    const fired = new Set(s.dossier.counters.fired.map((f) => f.counter));
    expect(fired.size).toBeGreaterThan(0);
    for (const id of fired) {
      expect(kb.entries[`counter:${id}`]?.category).toBe('counter');
      expect(kb.entries[`counter:${id}`]?.firstRun).toBe(0);
    }
    // Writing it twice changes nothing.
    const again = engine.dispatch(s, { t: 'Debug', payload: { op: 'forceGameOver' } }).state;
    expect(engine.view(again, 'player').carryOver?.runsCompleted).toBe(1);
  });

  it('before the run ends there is nothing to carry over', () => {
    expect(engine.view(buildWorld({ seed: 4 }).state, 'player').carryOver).toBeNull();
  });

  it('a new run starts from the legend prior, at low confidence', () => {
    const { kb } = forcefulRun();
    const s = engine.init({ ...defaultSetup(22), knowledge: kb });
    const L = content.dossier.legend;
    expect(s.dossier.legend?.weight).toBe(L.weight);
    expect(s.player.knowledge.runsCompleted).toBe(1);
    expect(s.dossier.public.axes.force.value).toBeCloseTo(
      L.weight * kb.legendProfile!.axes.force,
      2,
    );
    expect(s.dossier.public.axes.force.confidence).toBe(L.confidence);
    expect(s.dossier.public.legend).toBe(L.weight);
    // A first run has no legend.
    const fresh = engine.init(defaultSetup(22));
    expect(fresh.dossier.legend).toBeNull();
    expect(fresh.dossier.public.axes.force.value).toBe(0);
  });

  it('observers met later start from the legend too, and new behaviour overwrites it fast', () => {
    const { kb } = forcefulRun();
    const s = cloneJson(engine.init({ ...defaultSetup(22), knowledge: kb }));
    s.difficulty.adaptation = 'Ruthless';
    const key = 'party:test_observer';
    learn(s, content, key, { force: -4 }, 1, null, null);
    const v = s.dossier.views[key]!;
    expect(v.legend).toBe(content.dossier.legend.weight);
    for (let i = 0; i < 3; i++) learn(s, content, key, { force: -4 }, 1, null, null);
    expect(v.axes.force.value).toBeLessThan(0);
  });

  it('a new run does not share state with the KnowledgeBase it was handed', () => {
    const { kb } = forcefulRun();
    const before = JSON.stringify(kb);
    const s = engine.init({ ...defaultSetup(22), knowledge: kb });
    s.player.knowledge.runsCompleted = 99;
    expect(JSON.stringify(kb)).toBe(before);
  });
});

describe('the full Post-Mortem (section 17)', () => {
  it('lists habits with who learned them, the counters that answered, and knowledge unlocked', () => {
    const { s } = forcefulRun();
    const pm = buildPostMortem(s, content);
    const force = pm.habits.find((h) => h.axis === 'force');
    expect(force?.truth).toBeGreaterThan(50);
    expect(force!.learnedBy.length).toBeGreaterThan(0);
    expect(force!.learnedBy.some((o) => o.observer.startsWith('faction:'))).toBe(true);
    expect(pm.counters.length).toBeGreaterThan(0);
    expect(pm.counters[0]!.label).not.toBe(pm.counters[0]!.id);
    expect(pm.knowledgeUnlocked.some((k) => k.id.startsWith('counter:'))).toBe(true);
    expect(pm.timeline.length).toBeGreaterThan(0);
    for (let i = 1; i < pm.timeline.length; i++)
      expect(pm.timeline[i]!.tick).toBeGreaterThanOrEqual(pm.timeline[i - 1]!.tick);
    // Hidden goals and planted intel are revealed.
    expect(pm.unknowns.secretGoals.length).toBeGreaterThan(0);
    for (const r of pm.unknowns.plantedIntel)
      expect(s.info.reports.find((x) => x.id === r.id)?.planted).toBe(true);
  });

  it('section 17 test 4: the pardon is pivotal, and the true coup odds of that cycle are shown', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const s0 = cloneJson(buildWorld({ seed }).state);
      const plotter = [...s0.nation.military.commanders].sort()[0] as ActorId | undefined;
      if (!plotter) continue;
      const inst = startScenario(s0, content, null, null, 'military_coup', { plotter });
      if (!inst) continue;
      // A cycle passes, then the plotter is pardoned (a scripted coup run).
      const { s: s1 } = play(s0, 1);
      if (s1.butterfly.scenarios.find((x) => x.id === inst.id)?.state !== 'Grievance') continue;
      const { s } = play(s1, 1, () => ({ verb: 'pardon', target: { kind: 'actor', id: plotter } }));
      const sc = s.butterfly.scenarios.find((x) => x.id === inst.id)!;
      const step = sc.history.find((h) => h.state === 'PlotForming');
      if (!step || !step.breakdown.some((b) => b.source.includes('pardoned'))) continue;
      const pardon = s.verbs.history.find((v) => v.verb === 'pardon' && v.side === 'player');
      expect(pardon).toBeDefined();
      s.gameOver = { tick: s.tick, cause: 'coup', terminalEvent: null };
      const pm = buildPostMortem(s, content);
      // The pardon is among the top 5 pivotal choices.
      const choice = pm.pivotal.find((c) => c.ref === pardon!.event);
      expect(choice).toBeDefined();
      expect(choice!.label).toContain('pardon');
      expect(pm.pivotal.indexOf(choice!)).toBeLessThan(5);
      expect(choice!.via.some((v) => v.includes('military_coup'))).toBe(true);
      // What you did not know: the pardon's true odds, and the coup's true chance that cycle.
      const at = pm.unknowns.atChoices.find((a) => a.ref === pardon!.event)!;
      expect(at.p).toBe(pardon!.p);
      expect(at.p).toBeGreaterThan(0);
      const coup = at.scenarios.find((x) => x.def === 'military_coup');
      expect(coup?.state).toBe('Grievance');
      const toPlot = coup!.next.find((n) => n.to === 'PlotForming');
      expect(toPlot?.p).toBeCloseTo(step.p, 3);
      return;
    }
    throw new Error('no seed produced the scripted coup run');
  });
});
