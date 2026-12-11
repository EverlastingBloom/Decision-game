import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

// The gate tier (D-108): the same files as `pnpm test`, with every milestone gate and statistical
// band test at full size. Extends the base config so `include`, the pool and the timeouts stay.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      env: { MANDATE_GATES: 'full' },
    },
  }),
);
