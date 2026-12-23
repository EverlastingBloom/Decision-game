/**
 * Display settings live in the profile record, and a damaged or out-of-range one falls back field
 * by field instead of reaching the page.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_VOLUMES } from '../src/audio/bus';
import { DEFAULT_KEYS } from '../src/keys';
import {
  loadSettings,
  saveSettings,
  SCALE_MAX,
  SCALE_MIN,
  sizeFactors,
  type Settings,
} from '../src/settings';
import { hydrate } from '../src/hydrate';
import { Device, memoryBackend } from '../src/storage';

function stored(settings: unknown): Device {
  const dev = new Device(memoryBackend());
  dev.profile.settings = settings;
  return dev;
}

const defaults: Settings = {
  v: 2,
  scale: SCALE_MIN,
  text: SCALE_MIN,
  contrast: false,
  calm: false,
  crt: false,
  skipQuiet: true,
  colorblind: false,
  asText: false,
  keys: DEFAULT_KEYS,
  volume: DEFAULT_VOLUMES,
  muteOnBlur: true,
  captions: false,
};

describe('settings in the profile', () => {
  it('round-trip through the device', async () => {
    const dev = new Device(memoryBackend());
    const s: Settings = {
      v: 2,
      scale: 150,
      text: 130,
      contrast: true,
      calm: true,
      crt: true,
      skipQuiet: false,
      colorblind: true,
      asText: false,
      keys: { ...DEFAULT_KEYS, inbox: 'q' },
      volume: { master: 40, music: 0, sfx: 100, ui: 5 },
      muteOnBlur: false,
      captions: true,
    };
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

  it('check each volume by itself', () => {
    const volume = { master: 500, music: -3, sfx: 'loud', ui: 20, other: 1 };
    expect(loadSettings(stored({ volume })).volume).toEqual({
      ...DEFAULT_VOLUMES,
      master: 100,
      music: 0,
      ui: 20,
    });
    expect(loadSettings(stored({ volume: 'x' })).volume).toEqual(DEFAULT_VOLUMES);
  });

  it('read a version 1 record with nothing lost', () => {
    const v1 = { scale: 140, contrast: true, calm: true, crt: true, skipQuiet: false };
    expect(loadSettings(stored(v1))).toEqual({ ...defaults, ...v1 });
  });
});

describe('sizes', () => {
  const HD = { width: 1920, height: 1080 };
  const at = (scale: number, text: number, window = HD): ReturnType<typeof sizeFactors> =>
    sizeFactors({ scale, text }, window);

  it('give what was asked for where there is room', () => {
    expect(at(100, 100)).toEqual({ zoom: 1, text: 1, bar: 1 });
    expect(at(200, 100)).toEqual({ zoom: 2, text: 1, bar: 1 });
    expect(at(100, 200)).toMatchObject({ zoom: 1, text: 2 });
  });

  it('never magnify the bars past the room the layout needs', () => {
    for (const window of [HD, { width: 960, height: 600 }, { width: 1280, height: 800 }])
      for (let scale = SCALE_MIN; scale <= SCALE_MAX; scale += 10)
        for (let text = SCALE_MIN; text <= SCALE_MAX; text += 10) {
          const f = at(scale, text, window);
          expect(f.zoom * f.bar * 960).toBeLessThanOrEqual(window.width + 1e-6);
          expect(f.zoom * f.text).toBeLessThanOrEqual(3 + 1e-6);
          for (const x of Object.values(f)) expect(x).toBeGreaterThanOrEqual(1);
        }
  });

  it('do not shrink the game in a window smaller than the shell allows', () => {
    expect(at(200, 200, { width: 500, height: 300 })).toMatchObject({ zoom: 1, bar: 1 });
  });
});
