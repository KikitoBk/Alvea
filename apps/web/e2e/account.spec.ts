import { expect, test, type Page, type Request } from '@playwright/test';

/**
 * Signing in on a device that already has alvéoles, keeping them: they must
 * reach the server as the account's, with the columns that decide who sees
 * them. Supabase and PowerSync are faked at the network level.
 */

const USER_ID = '7d0f6c1e-1111-4222-8333-444455556666';
const EMAIL = 'kilian@example.test';

function fakeJwt() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, email: EMAIL, role: 'authenticated', aud: 'authenticated', exp })}.sig`;
}

async function fakeBackend(page: Page) {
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

test('signing in keeps this device’s alvéoles and sends them as the account’s', async ({ page }) => {
  const writes = await fakeBackend(page);
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'local');

  await page.getByTestId('sync-badge').click();
  await page.getByPlaceholder('E-mail').fill(EMAIL);
  await page.getByPlaceholder('Mot de passe').fill('un-mot-de-passe-de-test');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.getByRole('button', { name: /Les ajouter à mon compte/ }).click();

  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'account');
  await expect(page.getByTestId('graph-node')).toHaveCount(25);

  // Uploads: alvéoles first, then their members and content, all as the account.
  await expect.poll(() => writes.filter((r) => r.url().includes('/rest/v1/activity')).length, { timeout: 30_000 }).toBeGreaterThan(0);
  const bodies = writes.filter((r) => r.method() === 'POST').map((r) => ({ table: new URL(r.url()).pathname.split('/').pop()!, rows: JSON.parse(r.postData() ?? '[]') as Record<string, unknown>[] }));
  const tables = bodies.map((b) => b.table);
  expect(tables.indexOf('spaces')).toBeLessThan(tables.indexOf('space_members'));
  expect(tables.indexOf('space_members')).toBeLessThan(tables.indexOf('objects'));
  expect(JSON.stringify(bodies)).not.toContain('local-user');

  const rows = (table: string) => bodies.filter((b) => b.table === table).flatMap((b) => b.rows);
  expect(rows('space_members').every((m) => m.user_id === USER_ID)).toBe(true);
  expect(rows('spaces').every((s) => s.created_by === USER_ID)).toBe(true);
  expect(rows('relations').length).toBeGreaterThan(0);
  expect(rows('relations').every((r) => typeof r.space_id === 'string')).toBe(true);
  expect(rows('views').filter((v) => v.space_id == null).every((v) => v.owner_id === USER_ID)).toBe(true);

  // Still the account's device after a reload, with its data.
  await page.reload();
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'account');
  await expect(page.getByTestId('graph-node')).toHaveCount(25);

  // Signing out forgets the account's data and brings the demo back.
  page.on('dialog', (d) => void d.accept());
  await page.getByTestId('sync-badge').click();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'local');
  await expect(page.getByTestId('graph-node')).toHaveCount(25);
});
