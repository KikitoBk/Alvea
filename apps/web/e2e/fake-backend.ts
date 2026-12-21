import { expect, type Page, type Request } from '@playwright/test';

/** Supabase and PowerSync faked at the network level (see playwright.config.ts). */

export const USER_ID = '7d0f6c1e-1111-4222-8333-444455556666';
export const EMAIL = 'kilian@example.test';

export function fakeJwt() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, email: EMAIL, role: 'authenticated', aud: 'authenticated', exp })}.sig`;
}

export async function fakeBackend(page: Page) {
  const writes: Request[] = [];
  await page.route('https://supabase.test/auth/v1/**', (route) =>
    route.fulfill({
      json: {
        access_token: fakeJwt(),
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'refresh',
        user: { id: USER_ID, email: EMAIL, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
      },
    }),
  );
  await page.route('https://supabase.test/rest/v1/**', (route) => {
    writes.push(route.request());
    return route.fulfill({ status: 201, body: '' });
  });
  // No sync server: the app must keep working, and still upload.
  await page.route('https://powersync.test/**', (route) => route.fulfill({ status: 503, body: '' }));
  return writes;
}

/** Signs in from the sync badge, keeping this device's alvéoles. */
export async function signIn(page: Page) {
  await page.getByTestId('sync-badge').click();
  await page.getByPlaceholder('E-mail').fill(EMAIL);
  await page.getByPlaceholder('Mot de passe').fill('un-mot-de-passe-de-test');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.getByRole('button', { name: /Les ajouter à mon compte/ }).click();
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'account');
}
