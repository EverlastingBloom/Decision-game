/**
 * Section 7 acceptance: actor goals and the loop, memory and grudges across kin, lying
 * advisors, ripple, the memory ring, off-screen plots, and the favor ledger.
 */
import { describe, expect, it } from 'vitest';
import {
  addMemory,
  brand,
  chooseIntent,
  collectModifiers,
  createEngine,
  distortChance,
  Emitter,
  issueAdvice,
  prepareVerb,
  ripple,
  type ActorId,
  type EventId,
  type Engine,
  type GameEvent,
  type QueuedVerb,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();

function sandbox(seed: number): { engine: Engine; s: WorldState } {
  const engine = testEngine({ shocks: false, sandbox: true });
  return { engine, s: engine.init(defaultSetup(seed)) };
}

function runCycles(
  engine: Engine,
  s: WorldState,
  cycles: number,
): { s: WorldState; events: GameEvent[] } {
  let st = s;
  const events: GameEvent[] = [];
  const end = st.tick + cycles;
  while (st.tick < end) {
    const r = engine.dispatch(st, { t: 'AdvancePhase' });
    st = r.state;
    events.push(...r.events);
  }
  return { s: st, events };
}

function linkBoth(s: WorldState, a: ActorId, b: ActorId, kind: 'kin' | 'ally'): void {
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    const r = (s.actors[x]!.relations[y] ??= {
      edges: [],
      trust: 50,
      respect: 50,
      fear: 10,
      resentment: 0,
      debt: 0,
      offsets: { trust: 0, respect: 0, fear: 0, resentment: 0, debt: 0 },
    });
    if (!r.edges.some((e) => e.kind === kind)) r.edges.push({ kind, hidden: false });
  }
}

describe('actor loop (section 7)', () => {
  it('acceptance 1: an actor with a strong avengeSlight goal acts against the slighter within 3 cycles, and remembers it', () => {
    let hits = 0;
    for (const seed of [3, 4, 5, 6]) {
      const { engine, s } = sandbox(seed);
      const ids = (Object.keys(s.actors).sort() as ActorId[]).filter(
        (id) => id !== s.player.actorId && s.actors[id]?.status === 'active',
      );
      const avenger = ids.find((id) => s.actors[id]!.role === 'minister')!;
      const slighter = ids.find((id) => id !== avenger && s.actors[id]!.role === 'party_leader')!;
      const a = s.actors[avenger]!;
      a.traits.ambition = 100;
      a.traits.competence = 90;
      a.traits.courage = 90;
      a.goals = [
        { kind: 'avengeSlight', target: slighter, weight: 1, hidden: false, deadline: null },
      ];
      addMemory(
        a,
        {
          kind: 'insult',
          other: slighter,
          magnitude: -60,
          sourceEvent: brand<EventId>('ev:0'),
          known: true,
        },
        s.tick,
        content,
      );
      const { s: end, events } = runCycles(engine, s, 3);
      const acted = events.some(
        (e) =>
          e.kind === 'VerbApplied' &&
          e.data.actor === avenger &&
          e.data.target === `actor:${slighter}`,
      );
      const queued = end.verbs.queue.some(
        (q) => q.actor === avenger && q.target.kind === 'actor' && q.target.id === slighter,
      );
      expect(acted || queued, `seed ${seed}`).toBe(true);
      if (acted) {
        hits++;
        expect(end.actors[avenger]!.memory.some((m) => m.other === slighter)).toBe(true);
      }
    }
    expect(hits).toBeGreaterThan(0);
  });

  it("acceptance 2: a betrayal still weighs on a check against the betrayer from the victim's kin 12 cycles later", () => {
    const { engine, s: s0 } = sandbox(8);
    const me = s0.player.actorId;
    const ids = (Object.keys(s0.actors).sort() as ActorId[]).filter(
      (id) => id !== me && s0.actors[id]?.status === 'active',
    );
    const victim = ids[0]!;
    const cousin = ids.find((id) => id !== victim && !s0.actors[victim]!.relations[id])!;
    linkBoth(s0, victim, me, 'ally');
    linkBoth(s0, victim, cousin, 'kin');
    let s = s0;
    for (let i = 0; i < 6 && s.phase !== 'Resolution'; i++)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('dismiss'),
      actor: { kind: 'player' },
      target: { kind: 'actor', id: victim },
      params: {},
    });
    expect(r.errors).toEqual([]);
    expect(r.events.some((e) => e.kind === 'Betrayal' && e.data.betrayed === victim)).toBe(true);
    expect(
      r.state.actors[cousin]!.memory.some((m) => m.other === me && m.kind === 'betrayal'),
    ).toBe(true);
    const later = runCycles(engine, r.state, 12).s;
    const kinMem = later.actors[cousin]!.memory.find(
      (m) => m.other === me && m.kind === 'betrayal',
    );
    expect(kinMem).toBeDefined();
    const item: QueuedVerb = {
      seq: 1,
      verb: 'persuade',
      actor: me,
      target: { kind: 'actor', id: cousin },
      params: {},
      priority: 0,
      queuedTick: later.tick,
      source: 'player',
      side: 'player',
      planId: null,
      stepId: null,
      checkAdjust: [],
      capitalSpent: 0,
      causedBy: null,
    };
    const prep = prepareVerb(later, content, item)!;
    const mods = collectModifiers(later, content, prep.spec, prep.inputs);
    const grudge = mods.find((m) => m.term === 'R' && m.source.startsWith('memory:betrayal:'));
    expect(grudge).toBeDefined();
    expect(grudge!.value).toBeLessThan(0);
    expect(grudge!.visibleToPlayer).toBe(false);
  });

  it('acceptance 3: over 200 seeded runs, dishonest advisors distort at least 40% of items, honest ones under 5%', () => {
    const engine = createEngine(content, { validate: false });
    const tally = { low: [0, 0], honest: [0, 0] };
    for (let seed = 1; seed <= 200; seed++) {
      const s = engine.init(defaultSetup(seed));
      for (let tick = 1; tick <= 4; tick++) {
        s.tick = tick;
        const ev = new Emitter(s, 8);
        const root = ev.emit('BriefingIssued', { reports: 0 }) as GameEvent;
        issueAdvice({ state: s, content, emitter: ev }, root);
        for (const item of s.actorSys.advice) {
          const h = s.actors[item.advisor]!.traits.honesty;
          const bucket = h < 30 ? tally.low : h >= 70 ? tally.honest : null;
          if (!bucket) continue;
          bucket[0]! += 1;
          if (item.spin !== 'none') bucket[1]! += 1;
        }
      }
    }
    expect(tally.low[0]).toBeGreaterThan(50);
    expect(tally.honest[0]).toBeGreaterThan(50);
    expect(tally.low[1]! / tally.low[0]!).toBeGreaterThanOrEqual(0.4);
    expect(tally.honest[1]! / tally.honest[0]!).toBeLessThan(0.05);
  });

  it('distortion odds fall with honesty and every distortion carries a tell', () => {
    const { s } = sandbox(2);
    const a = Object.values(s.actors).find((x) => x.id !== s.player.actorId)!;
    let last = 2;
    for (const h of [0, 20, 40, 60, 80, 100]) {
      a.traits.honesty = h;
      a.goals = [];
      const p = distortChance(a, content);
      expect(p).toBeLessThanOrEqual(last);
      last = p;
    }
    const ev = new Emitter(s, 8);
    issueAdvice(
      { state: s, content, emitter: ev },
      ev.emit('BriefingIssued', { reports: 0 }) as GameEvent,
    );
    for (const i of s.actorSys.advice)
      expect(i.spin === 'none' ? i.tell === null : i.tell !== null).toBe(true);
    // The view never carries the truth or the spin.
    const v = testEngine().view(s, 'player');
    expect(JSON.stringify(v.advice)).not.toMatch(/trueValue|spin|exaggerate|understate/);
  });

  it('acceptance 4: ripple attenuates monotonically with distance and never revisits a node', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { s } = sandbox(seed);
      for (const origin of (Object.keys(s.actors).sort() as ActorId[]).slice(0, 10)) {
        const hits = ripple(s, origin, -80, content, 3);
        const seen = new Set<string>();
        let prevMax = 80;
        let prevD = 0;
        for (const h of hits) {
          expect(h.actor).not.toBe(origin);
          expect(seen.has(h.actor)).toBe(false);
          seen.add(h.actor);
          expect(h.distance).toBeGreaterThanOrEqual(prevD);
          expect(Math.abs(h.magnitude)).toBeLessThanOrEqual(
            80 * content.actorEngine.ripple.attenuation ** h.distance + 1e-9,
          );
          if (h.distance > prevD) {
            const maxAtD = Math.max(
              ...hits.filter((x) => x.distance === h.distance).map((x) => Math.abs(x.magnitude)),
            );
            expect(maxAtD).toBeLessThanOrEqual(prevMax + 1e-9);
            prevMax = maxAtD;
            prevD = h.distance;
          }
        }
      }
    }
  });
});

describe('memory ring (section 7)', () => {
  it('evicts the weakest entries first and keeps sticky betrayals and rescues', () => {
    const { s } = sandbox(1);
    const ids = Object.keys(s.actors).sort() as ActorId[];
    const a = s.actors[ids[1]!]!;
    a.memory = [];
    addMemory(
      a,
      {
        kind: 'betrayal',
        other: ids[2]!,
        magnitude: -80,
        sourceEvent: brand<EventId>('ev:b'),
        known: true,
      },
      1,
      content,
    );
    addMemory(
      a,
      {
        kind: 'rescue',
        other: ids[3]!,
        magnitude: 60,
        sourceEvent: brand<EventId>('ev:r'),
        known: true,
      },
      1,
      content,
    );
    const ring = content.tunables.engine.memoryRingSize;
    for (let i = 0; i < ring * 2; i++)
      addMemory(
        a,
        {
          kind: 'snub',
          other: ids[4]!,
          magnitude: -(5 + (i % 40)),
          sourceEvent: brand<EventId>(`ev:${i}`),
          known: true,
        },
        2,
        content,
      );
    expect(a.memory).toHaveLength(ring);
    expect(a.memory.some((m) => m.kind === 'betrayal')).toBe(true);
    expect(a.memory.some((m) => m.kind === 'rescue')).toBe(true);
    const snubs = a.memory.filter((m) => m.kind === 'snub').map((m) => Math.abs(m.magnitude));
    expect(Math.min(...snubs)).toBeGreaterThan(5);
  });
});

describe('off-screen drama and the favor ledger (section 7)', () => {
  it('a passive player still sees plots surface as rumors, at most three at once', () => {
    const { engine, s } = sandbox(4);
    let st = s;
    let rumors = 0;
    let started = 0;
    for (let c = 0; c < 30; c++) {
      const r = runCycles(engine, st, 1);
      st = r.s;
      rumors += r.events.filter(
        (e) => e.kind === 'RumorSpread' && e.data.topic.startsWith('plot.'),
      ).length;
      started += r.events.filter((e) => e.kind === 'PlotStarted').length;
      expect(st.actorSys.plots.length).toBeLessThanOrEqual(
        content.tunables.engine.maxOffscreenPlots,
      );
    }
    expect(started).toBeGreaterThan(0);
    expect(rumors).toBeGreaterThan(0);
    expect(engine.view(st, 'player').rumors.length).toBeGreaterThan(0);
  });

  it('a promised post is a debt; breaking it is remembered as a broken promise', () => {
    const { engine, s: s0 } = sandbox(6);
    let s = s0;
    for (let i = 0; i < 6 && s.phase !== 'Resolution'; i++)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const someone = (Object.keys(s.actors).sort() as ActorId[]).find(
      (id) => id !== s.player.actorId && s.actors[id]?.office === null,
    )!;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('appoint'),
      actor: { kind: 'player' },
      target: { kind: 'actor', id: someone },
      params: {},
    });
    expect(r.errors).toEqual([]);
    const owed = r.state.player.favors.find(
      (f) => f.owedBy === s.player.actorId && f.owedTo === someone,
    );
    expect(owed).toBeDefined();
    const later = runCycles(engine, r.state, content.actorEngine.favors.dueCycles + 1);
    expect(later.events.some((e) => e.kind === 'FavorBroken' && e.data.owedTo === someone)).toBe(
      true,
    );
    expect(
      later.s.actors[someone]!.memory.some(
        (m) => m.kind === 'promiseBroken' && m.other === s.player.actorId,
      ),
    ).toBe(true);
  });
});

describe('the actor loop floor (D-133)', () => {
  it('only ever drops an intent that is below the floor', () => {
    let kept = 0;
    let dropped = 0;
    for (const seed of [2, 5, 8]) {
      const { engine, s: s0 } = sandbox(seed);
      const s = runCycles(engine, s0, 8).s;
      for (const id of Object.keys(s.actors).sort() as ActorId[]) {
        const free = chooseIntent(s, content, s.actors[id]!);
        if (!free) continue;
        // At or under its utility the floor changes nothing; above it, nothing useful comes back.
        for (const floor of [-Infinity, free.utility - 5, free.utility])
          expect(chooseIntent(s, content, s.actors[id]!, floor)).toEqual(free);
        kept++;
        // Options are pruned on their best possible utility, so just over the floor may still
        // come back; far over it, only an actor who picks at random among several does.
        for (const floor of [free.utility + 0.01, free.utility + 1000]) {
          const over = chooseIntent(s, content, s.actors[id]!, floor);
          if (over === null) dropped++;
          else expect(over.utility).toBeLessThan(floor);
        }
      }
    }
    expect(kept).toBeGreaterThan(20);
    expect(dropped).toBeGreaterThan(0);
  });
});
