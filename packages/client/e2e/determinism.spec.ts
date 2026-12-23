/**
 * M0 gate, browser half: the client page computes the determinism probe and a short engine
 * run in the browser; both must equal the Node-generated golden values.
 *
 * The game opens on the new-game screen (D-100), behind a main menu and before a prologue once
 * those land (D-119), so each test starts a run first. The menu and prologue are optional here.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { presetSettings } from './profile';

const golden = JSON.parse(
  readFileSync(new URL('../../core/test/golden/determinism.json', import.meta.url), 'utf8'),
) as {
  probeHash: string;
  engine: { rulesHash: string; hash: string };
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
  const rulesHash = await page.getByTestId('rules-hash').textContent();
  expect(probe).toBe(golden.probeHash);
  expect(rulesHash).toBe(golden.engine.rulesHash);
  expect(engine).toBe(golden.engine.hash);
});

test('a full cycle can be played with the keyboard only', async ({ page }) => {
  // One phase per press here: quiet-phase skipping (D-109, on by default) is switched off.
  await presetSettings(page, { skipQuiet: false });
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

test('a save and a setting survive a restart, and records from older builds come over', async ({
  page,
}) => {
  // What a build before slice 7b left behind (D-140): no profile record, only the old key.
  await page.addInitScript(() => {
    if (localStorage.getItem('mandate/profile.json') === null)
      localStorage.setItem('mandate.settings', JSON.stringify({ skipQuiet: false, scale: 130 }));
  });
  await startRun(page);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('mandate/saves/index.json')))
    .toContain('Valdoria');
  await page.reload();
  const profile = await page.evaluate(() => localStorage.getItem('mandate/profile.json'));
  expect(JSON.parse(profile ?? '{}')).toMatchObject({
    v: 1,
    settings: { scale: 130 },
    importedFrom: 'localStorage',
  });
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('banner', { name: 'Status' })).toContainText('Cycle 1');
});

test('without a mouse: every room, an action, a save, and a key of your own', async ({ page }) => {
  await presetSettings(page, { skipQuiet: false, calm: true });
  await startRun(page);
  const status = page.getByRole('banner', { name: 'Status' });
  const room = (name: string) => page.getByRole('region', { name, exact: true });
  for (const [key, name] of [
    ['2', 'Briefing'],
    ['3', 'Cabinet'],
    ['4', 'Parliament'],
    ['5', 'Notebook'],
    ['6', 'War room'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(room(name)).toBeVisible();
  }
  await page.keyboard.press('1');

  // An action: a face on the map opens its file, and the file has the actions.
  await page.getByRole('button', { name: 'Liberal Forum' }).first().press('Enter');
  const file = page.getByRole('dialog', { name: 'Liberal Forum' });
  await expect(file).toBeVisible();
  await file
    .getByRole('button', { name: /Sound out/ })
    .first()
    .press('Enter');
  await expect(page.getByRole('button', { name: /^Queued: 1/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(file).toBeHidden();

  // A key of your own, and it works at once: N ends the phase, Space no longer does.
  await page.getByRole('button', { name: 'Settings' }).press('Enter');
  await page.getByRole('tab', { name: 'Controls' }).press('Enter');
  await page.getByRole('button', { name: /^Next phase: / }).press('Enter');
  await page.keyboard.press('2');
  await expect(page.getByText('2 already does something else: Open Country.')).toBeVisible();
  await page.getByRole('button', { name: /^Next phase: / }).press('Enter');
  await page.keyboard.press('n');
  await expect(page.getByText('Next phase is now N.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Space');
  await expect(status).toContainText('Briefing');
  await page.keyboard.press('n');
  await expect(status).toContainText('Agenda');

  // A save, from the menu.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save game' }).press('Enter');
  await page.getByRole('button', { name: 'Save here' }).first().press('Enter');
  await expect(page.getByText('Saved to slot 1.')).toBeVisible();

  // After a restart the key is still yours.
  await page.reload();
  await page.getByRole('button', { name: /^Continue/ }).press('Enter');
  await expect(status).toContainText('Agenda');
  await page.keyboard.press('n');
  await expect(status).toContainText('Negotiation');
});

test('a setting changed during a run counts for the keys at once', async ({ page }) => {
  await presetSettings(page, { skipQuiet: true, calm: true });
  await startRun(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('switch').last().click(); // skip quiet phases: off
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Space');
  await expect(page.getByRole('banner', { name: 'Status' })).toContainText('Agenda');
});
