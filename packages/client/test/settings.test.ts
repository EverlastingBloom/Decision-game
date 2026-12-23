/**
 * Display settings live in the profile record, and a damaged or out-of-range one falls back field
 * by field instead of reaching the page.
 */
import { describe, expect, it } from 'vitest';
import { loadSettings, saveSettings, SCALE_MAX, SCALE_MIN, type Settings } from '../src/settings';
import { hydrate } from '../src/hydrate';
import { Device, memoryBackend } from '../src/storage';

function stored(settings: unknown): Device {
  const dev = new Device(memoryBackend());
  dev.profile.settings = settings;
  return dev;
}

const defaults: Settings = {
  scale: SCALE_MIN,
  contrast: false,
  calm: false,
  crt: false,
  skipQuiet: true,
};

describe('settings in the profile', () => {
  it('round-trip through the device', async () => {
    const dev = new Device(memoryBackend());
    const s: Settings = { scale: 150, contrast: true, calm: true, crt: true, skipQuiet: false };
    await saveSettings(s, dev);
    expect(loadSettings(dev)).toEqual(s);
    expect(loadSettings(await hydrate(dev.backend))).toEqual(s);
  });

  it('ignore records and fields they cannot use', () => {
    expect(loadSettings(new Device(memoryBackend()))).toEqual(defaults);
    for (const raw of [null, 5, [], 'x']) expect(loadSettings(stored(raw))).toEqual(defaults);
    const odd = { scale: 'huge', contrast: 'yes', calm: 1, crt: null, skipQuiet: false, other: 1 };
    expect(loadSettings(stored(odd))).toEqual({ ...defaults, skipQuiet: false });
  });

  it('keep the scale inside what the dialog offers', () => {
    expect(loadSettings(stored({ scale: 9000 })).scale).toBe(SCALE_MAX);
    expect(loadSettings(stored({ scale: 0 })).scale).toBe(SCALE_MIN);
    expect(loadSettings(stored({ scale: 130 })).scale).toBe(130);
  });
});
