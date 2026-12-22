/**
 * M0 gate, browser half: the client page computes the determinism probe and a short engine
 * run in the browser; both must equal the Node-generated golden values.
 *
 * The game opens on the new-game screen (D-100), behind a main menu and before a prologue once
 * those land (D-119), so each test starts a run first. The menu and prologue are optional here.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const golden = JSON.parse(
  readFileSync(new URL('../../core/test/golden/determinism.json', import.meta.url), 'utf8'),
) as {
  probeHash: string;
  engine: { contentHash: string; hash: string };
};

/** Menu (if any), the new-game screen with a fixed world, the prologue (if any): by keyboard. */
async function startRun(page: Page): Promise<void> {
  await page.goto('/');
  const begin = page.getByRole('button', { name: 'Begin' });
  const menuNew = page.getByRole('button', { name: 'New game' });
  await expect(begin.or(menuNew)).toBeVisible();
  if (await menuNew.isVisible()) await menuNew.press('Enter');
  await page.getByRole('spinbutton').fill('7');
  await begin.press('Enter');
  const skip = page.getByRole('button', { name: 'Skip' });
  const status = page.getByRole('banner', { name: 'Status' });
  await expect(skip.or(status)).toBeVisible();
  if (await skip.isVisible()) await skip.press('Enter');
  await expect(status).toBeVisible();
}

test('browser determinism matches Node goldens', async ({ page }) => {
  await startRun(page);
  // The build panel works its hashes out when it is first opened.
  await page.locator('details.build').evaluate((d) => d.setAttribute('open', ''));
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
  await startRun(page);
  const ok = page.getByRole('button', { name: 'OK', exact: true });
  if (await ok.isVisible()) await ok.press('Enter');
  const status = page.getByRole('banner', { name: 'Status' });
  await expect(status).toContainText('Cycle 1');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Space');
  // The status bar names the phase; five presses go round one full cycle back to Briefing.
  await expect(status).toContainText('Briefing');
  await expect(status).toContainText('Cycle 2');
});
