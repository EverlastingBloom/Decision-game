/**
 * An error raised from a dialog shows on top of it (D-133 follow-up). The save and load window
 * used to cover the message with its dark backdrop, so a refused save looked like a dead button.
 */
import { expect, test, type Page } from '@playwright/test';

/** A save in slot 1 whose payload is not a save, under the keys every build can read. */
async function plantDamagedSave(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const save = {
      id: 'slot1',
      kind: 'manual',
      slot: 1,
      runId: 'test',
      savedAt: 1,
      nation: 'Valdoria',
      term: 1,
      cycle: 1,
      phase: 'Briefing',
      tier: 'Statesman',
      policy: 'termCheckpoint',
      version: 1,
      contentHash: 'test',
      bytes: 11,
    };
    localStorage.setItem('mandate.saves.index.v1', JSON.stringify([save]));
    localStorage.setItem('mandate.saves.data.slot1', 'gz:bm90Z3ppcA==');
  });
}

async function loadAndReadAlert(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Load game' });
  await dialog.getByRole('button', { name: 'Load', exact: true }).first().click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('That save could not be');
  const onTop = await alert.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(onTop, 'nothing covers the message').toBe(true);
  await alert.getByRole('button').click({ timeout: 5_000 });
  await expect(alert).toBeHidden();
  await expect(dialog).toBeVisible();
}

test('a refused load says so on top of the window, from the main menu', async ({ page }) => {
  await plantDamagedSave(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Load game' }).click();
  await loadAndReadAlert(page);
});

test('a refused load says so on top of the window, during a run', async ({ page }) => {
  await plantDamagedSave(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('banner', { name: 'Status' }).getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Load game' }).click();
  await loadAndReadAlert(page);
});
