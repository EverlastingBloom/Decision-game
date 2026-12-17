/**
 * Section 6 acceptance: the verb pipeline, synergies, exposure and executors (Y3), contested
 * groups, plans and contingencies, and the condition language.
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileContent, CONTENT_ROOT } from '@mandate/content/loader';
import type { ContentBundle, VerbDef } from '@mandate/content/schema';
import { describe, expect, it } from 'vitest';
import {
  brand,
  canonicalJson,
  cloneJson,
  ConditionError,
  createEngine,
  Emitter,
  evaluate,
  explain,
  hash64Hex,
  parseCondition,
  prepareVerb,
  queueVerb,
  resolveCheck,
  TIERS,
  verbOdds,
  type ActorId,
  type Command,
  type Engine,
  type GameEvent,
  type PartyId,
  type QueuedVerb,
  type TargetRef,
  type VerbCtx,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();

function freshWorld(
  seed = 42,
  opts: Parameters<typeof testEngine>[0] = {},
): { engine: Engine; s: WorldState } {
  const engine = testEngine({ shocks: false, ...opts });
  return { engine, s: engine.init(defaultSetup(seed)) };
}

function advanceTo(engine: Engine, s: WorldState, phase: WorldState['phase']): WorldState {
  let st = s;
  for (let i = 0; i < 12 && st.phase !== phase; i++)
    st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
  return st;
}

function dispatchAll(
  engine: Engine,
  s: WorldState,
  cmds: Command[],
): { s: WorldState; events: GameEvent[] } {
  let st = s;
  const events: GameEvent[] = [];
  for (const c of cmds) {
    const r = engine.dispatch(st, c);
    expect(r.errors, JSON.stringify(c)).toEqual([]);
    st = r.state;
    events.push(...r.events);
  }
  return { s: st, events };
}

function ctxOn(s: WorldState, c: ContentBundle = content): VerbCtx {
  return { state: s, content: c, emitter: new Emitter(s, c.tunables.engine.eventBusMaxDepth) };
}

const otherParty = (s: WorldState): PartyId =>
  (Object.keys(s.parties) as PartyId[])
    .sort()
    .find((p) => p !== s.actors[s.player.actorId]?.partyId) as PartyId;

/** A concrete target of the first kind the verb was written for. */
function authoredTarget(s: WorldState, v: VerbDef): TargetRef {
  const kind = v.targets[0] === 'any' ? 'actor' : v.targets[0];
  const someActor = (Object.keys(s.actors).sort() as ActorId[]).find(
    (id) =>
      id !== s.player.actorId && s.actors[id]?.status === 'active' && s.actors[id]?.office !== null,
  ) as ActorId;
  switch (kind) {
    case 'actor':
      return { kind: 'actor', id: someActor };
    case 'party':
      return { kind: 'party', id: otherParty(s) };
    case 'faction':
      return { kind: 'faction', id: Object.keys(s.factions).sort()[0] as never };
    case 'region':
      return { kind: 'region', id: Object.keys(s.nation.society.regions).sort()[0] as never };
    case 'nation':
      return { kind: 'nation', id: s.nation.id };
    case 'institution':
      return { kind: 'institution', id: 'bureaucracy' };
    case 'secret':
      return { kind: 'secret', id: s.info.secrets[0]!.id };
    case 'bill': {
      return { kind: 'bill', id: s.laws.pipeline[0]!.id };
    }
    default:
      return { kind: 'public', id: 'public' };
  }
}

function playerItem(s: WorldState, verb: string, target: TargetRef, seq = 9000): QueuedVerb {
  const def = content.verbs.find((v) => v.id === verb)!;
  return {
    seq,
    verb,
    actor: s.player.actorId,
    target,
    params: {},
    priority: def.priority,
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

describe('verb content (section 6)', () => {
  it('ships the 12 core verbs, the 10 extended verbs, and all five probes (M8)', () => {
    const ids = content.verbs.map((v) => v.id).sort();
    const core = [
      'persuade',
      'pressure',
      'bribe',
      'delay',
      'leak',
      'investigate',
      'reward',
      'isolate',
      'delegate',
      'bluff',
      'concede',
      'distract',
    ];
    const extended = [
      'appoint',
      'dismiss',
      'pardon',
      'deploy',
      'declare',
      'legislate',
      'negotiate',
      'summon',
      'arrest',
      'audit',
    ];
    const probes = ['trial_balloon', 'sound_out', 'poll', 'pilot_program', 'tabletop_exercise'];
    for (const v of [...core, ...extended, ...probes]) expect(ids).toContain(v);
    expect(content.verbs.filter((v) => v.probe)).toHaveLength(5);
    expect(content.synergies.length).toBeGreaterThanOrEqual(20);
    expect(content.synergies.some((r) => (r.effect.checkModifier?.value ?? 0) < 0)).toBe(true);
  });

  it('acceptance 1: every verb shows all five outcome tiers in 1,000 seeded resolutions at mid-range P', () => {
    const { s } = freshWorld(42);
    // A bill so bill-targeted verbs have something to hold.
    s.laws.pipeline.push({ ...cloneJson(s.laws.pipeline[0] ?? ({} as never)) } as never);
    s.laws.pipeline = [];
    const base = cloneJson(s);
    const engineDraft = cloneJson(base);
    engineDraft.laws.pipeline = [];
    for (const v of content.verbs) {
      const st = cloneJson(base);
      if (v.targets[0] === 'bill') {
        const r = createEngine(content, { validate: false, allowDebug: true }).dispatch(st, {
          t: 'Debug',
          payload: {
            op: 'draftBill',
            title: 'Test',
            position: { economic: 0, social: 0, national: 0, authority: 0 },
          },
        });
        st.laws = r.state.laws;
        st.politics = r.state.politics;
      }
      const item = playerItem(st, v.id, authoredTarget(st, v));
      const prep = prepareVerb(st, content, item)!;
      // Shift the base so this verb's pressure score sits at mid-range (P ~ 0, p ~ 0.5).
      const P = verbOdds(st, content, prep).P;
      const spec = { ...prep.spec, base: prep.spec.base - P };
      const counts: Record<string, number> = {};
      for (let i = 0; i < 1000; i++) {
        st.player.commandSeq = i;
        const r = resolveCheck(st, content, spec, prep.inputs);
        counts[r.tier] = (counts[r.tier] ?? 0) + 1;
      }
      for (const t of TIERS) expect(counts[t] ?? 0, `${v.id} ${t}`).toBeGreaterThan(0);
    }
  });

  it('acceptance 4: removing a verb file removes it from the UI with no code change', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mandate-content-'));
    try {
      for (const entry of readdirSync(CONTENT_ROOT))
        if (!['node_modules', 'dist'].includes(entry))
          cpSync(join(CONTENT_ROOT, entry), join(dir, entry), { recursive: true });
      rmSync(join(dir, 'verbs', 'pardon.yaml'));
      const r = compileContent(dir);
      expect(r.errors).toEqual([]);
      const bundle: ContentBundle = { ...r.data!, contentHash: hash64Hex(canonicalJson(r.data)) };
      const engine = createEngine(bundle, { validate: true });
      const s = engine.init(defaultSetup(3));
      const ids = engine.view(s, 'player').verbs.catalog.map((v) => v.id);
      expect(ids).not.toContain('pardon');
      expect(ids).toContain('persuade');
      expect(engine.view(engine.init(defaultSetup(3)), 'player').verbs.catalog).toHaveLength(
        content.verbs.length - 1,
      );
      // The original still lists it.
      const full = testEngine();
      expect(
        full.view(full.init(defaultSetup(3)), 'player').verbs.catalog.map((v) => v.id),
      ).toContain('pardon');
      void readFileSync;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('verb pipeline', () => {
  it('queues before Resolution, pays up front, and resolves in Resolution with a causal chain', () => {
    const { engine, s: s0 } = freshWorld(5);
    let s = advanceTo(engine, s0, 'Agenda');
    const before = s.player.capitals.public + s.player.capitals.elite;
    const target: TargetRef = { kind: 'party', id: otherParty(s) };
    const r1 = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('persuade'),
      actor: { kind: 'player' },
      target,
      params: {},
    });
    expect(r1.errors).toEqual([]);
    s = r1.state;
    expect(s.player.attention).toBe(s0.player.attentionMax - 1);
    expect(s.player.capitals.public + s.player.capitals.elite).toBeCloseTo(before - 10, 6);
    expect(engine.view(s, 'player').verbs.queued).toHaveLength(1);
    const { events } = dispatchAll(engine, s, [{ t: 'AdvancePhase' }, { t: 'AdvancePhase' }]);
    const applied = events.find(
      (e) => e.kind === 'VerbApplied' && e.data.verb === 'persuade' && e.data.side === 'player',
    );
    expect(applied).toBeDefined();
    const check = events.find((e) => e.kind === 'CheckResolved' && e.causedBy === applied?.id);
    expect(check).toBeDefined();
    expect(events.some((e) => e.kind === 'EffectApplied' && e.causedBy === applied?.id)).toBe(true);
  });

  it('refuses what the player cannot pay for, and leaves state unchanged', () => {
    const { engine, s: s0 } = freshWorld(5);
    const s = advanceTo(engine, s0, 'Agenda');
    s.player.attention = 0;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('persuade'),
      actor: { kind: 'player' },
      target: { kind: 'public', id: 'public' },
      params: {},
    });
    expect(r.errors[0]?.code).toBe('InsufficientAttention');
    expect(r.state).toBe(s);
  });

  it('prices illegal-but-possible verbs instead of blocking them (section 6 step 1)', () => {
    const { engine, s: s0 } = freshWorld(9);
    let s = advanceTo(engine, s0, 'Resolution');
    const victim = (Object.keys(s.actors).sort() as ActorId[]).find(
      (id) =>
        id !== s.player.actorId &&
        s.actors[id]?.status === 'active' &&
        s.actors[id]?.office === null,
    )!;
    const trust = s.nation.society.institutionalTrust;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('arrest'),
      actor: { kind: 'player' },
      target: { kind: 'actor', id: victim },
      params: {},
    });
    expect(r.errors).toEqual([]);
    s = r.state;
    const applied = r.events.find((e) => e.kind === 'VerbApplied');
    expect(applied && applied.kind === 'VerbApplied' && applied.data.legal).toBe(false);
    expect(s.nation.society.institutionalTrust).toBeLessThan(trust);
  });

  it('Y3: dirty verbs done through staff leave a complicity record and a secret naming the executor', () => {
    let withExecutor = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { engine, s: s0 } = freshWorld(seed);
      const s = advanceTo(engine, s0, 'Resolution');
      const target: TargetRef = { kind: 'party', id: otherParty(s) };
      const r = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('bribe'),
        actor: { kind: 'player' },
        target,
        params: {},
      });
      expect(r.errors).toEqual([]);
      const applied = r.events.find((e) => e.kind === 'VerbApplied');
      if (!applied || applied.kind !== 'VerbApplied' || applied.data.executor === null) continue;
      withExecutor++;
      const ex = applied.data.executor as ActorId;
      const rec = r.state.actorSys.complicity.find((c) => c.executor === ex);
      expect(rec).toBeDefined();
      const secret = r.state.info.secrets.find((x) => x.id === rec!.secret);
      expect(secret?.holders).toContain(ex);
      expect(
        r.events.some(
          (e) => e.kind === 'Witnessed' && e.data.observer === ex && e.data.kind === 'complicity',
        ),
      ).toBe(true);
      // Doing it personally means no executor.
      const r2 = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('bribe'),
        actor: { kind: 'player' },
        target,
        params: { personal: true },
      });
      const a2 = r2.events.find((e) => e.kind === 'VerbApplied');
      expect(a2 && a2.kind === 'VerbApplied' && a2.data.executor).toBeNull();
    }
    expect(withExecutor).toBeGreaterThan(0);
  });
});

describe('synergies (section 6)', () => {
  it('expose_chain: a successful investigation before a leak adds "Evidence in hand"; overplay adds coercion fatigue', () => {
    const { s } = freshWorld(42);
    const victim = (Object.keys(s.actors).sort() as ActorId[]).find(
      (id) => id !== s.player.actorId,
    )!;
    const tk = `actor:${victim}`;
    const rec = (seq: number, verb: string, tags: string[], tier: string) => ({
      seq,
      tick: s.tick,
      verb,
      actor: s.player.actorId,
      side: 'player' as const,
      targetKey: tk,
      tags,
      tier: tier as never,
      fallback: false,
      event: brand<never>('ev:0'),
    });
    s.verbs.history = [rec(1, 'investigate', ['investigate'], 'success')];
    const p = prepareVerb(s, content, playerItem(s, 'leak', { kind: 'actor', id: victim }))!;
    expect(p.inputs.extra.some((m) => m.source === 'synergy:expose_chain' && m.value === 12)).toBe(
      true,
    );
    expect(p.unlocks).toContain('demand_resignation');
    s.verbs.history = [
      rec(2, 'pressure', ['coercive'], 'success'),
      rec(3, 'isolate', ['coercive'], 'failure'),
    ];
    const q = prepareVerb(s, content, playerItem(s, 'pressure', { kind: 'actor', id: victim }))!;
    expect(q.inputs.extra.some((m) => m.source === 'synergy:overplay' && m.value < 0)).toBe(true);
    // A failed investigation does not count toward expose_chain.
    s.verbs.history = [rec(4, 'investigate', ['investigate'], 'failure')];
    const n = prepareVerb(s, content, playerItem(s, 'leak', { kind: 'actor', id: victim }))!;
    expect(n.inputs.extra.some((m) => m.source === 'synergy:expose_chain')).toBe(false);
  });

  it('M11 (D-127): a mission that worked makes the next diplomacy easier; a second military reform meets resistance', () => {
    const { s } = freshWorld(42);
    const nation = Object.keys(s.world.nations).sort()[0]!;
    const rec = (seq: number, verb: string, targetKey: string, tags: string[], tier: string) => ({
      seq,
      tick: s.tick,
      verb,
      actor: s.player.actorId,
      side: 'player' as const,
      targetKey,
      tags,
      tier: tier as never,
      fallback: false,
      event: brand<never>('ev:0'),
    });
    const onNation: TargetRef = { kind: 'nation', id: nation as never };
    const guns = (tier: string) => {
      s.verbs.history = [
        rec(1, 'mission', `nation:${nation}`, ['mission', 'force', 'military'], tier),
      ];
      const p = prepareVerb(s, content, playerItem(s, 'diplomacy', onNation))!;
      return p.inputs.extra.find((m) => m.source === 'synergy:guns_then_talks')?.value;
    };
    expect(guns('success')).toBe(6);
    expect(guns('failure')).toBeUndefined();
    const army: TargetRef = { kind: 'institution', id: 'military' as never };
    s.verbs.history = [
      rec(
        2,
        'military_reform',
        'institution:military',
        ['reform', 'military', 'policy'],
        'success',
      ),
    ];
    const r = prepareVerb(s, content, playerItem(s, 'military_reform', army))!;
    expect(r.inputs.extra.find((m) => m.source === 'synergy:reform_whiplash')?.value).toBe(-8);
    s.verbs.history = [];
    const first = prepareVerb(s, content, playerItem(s, 'military_reform', army))!;
    expect(first.inputs.extra.some((m) => m.source === 'synergy:reform_whiplash')).toBe(false);
  });
});

describe('contested groups (section 6)', () => {
  it('acceptance 3: two opposing verbs on one target form one contested group with one roll', () => {
    const { engine, s: s0 } = freshWorld(11);
    let s = advanceTo(engine, s0, 'Negotiation');
    const target: TargetRef = { kind: 'party', id: otherParty(s) };
    s = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('persuade'),
      actor: { kind: 'player' },
      target,
      params: {},
    }).state;
    const npc = s.parties[otherParty(s)]!.leader;
    const draft = cloneJson(s);
    draft.verbs.queue = draft.verbs.queue.filter((q) => q.side === 'player');
    const ctx = ctxOn(draft);
    const q = queueVerb(ctx, {
      verb: 'persuade',
      actor: npc,
      target,
      params: {},
      source: 'npc',
      side: 'npc',
    });
    expect(q.ok).toBe(true);
    const { events } = dispatchAll(engine, draft, [{ t: 'AdvancePhase' }]);
    const groups = events.filter((e) => e.kind === 'ContestedGroupResolved');
    expect(groups).toHaveLength(1);
    const key = `party:${String(target.id)}`;
    const checks = events.filter((e) => e.kind === 'CheckResolved' && e.data.target === key);
    expect(checks).toHaveLength(1);
    expect(checks[0]!.kind === 'CheckResolved' && checks[0]!.data.kind).toBe('contested_group');
    const applied = events.filter((e) => e.kind === 'VerbApplied' && e.data.target === key);
    expect(applied).toHaveLength(2);
    const tiers = applied.map((e) => (e.kind === 'VerbApplied' ? e.data.tier : ''));
    const mirror: Record<string, string> = {
      critical_success: 'critical_failure',
      success: 'failure',
      partial: 'partial',
      failure: 'success',
      critical_failure: 'critical_success',
    };
    expect(mirror[tiers[0]!]).toBe(tiers[1]);
  });
});

describe('plans and contingencies (section 6)', () => {
  it('acceptance 2: a contingency fires only when its condition holds, once per cycle, at the documented discount', () => {
    const { engine, s: s0 } = freshWorld(21);
    let s = advanceTo(engine, s0, 'Agenda');
    const party = otherParty(s);
    const plan = {
      id: 'p1',
      name: 'Hold the line',
      // The main step waits three cycles, so the contingency stays armed meanwhile.
      steps: [
        {
          id: 'talk',
          verb: brand<VerbId>('persuade'),
          actor: { kind: 'player' as const },
          target: { kind: 'party' as const, id: party },
          delayCycles: 3,
        },
      ],
      contingencies: [
        {
          when: 'society.approval < 20',
          then: [
            {
              id: 'calm',
              verb: brand<VerbId>('distract'),
              actor: { kind: 'player' as const },
              target: { kind: 'public' as const, id: 'public' as const },
            },
          ],
          priority: 1,
        },
      ],
      abort: [],
      budget: { attention: 3, capital: 40 },
    };
    const r = engine.dispatch(s, { t: 'CommitPlan', plan });
    expect(r.errors).toEqual([]);
    s = r.state;
    const fired = (evs: GameEvent[]): number =>
      evs.filter((e) => e.kind === 'ContingencyFired').length;
    // Cycle 1: the condition does not hold.
    let out = dispatchAll(engine, s, [
      { t: 'AdvancePhase' },
      { t: 'AdvancePhase' },
      { t: 'AdvancePhase' },
      { t: 'AdvancePhase' },
    ]);
    expect(fired(out.events)).toBe(0);
    s = advanceTo(engine, out.s, 'Agenda');
    // Cycle 2: it holds, and stays true through every evaluation in the cycle.
    s = engine.dispatch(s, {
      t: 'Debug',
      payload: { op: 'set', path: 'society.approval', value: 12 },
    }).state;
    const planBefore = s.plans.active[0]!;
    const capBefore = planBefore.capitalLeft;
    const attnBefore = s.player.attention;
    out = dispatchAll(engine, s, [
      { t: 'AdvancePhase' },
      { t: 'AdvancePhase' },
      { t: 'AdvancePhase' },
    ]);
    expect(fired(out.events)).toBe(1);
    const distract = content.verbs.find((v) => v.id === 'distract')!;
    const spent =
      capBefore - (out.s.plans.active[0]?.capitalLeft ?? out.s.plans.finished.at(-1)!.capitalLeft);
    expect(spent).toBeCloseTo(
      distract.cost.capital * content.verbEngine.plans.contingencyCapitalDiscount,
      6,
    );
    expect(out.s.player.attention).toBe(attnBefore);
    const step = out.events.find(
      (e) => e.kind === 'VerbApplied' && e.data.source === 'contingency',
    );
    expect(step).toBeDefined();
    const check = out.events.find((e) => e.kind === 'CheckResolved' && e.causedBy === step?.id);
    expect(
      check &&
        check.kind === 'CheckResolved' &&
        check.data.modifiers.some(
          (m) =>
            m.source === 'plan:rigidity' && m.value === -content.verbEngine.plans.rigidityPenalty,
        ),
    ).toBe(true);
  });

  it('pays one Attention per step group, respects `after`, and aborts with a half refund', () => {
    const { engine, s: s0 } = freshWorld(22);
    let s = advanceTo(engine, s0, 'Agenda');
    const party = otherParty(s);
    const t = { kind: 'party' as const, id: party };
    const plan = {
      id: 'p2',
      name: 'Two step',
      steps: [
        {
          id: 'a',
          verb: brand<VerbId>('sound_out'),
          actor: { kind: 'player' as const },
          target: t,
        },
        { id: 'b', verb: brand<VerbId>('persuade'), actor: { kind: 'player' as const }, target: t },
        {
          id: 'c',
          verb: brand<VerbId>('negotiate'),
          actor: { kind: 'player' as const },
          target: t,
          after: ['a'],
          delayCycles: 1,
        },
      ],
      contingencies: [],
      abort: ['tick >= 99'],
      budget: { attention: 2, capital: 30 },
    };
    s = engine.dispatch(s, { t: 'CommitPlan', plan }).state;
    const capAfterCommit = s.player.capitals.public + s.player.capitals.elite;
    const attn = s.player.attention;
    const out = dispatchAll(engine, s, [{ t: 'AdvancePhase' }, { t: 'AdvancePhase' }]);
    expect(out.s.player.attention).toBe(attn - 1); // one group, two verbs
    const p = out.s.plans.active[0]!;
    expect(p.steps.find((x) => x.id === 'c')?.status).toBe('pending');
    expect(p.steps.filter((x) => x.status === 'done' || x.status === 'failed')).toHaveLength(2);
    // Abort: half of the unspent capital comes back.
    const draft = cloneJson(out.s);
    draft.plans.active[0]!.abort = [parseCondition('tick >= 1')];
    const left = draft.plans.active[0]!.capitalLeft;
    const capBefore = draft.player.capitals.public + draft.player.capitals.elite;
    const ab = dispatchAll(engine, advanceTo(engine, draft, 'Negotiation'), [
      { t: 'AdvancePhase' },
    ]);
    expect(ab.events.some((e) => e.kind === 'PlanAborted')).toBe(true);
    const gained = ab.s.player.capitals.public + ab.s.player.capitals.elite - capBefore;
    expect(gained).toBeGreaterThanOrEqual(left * content.verbEngine.plans.abortRefund - 1e-6 - 0);
    void capAfterCommit;
  });

  it('rejects plans with unknown verbs, cycles, or bad conditions', () => {
    const { engine, s: s0 } = freshWorld(23);
    const s = advanceTo(engine, s0, 'Agenda');
    const t = { kind: 'public' as const, id: 'public' as const };
    const base = {
      id: 'x',
      name: 'x',
      contingencies: [],
      abort: [],
      budget: { attention: 1, capital: 0 },
    };
    const bad = (plan: object): string | undefined =>
      engine.dispatch(s, { t: 'CommitPlan', plan: plan as never }).errors[0]?.code;
    expect(
      bad({ ...base, steps: [{ id: 'a', verb: 'nope', actor: { kind: 'player' }, target: t }] }),
    ).toBe('PlanInvalid');
    expect(
      bad({
        ...base,
        steps: [
          { id: 'a', verb: 'poll', actor: { kind: 'player' }, target: t, after: ['b'] },
          { id: 'b', verb: 'poll', actor: { kind: 'player' }, target: t, after: ['a'] },
        ],
      }),
    ).toBe('PlanInvalid');
    expect(
      bad({
        ...base,
        steps: [{ id: 'a', verb: 'poll', actor: { kind: 'player' }, target: t }],
        abort: ['approval <'],
      }),
    ).toBe('PlanInvalid');
  });
});

describe('condition language (section 6)', () => {
  it('parses to an AST, evaluates, and explains', () => {
    const { s } = freshWorld(1);
    const env = { state: s, events: [], plan: null };
    expect(parseCondition('society.approval < 40 and not vote.failed')).toEqual({
      op: 'and',
      args: [
        { op: 'cmp', path: 'society.approval', cmp: '<', value: 40 },
        { op: 'not', arg: { op: 'truthy', path: 'vote.failed' } },
      ],
    });
    s.nation.society.approval = 30;
    expect(evaluate(parseCondition('society.approval < 40 && !vote.failed'), env)).toBe(true);
    expect(evaluate(parseCondition('(society.approval >= 40) or tick == 1'), env)).toBe(true);
    expect(evaluate(parseCondition(`actor.${s.player.actorId}.status == active`), env)).toBe(true);
    expect(
      evaluate(parseCondition(`actor.${s.player.actorId}.status in [jailed, exiled]`), env),
    ).toBe(false);
    expect(evaluate(parseCondition('flag:nothing:here'), env)).toBe(false);
    const ex = explain(parseCondition('society.approval < 40 and derived.cri > 90'), env);
    expect(ex.result).toBe(false);
    expect(ex.children.map((c) => c.result)).toEqual([true, false]);
    expect(ex.children[0]!.value).toBe(30);
    expect(() => parseCondition('approval <')).toThrow(ConditionError);
    expect(() => parseCondition('(a and b')).toThrow(/expected/);
  });

  it('never uses eval or Function', () => {
    const src = readFileSync(
      join(CONTENT_ROOT, '..', 'core', 'src', 'plans', 'condition.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/\beval\s*\(|new\s+Function/);
  });
});
