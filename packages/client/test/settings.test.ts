/**
 * Display settings go through the StorageAdapter under their existing key, and a damaged or
 * out-of-range record falls back field by field instead of reaching the page.
 */
import { describe, expect, it } from 'vitest';
import { loadSettings, saveSettings, SCALE_MAX, SCALE_MIN, type Settings } from '../src/settings';
import type { StorageAdapter } from '../src/storage';

function memory(raw?: string): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>(raw === undefined ? [] : [['mandate.settings', raw]]);
  return {
    data,
    load: (k) => data.get(k) ?? null,
    save: (k, v) => void data.set(k, v),
    remove: (k) => void data.delete(k),
  };
}

const defaults: Settings = {
  scale: SCALE_MIN,
  contrast: false,
  calm: false,
  crt: false,
  skipQuiet: true,
};

describe('settings through the StorageAdapter', () => {
  it('round-trips under the key earlier builds used', () => {
    const m = memory();
    const s: Settings = { scale: 150, contrast: true, calm: true, crt: true, skipQuiet: false };
    saveSettings(s, m);
    expect([...m.data.keys()]).toEqual(['mandate.settings']);
    expect(loadSettings(m)).toEqual(s);
  });

  it('starts from the defaults, and reads the old CRT key', () => {
    const m = memory();
    expect(loadSettings(m)).toEqual(defaults);
    m.save('mandate.crt', '1');
    expect(loadSettings(m)).toEqual({ ...defaults, crt: true });
  });

  it('ignores records and fields it cannot use', () => {
    for (const raw of ['{not json', 'null', '5', '[]', '"x"'])
      expect(loadSettings(memory(raw)), raw).toEqual(defaults);
    const odd = { scale: 'huge', contrast: 'yes', calm: 1, crt: null, skipQuiet: false, other: 1 };
    expect(loadSettings(memory(JSON.stringify(odd)))).toEqual({ ...defaults, skipQuiet: false });
  });

  it('keeps the scale inside what the dialog offers', () => {
    expect(loadSettings(memory('{"scale":9000}')).scale).toBe(SCALE_MAX);
    expect(loadSettings(memory('{"scale":0}')).scale).toBe(SCALE_MIN);
    expect(loadSettings(memory('{"scale":130}')).scale).toBe(130);
  });
});
