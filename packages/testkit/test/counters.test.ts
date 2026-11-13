/**
 * Section 16 (M9 slice 2): counters. Test 1 (the habit bot: a leader who always deploys is read
 * by the army, and the army's counter raises its template's weight; a rotating leader stays
 * below 1.2x everywhere), test 3 (caps at Ruthless under adversarial inputs: stacked counters,
 * every view at the extremes), the three channels with labels, telegraphs, and Naive.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { describe, expect, it } from 'vitest';
import {
  adaptTerms,
  brand,
  cloneJson,
  counterUpkeep,
  emptyDossierView,
  eventCandidates,
  eventWeightFactor,
  npcBonus,
  observerKeys,
  viewQualifies,
  type Command,
  type GameEvent,
  type TargetRef,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();
const engine = testEngine();

type Adaptation = WorldState['difficulty']['adaptation'];

function world(adaptation: Adaptation = 'Ruthless', seed = 21): WorldState {
  const { state } = buildWorld({ seed });
  const s = cloneJson(state);
  s.difficulty.adaptation = adaptation;
  return s;
}

function topUp(s: WorldState): void {
  s.player.attention = s.player.attentionMax;
  const caps = s.player.capitalCaps as unknown as Record<string, number>;
  const caps2 = s.player.capitals as unknown as Record<string, number>;
  for (const k of Object.keys(caps2)) caps2[k] = caps[k] ?? caps2[k] ?? 0;
}

/**
 * Play `cycles` cycles; in each Agenda phase `pick` names one verb and target for the player.
 * Decisions take their first option. Returns the final state and every event.
 */
function play(
  s0: WorldState,
  cycles: number,
  pick: (s: WorldState, cycle: number) => { verb: string; target: TargetRef } | null,
): { s: WorldState; events: GameEvent[]; perCycle: WorldState[] } {
  let s = s0;
  const events: GameEvent[] = [];
  const perCycle: WorldState[] = [];
  const run = (cmd: Command): boolean => {
    const r = engine.dispatch(s, cmd);
    s = r.state;
    events.push(...r.events);
    return r.errors.length === 0;
  };
  for (let c = 0; c < cycles && s.phase !== 'GameOver'; c++) {
    const start = s.tick;
    let acted = false;
    let guard = 0;
    while (s.tick === start && s.phase !== 'GameOver' && guard++ < 20) {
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
    perCycle.push(s);
  }
  return { s, events, perCycle };
}

const regionOf = (s: WorldState): TargetRef => ({
  kind: 'region',
  id: Object.keys(s.nation.society.regions).sort()[0] as never,
});

const militaryKey = (s: WorldState): string => {
  const keys = observerKeys(s, { kind: 'faction', factionKind: 'military' });
  expect(keys.length).toBeGreaterThan(0);
  return keys[0] as string;
};

/** Every adaptive multiplier on every candidate template right now. */
const allFactors = (s: WorldState): number[] => eventCandidates(s, content).map((c) => c.adaptive);

describe('section 16 test 1: the habit bot', () => {
  it('always deploying: the army reads force > 45 within 8 cycles, and its weight >= 1.5x', () => {
    const { perCycle } = play(world('Ruthless'), 8, (s) => ({
      verb: 'deploy',
      target: regionOf(s),
    }));
    const last = perCycle[perCycle.length - 1] as WorldState;
    const key = militaryKey(last);
    const force = last.dossier.views[key]?.axes.force;
    expect(force?.value).toBeGreaterThan(45);
    expect(last.dossier.counters.active['price_in_the_army']).toBeDefined();
    const { factor, terms } = eventWeightFactor(last, content, 'officers_demand_autonomy');
    expect(factor).toBeGreaterThanOrEqual(1.5);
    expect(terms.map((t) => t.counter)).toEqual(['price_in_the_army']);
    // The candidate list carries it too, with the counter's label (the breakdown rule).
    const cand = eventCandidates(last, content).find(
      (c) => c.template.id === 'officers_demand_autonomy',
    );
    expect(cand?.adaptive).toBeGreaterThanOrEqual(1.5);
    expect(cand?.counters[0]?.label).toBe(content.strings['en']?.['counter.price_in_the_army']);
    // Within 8 cycles means it got there before the last one, not just at it.
    const firstAt = perCycle.findIndex((x) => (x.dossier.views[key]?.axes.force.value ?? 0) > 45);
    expect(firstAt).toBeGreaterThanOrEqual(0);
    expect(firstAt).toBeLessThan(8);
  });

  it('a rotating strategy keeps every multiplier below 1.2x', () => {
    const rota: ((s: WorldState) => { verb: string; target: TargetRef })[] = [
      (s) => ({ verb: 'deploy', target: regionOf(s) }),
      () => ({ verb: 'persuade', target: { kind: 'public', id: 'public' as never } }),
      () => ({ verb: 'declare', target: { kind: 'public', id: 'public' as never } }),
      () => ({ verb: 'investigate', target: { kind: 'institution', id: 'bureaucracy' as never } }),
      () => ({ verb: 'audit', target: { kind: 'institution', id: 'bureaucracy' as never } }),
    ];
    const { perCycle, events } = play(world('Ruthless'), 16, (s, c) => rota[c % rota.length]!(s));
    // The bot really acted: every verb of the rotation resolved.
    const done = new Set(
      events.flatMap((e) =>
        e.kind === 'CheckResolved' && e.data.actor === perCycle[0]?.player.actorId
          ? [e.data.kind]
          : [],
      ),
    );
    for (const v of ['deploy', 'persuade', 'declare', 'investigate', 'audit'])
      expect(done.has(v)).toBe(true);
    for (const x of perCycle) for (const f of allFactors(x)) expect(f).toBeLessThan(1.2);
  });
});

/** Adversarial content: every counter duplicated with huge channels, all on every check. */
function adversarial(): ContentBundle {
  const c = cloneJson(content) as ContentBundle;
  const extra = c.counters.flatMap((k, i) =>
    [0, 1, 2].map((j) => ({
      ...k,
      id: `${k.id}_x${i}_${j}`,
      channels: [
        ...k.channels.map((ch) =>
          ch.type === 'eventWeight'
            ? { ...ch, multiplier: 9 }
            : ch.type === 'npcAction'
              ? { ...ch, utilityBonus: 50 }
              : { ...ch, value: -40 },
        ),
        { type: 'checkModifier' as const, tags: [], verbs: [], value: -25 },
      ],
    })),
  );
  return { ...c, counters: [...c.counters, ...extra] };
}

/** Every view at the extreme each counter wants, with full confidence. */
function believeEverything(s: WorldState, C: ContentBundle): void {
  for (const k of C.counters)
    for (const key of observerKeys(s, k.observer)) {
      const v = key === 'public' ? s.dossier.public : (s.dossier.views[key] ??= emptyDossierView());
      v.axes[k.when.axis] = {
        value: k.when.gte !== undefined ? 100 : -100,
        confidence: 1,
        lastSeenTick: s.tick,
      };
    }
}

describe('section 16 test 3: caps at Ruthless', () => {
  it('A_adapt on any single check never exceeds 12; event weights never exceed 2.2x', () => {
    const C = adversarial();
    const s = world('Ruthless');
    believeEverything(s, C);
    counterUpkeep(s, C, null, null);
    // Every counter whose observer exists and holds the belief is on (opposite beliefs on one
    // observer and axis cannot both hold, and some observers do not exist in every world).
    const supported = C.counters.filter((k) =>
      observerKeys(s, k.observer).some((key) =>
        viewQualifies(key === 'public' ? s.dossier.public : s.dossier.views[key], k.when),
      ),
    );
    expect(supported.length).toBeGreaterThan(C.counters.length / 2);
    expect(Object.keys(s.dossier.counters.active).sort()).toEqual(
      supported.map((k) => k.id).sort(),
    );
    for (const t of C.events) expect(eventWeightFactor(s, C, t.id).factor).toBeLessThanOrEqual(2.2);
    for (const v of C.verbs) {
      const total = adaptTerms(s, C, v.id, v.tags).reduce((n, x) => n + x.value, 0);
      expect(total).toBeGreaterThanOrEqual(-12);
    }
    for (const kind of ['bluff', 'threat']) {
      const total = adaptTerms(s, C, `negotiation.${kind}`, [kind, 'negotiate']).reduce(
        (n, x) => n + x.value,
        0,
      );
      expect(total).toBeGreaterThanOrEqual(-12);
    }
    // NPC utility is capped too (CLAUDE.md: all three channels).
    for (const id of Object.keys(s.actors).sort())
      expect(
        npcBonus(s, C, id as never, 'pressure', { kind: 'actor', id: s.player.actorId }).bonus,
      ).toBeLessThanOrEqual(C.dossier.caps['Ruthless']!.npcBonus);
  });

  it('holds over real play: every resolved check keeps its A terms within the cap', () => {
    // The live engine runs the shipped content: every view at its extreme, checked through
    // the breakdowns of the checks that actually resolve.
    const s0 = world('Ruthless', 33);
    believeEverything(s0, content);
    counterUpkeep(s0, content, null, null);
    const verbs = ['deploy', 'bribe', 'legislate', 'pressure', 'persuade', 'delay'];
    const { events } = play(s0, 6, (s, c) => {
      const verb = verbs[c % verbs.length] as string;
      const def = content.verbs.find((v) => v.id === verb)!;
      const target: TargetRef = def.targets.includes('region')
        ? regionOf(s)
        : def.targets.includes('public')
          ? { kind: 'public', id: 'public' as never }
          : def.targets.includes('faction')
            ? { kind: 'faction', id: Object.keys(s.factions).sort()[0] as never }
            : { kind: 'party', id: Object.keys(s.parties).sort()[0] as never };
      return { verb, target };
    });
    const checks = events.filter((e) => e.kind === 'CheckResolved');
    expect(checks.length).toBeGreaterThan(0);
    let sawCounter = false;
    for (const e of checks) {
      if (e.kind !== 'CheckResolved') continue;
      const A = e.data.modifiers.filter((m) => m.term === 'A');
      if (A.some((m) => m.source.startsWith('counter:'))) sawCounter = true;
      expect(A.reduce((n, m) => n + m.value, 0)).toBeGreaterThanOrEqual(-12);
    }
    expect(sawCounter).toBe(true);
  });
});

describe('counters: channels, labels, telegraphs, the dial', () => {
  it('a counter switching on sends its telegraph to the press, once', () => {
    const s = world('Ruthless');
    const key = militaryKey(s);
    const v = (s.dossier.views[key] = emptyDossierView());
    v.axes.force = { value: 80, confidence: 0.9, lastSeenTick: 0 };
    const { events } = play(s, 2, () => null);
    const tele = events.filter(
      (e) =>
        e.kind === 'SystemicEvent' &&
        e.data.template === 'analysts_force_reflex' &&
        e.data.source === 'counter:price_in_the_army',
    );
    expect(tele.length).toBe(1);
  });

  it('check modifiers carry the counter label and are logged when they land', () => {
    const s = world('Ruthless');
    for (const key of observerKeys(s, { kind: 'party', role: 'opposition' })) {
      const v = (s.dossier.views[key] = emptyDossierView());
      v.axes.speed = { value: 90, confidence: 1, lastSeenTick: 0 };
    }
    counterUpkeep(s, content, null, null);
    const terms = adaptTerms(s, content, 'delay', ['delay', 'procedural']);
    expect(terms.map((t) => t.source)).toContain('counter:stall_the_last_minute_bills');
    expect(terms.find((t) => t.source === 'counter:stall_the_last_minute_bills')?.label).toBe(
      'They stall because you rush bills',
    );
    // Not on an unrelated verb.
    expect(
      adaptTerms(s, content, 'deploy', ['deploy', 'force', 'coercive']).some(
        (t) => t.source === 'counter:stall_the_last_minute_bills',
      ),
    ).toBe(false);
  });

  it('NPC bonuses go only to the observer’s own people, aimed at the player', () => {
    const s = world('Ruthless');
    const key = militaryKey(s);
    const v = (s.dossier.views[key] = emptyDossierView());
    v.axes.force = { value: 80, confidence: 0.9, lastSeenTick: 0 };
    s.nation.society.unrest = 70;
    counterUpkeep(s, content, null, null);
    const fid = key.slice('faction:'.length);
    const ids = Object.keys(s.actors).sort();
    const member = ids.find((id) => s.actors[id as never]?.factionId === fid);
    const outsider = ids.find(
      (id) => id !== s.player.actorId && s.actors[id as never]?.factionId !== fid,
    );
    expect(member).toBeDefined();
    const atPlayer: TargetRef = { kind: 'actor', id: s.player.actorId };
    expect(npcBonus(s, content, member as never, 'pressure', atPlayer).bonus).toBe(6);
    expect(npcBonus(s, content, outsider as never, 'pressure', atPlayer).bonus).toBe(0);
    // The trigger: calm streets, no bonus.
    s.nation.society.unrest = 20;
    expect(npcBonus(s, content, member as never, 'pressure', atPlayer).bonus).toBe(0);
  });

  it('the dial scales every channel; Naive never adapts', () => {
    const make = (a: Adaptation): WorldState => {
      const s = world(a);
      believeEverything(s, content);
      counterUpkeep(s, content, null, null);
      return s;
    };
    const naive = make('Naive');
    expect(Object.keys(naive.dossier.counters.active)).toEqual([]);
    expect(allFactors(naive).every((f) => f === 1)).toBe(true);
    const obs = make('Observant');
    const ruth = make('Ruthless');
    const fo = eventWeightFactor(obs, content, 'officers_demand_autonomy').factor;
    const fr = eventWeightFactor(ruth, content, 'officers_demand_autonomy').factor;
    expect(fo).toBeCloseTo(1.3, 6); // 1 + 0.6 x 0.5
    expect(fr).toBeCloseTo(1.6, 6);
    // Observant caps at 1.5x even where Ruthless would go to 2.0x.
    expect(eventWeightFactor(obs, content, 'bond_vigilantes').factor).toBeLessThanOrEqual(1.5);
  });
});
