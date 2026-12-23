import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { buildId } from './scripts/build-id.mjs';

const BUILD_ID = buildId();

export default defineConfig({
  plugins: [
    preact(),
    {
      // Read by scripts/build-archive.mjs, so the archive has the ID that is in the build.
      name: 'build-id',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build-id.txt', source: `${BUILD_ID}\n` });
      },
    },
  ],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', sourcemap: true },
});
