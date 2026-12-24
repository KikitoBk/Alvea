import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** The page of the Android widget (decision 0042): its files go into the app of apps/android, never on the site. */
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist-widget', target: 'chrome100', rollupOptions: { input: 'widget.html' } },
});
