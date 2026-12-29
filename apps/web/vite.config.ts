import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Emoji names per language, loaded by the editor's emoji picker: only French is kept for offline. */
const FOREIGN_EMOJI_DATA = /\/(?!fr-)[a-z]{2}(-[a-z]+)?-[\w-]{8}-[\w-]{8}\.js$/;

export default defineConfig({
  // GitHub Pages serves the site under /Alvea/ (set by the deploy workflow).
  base: process.env.ALVEA_BASE ?? '/',
  plugins: [
    react(),
    tailwindcss(),
    // Installable app that opens without network: every file needed to start
    // is cached on first visit; a new version waits until the user accepts it.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Alvéa',
        short_name: 'Alvéa',
        description: 'Pages, tâches, jeux et idées, reliés dans un seul espace.',
        lang: 'fr',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        theme_color: '#0d0906',
        background_color: '#0d0906',
        // The phone's share menu: a video or a page goes straight to the add dialog.
        // Held down, the icon offers everything at once.
        shortcuts: [{ name: 'Tout voir', url: '.?ensemble', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] }],
        share_target: { action: '.?partage', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Notifications (decision 0030).
        importScripts: ['notices-sw.js'],
        // The .woff are those of the notebooks, for their PDF (decision 0051). The .bin is what the scanner knows of pages (decision 0054).
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2,wasm,webmanifest}', 'assets/*-latin-{400,700}-*.woff', 'assets/doccornernet*.bin'],
        // The encrypted SQLite builds are never used.
        // Penpot (88 MB) has a service worker of its own, that keeps it once opened.
        // PlantUML's emoji (2 MB) are kept the first time a diagram uses one; OpenCV (11 MB) the first time one scans in five photos,
        // what flattens a page (23 MB, 12 to fetch) and what reads one (5 MB) the first time they do (decision 0055).
        globIgnores: ['**/mc-wa-sqlite*', 'penpot/**', '**/emoji-????????.js', '**/opencv-*.js', '**/ort-wasm-*', '**/tesseract-core-*'],
        manifestTransforms: [async (entries) => ({ manifest: entries.filter((e) => !FOREIGN_EMOJI_DATA.test(`/${e.url}`)), warnings: [] })],
        // Hestia (decision 0037) is among them: a family tree opens offline too.
        // The SQLite engine (WASM) is about 2 MB.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/penpot\//, /\/hestia\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Anything else from this site (other languages' emoji data…): kept once fetched.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/assets/'),
            handler: 'CacheFirst',
            options: { cacheName: 'alvea-extra-assets', expiration: { maxEntries: 60 } },
          },
          {
            // Which drawing of the world is the last one (decision 0060): asked for when there is a network.
            urlPattern: ({ url }) => url.origin === 'https://tiles.openfreemap.org' && url.pathname === '/planet',
            handler: 'NetworkFirst',
            options: { cacheName: 'alvea-map-index', networkTimeoutSeconds: 4, expiration: { maxEntries: 2 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // The parts one has looked at stay, for when there is none.
            urlPattern: ({ url }) => url.origin === 'https://tiles.openfreemap.org' && url.pathname.startsWith('/planet/'),
            handler: 'CacheFirst',
            options: { cacheName: 'alvea-map-tiles', expiration: { maxEntries: 1500, maxAgeSeconds: 90 * 24 * 3600, purgeOnQuotaError: true }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  optimizeDeps: {
    // PowerSync ships web workers and WASM files that must not be pre-bundled.
    exclude: ['@powersync/web'],
  },
  worker: {
    format: 'es',
  },
});
