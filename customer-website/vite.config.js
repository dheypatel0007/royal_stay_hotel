import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  cacheDir: path.join(os.tmpdir(), 'royal-stay-hotel-vite-customer'),
  server: {
    port: 5174,
    strictPort: true,
    watch: {
      ignored: ['**/server/**', '**/migration/**', '**/.git/**'],
    },
  },
});
