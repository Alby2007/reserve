import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { localArtPlugin } from './src/localArtPlugin.ts';
import { localSavesPlugin } from './src/localSavesPlugin.ts';

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    localArtPlugin(),
    localSavesPlugin({ mode: mode === 'sandbox' ? 'sandbox' : 'normal' }),
  ],
  server: {
    watch: {
      ignored: ['**/.saves/**', '**/.saves-sandbox/**'],
    },
  },
  resolve: {
    alias: {
      '@reserve/sim': fileURLToPath(new URL('../sim/src/index.ts', import.meta.url)),
    },
  },
}));
