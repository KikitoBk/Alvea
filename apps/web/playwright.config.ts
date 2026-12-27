import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the production build (vite preview).
 * Install a browser once with `pnpm exec playwright install chromium`, or point
 * CHROME_PATH at an existing Chrome.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  // Two browsers with a database each, on a small machine: slow is not broken.
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    // The browser's own made-up camera, for the scanner.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) },
  },
  webServer: {
    command: 'pnpm run widget && pnpm build && pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    // Always test a fresh build: a leftover preview server would serve stale code.
    reuseExistingServer: false,
    timeout: 120_000,
    // Accounts on, pointed at hosts that tests intercept (e2e/account.spec.ts).
    // Signed out, the app never calls them.
    env: {
      VITE_SUPABASE_URL: 'https://supabase.test',
      VITE_SUPABASE_ANON_KEY: 'test-publishable-key',
      VITE_POWERSYNC_URL: 'https://powersync.test',
      VITE_TEST_DB: '1',
    },
  },
});
