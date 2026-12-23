/**
 * How long the player waits (section 18, D-149): from a key or click to the frame that shows its
 * result, and the frames while the pointer sweeps the map, in a run at cycle 40.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { presetSettings } from './profile';

/** Loose on purpose: CI has no graphics card. The numbers that count are read on a real one. */
const LIMITS = { input: 1000, frame: 100 };
const ROUNDS = 5;

const at95 = (xs: number[]): number =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))] ?? 0;
const at50 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

/** Time from the next input event to the end of the frame that follows it. */
async function timed(page: Page, act: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __took?: Promise<number> };
    w.__took = new Promise((done) => {
      const start = (e: Event): void => {
        for (const k of ['keydown', 'click']) window.removeEventListener(k, start, true);
        // Two frames: the first draws the change, the second starts once it is on screen.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => done(performance.now() - e.timeStamp)),
        );
      };
      for (const k of ['keydown', 'click']) window.addEventListener(k, start, true);
    });
  });
  await act();
  return page.evaluate(() => (window as unknown as { __took: Promise<number> }).__took);
}

test('a late run answers quickly', async ({ page }) => {
  const records = JSON.parse(
    readFileSync(new URL('./.perf/save.json', import.meta.url), 'utf8'),
  ) as Record<string, string>;
  await presetSettings(page, { skipQuiet: false });
  await page.addInitScript((all) => {
    for (const [name, text] of Object.entries(all)) localStorage.setItem(`mandate/${name}`, text);
  }, records);
  await page.goto('/');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('banner', { name: 'Status' })).toBeVisible();
  await page.waitForTimeout(500);

  const took: Record<string, number[]> = {};
  const add = (what: string, ms: number): void => void (took[what] ??= []).push(ms);
  const party = page.locator('.tok-party').first();
  for (let i = 0; i < ROUNDS; i++) {
    for (const [key, name] of [
      ['2', 'open Country'],
      ['3', 'open People'],
      ['4', 'open Parliament'],
      ['5', 'open Notebook'],
      ['6', 'open World'],
      ['1', 'back to the Map'],
    ] as const)
      add(name, await timed(page, () => page.keyboard.press(key)));
    add('open the wheel', await timed(page, () => party.click()));
    await page.keyboard.press('Escape');
    add('open a file', await timed(page, () => party.press('Enter')));
    await page.keyboard.press('Escape');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    add('next phase', await timed(page, () => page.keyboard.press('Space')));
    await page.waitForTimeout(200);
  }

  const box = await page.locator('.map-svg').boundingBox();
  if (!box) throw new Error('no map');
  const frames = page.evaluate(
    () =>
      new Promise<number[]>((done) => {
        const out: number[] = [];
        let last = performance.now();
        const next = (now: number): void => {
          out.push(now - last);
          last = now;
          if (out.length < 180) requestAnimationFrame(next);
          else done(out.slice(1));
        };
        requestAnimationFrame(next);
      }),
  );
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 4;
    await page.mouse.move(
      box.x + box.width * (0.5 + 0.35 * Math.cos(a)),
      box.y + box.height * (0.5 + 0.35 * Math.sin(a)),
    );
  }
  const sweep = await frames;

  const rows = Object.entries(took).map(([what, ms]) => [what, at50(ms), Math.max(...ms)] as const);
  console.log('| Input | Median ms | Slowest ms |\n| --- | --- | --- |');
  for (const [what, mid, worst] of rows)
    console.log(`| ${what} | ${mid.toFixed(0)} | ${worst.toFixed(0)} |`);
  console.log(
    `| frames, pointer over the map | ${at50(sweep).toFixed(1)} | 95%: ${at95(sweep).toFixed(1)} |`,
  );
  expect(Math.max(...rows.map((r) => r[2])), 'slowest input').toBeLessThan(LIMITS.input);
  expect(at95(sweep), '95th percentile frame').toBeLessThan(LIMITS.frame);
});
