/**
 * The device (slice 7b, D-140): the profile survives a restart, unusable records are ignored,
 * every failure has a sentence, and what builds before 7b kept is brought over once.
 */
import { describe, expect, it } from 'vitest';
import type { KnowledgeBase } from '@mandate/core';
import { hydrate, type OldPlaces } from '../src/hydrate';
import { deleteSave, listSaves, readSave, writeSave, type Codec } from '../src/saves';
import { DEFAULT_KEYS } from '../src/keys';
import { t } from '../src/session';
import { loadSettings, saveSettings, type Settings } from '../src/settings';
import {
  Device,
  forgetKnowledge,
  loadKnowledge,
  memoryBackend,
  PROFILE,
  saveKnowledge,
  STORAGE_ERROR_CODES,
  StorageError,
  webBackend,
  type StorageErrorCode,
} from '../src/storage';
import { tauriBackend } from '../src/storage-tauri';
import { BACKENDS, broken, fakeLocalStorage, fakeShell } from './backends';

const kb: KnowledgeBase = {
  entries: {
    'counter:price_in_the_army': {
      id: 'counter:price_in_the_army',
      category: 'counter',
      seenCount: 1,
      lastRun: 0,
      firstRun: 0,
    },
  },
  runsCompleted: 1,
  legendProfile: null,
};
const settings: Settings = {
  v: 2,
  scale: 140,
  text: 120,
  contrast: true,
  calm: false,
  crt: false,
  skipQuiet: false,
  colorblind: false,
  asText: false,
  keys: { ...DEFAULT_KEYS, endPhase: 'e' },
  volume: { master: 10, music: 20, sfx: 30, ui: 40 },
  muteOnBlur: false,
  captions: false,
};
const plain: Codec = { pack: async (s) => s, unpack: async (s) => s };

describe.each(BACKENDS)('a backend (%s)', (_name, open) => {
  it('reads, writes, appends, lists and removes', async () => {
    const b = open();
    expect(await b.read('a')).toBeNull();
    await b.write('saves/b', '1');
    await b.write('saves/a', '2');
    await b.write('other', '3');
    await b.append('logs/x', 'one');
    await b.append('logs/x', 'two');
    expect(await b.read('logs/x')).toBe('one\ntwo\n');
    expect(await b.list('saves/')).toEqual(['saves/a', 'saves/b']);
    await b.remove('saves/a');
    await b.remove('saves/a');
    expect(await b.list('saves/')).toEqual(['saves/b']);
  });

  it('keeps the KnowledgeBase and the settings over a restart, in one record', async () => {
    const dev = await hydrate(open());
    expect(loadKnowledge(dev)).toBeNull();
    await saveKnowledge(kb, dev);
    await saveSettings(settings, dev);
    const next = await hydrate(dev.backend);
    expect(loadKnowledge(next)).toEqual(kb);
    expect(loadSettings(next)).toEqual(settings);
    await forgetKnowledge(next);
    const last = await hydrate(dev.backend);
    expect(loadKnowledge(last)).toBeNull();
    expect(loadSettings(last)).toEqual(settings);
  });

  it('ignores an unreadable or foreign record', async () => {
    const b = open();
    for (const raw of ['{not json', 'null', '5', '{"v":9}', '{"v":1,"knowledge":{"a":1}}']) {
      await b.write(PROFILE, raw);
      expect(loadKnowledge(await hydrate(b)), raw).toBeNull();
    }
  });
});

describe('the web backend', () => {
  const failing = (name: string): StorageErrorCode | null => {
    const e = new Error('x');
    e.name = name;
    let code: StorageErrorCode | null = null;
    return webBackend(() => {
      throw e;
    })
      .write('a', 'b')
      .catch((err: StorageError) => (code = err.code))
      .then(() => code) as unknown as StorageErrorCode;
  };
  it('says what went wrong', async () => {
    expect(await failing('QuotaExceededError')).toBe('full');
    expect(await failing('SecurityError')).toBe('denied');
    expect(await failing('TypeError')).toBe('unknown');
  });
});

describe('the desktop backend', () => {
  it("passes the shell's codes on, and calls anything else unknown", async () => {
    for (const code of STORAGE_ERROR_CODES)
      await expect(tauriBackend(() => Promise.reject(code)).read('a')).rejects.toMatchObject({
        name: 'StorageError',
        code,
      });
    for (const odd of ['a panic', new Error('x'), null, 7])
      await expect(tauriBackend(() => Promise.reject(odd)).read('a')).rejects.toMatchObject({
        code: 'unknown',
      });
  });

  it('a second copy of the game touches nothing and knows why', async () => {
    const calls: string[] = [];
    const dev = await hydrate(
      tauriBackend((cmd) => {
        calls.push(cmd);
        return Promise.reject('busy');
      }),
      { keys: () => null },
    );
    expect(dev.busy).toBe(true);
    expect(calls).toEqual(['store_read']);
  });
});

describe('failures reach the player', () => {
  it('a profile that is damaged beyond reading can be written again', async () => {
    const b = memoryBackend();
    let bad = true;
    const dev = await hydrate({
      ...b,
      read: async (n) => {
        if (bad && n === PROFILE) throw new StorageError('corrupt');
        return b.read(n);
      },
      write: async (n, x) => {
        bad = false;
        return b.write(n, x);
      },
    });
    await saveSettings(settings, dev);
    expect(loadSettings(await hydrate(b))).toEqual(settings);
  });

  it('every code has a sentence of its own', () => {
    const codes = STORAGE_ERROR_CODES;
    const said = codes.map((c) => t(`ui.storage.error.${c}`));
    for (const [i, s] of said.entries()) expect(s).not.toContain(codes[i]!.concat('.'));
    expect(new Set(said).size).toBe(codes.length);
    for (const s of said) expect(s).not.toMatch(/^ui\./);
  });

  it('a profile that cannot be written is reported, also when nobody listens yet', async () => {
    const dev = await hydrate(broken(memoryBackend(), 'full'));
    await saveSettings(settings, dev);
    expect(loadSettings(dev)).toEqual(settings); // it still holds for this session
    const heard: string[] = [];
    dev.listen((e) => heard.push(e.code));
    expect(heard).toEqual(['full']);
    await saveKnowledge(kb, dev);
    expect(heard).toEqual(['full', 'full']);
  });

  it('many changes at once become few writes, and the last one wins', async () => {
    const b = memoryBackend();
    let writes = 0;
    const dev = new Device({ ...b, write: (n, x) => (writes++, b.write(n, x)) });
    const all = Array.from({ length: 50 }, (_, i) =>
      saveSettings({ ...settings, scale: 100 + i }, dev),
    );
    await Promise.all(all);
    expect(writes).toBeLessThanOrEqual(2);
    expect(loadSettings(await hydrate(b)).scale).toBe(149);
  });

  it('a profile that could not be read is not overwritten unseen', async () => {
    const b = memoryBackend();
    await saveKnowledge(kb, await hydrate(b));
    let locked = true;
    const dev = await hydrate({
      ...b,
      read: async (n) => {
        if (locked && n === PROFILE) throw new StorageError('denied');
        return b.read(n);
      },
    });
    expect(loadKnowledge(dev)).toBeNull();
    await saveSettings(settings, dev); // still locked: nothing is written
    expect(loadKnowledge(await hydrate(b))).toEqual(kb);
    locked = false;
    await saveSettings(settings, dev);
    const next = await hydrate(b);
    expect(loadKnowledge(next)).toEqual(kb);
    expect(loadSettings(next)).toEqual(settings);
  });
});

describe('records from builds before 7b', () => {
  const meta = (id: string, savedAt: number, over: object = {}): object => ({
    id,
    kind: id.startsWith('slot') ? 'manual' : 'auto',
    slot: id.startsWith('slot') ? Number(id.slice(4)) : 0,
    runId: 'r',
    savedAt,
    nation: 'Valdoria',
    term: 1,
    cycle: savedAt,
    phase: 'Agenda',
    tier: 'Statesman',
    policy: 'termCheckpoint',
    version: 1,
    contentHash: 'h',
    bytes: 3,
    ...over,
  });
  const records = (): Record<string, string> => ({
    'mandate.settings': JSON.stringify(settings),
    'mandate.knowledge.v1': JSON.stringify(kb),
    'mandate.saves.index.v1': JSON.stringify([
      meta('slot1', 1),
      meta('slot2', 2, { dataKey: 'mandate.saves.data.slot2.b' }),
      meta('auto-r-1', 3),
      meta('slot3', 4),
    ]),
    'mandate.saves.data.slot1': 'one',
    'mandate.saves.data.slot2.b': 'two',
    'mandate.saves.data.auto-r-1': 'auto', // slot3 has lost its payload
  });
  const from = (r: Record<string, string>): OldPlaces => ({ keys: (k) => r[k] ?? null });

  it('brings over settings, knowledge and saves', async () => {
    const dev = await hydrate(memoryBackend(), from(records()));
    expect(loadSettings(dev)).toEqual(settings);
    expect(loadKnowledge(dev)).toEqual(kb);
    expect(listSaves(dev).map((m) => m.id)).toEqual(['auto-r-1', 'slot2', 'slot1']);
    const next = await hydrate(dev.backend);
    expect(loadSettings(next)).toEqual(settings);
    for (const [id, text] of [
      ['slot1', 'one'],
      ['slot2', 'two'],
      ['auto-r-1', 'auto'],
    ] as const)
      expect(await readSave(id, { dev: next, codec: plain })).toBe(text);
  });

  it('reads the oldest build: only a CRT switch', async () => {
    const dev = await hydrate(memoryBackend(), from({ 'mandate.crt': '1' }));
    expect(loadSettings(dev).crt).toBe(true);
  });

  it('runs once: what changed since is not undone by the old keys', async () => {
    const old = from(records());
    const dev = await hydrate(memoryBackend(), old);
    await saveSettings({ ...settings, scale: 110 }, dev);
    await forgetKnowledge(dev);
    const next = await hydrate(dev.backend, old);
    expect(loadSettings(next).scale).toBe(110);
    expect(loadKnowledge(next)).toBeNull();
  });

  it('a device that fills up part way keeps what fitted and finishes at the next start', async () => {
    const b = memoryBackend();
    const old = from(records());
    const tight = broken(b, 'full', (n) => n.includes('auto-r-1') || n === PROFILE);
    const dev = await hydrate(tight, old);
    const heard: string[] = [];
    dev.listen((e) => heard.push(e.code));
    expect(heard).toEqual(['full']);
    expect(loadSettings(dev)).toEqual(settings); // the session has them all the same
    expect(listSaves(dev).map((m) => m.id)).toEqual(['slot2', 'slot1']);
    const next = await hydrate(b, old);
    expect(listSaves(next).map((m) => m.id)).toEqual(['auto-r-1', 'slot2', 'slot1']);
    expect(loadKnowledge(next)).toEqual(kb);
  });

  it('works inside one localStorage that holds both', async () => {
    const s = fakeLocalStorage();
    for (const [k, v] of Object.entries(records())) s.setItem(k, v);
    const dev = await hydrate(
      webBackend(() => s),
      { keys: (k) => s.getItem(k) },
    );
    await writeSave('manual', 1, { ...listSaves(dev)[0]!, runId: 'r' }, 'newer', {
      dev,
      codec: plain,
      now: 99,
    });
    expect(await readSave('slot1', { dev, codec: plain })).toBe('newer');
    expect(s.getItem('mandate.saves.data.slot1')).toBe('one'); // the old keys stay
  });

  /** The .exe's first start with files, after the 7b build kept today's records in the browser. */
  it('moves what the 7b build kept in the browser into files', async () => {
    const s = fakeLocalStorage();
    for (const [k, v] of Object.entries(records())) s.setItem(k, v);
    const keys = (k: string): string | null => s.getItem(k);
    const web = webBackend(() => s);
    const before = await hydrate(web, { keys });
    await writeSave('manual', 4, { ...listSaves(before)[0]!, runId: 'r' }, 'four', {
      dev: before,
      codec: plain,
      now: 50,
    });
    await writeSave('manual', 1, { ...listSaves(before)[0]!, runId: 'r' }, 'one again', {
      dev: before,
      codec: plain,
      now: 60,
    });
    await deleteSave('slot2', before);
    await saveSettings({ ...settings, scale: 120 }, before);

    const files = new Map<string, string>();
    const dev = await hydrate(tauriBackend(fakeShell(files)), { keys, web });
    // slot2 was deleted in the 7b build: its older key must not bring it back.
    expect(listSaves(dev).map((m) => m.id)).toEqual(['slot1', 'slot4', 'auto-r-1']);
    expect(await readSave('slot1', { dev, codec: plain })).toBe('one again');
    expect(await readSave('slot4', { dev, codec: plain })).toBe('four');
    expect(loadSettings(dev).scale).toBe(120);
    expect(loadKnowledge(dev)).toEqual(kb);
    expect(files.has('saves/slot1.sav')).toBe(true);

    await deleteSave('slot4', dev);
    const next = await hydrate(tauriBackend(fakeShell(files)), { keys, web });
    expect(listSaves(next).map((m) => m.id)).toEqual(['slot1', 'auto-r-1']);
  });

  it('goes straight from the oldest keys to files', async () => {
    const s = fakeLocalStorage();
    for (const [k, v] of Object.entries(records())) s.setItem(k, v);
    const dev = await hydrate(tauriBackend(fakeShell()), {
      keys: (k) => s.getItem(k),
      web: webBackend(() => s),
    });
    expect(listSaves(dev).map((m) => m.id)).toEqual(['auto-r-1', 'slot2', 'slot1']);
    expect(loadSettings(dev)).toEqual(settings);
  });
});
