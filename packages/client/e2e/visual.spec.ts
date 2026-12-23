/**
 * Two screens to prove the harness (D-149). The full set is recorded once the art has landed
 * (slice 8g), so the pictures are not thrown away twice.
 */
import { expect, test, type Page } from '@playwright/test';
import { presetSettings } from './profile';

async function desk(page: Page): Promise<void> {
  await presetSettings(page, { calm: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('spinbutton').fill('7');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByRole('banner', { name: 'Status' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('.save-chip')).toHaveCount(0); // the note after the first autosave
  await page.mouse.move(0, 0);
}

test('the desk', async ({ page }) => {
  await desk(page);
  await expect(page).toHaveScreenshot('desk.png');
});

test('parliament', async ({ page }) => {
  await desk(page);
  await page.keyboard.press('4');
  await expect(page.getByRole('region', { name: 'Parliament', exact: true })).toBeVisible();
  await expect(page).toHaveScreenshot('parliament.png');
});
