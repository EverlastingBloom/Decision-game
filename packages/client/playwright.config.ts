import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testIgnore: 'pseudo.spec.ts', // the pseudo build has its own config (D-126)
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
