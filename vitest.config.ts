import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    pool: 'forks',
    // Section 20 coverage gates (M11 slice 2, D-125): `pnpm test:coverage`. Measured on the pure
    // engine; the floors are the spec's (core lines 85%, branches 75%; pure math and rules
    // modules 95% of lines). Type-only files carry no runtime code, so they are left out.
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**/*.ts'],
      exclude: [
        'packages/core/src/state/types.ts',
        'packages/core/src/engine/events.ts',
        'packages/core/src/engine/commands.ts',
      ],
      reporter: ['text-summary', 'json-summary'],
      thresholds: {
        lines: 85,
        branches: 75,
        'packages/core/src/math/**': { lines: 95 },
        'packages/core/src/checks/**': { lines: 95 },
      },
    },
  },
});
