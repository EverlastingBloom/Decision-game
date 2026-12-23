/**
 * Listening without ears (D-150): every effect and layer is rendered to samples and measured,
 * and the player is asked whether it really stops when a volume is 0.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { CUES } from '../src/audio/cues';
import { LAYERS } from '../src/audio/mix';

test.describe.configure({ mode: 'parallel', timeout: 120_000 });

let code = '';
test.beforeAll(async () => {
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL('./sound-entry.ts', import.meta.url)),
        formats: ['iife'],
        name: 'Sound',
      },
    },
  });
  const first = Array.isArray(out) ? out[0] : out;
  if (first && 'output' in first) code = first.output[0].code;
});

interface Take {
  peak: number;
  /** Loudness over the sounding part, in dB under full. */
  db: number;
  /** Loudness of the last tenth of a second: 0 means it ended by itself. */
  tail: number;
  samples?: number[];
}

/** Render `what` through the real desk with every bus full. */
async function render(page: Page, what: string[], seconds: number, keep = false): Promise<Take> {
  return page.evaluate(
    async ({ what, seconds, keep }) => {
      const S = (window as unknown as { Sound: never }).Sound as unknown as {
        buildDesk: (
          c: BaseAudioContext,
          v: object,
        ) => { sfx: AudioNode; layers: Record<string, GainNode> };
        EFFECTS: Record<string, (c: BaseAudioContext, o: AudioNode, at: number) => number>;
        playBar: (c: BaseAudioContext, o: object, m: object, at: number, bar: number) => void;
        BAR: number;
        SILENCE: Record<string, number>;
      };
      const ctx = new OfflineAudioContext(1, 44100 * seconds, 44100);
      const desk = S.buildDesk(ctx, { master: 100, music: 100, sfx: 100, ui: 100 });
      const mix = { ...S.SILENCE };
      for (const w of what) {
        const layer = desk.layers[w];
        if (layer) {
          layer.gain.value = 1;
          mix[w] = 1;
        } else S.EFFECTS[w]?.(ctx, desk.sfx, 0.01);
      }
      if (Object.values(mix).some((x) => x > 0))
        for (let bar = 0; bar * S.BAR < seconds; bar++)
          S.playBar(ctx, desk.layers, mix, bar * S.BAR + 0.01, bar);
      const d = (await ctx.startRendering()).getChannelData(0);
      const rms = (a: number, b: number): number => {
        let sum = 0;
        for (let i = a; i < b; i++) sum += (d[i] ?? 0) ** 2;
        return Math.sqrt(sum / Math.max(1, b - a));
      };
      let peak = 0;
      let end = 0;
      for (let i = 0; i < d.length; i++) {
        const x = Math.abs(d[i] ?? 0);
        if (x > peak) peak = x;
        if (x > 0.003) end = i;
      }
      return {
        peak,
        db: 20 * Math.log10(rms(0, end) || 1e-9),
        tail: rms(d.length - 4410, d.length),
        ...(keep ? { samples: Array.from(d, (x) => Math.round(x * 32767)) } : {}),
      };
    },
    { what, seconds, keep },
  );
}

function wav(samples: number[]): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(44100, 24);
  b.writeUInt32LE(88200, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((x, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, x)), 44 + i * 2));
  return b;
}

test('every sound is heard, ends, and never clips, even all at once', async ({ page }) => {
  await page.goto('/');
  await page.addScriptTag({ content: code });
  const takes: Record<string, Take> = {};
  /** `SOUND_OUT=<folder>` also writes what was rendered, to listen to. */
  const out = process.env['SOUND_OUT'];
  const take = async (name: string, what: string[], seconds: number): Promise<Take> => {
    const r = await render(page, what, seconds, out !== undefined);
    if (out !== undefined && r.samples) writeFileSync(`${out}/${name}.wav`, wav(r.samples));
    return (takes[name] = r);
  };
  for (const id of CUES) {
    const r = await take(id, [id], 6);
    expect(r.db, `${id} is too quiet`).toBeGreaterThan(-42);
    expect(r.tail, `${id} does not end`).toBeLessThan(0.001);
  }
  for (const l of LAYERS)
    expect((await take(l, [l], 14)).db, `${l} is too quiet`).toBeGreaterThan(-45);
  await take('all-layers', [...LAYERS], 14);
  await take('everything', [...LAYERS, ...CUES], 14);
  for (const [name, r] of Object.entries(takes)) expect(r.peak, `${name} clips`).toBeLessThan(0.99);
  console.log('| Sound | Peak | Loudness dB |\n| --- | --- | --- |');
  for (const [name, r] of Object.entries(takes))
    console.log(`| ${name} | ${r.peak.toFixed(2)} | ${r.db.toFixed(0)} |`);
});

test('volume 0 stops the work, and so does leaving the window', async ({ page }) => {
  await page.goto('/');
  await page.addScriptTag({ content: code });
  const seen = await page.evaluate(async () => {
    const S = (window as unknown as { Sound: { Player: new (make: () => AudioContext) => never } })
      .Sound;
    let made = 0;
    const ctx = new AudioContext();
    const create = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => (made++, create());
    const p = new S.Player(() => ctx) as unknown as {
      start(): void;
      configure(s: object): void;
      setMix(m: object): void;
      cues(c: object[]): void;
      click(): void;
      arm(): void;
      composing: boolean;
    };
    const volume = { master: 50, music: 50, sfx: 50, ui: 50 };
    const all = { base: 1, tension: 1, crisis: 1, heartbeat: 1 };
    const out: Record<string, unknown> = {};
    p.arm();
    p.configure({ volume, muteOnBlur: true });
    p.setMix(all);
    p.start();
    out['playing'] = [p.composing, made > 0];
    p.configure({ volume: { ...volume, music: 0, sfx: 0, ui: 0 }, muteOnBlur: true });
    made = 0;
    p.cues([{ id: 'phone', level: 1 }]);
    p.click();
    await new Promise((r) => setTimeout(r, 900));
    out['off'] = [p.composing, made, ctx.state];
    p.configure({ volume, muteOnBlur: true });
    await new Promise((r) => setTimeout(r, 300));
    out['on again'] = [p.composing, made > 0];
    window.dispatchEvent(new Event('blur'));
    made = 0;
    p.cues([{ id: 'phone', level: 1 }]);
    await new Promise((r) => setTimeout(r, 700));
    out['away'] = [p.composing, made];
    window.dispatchEvent(new Event('focus'));
    out['back'] = [p.composing];
    p.configure({ volume, muteOnBlur: false });
    window.dispatchEvent(new Event('blur'));
    out['away, allowed'] = [p.composing];
    await ctx.close();
    return out;
  });
  expect(seen).toEqual({
    playing: [true, true],
    off: [false, 0, 'suspended'],
    'on again': [true, true],
    away: [false, 0],
    back: [true],
    'away, allowed': [true],
  });
});

test('captions say what is heard, and only when asked for', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Sound' }).click();
  await expect(page.getByRole('slider')).toHaveCount(4);
  const captions = page.locator('.setting', { hasText: 'Captions for sounds' }).getByRole('switch');
  await captions.click();
  await expect(captions).toBeChecked();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('spinbutton').fill('7');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByRole('banner', { name: 'Status' })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Space');
  await expect(page.getByRole('list', { name: 'Captions for sounds' })).toContainText(
    'Papers rustle.',
  );
  // They go again, also when more came after them.
  await expect(page.locator('.captions li')).toHaveCount(0, { timeout: 8_000 });
});
