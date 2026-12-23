/**
 * GameSession: the only place the client holds simulation state. The state is opaque here;
 * UI code receives `FoggedView` and sends `Command`s (section 3). No game rules live here.
 */
import bundleJson from '@mandate/content/bundle.json';
import type { ContentBundle } from '@mandate/content/schema';
import {
  createEngine,
  deserializeSave,
  SaveError,
  dossierInspector,
  fillText,
  renderDeep,
  RunRecorder,
  serializeSave,
  type Command,
  type CommandError,
  type Engine,
  type EngineCall,
  type FoggedView,
  type DossierInspector,
  type GameEvent,
  type KnowledgeBase,
  type NewGameSetup,
  type OddsPreview,
  type RunRecord,
  type RunReport,
  type TargetRef,
} from '@mandate/core';
import { BUILD_ID } from './build-id';
import { pseudoLocalize } from './pseudo';
import { isQuiet, QUIET_SKIP_CAP } from './quiet';

export const content = bundleJson as unknown as ContentBundle;

/** Opaque handle type: derived from the engine, never named in UI code. */
type OpaqueState = ReturnType<Engine['init']>;

/** How a run starts (M9): the seed, the difficulty, and what earlier runs taught you. */
export interface RunOptions {
  seed: number;
  tier?: 'Observer' | 'Statesman' | 'Realpolitik' | 'Day50';
  adaptation?: 'Naive' | 'Observant' | 'Ruthless' | 'Paranoid';
  knowledge?: KnowledgeBase | null;
  /** D-123: a constitution preset id, or null for the nation's own. */
  constitutionId?: string | null;
  /** D-131: the nation template; the default (first) one when absent. */
  templateId?: string | null;
  /** D-132: a scenario pack (it picks the nation and constitution). */
  packId?: string | null;
}

/** A run started from a save, with anything the loader wants the player to know. */
export interface LoadedRun {
  session: GameSession;
  warnings: string[];
}

export interface SessionSnapshot {
  view: FoggedView;
  lastEvents: GameEvent[];
  lastErrors: CommandError[];
}

export class GameSession {
  private readonly engine: Engine;
  private state: OpaqueState;
  private lastEvents: GameEvent[] = [];
  private lastErrors: CommandError[] = [];
  /** Odds previews for the current state, shared by the map, wheel and drawer (D-109). */
  private oddsCache = new Map<string, OddsPreview | null>();
  /** What the engine is being asked right now; still set after it threw (crash.ts). */
  during: EngineCall | null = null;
  /** Hears every event of the run, in order (the event log beside the saves). */
  onEvents: ((events: readonly GameEvent[]) => void) | null = null;
  private readonly setup: NewGameSetup | null;
  private readonly commands: Command[];
  private readonly recorder: RunRecorder;

  constructor(opts: RunOptions | { loaded: OpaqueState; run: RunRecord | null }) {
    // Dev builds allow debug commands (the dev-only run-end key); release builds never do.
    this.engine = createEngine(content, {
      validate: import.meta.env.DEV,
      allowDebug: import.meta.env.DEV,
    });
    if ('loaded' in opts) {
      this.state = opts.loaded;
      this.setup = opts.run?.setup ?? null;
      this.commands = opts.run?.commands.slice() ?? [];
      this.recorder = new RunRecorder(content, {
        state: this.state,
        tally: opts.run?.tally ?? null,
        fresh: false,
      });
      return;
    }
    this.commands = [];
    this.setup = {
      seed: opts.seed,
      templateId: opts.templateId ?? content.nations[0]?.id ?? 'valdoria',
      difficulty: {
        tier: opts.tier ?? 'Statesman',
        adaptation: opts.adaptation ?? 'Observant',
        chaosMode: false,
        consequenceSpeed: 1,
      },
      constitutionId: opts.constitutionId ?? null,
      packId: opts.packId ?? null,
      // M9: what earlier runs taught you, and the legend they left (section 17).
      ...(opts.knowledge ? { knowledge: opts.knowledge } : {}),
    };
    this.state = this.engine.init(this.setup);
    this.recorder = new RunRecorder(content, { state: this.state, tally: null, fresh: true });
  }

  /** One call into the engine. When it throws, `during` says what was asked. */
  private ask<T>(call: EngineCall, run: () => T): T {
    this.during = call;
    const answer = run();
    this.during = null;
    return answer;
  }

  /** How this run came to be, for the file beside its saves and for crash reports. */
  record(): RunRecord {
    return {
      v: 1,
      setup: this.setup,
      commands: this.commands.slice(),
      tally: this.recorder.tally(),
    };
  }

  /** The Run Report (section 19) as things stand. It holds the truth: for a file, not a screen. */
  report(): RunReport {
    return this.recorder.report(this.state, this.setup, BUILD_ID);
  }

  /**
   * Start from saved text (section 19). Older saves migrate; one made under other rules
   * loads with a warning (D-121). Throws SaveError when the text cannot be a run, or when the run
   * needs content this build no longer has. `run` is the record kept beside the save, if any.
   */
  static fromSave(text: string, run: RunRecord | null = null): LoadedRun {
    const { save, warnings } = deserializeSave(text, {
      content,
    });
    const session = new GameSession({ loaded: save.state, run });
    // Building the view reads what the screens will: a damaged save fails here, not mid-game.
    try {
      session.snapshot();
    } catch {
      throw new SaveError('save is damaged: the run cannot be shown');
    }
    return { session, warnings };
  }

  /** The run as canonical save text (core's `{ version, contentHash, rulesHash, seed, state }`). */
  save(): string {
    return serializeSave(this.state, content);
  }

  /** Dev only: the Dossier Inspector reads the truth (section 16 debug tools). */
  inspector(): DossierInspector | null {
    return import.meta.env.DEV ? renderDeep(dossierInspector(this.state, content), t) : null;
  }

  send(cmd: Command): SessionSnapshot {
    const r = this.ask({ op: 'dispatch', cmd }, () => this.engine.dispatch(this.state, cmd));
    if (r.errors.length === 0) this.recorder.note(this.state, cmd, r.events, r.state);
    if (r.state !== this.state) this.oddsCache.clear();
    this.state = r.state;
    if (r.errors.length === 0) this.commands.push(cmd);
    if (r.events.length > 0) this.onEvents?.(r.events);
    this.lastEvents = r.events;
    this.lastErrors = r.errors;
    return this.snapshot();
  }

  /**
   * End Phase. With `skipQuiet` (D-109, on by default) it keeps advancing while the new phase is
   * quiet, up to QUIET_SKIP_CAP phases, and stops on any refused command. One snapshot comes back,
   * so the screen renders once; a refusal's errors are in it.
   */
  advance(skipQuiet: boolean): SessionSnapshot {
    let snap = this.send({ t: 'AdvancePhase' });
    for (let n = 1; skipQuiet && n < QUIET_SKIP_CAP; n++) {
      if (snap.lastErrors.length > 0 || !isQuiet(snap.view)) break;
      snap = this.send({ t: 'AdvancePhase' });
    }
    return snap;
  }

  /** Fogged odds for a verb the player is considering (never changes the game). */
  odds(verb: string, target: TargetRef): OddsPreview | null {
    const k = `${verb}|${target.kind}|${String(target.id)}`;
    let p = this.oddsCache.get(k);
    if (p === undefined) {
      p = renderDeep(
        this.ask({ op: 'odds', verb, target }, () => this.engine.odds(this.state, verb, target)),
        t,
      );
      this.oddsCache.set(k, p);
    }
    return p;
  }

  snapshot(): SessionSnapshot {
    return {
      // The engine names things by string key; here they become words, all at once (D-147).
      view: renderDeep(
        this.ask({ op: 'view' }, () => this.engine.view(this.state, 'player')),
        t,
      ),
      lastEvents: this.lastEvents,
      lastErrors: this.lastErrors,
    };
  }
}

/** The pseudo-locale test build (D-126): `vite build --mode pseudo`. */
const PSEUDO = import.meta.env.MODE === 'pseudo';
const pseudoCache = new Map<string, string>();
/** Keys asked for and not found, for the pseudo scan to report (`window.__missingStrings`). */
const missingKeys = new Set<string>();
if (PSEUDO) (globalThis as { __missingStrings?: Set<string> }).__missingStrings = missingKeys;
/** Look up a UI string (section 18: no user-visible text in code). */
export function t(key: string): string {
  const s = content.strings['en']?.[key];
  if (s === undefined) {
    if (PSEUDO) missingKeys.add(key);
    return key;
  }
  return PSEUDO ? pseudoCached(s) : s;
}

/** Is there a sentence for this key? For lines only some ids have. */
export const hasText = (key: string): boolean => key in (content.strings['en'] ?? {});

/** The language of `strings/en.yaml`; a translation brings its own. */
const LANGUAGE = 'en';
const plural = new Intl.PluralRules(LANGUAGE);

/** The key for a count: `key.one`, `key.other`, or the other forms a language has. */
export const pluralKey = (key: string, n: number, rules: Intl.PluralRules = plural): string =>
  `${key}.${rules.select(n)}`;

/** A sentence that counts something, in the right form for `n` (also its `{n}`). */
export function tn(
  key: string,
  n: number,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return fillText(t(pluralKey(key, n)), { n, ...values });
}

function pseudoCached(s: string): string {
  let p = pseudoCache.get(s);
  if (p === undefined) pseudoCache.set(s, (p = pseudoLocalize(s)));
  return p;
}
