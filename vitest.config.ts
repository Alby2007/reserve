import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@reserve/sim': fileURLToPath(new URL('./packages/sim/src/index.ts', import.meta.url)),
      // The game's pixi dependency, followed through the workspace symlink so
      // renderer-adjacent modules can be unit-tested with real pixi objects.
      'pixi.js': fileURLToPath(new URL('./packages/game/node_modules/pixi.js', import.meta.url)),
    },
  },
  test: {
    testTimeout: 10000,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
