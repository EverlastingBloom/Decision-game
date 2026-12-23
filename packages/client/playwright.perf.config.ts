import { defineConfig } from '@playwright/test';

/** Frame and input times in a late run (D-149). `pnpm test:perf`; prints a table. */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'perf.spec.ts',
  timeout: 120_000,
  use: {
    baseURL: 'http://localhost:4177',
    channel: 'msedge',
    viewport: { width: 1920, height: 1080 },
  },
  webServer: {
    command:
      'pnpm exec tsx ../testkit/scripts/perf-save.ts e2e/.perf/save.json && pnpm build && pnpm exec vite preview --port 4177 --strictPort',
    url: 'http://localhost:4177',
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
