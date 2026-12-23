import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  // The pseudo (D-126) and crash-test (D-142) builds have their own configs.
  testIgnore: ['pseudo.spec.ts', 'crash.spec.ts'],
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4173',
    // Locally in Edge, the engine behind WebView2, like the pseudo scan.
    ...(process.env['CI'] ? {} : { channel: 'msedge' }),
  },
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
