/**
 * Crash reports (section 19, D-142): what a failed game leaves behind, and playing it again. Pure:
 * the client writes the file and `pnpm crash:replay` reads it.
 */
import type { Command } from '../engine/commands';
import type { RunTally } from '../report/run-report';
import type { NewGameSetup } from '../state/generate';
import type { TargetRef, WorldState } from '../state/types';
import type { ReplayEngine } from './index';

/** How a run came to be: enough to play it again from the first cycle. */
export interface RunRecord {
  v: 1;
  /** Null when the run was loaded from a save that had no record beside it. */
  setup: NewGameSetup | null;
  /** Every accepted command, from the start of the run (or from the load, without a setup). */
  commands: Command[];
  /** The Run Report's totals so far (D-143); older records lack them. */
  tally?: RunTally;
}

/** What the engine was asked when it failed. */
export type EngineCall =
  | { op: 'dispatch'; cmd: Command }
  | { op: 'view' }
  | { op: 'odds'; verb: string; target: TargetRef };

export interface CrashReport {
  format: 'mandate-crash';
  v: 1;
  build: string;
  rulesHash: string;
  /** ISO time, UTC. */
  at: string;
  source: 'engine' | 'screen' | 'window' | 'promise';
  error: { name: string; message: string; stack: string | null };
  during: EngineCall | null;
  run: RunRecord | null;
  /** The last good state, as save text. */
  save: string | null;
  settings: unknown;
  log: unknown[];
}

/** The engine surface a reproduction needs. */
export interface CrashEngine extends ReplayEngine {
  view(state: WorldState, observer: 'player'): unknown;
  odds(state: WorldState, verb: string, target: TargetRef): unknown;
}

export type CrashOutcome =
  /** The same error, by name and message. */
  | { result: 'same' }
  | { result: 'other'; error: string }
  /** It ran without an error. */
  | { result: 'none' }
  /** There is nothing to run: the report lacks it. */
  | { result: 'skipped'; why: string };

function ask(engine: CrashEngine, state: WorldState, call: EngineCall | null): void {
  if (call?.op === 'dispatch') engine.dispatch(state, call.cmd);
  else if (call?.op === 'odds') engine.odds(state, call.verb, call.target);
  else engine.view(state, 'player');
}

function outcomeOf(report: CrashReport, run: () => void): CrashOutcome {
  try {
    run();
    return { result: 'none' };
  } catch (e) {
    const name = e instanceof Error ? e.name : 'Error';
    const message = e instanceof Error ? e.message : String(e);
    return name === report.error.name && message === report.error.message
      ? { result: 'same' }
      : { result: 'other', error: `${name}: ${message}` };
  }
}

/**
 * Do again what failed, twice over: on the last good state, and by playing the whole run. The
 * first is enough to debug; the second shows how the run got there.
 */
export function reproduceCrash(
  engine: CrashEngine,
  report: CrashReport,
  /** The last good state, read from `report.save` by the caller. */
  state: WorldState | null,
): { fromState: CrashOutcome; fromStart: CrashOutcome } {
  const { run, during } = report;
  const fromState: CrashOutcome = state
    ? outcomeOf(report, () => ask(engine, state, during))
    : { result: 'skipped', why: 'the report has no state' };
  const setup = run?.setup;
  if (!run || !setup)
    return {
      fromState,
      fromStart: { result: 'skipped', why: 'the report does not reach back to the first cycle' },
    };
  const fromStart = outcomeOf(report, () => {
    let at = engine.init(setup);
    for (const cmd of run.commands) at = engine.dispatch(at, cmd).state;
    ask(engine, at, during);
  });
  return { fromState, fromStart };
}
