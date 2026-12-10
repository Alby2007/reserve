import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { localArtPlugin } from './src/localArtPlugin.ts';
import { localSavesPlugin } from './src/localSavesPlugin.ts';

export default defineConfig({
  plugins: [react(), localArtPlugin(), localSavesPlugin()],
  server: {
    watch: {
      ignored: ['**/.saves/**'],
    },
  },
  resolve: {
    alias: {
      '@reserve/sim': fileURLToPath(new URL('../sim/src/index.ts', import.meta.url)),
    },
  },
});
