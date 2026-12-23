/**
 * The game with and without its pictures (section 18, test 2; D-152): the same build, one of them
 * made as if packages/content/art held no image. Both play a term's start and open the papers.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { presetSettings } from './profile';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
let dir = '';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dir = mkdtempSync(join(tmpdir(), 'mandate-noart-'));
  let cut = 0;
  await build({
    root: fileURLToPath(new URL('..', import.meta.url)),
    logLevel: 'silent',
    build: { outDir: dir, emptyOutDir: true, sourcemap: false, minify: false },
    plugins: [
      {
        name: 'no-art',
        enforce: 'pre',
        transform(code, id) {
          if (!id.endsWith('/src/art.ts')) return null;
          const out = code.replace("'../../content/art/**/*.png'", "'./no-such-folder/*.png'");
          if (out !== code) cut++;
          return out;
        },
      },
    ],
  });
  expect(cut, 'the pictures were taken out').toBe(1);
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function readThePapers(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('spinbutton').fill('7');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByRole('banner', { name: 'Status' })).toBeVisible();
  for (let i = 0; i < 15; i++) await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await page.locator('.paper .lead').scrollIntoViewIfNeeded();
  await page.getByRole('tab', { name: 'Press room' }).click();
  await expect(page.locator('.sheet-headline')).toHaveCount(4);
  // a tab opens at its top, wherever the last one was scrolled to
  expect(await page.locator('.window-body').evaluate((el) => el.scrollTop)).toBe(0);
  expect(errors).toEqual([]);
}

test('without any picture the papers still read', async ({ page }) => {
  await presetSettings(page, { calm: true });
  await page.route('http://noart.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = join(dir, path === '/' ? 'index.html' : path);
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: readFileSync(file),
      contentType: TYPES[extname(file)] ?? 'application/octet-stream',
    });
  });
  await page.goto('http://noart.test/');
  await readThePapers(page);
  await expect(page.locator('img.pic')).toHaveCount(0);
});

test('with them, every paper has its emblem and neighbours differ', async ({ page }) => {
  await presetSettings(page, { calm: true });
  await page.goto('/');
  await readThePapers(page);
  await expect(page.locator('.sheet-mark')).toHaveCount(4);
  const photos = page.locator('.sheet-photo');
  await expect(photos).toHaveCount(4);
  const src = await photos.evaluateAll((all) => all.map((x) => (x as HTMLImageElement).src));
  expect(src[0]).not.toBe(src[1]);
  // drawn at a whole multiple of their own pixels, and loaded
  for (const [w, own] of await photos.evaluateAll((all) =>
    all.map((x) => [(x as HTMLImageElement).clientWidth, (x as HTMLImageElement).naturalWidth]),
  ))
    expect(w).toBe((own ?? 0) * 2);
});
