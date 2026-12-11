/**
 * M0 gate, browser half: the client page computes the determinism probe and a short engine
 * run in the browser; both must equal the Node-generated golden values.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const golden = JSON.parse(
  readFileSync(new URL('../../core/test/golden/determinism.json', import.meta.url), 'utf8'),
) as {
  probeHash: string;
  engine: { contentHash: string; hash: string };
};

test('browser determinism matches Node goldens', async ({ page }) => {
  await page.goto('/');
  const probe = await page.getByTestId('probe-hash').textContent();
  const engine = await page.getByTestId('engine-hash').textContent();
  const contentHash = await page.getByTestId('content-hash').textContent();
  expect(probe).toBe(golden.probeHash);
  expect(contentHash).toBe(golden.engine.contentHash);
  expect(engine).toBe(golden.engine.hash);
});

test('a full cycle can be played with the keyboard only', async ({ page }) => {
  // One phase per press here: quiet-phase skipping (D-109, on by default) is switched off.
  await page.addInitScript(() => {
    localStorage.setItem('mandate.settings', JSON.stringify({ skipQuiet: false }));
  });
  await page.goto('/');
  const ok = page.getByRole('button', { name: 'OK' });
  if (await ok.isVisible()) await ok.press('Enter');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Space');
  // The status bar names the phase; five presses go round one full cycle back to Briefing.
  await expect(page.getByRole('banner', { name: 'Status' })).toContainText('Briefing');
  await expect(page.getByRole('banner', { name: 'Status' })).toContainText('Cycle 2');
});
