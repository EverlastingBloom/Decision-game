/** Crash reports (D-142): what is in one, and that it plays to the same error again. */
import { describe, expect, it } from 'vitest';
import {
  createEngine,
  deserializeSave,
  reproduceCrash,
  type Command,
  type CrashReport,
} from '@mandate/core';
import { buildReport } from '../src/crash';
import { hydrate } from '../src/hydrate';
import { readRun, readSave, writeSave, type SaveSummary } from '../src/saves';
import { content, GameSession } from '../src/session';
import { memoryBackend } from '../src/storage';

const BAD = { t: 'CrashTest' } as unknown as Command;
const engine = createEngine(content, { validate: false });
const play = (s: GameSession, n: number): void => {
  for (let i = 0; i < n; i++) s.send({ t: 'AdvancePhase' });
};
/** Through text, as a tester's file would be. */
const sent = (r: CrashReport): CrashReport => JSON.parse(JSON.stringify(r)) as CrashReport;
const again = (r: CrashReport): ReturnType<typeof reproduceCrash> =>
  reproduceCrash(engine, r, r.save ? deserializeSave(r.save, { content }).save.state : null);

function crashed(s: GameSession): CrashReport {
  try {
    s.send(BAD);
  } catch (e) {
    return sent(buildReport(e, 'window', s));
  }
  throw new Error('the engine took it');
}

const summary: SaveSummary = {
  runId: 'r',
  nation: 'Valdoria',
  term: 1,
  cycle: 1,
  phase: 'Agenda',
  tier: 'Statesman',
  policy: 'termCheckpoint',
  version: 1,
  contentHash: 'h',
};

describe('a crash in the engine', () => {
  it('leaves the run as it was before the command, and playable', () => {
    const s = new GameSession({ seed: 7 });
    play(s, 6);
    const before = s.save();
    const report = crashed(s);
    expect(s.save()).toBe(before);
    expect(report).toMatchObject({ source: 'engine', during: { op: 'dispatch', cmd: BAD } });
    play(s, 1);
    expect(s.during).toBeNull();
    expect(s.save()).not.toBe(before);
  });

  it('comes back from the last state and from the first cycle', () => {
    const s = new GameSession({ seed: 7, tier: 'Realpolitik' });
    play(s, 12);
    const report = crashed(s);
    expect(report.run?.commands).toHaveLength(12);
    expect(again(report)).toEqual({ fromState: { result: 'same' }, fromStart: { result: 'same' } });
    // And an error that does not come back is not called the same.
    const other = { ...report, error: { ...report.error, message: 'something else' } };
    expect(again(other).fromState.result).toBe('other');
    expect(again({ ...report, during: null }).fromState.result).toBe('none');
  });

  it('still reaches the first cycle after a load, when the record is beside the save', async () => {
    const dev = await hydrate(memoryBackend());
    const s = new GameSession({ seed: 9 });
    play(s, 8);
    await writeSave('manual', 1, summary, s.save(), { dev, run: s.record() });
    await writeSave('manual', 2, summary, s.save(), { dev });

    const next = await hydrate(dev.backend);
    const text = await readSave('slot1', { dev: next });
    const { session } = GameSession.fromSave(text, await readRun('slot1', { dev: next }));
    play(session, 5);
    // Its Run Report is that of the same run played without the load (D-143).
    play(s, 5);
    expect(session.report()).toEqual(s.report());
    expect(session.report().complete).toBe(true);
    const report = crashed(session);
    expect(report.run?.commands).toHaveLength(13);
    expect(again(report).fromStart.result).toBe('same');

    // Without one the save loads all the same, and the report says how far back it goes.
    expect(await readRun('slot2', { dev: next })).toBeNull();
    const partial = crashed(GameSession.fromSave(text).session);
    expect(again(partial)).toMatchObject({
      fromState: { result: 'same' },
      fromStart: { result: 'skipped' },
    });
  });

  it('does not take a record that belongs to another save', async () => {
    const dev = await hydrate(memoryBackend());
    const s = new GameSession({ seed: 9 });
    await writeSave('manual', 1, summary, s.save(), { dev, run: s.record(), now: 1 });
    const old = (await dev.backend.read('saves/slot1.run')) ?? '';
    await writeSave('manual', 1, summary, s.save(), { dev, run: s.record(), now: 2 });
    await dev.backend.write('saves/slot1.b.run', old);
    expect(await readRun('slot1', { dev })).toBeNull();
    // Records and event files go with what they belong to.
    await dev.backend.write('saves/r.events.jsonl', '{}');
    await dev.backend.write('saves/gone.events.jsonl', '{}');
    await dev.backend.write('saves/gone.run', 'x');
    await hydrate(dev.backend);
    expect(await dev.backend.list('saves/')).toEqual([
      'saves/index.json',
      'saves/r.events.jsonl',
      'saves/slot1.b.run',
      'saves/slot1.b.sav',
    ]);
  });
});

describe('any other crash', () => {
  it('is reported with what there is, and without the user name', () => {
    const e = new TypeError('cannot read C:\\Users\\Jane Doe\\x');
    e.stack = 'TypeError: x\n    at f (file:///C:/Users/Jane Doe/app/x.js:1:2)';
    const report = buildReport(e, 'promise', null);
    expect(report).toMatchObject({ source: 'promise', run: null, save: null, during: null });
    expect(JSON.stringify(report)).not.toContain('Jane');
    expect(buildReport('just text', 'window', null).error.message).toBe('just text');
  });
});
