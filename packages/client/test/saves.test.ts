/**
 * Run saves (D-119, D-140): slots and autosave rotation, the tier's save policy, gzip packing, a
 * full round trip through GameSession (a loaded run plays on exactly like the run that was saved),
 * and what is left when the device fails. The storage tests run on every backend.
 */
import { SaveError } from '@mandate/core';
import { describe, expect, it } from 'vitest';
import {
  AUTOSAVES_KEPT,
  canManualSave,
  deleteRun,
  deleteSave,
  gzipCodec,
  isDamaged,
  latestSave,
  listSaves,
  readSave,
  shouldAutosave,
  writeSave,
  type Codec,
  type SaveSummary,
} from '../src/saves';
import { GameSession } from '../src/session';
import { SAVES_INDEX, loadSaveIndex } from '../src/saves';
import { hydrate } from '../src/hydrate';
import { StorageError, type Device, type StorageBackend } from '../src/storage';
import { BACKENDS, broken, deviceOn, payloads } from './backends';

const plain: Codec = { pack: async (s) => s, unpack: async (s) => s };

function summary(over: Partial<SaveSummary> = {}): SaveSummary {
  return {
    runId: 'run-a',
    nation: 'Valdoria',
    term: 1,
    cycle: 1,
    phase: 'Briefing',
    tier: 'Statesman',
    policy: 'termCheckpoint',
    version: 1,
    contentHash: 'h',
    ...over,
  };
}

describe('save policy by tier (section 17)', () => {
  it('allows manual saves only on Observer and Statesman', () => {
    expect(canManualSave('free')).toBe(true);
    expect(canManualSave('termCheckpoint')).toBe(true);
    expect(canManualSave('autosavePhase')).toBe(false);
    expect(canManualSave('singleAutosave')).toBe(false);
  });

  it('autosaves every phase on the autosave tiers and once per term on the others', () => {
    const a = { term: 1, phase: 'Briefing', tick: 1 };
    const b = { term: 1, phase: 'Agenda', tick: 1 };
    const c = { term: 2, phase: 'Briefing', tick: 9 };
    expect(shouldAutosave('autosavePhase', a, b)).toBe(true);
    expect(shouldAutosave('singleAutosave', a, b)).toBe(true);
    expect(shouldAutosave('termCheckpoint', a, b)).toBe(false);
    expect(shouldAutosave('free', a, b)).toBe(false);
    expect(shouldAutosave('termCheckpoint', b, c)).toBe(true);
    expect(shouldAutosave('autosavePhase', a, { ...b, phase: 'GameOver' })).toBe(false);
  });
});

describe.each(BACKENDS)('slots and autosaves (%s)', (_name, open) => {
  const fresh = (): Device => deviceOn(open());
  /** Another start of the game on the same device. */
  const restart = async (dev: Device): Promise<Device> => {
    const next = deviceOn(dev.backend);
    await loadSaveIndex(next);
    return next;
  };

  it('writes, lists newest first, reads back, and overwrites a slot', async () => {
    const dev = fresh();
    await writeSave('manual', 1, summary(), 'one', { dev, codec: plain, now: 10 });
    await writeSave('manual', 2, summary({ term: 2 }), 'two', { dev, codec: plain, now: 20 });
    expect(listSaves(dev).map((m) => m.id)).toEqual(['slot2', 'slot1']);
    expect(latestSave(dev)?.term).toBe(2);
    await writeSave('manual', 1, summary({ term: 3 }), 'three', { dev, codec: plain, now: 30 });
    expect(listSaves(dev)).toHaveLength(2);
    expect(await readSave('slot1', { dev, codec: plain })).toBe('three');
    const again = await restart(dev);
    expect(listSaves(again)).toEqual(listSaves(dev));
    expect(await readSave('slot1', { dev: again, codec: plain })).toBe('three');
  });

  it('refuses manual saves where the tier forbids them, and bad slots', async () => {
    const dev = fresh();
    await expect(
      writeSave('manual', 1, summary({ policy: 'autosavePhase' }), 'x', { dev, codec: plain }),
    ).rejects.toThrow();
    await expect(writeSave('manual', 99, summary(), 'x', { dev, codec: plain })).rejects.toThrow();
    expect(listSaves(dev)).toHaveLength(0);
  });

  it('keeps the last three autosaves and one for a single-autosave run', async () => {
    const dev = fresh();
    for (let i = 1; i <= 5; i++)
      await writeSave('auto', 0, summary({ cycle: i }), `a${i}`, { dev, codec: plain, now: i });
    const autos = listSaves(dev);
    expect(autos).toHaveLength(AUTOSAVES_KEPT);
    expect(autos.map((m) => m.cycle)).toEqual([5, 4, 3]);
    // Pruned payloads are gone from the device, not only from the index.
    expect(await payloads(dev)).toHaveLength(3);

    const d50 = summary({ runId: 'run-d', policy: 'singleAutosave' });
    await writeSave('auto', 0, d50, 'd1', { dev, codec: plain, now: 6 });
    await writeSave('auto', 0, d50, 'd2', { dev, codec: plain, now: 7 });
    expect(listSaves(dev).filter((m) => m.runId === 'run-d')).toHaveLength(1);
    const gone = deleteRun('run-d', dev);
    // Out of the menus at once, and off the device when the queue reaches it.
    expect(listSaves(dev).some((m) => m.runId === 'run-d')).toBe(false);
    await gone;
    expect(listSaves(await restart(dev)).some((m) => m.runId === 'run-d')).toBe(false);
    expect(await payloads(dev)).toHaveLength(listSaves(dev).length);
  });

  it('keeps the old save in a slot when overwriting it fails, and says why', async () => {
    const dev = fresh();
    await writeSave('manual', 1, summary({ term: 1 }), 'old', { dev, codec: plain, now: 10 });
    const bad = await restart(deviceOn(broken(dev.backend, 'full')));
    await expect(
      writeSave('manual', 1, summary({ term: 2 }), 'new', { dev: bad, codec: plain, now: 20 }),
    ).rejects.toMatchObject({ name: 'StorageError', code: 'full' });
    for (const d of [bad, await restart(dev)]) {
      expect(listSaves(d).map((m) => [m.id, m.term])).toEqual([['slot1', 1]]);
      expect(await readSave('slot1', { dev: d, codec: plain })).toBe('old');
    }
  });

  it('keeps every earlier save when only the index write fails', async () => {
    const dev = fresh();
    await writeSave('manual', 1, summary({ term: 1 }), 'old', { dev, codec: plain, now: 1 });
    for (let i = 1; i <= AUTOSAVES_KEPT; i++)
      await writeSave('auto', 0, summary({ cycle: i }), `a${i}`, { dev, codec: plain, now: i + 1 });
    const before = listSaves(dev);
    const files = await payloads(dev);
    const bad = await restart(deviceOn(broken(dev.backend, 'denied', (n) => n === SAVES_INDEX)));
    const opts = { dev: bad, codec: plain, now: 50 };
    await expect(writeSave('manual', 1, summary({ term: 9 }), 'new', opts)).rejects.toThrow();
    await expect(writeSave('auto', 0, summary({ cycle: 9 }), 'a9', opts)).rejects.toThrow();
    await expect(deleteSave('slot1', bad)).rejects.toMatchObject({ code: 'denied' });
    for (const d of [bad, await restart(dev)]) {
      expect(listSaves(d)).toEqual(before);
      expect(await readSave('slot1', { dev: d, codec: plain })).toBe('old');
      for (const m of before) expect(await readSave(m.id, { dev: d, codec: plain })).toBeTruthy();
    }
    expect(await payloads(dev)).toEqual(files); // nothing half-written is left behind
  });

  it('a crash between the payload and the index leaves the old save readable', async () => {
    const dev = fresh();
    await writeSave('manual', 1, summary({ term: 1 }), 'old', { dev, codec: plain, now: 1 });
    // The process ends at the index write: no error handling, no clean-up.
    const dies: StorageBackend = {
      ...dev.backend,
      write: (n, t) => (n === SAVES_INDEX ? new Promise(() => undefined) : dev.backend.write(n, t)),
    };
    const dying = await restart(deviceOn(dies));
    void writeSave('manual', 1, summary({ term: 2 }), 'new', { dev: dying, codec: plain, now: 2 });
    await settle();
    expect(await payloads(dev)).toHaveLength(2);
    const after = await restart(dev);
    expect(listSaves(after).map((m) => m.term)).toEqual([1]);
    expect(await readSave('slot1', { dev: after, codec: plain })).toBe('old');
    // And the slot still works: the leftover payload is written over, not collected.
    await writeSave('manual', 1, summary({ term: 3 }), 'third', {
      dev: after,
      codec: plain,
      now: 3,
    });
    expect(await payloads(dev)).toHaveLength(1);
    expect(await readSave('slot1', { dev: after, codec: plain })).toBe('third');
  });

  it('rebuilds a missing or damaged index from the payloads', async () => {
    const dev = fresh();
    await writeSave('manual', 1, summary({ term: 1 }), 'one', { dev, codec: plain, now: 1 });
    await writeSave('manual', 1, summary({ term: 2 }), 'two', { dev, codec: plain, now: 2 });
    await writeSave('auto', 0, summary({ cycle: 7 }), 'auto', { dev, codec: plain, now: 3 });
    const want = listSaves(dev);
    await dev.backend.write('saves/junk.sav', 'not a save');
    for (const spoil of [
      () => dev.backend.remove(SAVES_INDEX),
      () => dev.backend.write(SAVES_INDEX, '{not json'),
      () => dev.backend.write(SAVES_INDEX, '[]'),
    ]) {
      await spoil();
      const next = await restart(dev);
      expect(listSaves(next)).toEqual(want);
      expect(await readSave('slot1', { dev: next, codec: plain })).toBe('two');
      expect(await dev.backend.read(SAVES_INDEX)).toContain('slot1');
    }
  });

  it('overwrites a slot again and again without leaving old payloads behind', async () => {
    const dev = fresh();
    for (let i = 1; i <= 4; i++) {
      await writeSave('manual', 1, summary({ term: i }), `t${i}`, { dev, codec: plain, now: i });
      expect(await readSave('slot1', { dev, codec: plain })).toBe(`t${i}`);
      expect(await payloads(dev)).toHaveLength(1);
    }
    await deleteSave('slot1', dev);
    expect(await payloads(dev)).toHaveLength(0);
  });

  /** A codec whose packs finish only when released, so tests can choose the order. */
  function heldCodec(): Codec & { release: Map<string, () => void> } {
    const release = new Map<string, () => void>();
    return {
      release,
      pack: (s) => new Promise((done) => release.set(s, () => done(s))),
      unpack: async (s) => s,
    };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('keeps the newest autosave when an older one finishes packing later', async () => {
    const dev = fresh();
    const codec = heldCodec();
    const d50 = summary({ policy: 'singleAutosave' });
    const a = writeSave('auto', 0, { ...d50, cycle: 1 }, 'older', { dev, codec, now: 1 });
    const b = writeSave('auto', 0, { ...d50, cycle: 2 }, 'newer', { dev, codec, now: 2 });
    await settle();
    codec.release.get('newer')?.();
    await settle();
    codec.release.get('older')?.();
    await settle();
    codec.release.get('newer')?.();
    await Promise.all([a, b]);
    expect(listSaves(dev).map((m) => m.cycle)).toEqual([2]);
  });

  it('a run deleted while its autosave is still packing stays deleted (Day 50)', async () => {
    const dev = fresh();
    const codec = heldCodec();
    const d50 = summary({ runId: 'run-d', policy: 'singleAutosave' });
    await writeSave('auto', 0, d50, 'first', { dev, codec: plain, now: 1 });
    const write = writeSave('auto', 0, d50, 'late', { dev, codec, now: 2 });
    await settle();
    const gone = deleteRun('run-d', dev);
    codec.release.get('late')?.();
    await write;
    await gone;
    expect(listSaves(dev)).toEqual([]);
    expect(await payloads(dev)).toEqual([]);
  });

  it('settled() waits for everything asked for, in order', async () => {
    const dev = fresh();
    const codec = heldCodec();
    void writeSave('manual', 1, summary(), 'x', { dev, codec, now: 1 });
    let done = false;
    const all = dev.settled().then(() => (done = true));
    await settle();
    expect(done).toBe(false);
    codec.release.get('x')?.();
    await all;
    expect(listSaves(dev)).toHaveLength(1);
  });

  it('tells a missing payload from a damaged one', async () => {
    const dev = fresh();
    const text = new GameSession({ seed: 5 }).save();
    await writeSave('manual', 1, summary(), text, { dev });
    const file = listSaves(dev)[0]?.file ?? '';
    const good = (await dev.backend.read(file)) ?? '';
    const body = good.indexOf('\n') + 1;
    for (const x of [0.2, 0.5, 0.8]) {
      // gzip carries a checksum, so one changed character is enough.
      const at = body + Math.floor((good.length - body) * x);
      await dev.backend.write(
        file,
        good.slice(0, at) + (good[at] === 'A' ? 'B' : 'A') + good.slice(at + 1),
      );
      await expect(readSave('slot1', { dev })).rejects.toMatchObject({ code: 'corrupt' });
    }
    for (const bad of [good.slice(0, good.length / 2), '', '\0'.repeat(500)]) {
      await dev.backend.write(file, bad);
      await expect(readSave('slot1', { dev })).rejects.toMatchObject({ code: 'corrupt' });
    }
    await dev.backend.remove(file);
    await expect(readSave('slot1', { dev })).rejects.toMatchObject({ code: 'missing' });
    await expect(readSave('slot4', { dev })).rejects.toBeInstanceOf(StorageError);
  });

  it('takes back whole payloads the index does not name, and clears the surplus', async () => {
    const dev = fresh();
    const auto = (i: number, over: Partial<SaveSummary> = {}): Promise<unknown> =>
      writeSave('auto', 0, summary({ cycle: i, ...over }), `a${i}`, { dev, codec: plain, now: i });
    for (let i = 1; i <= 3; i++) await auto(i);
    await writeSave('manual', 1, summary({ term: 1 }), 'old', { dev, codec: plain, now: 4 });
    const index = (await dev.backend.read(SAVES_INDEX)) ?? '';
    const first = await payloads(dev);
    const lost = new Map<string, string>();
    for (const f of first) lost.set(f, (await dev.backend.read(f)) ?? '');
    await auto(5);
    await auto(6);
    await writeSave('manual', 1, summary({ term: 2 }), 'new', { dev, codec: plain, now: 7 });
    await auto(8, { runId: 'run-d', policy: 'singleAutosave' });
    // As if the game had been ended before any index write or clean-up after the fourth save.
    await dev.backend.write(SAVES_INDEX, index);
    for (const [f, text] of lost) await dev.backend.write(f, text);
    await dev.backend.write('saves/mine.sav', 'a note of the player');

    const next = await hydrate(dev.backend);
    expect(listSaves(next).map((m) => [m.kind, m.cycle, m.term])).toEqual([
      ['auto', 6, 1],
      ['auto', 5, 1],
      ['manual', 1, 1], // the overwrite was never finished: the old save stands
      ['auto', 3, 1],
    ]);
    expect(await readSave('slot1', { dev: next, codec: plain })).toBe('old');
    expect(await payloads(next)).toHaveLength(4 + 1);
    expect(await dev.backend.read('saves/mine.sav')).toBe('a note of the player');
    expect(listSaves(await hydrate(dev.backend))).toEqual(listSaves(next));
  });

  it('knows at the start which saves are damaged, and Continue passes them over', async () => {
    const dev = fresh();
    for (const n of [1, 2, 3, 4])
      await writeSave('manual', n, summary({ term: n }), `t${n}`, { dev, codec: plain, now: n });
    await dev.backend.write('saves/slot4.sav', '\0'.repeat(300));
    await dev.backend.remove('saves/slot3.sav');
    const next = await hydrate(dev.backend);
    expect(listSaves(next).map((m) => [m.id, isDamaged(m, next)])).toEqual([
      ['slot4', true],
      ['slot3', true],
      ['slot2', false],
      ['slot1', false],
    ]);
    expect(latestSave(next)?.id).toBe('slot2');
    await writeSave('manual', 4, summary(), 'good', { dev: next, codec: plain, now: 9 });
    expect(latestSave(next)?.id).toBe('slot4');
    // Damage found only while unpacking counts from then on.
    const bad: Codec = { ...plain, unpack: () => Promise.reject(new Error('checksum')) };
    await expect(readSave('slot4', { dev: next, codec: bad })).rejects.toThrow();
    expect(latestSave(next)?.id).toBe('slot2');
  });

  it('a loaded run plays on exactly like the run that was saved', async () => {
    const dev = fresh();
    const a = new GameSession({ seed: 11 });
    for (let i = 0; i < 7; i++) a.send({ t: 'AdvancePhase' });
    await writeSave('manual', 1, summary(), a.save(), { dev });
    const text = await readSave('slot1', { dev });
    expect(text).toBe(a.save());

    const { session: b, warnings } = GameSession.fromSave(text);
    expect(warnings).toEqual([]);
    expect(b.save()).toBe(a.save());
    for (let i = 0; i < 6; i++) {
      a.send({ t: 'AdvancePhase' });
      b.send({ t: 'AdvancePhase' });
    }
    expect(b.save()).toBe(a.save());
    expect(b.snapshot().view.phase).toBe(a.snapshot().view.phase);
  });
});

describe('packing', () => {
  it('gzips and unpacks to the same text', async () => {
    const text = JSON.stringify({ a: 'x'.repeat(5000), b: [1, 2, 3] });
    const packed = await gzipCodec.pack(text);
    expect(packed.startsWith('gz:')).toBe(true);
    expect(packed.length).toBeLessThan(text.length / 4);
    expect(await gzipCodec.unpack(packed)).toBe(text);
  });

  it('refuses a run the screens cannot show', () => {
    const save = JSON.parse(new GameSession({ seed: 5 }).save()) as {
      state: { info: Record<string, unknown> };
    };
    delete save.state.info['frontPages'];
    expect(() => GameSession.fromSave(JSON.stringify(save))).toThrow(SaveError);
  });

  it('rejects text that is not a save', () => {
    expect(() => GameSession.fromSave('{"hello":1}')).toThrow();
    expect(() => GameSession.fromSave('not json')).toThrow();
  });
});
