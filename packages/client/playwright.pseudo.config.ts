import { defineConfig } from '@playwright/test';

/**
 * The pseudo-locale scan (M11 slice 3, D-126): the pseudo build (every string accented, bracketed
 * and 35% longer) at 100% and 200% interface size, checked on every screen for clipped text.
 * `pnpm test:pseudo`. Locally it runs in Edge, the engine behind WebView2.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'pseudo.spec.ts',
  timeout: 180_000,
  // Four sizes, side by side.
  fullyParallel: true,
  workers: process.env['CI'] ? 2 : 4,
  use: {
    baseURL: 'http://localhost:4174',
    viewport: { width: 1920, height: 1080 },
    ...(process.env['CI'] ? {} : { channel: 'msedge' }),
  },
  webServer: {
    command:
      'pnpm build:pseudo && pnpm exec vite preview --outDir dist-pseudo --port 4174 --strictPort',
    url: 'http://localhost:4174',
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
