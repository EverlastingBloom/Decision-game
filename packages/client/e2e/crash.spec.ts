/** Each kind of crash ends on the crash screen, once, and the last save loads from there (D-142). */
import { expect, test, type Page } from '@playwright/test';

const alert = (page: Page) => page.getByRole('alert').filter({ hasText: 'could not go on' });
const status = (page: Page) => page.getByRole('banner', { name: 'Status' });

async function play(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('spinbutton').fill('7');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(status(page)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('mandate/saves/index.json')))
    .toContain('Valdoria');
}

for (const [key, source] of [
  ['F2', 'the engine'],
  ['F3', 'a screen that cannot be drawn'],
  ['F4', 'an uncaught error'],
  ['F6', 'an unhandled promise'],
] as const)
  test(`${source}: the crash screen, then the last save`, async ({ page }) => {
    await play(page);
    await page.keyboard.press(key);
    await expect(alert(page)).toHaveCount(1);
    await expect(status(page)).toBeHidden();
    await page.keyboard.press(key); // what follows the first error is ignored
    await expect(alert(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'Load the last save' }).press('Enter');
    await expect(status(page)).toContainText('Cycle 1');
    await expect(alert(page)).toHaveCount(0);

    // Crashing again right after the load: that save is not offered a second time.
    await page.keyboard.press(key);
    await expect(alert(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Load the last save' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Main menu' }).click();
    await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
  });

test('a page that cannot start says so without any script', async ({ page }) => {
  await page.route('**/*.js', (r) => r.abort());
  await page.goto('/');
  await expect(page.getByText('Mandate has stopped')).toBeVisible({ timeout: 20_000 });
});
