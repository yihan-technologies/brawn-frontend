import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@brawn/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // The live suite performs sequential encrypted/graph link queries against
    // a real testserver; allow headroom for the final notification projection.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
