import type { Page } from '@playwright/test';

/** Start the page with these settings already stored, as an earlier session would have left them. */
export async function presetSettings(page: Page, settings: Record<string, unknown>): Promise<void> {
  await page.addInitScript((s) => {
    const key = 'mandate/profile.json'; // webBackend's prefix and PROFILE (src/storage.ts)
    if (localStorage.getItem(key) === null)
      localStorage.setItem(
        key,
        JSON.stringify({ v: 1, settings: s, knowledge: null, importedFrom: 'test' }),
      );
  }, settings);
}
