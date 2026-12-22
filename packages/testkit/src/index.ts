/**
 * Testkit (section 20): content loading, world builders, fluent scenarios, forced rolls,
 * snapshots and diffs, and bots.
 */
import { compileContent, CONTENT_ROOT } from '@mandate/content/loader';
import type { ContentBundle } from '@mandate/content/schema';
import {
  canonicalJson,
  contentHashes,
  createEngine,
  stateHash,
  type Command,
  type DifficultyConfig,
  type Engine,
  type EngineOptions,
  type GameEvent,
  type NewGameSetup,
  type WorldState,
} from '@mandate/core';
import { contentSourceHash, readContentCache, writeContentCache } from './content-cache';

export * from './bots';
export * from './m5gate';
export * from './nation-balance';
export * from './odds';

let cached: ContentBundle | null = null;

/**
 * Compile content from YAML (cached per process) and attach the content hash. `MANDATE_CONTENT_ROOT`
 * points it at another content folder (goldens for a commit while the checkout holds other edits).
 * Across processes the compiled bundle is reused from a disk cache keyed by a hash of every content
 * source file (D-111); a `MANDATE_CONTENT_ROOT` run always compiles.
 */
export function loadContent(): ContentBundle {
  if (cached) return cached;
  const override = process.env['MANDATE_CONTENT_ROOT'] || undefined;
  const sourceHash = override ? null : contentSourceHash(CONTENT_ROOT);
  const hit = sourceHash ? readContentCache(CONTENT_ROOT, sourceHash) : null;
  if (hit) {
    cached = hit;
    return cached;
  }
  const r = compileContent(override);
  if (!r.data) {
    const msg = r.errors.map((e) => `  [${e.rule}] ${e.file} ${e.path}: ${e.message}`).join('\n');
    throw new Error(`content failed to compile:\n${msg}`);
  }
  cached = { ...r.data, ...contentHashes(r.data) };
  if (sourceHash) writeContentCache(CONTENT_ROOT, sourceHash, cached);
  return cached;
}

/** Compile the content from YAML, bypassing every cache (tests of the cache itself). */
export function compileContentFresh(): ContentBundle {
  const r = compileContent(process.env['MANDATE_CONTENT_ROOT'] || undefined);
  if (!r.data) throw new Error('content failed to compile');
  return { ...r.data, ...contentHashes(r.data) };
}

export const DEFAULT_DIFFICULTY: DifficultyConfig = {
  tier: 'Statesman',
  adaptation: 'Observant',
  chaosMode: false,
  consequenceSpeed: 1,
};

export function defaultSetup(seed = 42, overrides: Partial<NewGameSetup> = {}): NewGameSetup {
  return {
    seed,
    templateId: 'valdoria',
    difficulty: { ...DEFAULT_DIFFICULTY },
    constitutionId: null,
    ...overrides,
  };
}

/** Engine over the compiled content with dev validation on. */
export function testEngine(opts: EngineOptions = {}): Engine {
  return createEngine(loadContent(), { validate: true, allowDebug: true, ...opts });
}

/** Small deterministic world fixture with sensible defaults. */
export function buildWorld(overrides: Partial<NewGameSetup> = {}): {
  engine: Engine;
  state: WorldState;
} {
  const engine = testEngine();
  return { engine, state: engine.init(defaultSetup(overrides.seed ?? 42, overrides)) };
}

/** Pin the next draw(s) of a named RNG stream. Test-only; release code never writes `rng.forced`. */
export function forceRoll(state: WorldState, streamName: string, ...values: number[]): WorldState {
  const next = JSON.parse(canonicalJson(state)) as WorldState;
  next.rng.forced[streamName] = [...(next.rng.forced[streamName] ?? []), ...values];
  return next;
}

/** Stable string for golden comparisons. */
export function snapshot(state: WorldState): string {
  return canonicalJson(state);
}

/** Readable path-level diff between two JSON values. */
export function diffState(a: unknown, b: unknown, path = '', out: string[] = []): string[] {
  if (a === b) return out;
  const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const k of keys) diffState(a[k], b[k], path ? `${path}.${k}` : k, out);
    return out;
  }
  out.push(`${path || '<root>'}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  return out;
}

/** Fluent scenario helper: `scenario(world).do(cmd).advance(n).expect(fn)`. */
export class Scenario {
  readonly events: GameEvent[] = [];
  constructor(
    readonly engine: Engine,
    public state: WorldState,
  ) {}

  do(cmd: Command): this {
    const r = this.engine.dispatch(this.state, cmd);
    if (r.errors.length > 0)
      throw new Error(`command ${cmd.t} rejected: ${r.errors.map((e) => e.message).join('; ')}`);
    this.state = r.state;
    this.events.push(...r.events);
    return this;
  }

  /** Advance whole cycles (to the next Briefing, n times). */
  advance(cycles = 1): this {
    for (let i = 0; i < cycles; i++) {
      const start = this.state.tick;
      let guard = 0;
      while (this.state.tick === start && this.state.phase !== 'GameOver') {
        this.do({ t: 'AdvancePhase' });
        if (++guard > 10) throw new Error('phase machine stuck');
      }
    }
    return this;
  }

  expect(fn: (s: WorldState, events: readonly GameEvent[]) => void): this {
    fn(this.state, this.events);
    return this;
  }

  hash(): string {
    return stateHash(this.state);
  }
}

export function scenario(world: { engine: Engine; state: WorldState }): Scenario {
  return new Scenario(world.engine, world.state);
}
