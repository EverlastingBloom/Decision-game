import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  deserializeSave,
  playReplay,
  recordReplay,
  SaveError,
  serializeSave,
  stateHash,
  validateState,
  type ReplayFile,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, randomBot, testEngine } from '../src';
import { gateSize } from './tier';

/** Round-tripped states: 500 in the gate tier, 100 in the fast tier (D-108). */
const SAVE_STATES = gateSize(500, 100);

const here = dirname(fileURLToPath(import.meta.url));

/** Play a random bot for `commands` commands and return every intermediate state. */
function randomStates(seed: number, commands: number): WorldState[] {
  const engine = testEngine();
  const bot = randomBot(seed);
  let s = engine.init(defaultSetup(seed));
  const out = [s];
  for (let i = 0; i < commands && s.phase !== 'GameOver'; i++) {
    const r = engine.dispatch(s, bot.choose(engine.view(s, 'player')));
    s = r.errors.length > 0 ? engine.dispatch(s, { t: 'AdvancePhase' }).state : r.state;
    out.push(s);
  }
  return out;
}

describe('save and load (section 19)', () => {
  it(`deserialize(serialize(s)) deep-equals s for ${SAVE_STATES} mid-game states, and serialize is stable`, () => {
    const engine = testEngine();
    const states: WorldState[] = [];
    for (let seed = 1; states.length < SAVE_STATES; seed++) {
      const run = randomStates(seed, 60);
      for (let i = 3; i < run.length && states.length < SAVE_STATES; i += 7) states.push(run[i]!);
    }
    for (const s of states) {
      const text = serializeSave(s, engine.content.contentHash);
      expect(serializeSave(s, engine.content.contentHash)).toBe(text);
      const back = deserializeSave(text, {
        expectedContentHash: engine.content.contentHash,
        strictContent: true,
      });
      expect(back.save.state).toEqual(s);
      expect(stateHash(back.save.state)).toBe(stateHash(s));
    }
  });

  it('warns on a content hash mismatch, refuses it in strict mode, and refuses newer versions', () => {
    const engine = testEngine();
    const s = engine.init(defaultSetup(9));
    const text = serializeSave(s, 'deadbeefdeadbeef');
    expect(
      deserializeSave(text, {
        expectedContentHash: engine.content.contentHash,
        strictContent: false,
      }).warnings,
    ).toHaveLength(1);
    expect(() =>
      deserializeSave(text, {
        expectedContentHash: engine.content.contentHash,
        strictContent: true,
      }),
    ).toThrow(SaveError);
    const future = canonicalJson({ version: 999, contentHash: 'x', seed: 1, state: s });
    expect(() => deserializeSave(future)).toThrow(/newer/);
  });

  it('loads a v1 fixture save that passes validateState', () => {
    const engine = testEngine();
    const s = engine.init(defaultSetup(77));
    const loaded = deserializeSave(serializeSave(s, engine.content.contentHash)).save.state;
    expect(validateState(loaded)).toEqual([]);
  });
});

describe('damaged saves', () => {
  const engine = testEngine();
  const state = randomStates(4, 40).at(-1)!;
  const text = serializeSave(state, engine.content.contentHash);
  /** The save's text after `edit` changed the file, its run, or the run's player. */
  type Loose = Record<string, unknown>;
  const damaged = (edit: (file: Loose, run: Loose, player: Loose) => void): string => {
    const file = JSON.parse(text) as Loose;
    const run = file['state'] as Loose;
    edit(file, run, run['player'] as Loose);
    return JSON.stringify(file); // a key set to undefined is left out
  };

  it('refuses text that is not a save, always with a SaveError', () => {
    for (const bad of ['', 'null', '[]', '5', '"x"', '{}', text.slice(0, text.length / 2)])
      expect(() => deserializeSave(bad), bad.slice(0, 20)).toThrow(SaveError);
    expect(() => deserializeSave(damaged((f) => (f['state'] = undefined)))).toThrow(SaveError);
    expect(() => deserializeSave(damaged((f) => (f['state'] = null)))).toThrow(SaveError);
    const old = JSON.stringify({ version: 3, contentHash: 'x', seed: 1, state: {} });
    expect(() =>
      deserializeSave(old, {
        expectedContentHash: null,
        strictContent: false,
        content: engine.content,
      }),
    ).toThrow(SaveError);
  });

  it('refuses a run with any part missing or of the wrong kind', () => {
    for (const key of Object.keys(state)) {
      expect(() => deserializeSave(damaged((_f, r) => (r[key] = undefined))), key).toThrow(
        SaveError,
      );
      const wrong = typeof state[key as keyof WorldState] === 'object' ? 7 : { x: 1 };
      expect(() => deserializeSave(damaged((_f, r) => (r[key] = wrong))), key).toThrow(SaveError);
    }
    expect(() => deserializeSave(damaged((_f, r) => (r['phase'] = 'Lunch')))).toThrow(SaveError);
    expect(() => deserializeSave(damaged((_f, _r, p) => (p['actorId'] = 'act:nobody')))).toThrow(
      SaveError,
    );
  });

  it('still loads a run that only breaks an invariant (D-121: a save is never orphaned)', () => {
    const odd = damaged((_f, _r, p) => (p['attention'] = state.player.attentionMax + 1));
    const loaded = deserializeSave(odd).save.state;
    expect(validateState(loaded)).toHaveLength(1);
  });

  it('takes the seed from the run when the header lost it', () => {
    expect(deserializeSave(damaged((f) => (f['seed'] = undefined))).save.seed).toBe(state.seed);
  });
});

describe('replay (section 19, Y1 checkpoints)', () => {
  function record(seed: number, maxCommands: number): ReplayFile {
    const engine = testEngine();
    const rec = recordReplay(engine, defaultSetup(seed));
    const bot = randomBot(seed);
    for (let i = 0; i < maxCommands && rec.state.phase !== 'GameOver'; i++) {
      const r = rec.dispatch(bot.choose(engine.view(rec.state, 'player')));
      if (r.errors.length > 0) rec.dispatch({ t: 'AdvancePhase' });
    }
    return rec.finish();
  }

  it('reproduces the final hash and every per-cycle checkpoint', () => {
    const replay = record(1, 200);
    expect(replay.checkpoints.length).toBeGreaterThan(20);
    const r = playReplay(testEngine(), replay);
    expect(r.matches).toBe(true);
    expect(r.finalHash).toBe(replay.finalHash);
  });

  it('detects divergence when a command is removed', () => {
    const replay = record(43, 120);
    const idx = replay.commands.findIndex((c) => c.t === 'SetAgenda');
    expect(idx).toBeGreaterThanOrEqual(0);
    const tampered: ReplayFile = {
      ...replay,
      commands: replay.commands.filter((_, i) => i !== idx),
    };
    expect(playReplay(testEngine(), tampered).matches).toBe(false);
  });

  it('verifies every golden replay committed in packages/testkit/replays', () => {
    const dir = join(here, '..', 'replays');
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const replay = JSON.parse(readFileSync(join(dir, f), 'utf8')) as ReplayFile;
      const r = playReplay(testEngine(), replay);
      expect(r.matches, `${f}: expected ${replay.finalHash}, got ${r.finalHash}`).toBe(true);
    }
  });
});
