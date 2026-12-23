/**
 * The Run Report (section 19, D-143): what a run was, for a tester to send and a soak to add up.
 * The state keeps only its last events, so a recorder follows the run and keeps small totals.
 * They are plain JSON, stored beside every save, so a loaded run goes on counting. Pure.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Command } from '../engine/commands';
import type { GameEvent } from '../engine/events';
import { cycleInTerm, termOf } from '../engine/phases';
import { roundTo } from '../math';
import { buildPostMortem } from '../scenarios/postmortem';
import type { NewGameSetup } from '../state/generate';
import type { WorldState } from '../state/types';
import { parseTargetKey } from '../verbs/targets';
import { CLOCK, CLOCK_ROOTS, isDeclared, subjectsOf } from './causes';

export interface RunReport {
  format: 'mandate-run-report';
  v: 1;
  build: string;
  rulesHash: string;
  /** False when the run was loaded from a save without totals: the counts start there. */
  complete: boolean;
  setup: {
    seed: number;
    tier: string;
    adaptation: string;
    nation: string;
    constitution: string;
    pack: string | null;
  };
  end: { cause: string | null; tick: number; term: number; cycle: number };
  /** True values at the end of every cycle. */
  cycles: CycleRow[];
  scenarios: { def: string; outcome: string | null }[];
  /** The adaptive counters that fired most. */
  counters: { id: string; fired: number }[];
  quotas: { term: number; missed: string[]; strikes: number }[];
  fafo: FafoNumbers;
}

export interface CycleRow {
  tick: number;
  metrics: Record<string, number>;
}

/** Section 1A, "is it FAFO?", in numbers. */
export interface FafoNumbers {
  /** Share of cycles in which you did something you had not done in that situation before. */
  novelActionRate: number;
  /** The same over the first three cycles, which is where section 1A sets its target. */
  novelActionRateEarly: number;
  /** The end of the run taught something. */
  learningYield: boolean;
  /** Events nothing explains, and their kinds. Must be 0. */
  unexplainedOutcomes: number;
  unexplained: Record<string, number>;
  /** A probe of your own by the sixth cycle. */
  probeUsedByCycle6: boolean;
  /** Three failures in a row with the same verb on the same sort of target. */
  repeatFailures: number;
}

/** The recorder's totals: plain JSON. */
export interface RunTally {
  v: 1;
  complete: boolean;
  startTick: number;
  cycles: CycleRow[];
  /** Highest event number seen. */
  lastEvent: number;
  /** Event numbers of the clock, and of events nothing explains. */
  clock: number[];
  dark: number[];
  unexplained: Record<string, number>;
  /** Subjects seen so far (a bill, a plot, a crisis). */
  subjects: string[];
  /** Situations the player has acted in: verb, target kind, phase, crisis or not. */
  situations: string[];
  /** Ticks with an act in a new situation. */
  novelTicks: number[];
  probed: boolean;
  /** Failures in a row: by verb, sort of target, crisis or not. */
  streaks: Record<string, number>;
  repeatFailures: number;
}

const EARLY_CYCLES = 3;
const PROBE_BY_CYCLE = 6;
const REPEATS = 3;
const TOP_COUNTERS = 10;
const FAILED: ReadonlySet<string> = new Set(['failure', 'critical_failure']);

const eventNumber = (id: string): number => Number(id.slice(id.indexOf(':') + 1));

function metricsOf(s: WorldState): Record<string, number> {
  const out: Record<string, number> = {};
  const take = (group: string, from: object): void => {
    for (const [k, v] of Object.entries(from))
      if (typeof v === 'number' && Number.isFinite(v)) out[`${group}.${k}`] = roundTo(v, 2);
  };
  take('econ', s.nation.econ);
  take('society', s.nation.society);
  take('security', s.nation.security);
  take('officers', s.nation.military.officerCorps);
  take('capital', s.player.capitals);
  return out;
}

const inCrisis = (s: WorldState): boolean => s.butterfly.scenarios.some((x) => x.outcome === null);

/** What sort of target: an actor by archetype, anything else by kind. */
function sortOf(s: WorldState, key: string): string {
  const t = parseTargetKey(key);
  if (!t) return key;
  if (t.kind !== 'actor') return t.kind;
  const actor = (s.actors as Record<string, { archetype: string } | undefined>)[String(t.id)];
  return `actor:${actor?.archetype ?? '?'}`;
}

/** What was already under way when the run began (a scenario pack can start in a crisis). */
function startSubjects(s: WorldState): string[] {
  return [
    ...s.butterfly.scenarios.map((x) => `scenario:${x.id}`),
    ...[...s.laws.pipeline, ...s.laws.enacted].map((x) => `billId:${x.id}`),
  ];
}

export class RunRecorder {
  private readonly t: RunTally;
  private readonly clock: Set<number>;
  private readonly dark: Set<number>;
  private readonly subjects: Set<string>;
  private readonly situations: Set<string>;
  private readonly probes: ReadonlySet<string>;

  constructor(
    private readonly content: ContentBundle,
    from: { state: WorldState; tally: RunTally | null; fresh: boolean },
  ) {
    this.t = from.tally
      ? (JSON.parse(JSON.stringify(from.tally)) as RunTally)
      : {
          v: 1,
          complete: from.fresh,
          startTick: from.state.tick,
          cycles: [],
          lastEvent: from.state.log.nextSeq - 1,
          clock: [],
          dark: [],
          unexplained: {},
          subjects: startSubjects(from.state),
          situations: [],
          novelTicks: [],
          probed: false,
          streaks: {},
          repeatFailures: 0,
        };
    this.clock = new Set(this.t.clock);
    this.dark = new Set(this.t.dark);
    this.subjects = new Set(this.t.subjects);
    this.situations = new Set(this.t.situations);
    this.probes = new Set(content.verbs.filter((v) => v.tags.includes('probe')).map((v) => v.id));
  }

  tally(): RunTally {
    return {
      ...this.t,
      clock: [...this.clock],
      dark: [...this.dark],
      subjects: [...this.subjects],
      situations: [...this.situations],
    };
  }

  /** One accepted command: the state before it, what it caused, and the state after. */
  note(before: WorldState, cmd: Command, events: readonly GameEvent[], after: WorldState): void {
    if (after.tick !== before.tick)
      this.t.cycles.push({ tick: before.tick, metrics: metricsOf(before) });
    for (const ev of events) {
      this.explain(ev, cmd);
      if (ev.kind === 'VerbQueued' && ev.data.source === 'player') this.act(before, ev.data);
      if (ev.kind === 'VerbApplied' && ev.data.side === 'player') this.outcome(before, ev.data);
    }
  }

  private explain(ev: GameEvent, cmd: Command): void {
    const id = eventNumber(ev.id);
    const parent = ev.causedBy === null ? null : eventNumber(ev.causedBy);
    let ok: boolean;
    if (CLOCK.has(ev.kind)) {
      this.clock.add(id);
      ok = parent !== null || CLOCK_ROOTS.has(ev.kind);
    } else if (parent === null)
      // What the player's own command did needs no other cause. The clock is no such command.
      ok = cmd.t !== 'AdvancePhase';
    // A cause that was never emitted explains nothing.
    else if (parent > this.t.lastEvent) ok = false;
    else if (!this.clock.has(parent) && !this.dark.has(parent)) ok = true;
    else ok = isDeclared(ev, (subject) => this.subjects.has(subject));
    if (!ok) {
      this.dark.add(id);
      this.t.unexplained[ev.kind] = (this.t.unexplained[ev.kind] ?? 0) + 1;
    }
    for (const subject of subjectsOf(ev)) this.subjects.add(subject);
    if (id > this.t.lastEvent) this.t.lastEvent = id;
  }

  private act(s: WorldState, d: { verb: string; target: string }): void {
    if (this.probes.has(d.verb) && s.tick - this.t.startTick < PROBE_BY_CYCLE) this.t.probed = true;
    const kind = d.target.split(':')[0] ?? d.target;
    const situation = `${d.verb}|${kind}|${s.phase}|${inCrisis(s) ? 'crisis' : 'calm'}`;
    if (this.situations.has(situation)) return;
    this.situations.add(situation);
    if (this.t.novelTicks.at(-1) !== s.tick) this.t.novelTicks.push(s.tick);
  }

  private outcome(s: WorldState, d: { verb: string; target: string; tier: string }): void {
    const key = `${d.verb}|${sortOf(s, d.target)}|${inCrisis(s) ? 'crisis' : 'calm'}`;
    if (!FAILED.has(d.tier)) {
      if (key in this.t.streaks) this.t.streaks[key] = 0;
      return;
    }
    const n = (this.t.streaks[key] ?? 0) + 1;
    this.t.streaks[key] = n % REPEATS;
    if (n === REPEATS) this.t.repeatFailures += 1;
  }

  report(s: WorldState, setup: NewGameSetup | null, build: string): RunReport {
    const t = this.t;
    const post = buildPostMortem(s, this.content);
    const played = Math.max(1, s.tick - t.startTick + 1);
    const early = Math.min(EARLY_CYCLES, played);
    const total = Object.values(t.unexplained).reduce((a, n) => a + n, 0);
    return {
      format: 'mandate-run-report',
      v: 1,
      build,
      rulesHash: this.content.rulesHash,
      complete: t.complete,
      setup: {
        seed: setup?.seed ?? s.seed,
        tier: s.difficulty.tier,
        adaptation: s.difficulty.adaptation,
        nation: s.templateId,
        constitution: s.constitution.id,
        pack: s.packId,
      },
      end: {
        cause: s.gameOver?.cause ?? null,
        tick: s.tick,
        term: termOf(s.tick, this.content.tunables.engine.cyclesPerTerm),
        cycle: cycleInTerm(s.tick, this.content.tunables.engine.cyclesPerTerm),
      },
      cycles: [...t.cycles, { tick: s.tick, metrics: metricsOf(s) }],
      scenarios: post.scenarios.map(({ def, outcome }) => ({ def, outcome })),
      counters: post.counters
        .map(({ id, fired }) => ({ id, fired }))
        .filter((c) => c.fired > 0)
        .sort((a, b) => b.fired - a.fired || (a.id < b.id ? -1 : 1))
        .slice(0, TOP_COUNTERS),
      quotas: s.pressure.quota.history.map(({ term, missed, strikes }) => ({
        term,
        missed: [...missed],
        strikes,
      })),
      fafo: {
        novelActionRate: roundTo(t.novelTicks.length / played, 3),
        novelActionRateEarly: roundTo(
          t.novelTicks.filter((x) => x - t.startTick < EARLY_CYCLES).length / early,
          3,
        ),
        learningYield: post.knowledgeUnlocked.length > 0,
        unexplainedOutcomes: total,
        unexplained: { ...t.unexplained },
        probeUsedByCycle6: t.probed,
        repeatFailures: t.repeatFailures,
      },
    };
  }
}
