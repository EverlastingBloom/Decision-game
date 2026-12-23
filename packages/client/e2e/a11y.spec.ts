/**
 * Accessibility (section 18, D-148): an axe scan of every room, tab and dialog, as drawings and
 * as text; focus in dialogs; and a cycle played by roles, names and what is announced.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { presetSettings } from './profile';

test.describe.configure({ mode: 'parallel' });

const ROOMS = ['1', '2', '3', '4', '5', '6'];
const status = (page: Page) => page.getByRole('banner', { name: 'Status' });
const heard = (page: Page) => page.getByRole('log', { name: 'What just happened' });

async function startRun(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('spinbutton').fill('7');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(status(page)).toBeVisible();
}

for (const asText of [false, true])
  test(`axe finds nothing serious, ${asText ? 'as text' : 'as drawings'}`, async ({ page }) => {
    test.setTimeout(180_000);
    await presetSettings(page, { asText, calm: true, skipQuiet: false });
    await page.goto('/');
    const found = new Set<string>();
    const scan = async (where: string): Promise<void> => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      for (const v of violations)
        if (v.impact === 'serious' || v.impact === 'critical')
          for (const n of v.nodes) found.add(`${where}: ${v.id} ${n.target.join(' ')}`);
    };
    await expect(page.getByRole('button', { name: 'New game' })).toBeVisible();
    await scan('menu');
    await page.getByRole('button', { name: 'Settings' }).click();
    for (const tab of ['Display', 'Sound', 'Controls']) {
      await page.getByRole('tab', { name: tab }).click();
      await scan(`settings ${tab}`);
    }
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'How to play' }).click();
    await scan('how to play');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New game' }).click();
    await scan('new game');
    await page.getByRole('spinbutton').fill('7');
    await page.getByRole('button', { name: 'Begin' }).click();
    await scan('prologue');
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(status(page)).toBeVisible();
    for (let i = 0; i < 10; i++) await page.keyboard.press('Space');
    for (const key of ROOMS) {
      await page.keyboard.press('1');
      await page.keyboard.press(key);
      const tabs = page.locator('.room-tabs').getByRole('tab');
      for (let i = 0; i < Math.max(1, await tabs.count()); i++) {
        if (i < (await tabs.count())) await tabs.nth(i).click();
        await scan(`room ${key} tab ${i + 1}`);
      }
    }
    await page.keyboard.press('1');
    await page.getByRole('button', { name: 'Liberal Forum' }).first().press('Enter');
    await scan('file');
    await page.keyboard.press('Escape');
    if (!asText) {
      await page.getByRole('button', { name: 'Liberal Forum' }).first().click();
      await scan('wheel');
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press('Escape');
    await scan('pause');
    await page.getByRole('button', { name: 'Save game' }).click();
    await scan('saves');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('6');
    await page.getByRole('tab', { name: 'Situation' }).click();
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('button', { name: 'Resign' }).last().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await scan('post-mortem');
    expect([...found].sort()).toEqual([]);
  });

test('a dialog takes the focus, keeps it, and gives it back', async ({ page }) => {
  await presetSettings(page, { calm: true });
  await page.goto('/');
  const opener = page.getByRole('button', { name: 'Settings' });
  await opener.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const within = () => dialog.evaluate((d) => d.contains(document.activeElement));
  expect(await within()).toBe(true);
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press(i < 15 ? 'Tab' : 'Shift+Tab');
    expect(await within()).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('a cycle by roles and names alone, hearing each step', async ({ page }) => {
  await presetSettings(page, { asText: true, calm: true, skipQuiet: false });
  await page.goto('/');
  await startRun(page);
  // The map as a table: choose a party by name, and act on it.
  const parties = page.getByRole('table', { name: 'Parliament' });
  await expect(parties.getByRole('row')).toHaveCount(6);
  await parties.getByRole('button', { name: 'Liberal Forum' }).click();
  await page.getByRole('button', { name: 'Queue: Sound out' }).click();
  await page
    .getByRole('dialog', { name: 'Liberal Forum' })
    .getByRole('button', { name: 'Close' })
    .click();
  await expect(parties.getByRole('button', { name: 'Liberal Forum' })).toBeFocused();
  for (const phase of ['Agenda', 'Negotiation', 'Resolution', 'Aftermath', 'Briefing']) {
    await page.getByRole('button', { name: /^Next phase/ }).click();
    await expect(heard(page)).toContainText(`, ${phase}.`);
    if (phase === 'Resolution') await expect(heard(page)).toContainText('Sound out, Liberal Forum');
  }
  await expect(heard(page)).toContainText('Cycle 2');
});
