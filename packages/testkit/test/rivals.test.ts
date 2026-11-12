/**
 * Section 16 (M9 slice 3): rivals and deception. Test 5 (Out of Character: a counter whose
 * observers gave the act under 10% misfires, the player gets a surprise bonus, and
 * `rival_misread` is planted), theory of mind (a key rival answers the move it expects),
 * breaking your own habit, feint, counterintelligence, decoys, the poker face, and baits (tell,
 * alternative first, cooldown by setting, confidence threshold, trap scaled by setting).
 */
import { describe, expect, it } from 'vitest';
import {
  actionClassOf,
  applyCounterintel,
  applyFeint,
  baitUpkeep,
  brand,
  checkAdaptation,
  cloneJson,
  counterUpkeep,
  dossierAfterVerb,
  dossierUpkeep,
  emptyDossierView,
  keyRivals,
  npcBonus,
  observerKeys,
  outOfCharacter,
  pokerClarity,
  resolveEventDecision,
  rivalAnswers,
  situationOf,
  surprises,
  type Command,
  type GameEvent,
  type QueuedVerb,
  type TargetRef,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();
const engine = testEngine();
type Adaptation = WorldState['difficulty']['adaptation'];

function world(adaptation: Adaptation = 'Ruthless', seed = 21): WorldState {
  const s = cloneJson(buildWorld({ seed }).state);
  s.difficulty.adaptation = adaptation;
  return s;
}

function act(s: WorldState, verb: string, target: TargetRef, params = {}, seq = 1): QueuedVerb {
  return {
    seq,
    verb,
    actor: s.player.actorId,
    target,
    params,
    priority: 0,
    queuedTick: s.tick,
    source: 'player',
    side: 'player',
    planId: null,
    stepId: null,
    checkAdjust: [],
    capitalSpent: 0,
    causedBy: null,
  };
}

const BUREAU: TargetRef = { kind: 'institution', id: 'bureaucracy' as never };
const PUBLIC: TargetRef = { kind: 'public', id: 'public' as never };

/** The opposition believes you rush bills, and has watched you do `habit` in this situation. */
function oppositionExpects(s: WorldState, habit: string, n = 10): string[] {
  const keys = observerKeys(s, { kind: 'party', role: 'opposition' });
  const sit = situationOf(s, content);
  for (const k of keys) {
    const v = (s.dossier.views[k] = emptyDossierView());
    v.axes.speed = { value: 90, confidence: 1, lastSeenTick: 0 };
    v.sequences.counts[sit] = { [habit]: n };
  }
  counterUpkeep(s, content, null, null);
  expect(s.dossier.counters.active['stall_the_last_minute_bills']).toBeDefined();
  return keys;
}

/** Queue one player verb in Agenda and play on to the next Briefing. */
function playOne(
  s0: WorldState,
  verb: string,
  target: TargetRef,
): {
  s: WorldState;
  events: GameEvent[];
} {
  let s = s0;
  const events: GameEvent[] = [];
  const run = (cmd: Command): void => {
    const r = engine.dispatch(s, cmd);
    expect(r.errors).toEqual([]);
    s = r.state;
    events.push(...r.events);
  };
  let guard = 0;
  while (s.phase !== 'Agenda' && guard++ < 10) run({ t: 'AdvancePhase' });
  run({ t: 'ApplyVerb', verb: brand<VerbId>(verb), actor: { kind: 'player' }, target, params: {} });
  const start = s.tick;
  guard = 0;
  while (s.tick === start && guard++ < 20) {
    const d = s.pendingDecisions[0];
    if (d && d.options[0])
      run({ t: 'ResolveDecision', decisionId: d.id, optionId: d.options[0].id });
    else run({ t: 'AdvancePhase' });
  }
  return { s, events };
}

const auditCheck = (events: readonly GameEvent[]) =>
  events.find((e) => e.kind === 'CheckResolved' && e.data.kind === 'audit');

describe('section 16 test 5: Out of Character', () => {
  it('an act the rival gave under 10%: its counter does not fire, and rival_misread is planted', () => {
    const s = world('Ruthless');
    const keys = oppositionExpects(s, 'lawmaking:state');
    const sit = situationOf(s, content);
    const auditClass = actionClassOf(content, 'audit', 'institution');
    for (const k of keys) expect(surprises(s, content, k, sit, auditClass)).toBe(true);
    // Before the roll: no stall term, a surprise bonus instead.
    const audit = content.verbs.find((v) => v.id === 'audit')!;
    const pre = checkAdaptation(s, content, 'audit', audit.tags, auditClass);
    expect(pre.terms.some((t) => t.source === 'counter:stall_the_last_minute_bills')).toBe(false);
    expect(pre.surprise.map((t) => t.source)).toEqual(['surprise:stall_the_last_minute_bills']);
    // Through the engine: the check carries the bonus, and every observer misread you.
    const { s: after, events } = playOne(s, 'audit', BUREAU);
    const check = auditCheck(events);
    expect(check?.kind).toBe('CheckResolved');
    if (check?.kind !== 'CheckResolved') return;
    const sources = check.data.modifiers.map((m) => m.source);
    expect(sources).not.toContain('counter:stall_the_last_minute_bills');
    expect(sources).toContain('surprise:stall_the_last_minute_bills');
    const bonus = check.data.modifiers.find((m) => m.source.startsWith('surprise:'));
    expect(bonus?.value).toBeCloseTo(content.dossier.rivals.surpriseBonus, 6);
    for (const k of keys) {
      expect(after.flags.byKey[`rival_misread:${k}`]).toBeDefined();
      expect(after.dossier.views[k]!.axes.speed.confidence).toBeLessThan(1);
    }
    expect(after.dossier.counters.fired.some((f) => f.channel === 'misfire')).toBe(true);
  });

  it('an act the rival expected: the counter fires and nobody misreads', () => {
    const s = world('Ruthless');
    const keys = oppositionExpects(s, actionClassOf(content, 'audit', 'institution'));
    const { s: after, events } = playOne(s, 'audit', BUREAU);
    const check = auditCheck(events);
    if (check?.kind !== 'CheckResolved') throw new Error('no audit check');
    const sources = check.data.modifiers.map((m) => m.source);
    expect(sources).toContain('counter:stall_the_last_minute_bills');
    expect(sources.some((x) => x.startsWith('surprise:'))).toBe(false);
    for (const k of keys) expect(after.flags.byKey[`rival_misread:${k}`]).toBeUndefined();
  });

  it('an observer with too little data is never surprised', () => {
    const s = world('Ruthless');
    oppositionExpects(s, 'lawmaking:state', 1);
    const audit = content.verbs.find((v) => v.id === 'audit')!;
    const r = checkAdaptation(s, content, 'audit', audit.tags, 'information:state');
    expect(r.surprise).toEqual([]);
    expect(r.terms.some((t) => t.source === 'counter:stall_the_last_minute_bills')).toBe(true);
  });

  it('breaking your own established habit is Out of Character and costs a little practice', () => {
    const s = world('Ruthless');
    const sit = situationOf(s, content);
    s.dossier.truthSequences.counts[sit] = { 'force:state': 6 };
    expect(outOfCharacter(s, content, 'audit', 'institution')).toBe(true);
    expect(outOfCharacter(s, content, 'deploy', 'region')).toBe(false);
    const { events } = playOne(s, 'audit', BUREAU);
    const check = auditCheck(events);
    if (check?.kind !== 'CheckResolved') throw new Error('no audit check');
    const m = check.data.modifiers.find((x) => x.source === 'dossier:unpracticed');
    expect(m?.value).toBe(-content.dossier.rivals.unpracticed);
    expect(m?.visibleToPlayer).toBe(true);
  });
});

describe('rivals with theory of mind', () => {
  it('a key rival who expects force readies its answers; others do not', () => {
    const s = world('Ruthless');
    const rivals = keyRivals(s);
    expect(rivals.length).toBeGreaterThan(0);
    const rival = rivals[0]!;
    const v = (s.dossier.views[`actor:${rival}`] = emptyDossierView());
    v.sequences.counts[situationOf(s, content)] = { 'force:state': 5 };
    expect(rivalAnswers(s, content, rival).map((a) => a.verb)).toEqual(['declare', 'leak']);
    const atPlayer: TargetRef = { kind: 'actor', id: s.player.actorId };
    const b = npcBonus(s, content, rival, 'declare', atPlayer);
    expect(b.bonus).toBe(content.dossier.rivals.answerBonus);
    expect(b.terms[0]?.counter).toBe('theory_of_mind');
    const other = Object.keys(s.actors)
      .sort()
      .find((id) => id !== s.player.actorId && !rivals.includes(id as never));
    expect(npcBonus(s, content, other as never, 'declare', atPlayer).bonus).toBe(0);
    // Naive rivals do not model you.
    s.difficulty.adaptation = 'Naive';
    expect(rivalAnswers(s, content, rival)).toEqual([]);
  });
});

describe('deception tools', () => {
  const party = (s: WorldState): TargetRef => ({
    kind: 'party',
    id: Object.keys(s.parties).sort()[0] as never,
  });

  it('a feint pushes the chosen observer the way you lean; exposed, it teaches them you lie', () => {
    const s = world('Ruthless');
    const t = party(s);
    const key = `party:${t.id}`;
    applyFeint(s, content, act(s, 'feint', t, { axis: 'force', lean: 'low' }), 3, false);
    expect(s.dossier.views[key]!.axes.force.value).toBeLessThan(0);
    applyFeint(s, content, act(s, 'feint', t), 0, true);
    expect(s.dossier.views[key]!.axes.promise.value).toBeLessThan(0);
  });

  it('without params a feint leans against your most pronounced habit', () => {
    const s = world('Ruthless');
    s.dossier.truth.axes.dirty = 80;
    const t = party(s);
    applyFeint(s, content, act(s, 'feint', t), 3, false);
    expect(s.dossier.views[`party:${t.id}`]!.axes.dirty.value).toBeLessThan(0);
  });

  it('a feint aimed at an observer counterintelligence mapped lately lands harder', () => {
    const a = world('Ruthless');
    const b = cloneJson(a);
    const t = party(a);
    const key = `party:${t.id}`;
    b.dossier.intel.push({ tick: b.tick, observer: key, accuracy: 0.5, axes: [], blur: 10 });
    const item = (s: WorldState): QueuedVerb => act(s, 'feint', t, { axis: 'force', lean: 'high' });
    applyFeint(a, content, item(a), 3, false);
    applyFeint(b, content, item(b), 3, false);
    expect(b.dossier.views[key]!.axes.force.value).toBeGreaterThan(
      a.dossier.views[key]!.axes.force.value,
    );
  });

  it('counterintelligence maps who reads you, the target first, with an honest accuracy', () => {
    const s = world('Ruthless');
    const t = party(s);
    const own = `party:${t.id}`;
    s.dossier.truth.axes.force = 60;
    const near = (s.dossier.views[own] = emptyDossierView());
    near.axes.force = { value: 60, confidence: 0.8, lastSeenTick: 0 };
    const far = (s.dossier.views['market'] = emptyDossierView());
    far.axes.force = { value: -60, confidence: 1, lastSeenTick: 0 };
    applyCounterintel(s, content, act(s, 'counterintel', t), 2, 10);
    const reports = s.dossier.intel;
    expect(reports.map((r) => r.observer)).toEqual([own, 'market']);
    expect(reports[0]!.accuracy).toBeGreaterThan(0.9);
    const f = reports[0]!.axes.find((x) => x.axis === 'force');
    expect(f).toEqual({ axis: 'force', low: 50, high: 70, confidence: 0.8 });
    expect(reports[1]!.accuracy).toBeLessThan(0.5);
    // Reach 0 (a critical failure) maps nobody.
    applyCounterintel(s, content, act(s, 'counterintel', t), 0, 50);
    expect(s.dossier.intel.length).toBe(2);
    // Through the engine: the player sees what was mapped.
    const { s: after } = playOne(s, 'counterintel', t);
    expect(engine.view(after, 'player').counterintel.length).toBe(after.dossier.intel.length);
  });

  it('a believed decoy teaches witnesses the verb it pretends to be; the truth knows better', () => {
    const s = world('Ruthless');
    const item = act(s, 'decoy', PUBLIC, { as: 'deploy' }, 7);
    const report = {
      id: 'ev:w' as never,
      kind: 'WitnessReport',
      tick: s.tick,
      phase: 'Resolution',
      causedBy: null,
      actors: [],
      data: {
        seq: 7,
        observerType: 'press',
        observer: null,
        outcome: 'attributed',
        attributedTo: s.player.actorId,
        tracedToPlayer: false,
      },
    } as unknown as GameEvent;
    dossierAfterVerb(s, content, item, [report], 'success');
    const sit = situationOf(s, content);
    const deployClass = actionClassOf(content, 'deploy', 'public');
    expect(s.dossier.public.axes.force.value).toBeGreaterThan(0);
    expect(s.dossier.public.sequences.counts[sit]?.[deployClass]).toBeGreaterThan(0);
    expect(s.dossier.truth.axes.force).toBe(0);
    // Seen through, nobody is fooled.
    const t = world('Ruthless');
    dossierAfterVerb(t, content, act(t, 'decoy', PUBLIC, { as: 'deploy' }, 7), [report], 'failure');
    expect(t.dossier.public.axes.force.value).toBe(0);
  });

  it('composure raises the poker face, it fades back to base, and it blurs what witnesses learn', () => {
    const s = world('Ruthless');
    const P = content.dossier.deception.pokerFace;
    expect(pokerClarity(s, content)).toBe(1);
    const { s: trained } = playOne(s, 'composure', PUBLIC);
    // Any tier raises it a little (critical failure aside), then Aftermath took decay off.
    expect(trained.info.playerPokerFace).toBeGreaterThanOrEqual(P.base);
    const hi = cloneJson(trained);
    hi.info.playerPokerFace = 90;
    expect(pokerClarity(hi, content)).toBeLessThan(1);
    for (let i = 0; i < 30; i++) dossierUpkeep(hi, content);
    expect(hi.info.playerPokerFace).toBe(P.base);
  });
});

describe('baits', () => {
  /** The market believes you spend freely. */
  function spender(adaptation: Adaptation, confidence = 1): WorldState {
    const s = world(adaptation);
    const v = (s.dossier.views['market'] = emptyDossierView());
    v.axes.spending = { value: 80, confidence, lastSeenTick: 0 };
    return s;
  }

  it('a firm belief opens the bait, with its tell, the alternative first, and a log entry', () => {
    const s = spender('Ruthless');
    expect(baitUpkeep(s, content, null, null)).toBe('perfect_shortcut_tax_cut');
    const d = s.pendingDecisions.find((x) => x.kind === 'event:bait_tax_holiday');
    expect(d?.tellKey).toBe('tell.bait_tax_holiday');
    expect(d?.options[0]?.id).toBe('phase_it_in');
    expect(s.dossier.baits.log).toEqual([
      { tick: s.tick, bait: 'perfect_shortcut_tax_cut', decisionId: d!.id, taken: null },
    ]);
    const view = engine.view(s, 'player').pendingDecisions.find((x) => x.id === d!.id);
    expect(view?.tellKey).toBe('tell.bait_tax_holiday');
  });

  it('never on Naive, never below the confidence threshold', () => {
    expect(baitUpkeep(spender('Naive'), content, null, null)).toBeNull();
    expect(baitUpkeep(spender('Ruthless', 0.2), content, null, null)).toBeNull();
  });

  it('at most one bait per cooldown: every 3 cycles at Ruthless, 5 at Observant', () => {
    for (const [tier, every] of [
      ['Ruthless', 3],
      ['Observant', 5],
      ['Paranoid', 2],
    ] as const) {
      const s = spender(tier);
      expect(baitUpkeep(s, content, null, null)).not.toBeNull();
      s.pendingDecisions = [];
      const start = s.tick;
      for (let k = 1; k < every; k++) {
        s.tick = start + k;
        expect(baitUpkeep(s, content, null, null)).toBeNull();
      }
      s.tick = start + every;
      expect(baitUpkeep(s, content, null, null)).not.toBeNull();
    }
  });

  it('taking the habit option springs the trap later, scaled by the setting', () => {
    const run = (tier: Adaptation, option: string): number => {
      const s = spender(tier);
      baitUpkeep(s, content, null, null);
      const d = s.pendingDecisions.find((x) => x.kind === 'event:bait_tax_holiday')!;
      resolveEventDecision(s, content, d, option);
      s.pendingDecisions = [];
      const before = s.nation.econ.bondYield;
      s.tick += 3;
      baitUpkeep(s, content, null, null);
      expect(s.dossier.baits.log[0]?.taken).toBe(option === 'take_the_holiday');
      return s.nation.econ.bondYield - before;
    };
    const ruthless = run('Ruthless', 'take_the_holiday');
    const observant = run('Observant', 'take_the_holiday');
    expect(ruthless).toBeCloseTo(1.5, 3);
    expect(observant).toBeCloseTo(0.75, 3);
    expect(run('Ruthless', 'phase_it_in')).toBe(0);
  });

  it('an unanswered bait takes the alternative, so play never falls into a trap by default', () => {
    let s = spender('Ruthless');
    const events: GameEvent[] = [];
    let guard = 0;
    while (s.dossier.baits.log.length === 0 && guard++ < 6) {
      const r = engine.dispatch(s, { t: 'AdvancePhase' });
      s = r.state;
      events.push(...r.events);
    }
    expect(s.dossier.baits.log.length).toBe(1);
    guard = 0;
    while (s.dossier.baits.log[0]?.taken === null && guard++ < 6) {
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    }
    expect(s.dossier.baits.log[0]?.taken).toBe(false);
    expect(s.dossier.baits.pending).toEqual([]);
  });
});
