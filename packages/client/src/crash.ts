/**
 * When the game fails (section 19, D-142): one crash report on this computer, then a screen that
 * says so and offers the last save. Every source ends here, once: an engine error, a screen that
 * cannot be drawn (CrashGuard), an uncaught error, and a promise nobody handled. A save that could
 * not be written is not a crash; it keeps its own message.
 */
import type { CrashReport } from '@mandate/core';
import { BUILD_ID } from './build-id';
import type { EventLog } from './event-log';
import { log, scrub, stamp } from './log';
import { content, type GameSession } from './session';
import { device, StorageError } from './storage';

const CRASHES = 'crash/';
const REPORTS_KEPT = 5;
const LOG_LINES = 200;

/** The run on screen, for the report and for loading its last save. */
export const live: {
  session: GameSession | null;
  runId: string | null;
  events: EventLog | null;
} = { session: null, runId: null, events: null };

export interface Crash {
  /** The report's name on the device, or null when it is not kept (the dev browser). */
  file: string | null;
  text: string;
  report: CrashReport;
  runId: string | null;
}

/** Everything needed to play the failure again. Never throws: a part that fails is left out. */
export function buildReport(
  error: unknown,
  source: CrashReport['source'],
  session: GameSession | null = live.session,
  at = new Date(),
): CrashReport {
  const e = error instanceof Error ? error : new Error(String(error));
  const part = <T>(get: () => T): T | null => {
    try {
      return get();
    } catch {
      return null;
    }
  };
  const during = part(() => session?.during ?? null);
  return {
    format: 'mandate-crash',
    v: 1,
    build: BUILD_ID,
    rulesHash: content.rulesHash,
    at: at.toISOString(),
    source: during ? 'engine' : source,
    error: { name: e.name, message: scrub(e.message), stack: e.stack ? scrub(e.stack) : null },
    during,
    run: part(() => session?.record() ?? null),
    save: part(() => session?.save() ?? null),
    settings: device().profile.settings,
    log: log.last(LOG_LINES),
  };
}

/** Browser notices that arrive as errors and mean nothing. */
const NOISE = /^ResizeObserver loop/;

let current: Crash | null = null;
let show: (c: Crash) => void = () => undefined;

export function crash(error: unknown, source: CrashReport['source']): void {
  // The first error is the cause; what follows it is debris.
  if (current) return;
  const report = buildReport(error, source);
  const text = JSON.stringify(report);
  const file = kept ? `${CRASHES}${stamp(new Date(report.at))}.json` : null;
  current = { file, text, report, runId: live.runId };
  log.write('error', { source: report.source, ...report.error, file }, 'error');
  if (file) void keep(file, text);
  try {
    show(current);
  } catch {
    showFallback();
  }
}

/** The player has left the crash screen. */
export function recovered(): void {
  current = null;
}

/** Straight to the device, not through the queue: a stuck save must not hold the report back. */
async function keep(file: string, text: string): Promise<void> {
  const { backend } = device();
  try {
    await backend.write(file, text);
    const all = (await backend.list(CRASHES)).filter((f) => f.endsWith('.json'));
    for (const f of all.slice(0, Math.max(0, all.length - REPORTS_KEPT))) await backend.remove(f);
  } catch {
    log.write('storage', { crashReport: 'not written' }, 'error');
  }
}

/** The message in index.html: no Preact and no strings from the bundle. */
export function showFallback(): void {
  document.getElementById('app')?.remove();
  document.getElementById('fallback')?.classList.add('now');
}

let kept = false;

/** Catch what nobody else does. `keepFiles` is off in the dev browser, whose store is small. */
export function installCrashHandler(opts: { keepFiles: boolean; show: (c: Crash) => void }): void {
  kept = opts.keepFiles;
  show = opts.show;
  window.addEventListener('error', (e) => {
    if (!e.error && NOISE.test(e.message)) return;
    crash(e.error ?? e.message, 'window');
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (e.reason instanceof StorageError) device().report(e.reason);
    else crash(e.reason, 'promise');
  });
}
