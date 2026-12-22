/**
 * Run saves (D-119): slots and autosave rotation through the StorageAdapter, the tier's save
 * policy, gzip packing, and a full round trip through GameSession (a loaded run plays on exactly
 * like the run that was saved).
 */
import { SaveError } from '@mandate/core';
import { describe, expect, it } from 'vitest';
import {
  AUTOSAVES_KEPT,
  canManualSave,
  deleteRun,
  deleteSave,
  gzipCodec,
  latestSave,
  listSaves,
  readSave,
  shouldAutosave,
  writeSave,
  type Codec,
  type SaveSummary,
} from '../src/saves';
import { GameSession } from '../src/session';
import type { StorageAdapter } from '../src/storage';

function memory(): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    load: (k) => data.get(k) ?? null,
    save: (k, v) => void data.set(k, v),
    remove: (k) => void data.delete(k),
  };
}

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

describe('slots and autosaves', () => {
  it('writes, lists newest first, reads back, and overwrites a slot', async () => {
    const store = memory();
    await writeSave('manual', 1, summary(), 'one', { store, codec: plain, now: 10 });
    await writeSave('manual', 2, summary({ term: 2 }), 'two', { store, codec: plain, now: 20 });
    expect(listSaves(store).map((m) => m.id)).toEqual(['slot2', 'slot1']);
    expect(latestSave(store)?.term).toBe(2);
    await writeSave('manual', 1, summary({ term: 3 }), 'three', { store, codec: plain, now: 30 });
    expect(listSaves(store)).toHaveLength(2);
    expect(await readSave('slot1', { store, codec: plain })).toBe('three');
  });

  it('refuses manual saves where the tier forbids them, and bad slots', async () => {
    const store = memory();
    await expect(
      writeSave('manual', 1, summary({ policy: 'autosavePhase' }), 'x', { store, codec: plain }),
    ).rejects.toThrow();
    await expect(
      writeSave('manual', 99, summary(), 'x', { store, codec: plain }),
    ).rejects.toThrow();
    expect(listSaves(store)).toHaveLength(0);
  });

  it('keeps the last three autosaves and one for a single-autosave run', async () => {
    const store = memory();
    for (let i = 1; i <= 5; i++)
      await writeSave('auto', 0, summary({ cycle: i }), `a${i}`, { store, codec: plain, now: i });
    const autos = listSaves(store);
    expect(autos).toHaveLength(AUTOSAVES_KEPT);
    expect(autos.map((m) => m.cycle)).toEqual([5, 4, 3]);
    // Pruned payloads are gone from the store, not only from the index.
    expect([...store.data.keys()].filter((k) => k.includes('.data.'))).toHaveLength(3);

    const d50 = summary({ runId: 'run-d', policy: 'singleAutosave' });
    await writeSave('auto', 0, d50, 'd1', { store, codec: plain, now: 6 });
    await writeSave('auto', 0, d50, 'd2', { store, codec: plain, now: 7 });
    expect(listSaves(store).filter((m) => m.runId === 'run-d')).toHaveLength(1);
    deleteRun('run-d', store);
    expect(listSaves(store).some((m) => m.runId === 'run-d')).toBe(false);
  });

  it('fails loudly and keeps the index clean when the store drops a write', async () => {
    const store = memory();
    const full: StorageAdapter = { ...store, save: () => undefined };
    await expect(
      writeSave('manual', 1, summary(), 'x', { store: full, codec: plain }),
    ).rejects.toThrow();
    expect(listSaves(store)).toHaveLength(0);
  });

  it('keeps the old save in a slot when overwriting it fails', async () => {
    const store = memory();
    await writeSave('manual', 1, summary({ term: 1 }), 'old', { store, codec: plain, now: 10 });
    // A full store: every write is dropped silently, as webStorage does over quota.
    const full: StorageAdapter = { ...store, save: () => undefined };
    await expect(
      writeSave('manual', 1, summary({ term: 2 }), 'new', { store: full, codec: plain, now: 20 }),
    ).rejects.toThrow();
    expect(listSaves(store).map((m) => [m.id, m.term])).toEqual([['slot1', 1]]);
    expect(await readSave('slot1', { store, codec: plain })).toBe('old');
  });

  it('keeps every earlier save when only the index write fails', async () => {
    const store = memory();
    await writeSave('manual', 1, summary({ term: 1 }), 'old', { store, codec: plain, now: 1 });
    for (let i = 1; i <= AUTOSAVES_KEPT; i++)
      await writeSave('auto', 0, summary({ cycle: i }), `a${i}`, {
        store,
        codec: plain,
        now: i + 1,
      });
    const before = listSaves(store);
    const size = store.data.size;
    const noIndex: StorageAdapter = {
      ...store,
      save: (k, v) => (k.includes('.index.') ? undefined : store.save(k, v)),
    };
    const opts = { store: noIndex, codec: plain, now: 50 };
    await expect(writeSave('manual', 1, summary({ term: 9 }), 'new', opts)).rejects.toThrow();
    await expect(writeSave('auto', 0, summary({ cycle: 9 }), 'a9', opts)).rejects.toThrow();
    expect(listSaves(store)).toEqual(before);
    expect(await readSave('slot1', { store, codec: plain })).toBe('old');
    for (const m of before) expect(await readSave(m.id, { store, codec: plain })).not.toBeNull();
    expect(store.data.size).toBe(size); // nothing half-written is left behind
  });

  it('overwrites a slot again and again without leaving old payloads behind', async () => {
    const store = memory();
    for (let i = 1; i <= 4; i++) {
      await writeSave('manual', 1, summary({ term: i }), `t${i}`, { store, codec: plain, now: i });
      expect(await readSave('slot1', { store, codec: plain })).toBe(`t${i}`);
      expect([...store.data.keys()].filter((k) => k.includes('.data.'))).toHaveLength(1);
    }
    deleteSave('slot1', store);
    expect([...store.data.keys()].filter((k) => k.includes('.data.'))).toHaveLength(0);
  });

  it('reads saves whose index entry predates the payload key', async () => {
    const store = memory();
    await writeSave('manual', 2, summary(), 'two', { store, codec: plain, now: 1 });
    const list = listSaves(store).map(({ dataKey: _k, ...m }) => m);
    store.save('mandate.saves.index.v1', JSON.stringify(list));
    expect(await readSave('slot2', { store, codec: plain })).toBe('two');
    await writeSave('manual', 2, summary(), 'two again', { store, codec: plain, now: 2 });
    expect(await readSave('slot2', { store, codec: plain })).toBe('two again');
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
    const store = memory();
    const codec = heldCodec();
    const d50 = summary({ policy: 'singleAutosave' });
    const a = writeSave('auto', 0, { ...d50, cycle: 1 }, 'older', { store, codec, now: 1 });
    const b = writeSave('auto', 0, { ...d50, cycle: 2 }, 'newer', { store, codec, now: 2 });
    await settle();
    codec.release.get('newer')?.();
    await settle();
    codec.release.get('older')?.();
    await settle();
    codec.release.get('newer')?.();
    await Promise.all([a, b]);
    expect(listSaves(store).map((m) => m.cycle)).toEqual([2]);
  });

  it('a run deleted while its autosave is still packing stays deleted (Day 50)', async () => {
    const store = memory();
    const codec = heldCodec();
    const d50 = summary({ runId: 'run-d', policy: 'singleAutosave' });
    const write = writeSave('auto', 0, d50, 'late', { store, codec, now: 1 });
    await settle();
    const gone = deleteRun('run-d', store);
    codec.release.get('late')?.();
    await write;
    await gone;
    expect(listSaves(store)).toEqual([]);
    expect([...store.data.keys()].filter((k) => k.includes('.data.'))).toEqual([]);
  });

  it('ignores an unreadable index', () => {
    const store = memory();
    store.save('mandate.saves.index.v1', '{not json');
    expect(listSaves(store)).toEqual([]);
  });
});

describe('packing and the full round trip', () => {
  it('gzips and unpacks to the same text', async () => {
    const text = JSON.stringify({ a: 'x'.repeat(5000), b: [1, 2, 3] });
    const packed = await gzipCodec.pack(text);
    expect(packed.startsWith('gz:')).toBe(true);
    expect(packed.length).toBeLessThan(text.length / 4);
    expect(await gzipCodec.unpack(packed)).toBe(text);
  });

  it('a loaded run plays on exactly like the run that was saved', async () => {
    const store = memory();
    const a = new GameSession({ seed: 11 });
    for (let i = 0; i < 7; i++) a.send({ t: 'AdvancePhase' });
    await writeSave('manual', 1, summary(), a.save(), { store });
    const text = await readSave('slot1', { store });
    expect(text).toBe(a.save());

    const { session: b, warnings } = GameSession.fromSave(text ?? '');
    expect(warnings).toEqual([]);
    expect(b.save()).toBe(a.save());
    for (let i = 0; i < 6; i++) {
      a.send({ t: 'AdvancePhase' });
      b.send({ t: 'AdvancePhase' });
    }
    expect(b.save()).toBe(a.save());
    expect(b.snapshot().view.phase).toBe(a.snapshot().view.phase);
  });

  it('reports a payload with a damaged byte as unreadable (gzip carries a checksum)', async () => {
    const store = memory();
    const text = new GameSession({ seed: 5 }).save();
    await writeSave('manual', 1, summary(), text, { store });
    const key = [...store.data.keys()].find((k) => k.includes('.data.')) ?? '';
    const good = store.data.get(key) ?? '';
    for (const at of [0.2, 0.5, 0.8].map((x) => Math.floor(good.length * x))) {
      store.data.set(key, good.slice(0, at) + (good[at] === 'A' ? 'B' : 'A') + good.slice(at + 1));
      expect(await readSave('slot1', { store })).toBeNull();
    }
    store.data.set(key, good.slice(0, good.length / 2));
    expect(await readSave('slot1', { store })).toBeNull();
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
