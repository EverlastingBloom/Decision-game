import { defineConfig } from '@playwright/test';

/**
 * Screenshots against stored ones (D-149). Section 18 allows 0.5% to differ, but on this screen
 * that is ten faces, so the limit is a tenth of it: less than one face on the map. `pnpm test:visual`;
 * `pnpm test:visual --update-snapshots` is the only way to change them, in a commit that says why.
 * Always Edge on Windows, which is what players have: text draws differently elsewhere.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'visual.spec.ts',
  timeout: 60_000,
  snapshotPathTemplate: 'e2e/baselines/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.0005, animations: 'disabled' } },
  use: {
    baseURL: 'http://localhost:4176',
    channel: 'msedge',
    viewport: { width: 1920, height: 1080 },
    locale: 'en-GB',
    timezoneId: 'UTC',
  },
  webServer: {
    command: 'pnpm build && pnpm exec vite preview --port 4176 --strictPort',
    url: 'http://localhost:4176',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
