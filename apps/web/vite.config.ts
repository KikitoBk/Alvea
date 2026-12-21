import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // GitHub Pages serves the site under /Alvea/ (set by the deploy workflow).
  base: process.env.ALVEA_BASE ?? '/',
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    // PowerSync ships web workers and WASM files that must not be pre-bundled.
    exclude: ['@powersync/web'],
  },
  worker: {
    format: 'es',
  },
});
