/**
 * Headless run helpers shared by sim:run, sim:soak, and replay:record.
 */
import {
  createEngine,
  recordReplay,
  stateHash,
  validateState,
  type Engine,
  type GameEvent,
  type ReplayFile,
  type Violation,
  type WorldState,
} from '@mandate/core';
import type { ContentBundle } from '@mandate/content/schema';
import { defaultSetup, loadContent, makeBot } from '@mandate/testkit';

/** Safety cap on commands per cycle (a stuck phase machine fails loudly instead of looping). */
export const MAX_COMMANDS_PER_CYCLE = 50;

export interface CycleSummary {
  tick: number;
  term: number;
  phase: string;
  attention: number;
  capitalPublic: number;
  capitalElite: number;
  approvalShown: number | null;
  flags: number;
  events: number;
}

export interface RunResult {
  seed: number;
  finalState: WorldState;
  finalHash: string;
  cycles: CycleSummary[];
  violations: Violation[];
  stuck: boolean;
  error: string | null;
  replay: ReplayFile;
  events: number;
  /** Scenario defs started in this run, sorted, each once (M10 slice 7 coverage, D-122). */
  scenariosStarted: string[];
}

export interface RunOptions {
  seed: number;
  cycles: number;
  bot: string;
  /** Validate invariants inside the engine after every dispatch (throws on failure). */
  validateEachDispatch: boolean;
  roundTripEachDispatch: boolean;
  /** M9: the difficulty tier and adaptation setting (default Statesman, Observant). */
  tier?: WorldState['difficulty']['tier'];
  adaptation?: WorldState['difficulty']['adaptation'];
  /** M10 slice 6b: a constitution preset in place of the template's. */
  constitution?: string | null;
  /** M11 slice 4e (D-131): a nation template other than the default. */
  nation?: string | null;
  /** M11 slice 5 (D-132): a scenario pack (it picks the nation and constitution). */
  pack?: string | null;
  /** M11 slice 6a: called with the world after each full cycle, the last one included. */
  onCycle?: (state: WorldState) => void;
}

/** Fail early, with the list of valid ids, when a setup flag names something content lacks. */
export function checkSetupIds(
  content: ContentBundle,
  ids: { nation?: string | null; pack?: string | null; constitution?: string | null },
): void {
  const known: [string, string | null | undefined, string[]][] = [
    ['nation', ids.nation, content.nations.map((n) => n.id)],
    ['pack', ids.pack, content.packs.map((p) => p.id)],
    ['constitution', ids.constitution, content.constitutions.map((c) => c.id)],
  ];
  for (const [flag, id, valid] of known)
    if (id && !valid.includes(id))
      throw new Error(`--${flag} "${id}" is unknown (valid: ${[...valid].sort().join(', ')})`);
}

export function makeEngine(
  opts: Pick<RunOptions, 'validateEachDispatch' | 'roundTripEachDispatch'>,
): Engine {
  return createEngine(loadContent(), {
    validate: opts.validateEachDispatch,
    validateRoundTrip: opts.roundTripEachDispatch,
  });
}

/** Play `cycles` full cycles (or until GameOver) with a bot, recording a replay. */
export function runGame(engine: Engine, opts: RunOptions): RunResult {
  const base = defaultSetup(opts.seed, {
    constitutionId: opts.constitution ?? null,
    ...(opts.nation ? { templateId: opts.nation } : {}),
    ...(opts.pack ? { packId: opts.pack } : {}),
  });
  const rec = recordReplay(engine, {
    ...base,
    difficulty: {
      ...base.difficulty,
      ...(opts.tier ? { tier: opts.tier } : {}),
      ...(opts.adaptation ? { adaptation: opts.adaptation } : {}),
    },
  });
  const bot = makeBot(opts.bot, opts.seed);
  const cycles: CycleSummary[] = [];
  let events = 0;
  const started = new Set<string>();
  const note = (evs: readonly GameEvent[]): void => {
    for (const e of evs) if (e.kind === 'ScenarioStarted') started.add(e.data.def);
  };
  let stuck = false;
  let error: string | null = null;
  const startTick = rec.state.tick;
  const isOver = (): boolean => rec.state.phase === 'GameOver';
  try {
    while (rec.state.phase !== 'GameOver' && rec.state.tick < startTick + opts.cycles) {
      const tickAtStart = rec.state.tick;
      let n = 0;
      while (rec.state.tick === tickAtStart && !isOver()) {
        const view = engine.view(rec.state, 'player');
        // The Oracle bot alone may read the truth (section 20); every other bot ignores it.
        const r = rec.dispatch(bot.choose(view, rec.state, engine.content));
        events += r.events.length;
        note(r.events);
        if (r.errors.length > 0) {
          // A rejected command is legal feedback; fall back to advancing.
          const r2 = rec.dispatch({ t: 'AdvancePhase' });
          events += r2.events.length;
          note(r2.events);
        }
        if (++n > MAX_COMMANDS_PER_CYCLE) {
          stuck = true;
          break;
        }
      }
      if (stuck) break;
      const v = engine.view(rec.state, 'player');
      cycles.push({
        tick: tickAtStart,
        term: v.term,
        phase: rec.state.phase,
        attention: rec.state.player.attention,
        capitalPublic: rec.state.player.capitals.public,
        capitalElite: rec.state.player.capitals.elite,
        approvalShown: v.nation.telemetry['society.approval']?.shown ?? null,
        flags: Object.keys(rec.state.flags.byId).length,
        events,
      });
      opts.onCycle?.(rec.state);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const finalState = rec.state;
  return {
    seed: opts.seed,
    finalState,
    finalHash: stateHash(finalState),
    cycles,
    violations: validateState(finalState),
    stuck,
    error,
    replay: rec.finish(),
    events,
    scenariosStarted: [...started].sort(),
  };
}
