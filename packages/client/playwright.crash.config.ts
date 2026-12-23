import { defineConfig } from '@playwright/test';

/** The crash-test build (D-142): keys that make each kind of crash. `pnpm test:crash`. */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'crash.spec.ts',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4175',
    ...(process.env['CI'] ? {} : { channel: 'msedge' }),
  },
  webServer: {
    command:
      'pnpm build:crashtest && pnpm exec vite preview --outDir dist-crashtest --port 4175 --strictPort',
    url: 'http://localhost:4175',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
