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
  serializeSave,
  type Command,
  type CommandError,
  type Engine,
  type FoggedView,
  type DossierInspector,
  type GameEvent,
  type KnowledgeBase,
  type OddsPreview,
  type TargetRef,
} from '@mandate/core';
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

  constructor(opts: RunOptions | { loaded: OpaqueState }) {
    // Dev builds allow debug commands (the dev-only run-end key); release builds never do.
    this.engine = createEngine(content, {
      validate: import.meta.env.DEV,
      allowDebug: import.meta.env.DEV,
    });
    if ('loaded' in opts) {
      this.state = opts.loaded;
      return;
    }
    this.state = this.engine.init({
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
    });
  }

  /**
   * Start from saved text (section 19). Older saves migrate; a save from another content build
   * warns in dev and is refused in release (the spec's content-hash rule). Throws SaveError when
   * the text cannot be a run.
   */
  static fromSave(text: string): LoadedRun {
    const { save, warnings } = deserializeSave(text, {
      expectedContentHash: content.contentHash,
      strictContent: import.meta.env.PROD,
      content,
    });
    const session = new GameSession({ loaded: save.state });
    // Building the view reads what the screens will: a damaged save fails here, not mid-game.
    try {
      session.snapshot();
    } catch {
      throw new SaveError('save is damaged: the run cannot be shown');
    }
    return { session, warnings };
  }

  /** The run as canonical save text (core's `{ version, contentHash, seed, state }`). */
  save(): string {
    return serializeSave(this.state, content.contentHash);
  }

  /** Dev only: the Dossier Inspector reads the truth (section 16 debug tools). */
  inspector(): DossierInspector | null {
    return import.meta.env.DEV ? dossierInspector(this.state, content) : null;
  }

  send(cmd: Command): SessionSnapshot {
    const r = this.engine.dispatch(this.state, cmd);
    if (r.state !== this.state) this.oddsCache.clear();
    this.state = r.state;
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
      p = this.engine.odds(this.state, verb, target);
      this.oddsCache.set(k, p);
    }
    return p;
  }

  snapshot(): SessionSnapshot {
    return {
      view: this.engine.view(this.state, 'player'),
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

function pseudoCached(s: string): string {
  let p = pseudoCache.get(s);
  if (p === undefined) pseudoCache.set(s, (p = pseudoLocalize(s)));
  return p;
}
