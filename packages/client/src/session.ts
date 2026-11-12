/**
 * GameSession: the only place the client holds simulation state. The state is opaque here;
 * UI code receives `FoggedView` and sends `Command`s (section 3). No game rules live here.
 */
import bundleJson from '@mandate/content/bundle.json';
import type { ContentBundle } from '@mandate/content/schema';
import {
  createEngine,
  type Command,
  type CommandError,
  type Engine,
  type FoggedView,
  type GameEvent,
  type OddsPreview,
  type TargetRef,
} from '@mandate/core';

export const content = bundleJson as unknown as ContentBundle;

/** Opaque handle type: derived from the engine, never named in UI code. */
type OpaqueState = ReturnType<Engine['init']>;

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

  constructor(seed: number) {
    this.engine = createEngine(content, { validate: import.meta.env.DEV });
    this.state = this.engine.init({
      seed,
      templateId: content.nations[0]?.id ?? 'valdoria',
      difficulty: {
        tier: 'Statesman',
        adaptation: 'Observant',
        chaosMode: false,
        consequenceSpeed: 1,
      },
      constitutionId: null,
    });
  }

  send(cmd: Command): SessionSnapshot {
    const r = this.engine.dispatch(this.state, cmd);
    this.state = r.state;
    this.lastEvents = r.events;
    this.lastErrors = r.errors;
    return this.snapshot();
  }

  /** Fogged odds for a verb the player is considering (never changes the game). */
  odds(verb: string, target: TargetRef): OddsPreview | null {
    return this.engine.odds(this.state, verb, target);
  }

  snapshot(): SessionSnapshot {
    return {
      view: this.engine.view(this.state, 'player'),
      lastEvents: this.lastEvents,
      lastErrors: this.lastErrors,
    };
  }
}

/** Look up a UI string (section 18: no user-visible text in code). */
export function t(key: string): string {
  return content.strings['en']?.[key] ?? key;
}
