import { expect, test } from '@playwright/test';
import { EMAIL, fakeBackend, signIn, USER_ID } from './fake-backend';

/**
 * Signing in on a device that already has alvéoles, keeping them: they must
 * reach the server as the account's, with the columns that decide who sees
 * them. Supabase and PowerSync are faked at the network level.
 */

test('signing in keeps this device’s alvéoles and sends them as the account’s', async ({ page }) => {
  const writes = await fakeBackend(page);
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'local');

  await signIn(page);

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
