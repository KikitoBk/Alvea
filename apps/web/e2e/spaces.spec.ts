import { expect, test } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';
import { enter, look } from './nav';

test('creating and renaming an alvéole', async ({ page }) => {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();

  await page.getByRole('button', { name: 'Nouvelle alvéole' }).click();
  await page.getByPlaceholder('Nom de l’alvéole').fill('atelier bois');
  await page.getByLabel('Dans').selectOption({ label: 'Partagé, avec ses propres membres' });
  await page.getByRole('button', { name: 'Créer l’alvéole' }).click();

  // It opens at once, under its letter in the comb; nothing is in it: it asks what to begin with.
  const dock = page.getByRole('navigation', { name: 'Navigation principale' });
  const cell = dock.getByRole('button', { name: 'atelier bois', exact: true });
  await expect(cell).toContainText('A');
  await expect(page.getByRole('region', { name: 'Par quoi commencer' })).toBeVisible();
  await look(page, 'Tableau');
  await expect(page.getByTestId('table-view')).toBeVisible();

  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const name = page.getByLabel('Nom de l’alvéole');
  await name.fill('Menuiserie');
  await name.press('Enter');
  await expect(dock.getByRole('button', { name: 'Menuiserie', exact: true })).toContainText('M');
  // Signed out: one member, me, and inviting asks to sign in first.
  await expect(page.getByText('Toi (toi)')).toBeVisible();
  await expect(page.getByText(/Pour partager cette alvéole, connecte-toi/)).toBeVisible();
});

test('inviting with a link, and joining with a code', async ({ page }) => {
  const writes = await fakeBackend(page);
  await page.route('https://supabase.test/rest/v1/rpc/accept_invite', async (route) => {
    const { invite } = route.request().postDataJSON() as { invite: string };
    return invite === 'code-qui-marche-0001'
      ? route.fulfill({ json: 'space-from-server' })
      : route.fulfill({ status: 400, json: { code: 'P0001', message: 'invite_not_found' } });
  });
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await signIn(page);

  // Invite to "Alvéa": a link, uploaded as an invitation, and the alvéole becomes a group.
  await enter(page, 'Alvéa');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await page.getByRole('button', { name: /Créer un lien d’invitation/ }).click();
  const link = await page.getByLabel('Lien d’invitation').inputValue();
  expect(link).toMatch(/\?rejoindre=[\w-]{20,}$/);
  const code = new URL(link).searchParams.get('rejoindre');
  // Without a sync server, PowerSync retries the upload on its reconnect timer: allow for it.
  await expect
    .poll(() => writes.filter((r) => r.url().includes('/rest/v1/space_invites')).map((r) => r.postData() ?? '').join(''), { timeout: 30_000 })
    .toContain(code!);
  await expect(page.getByRole('radio', { name: /Partagé/ })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // Opening an invitation link: the dialog comes up with the code, a wrong one is explained.
  await page.goto('/?rejoindre=code-revoque-0000');
  await expect(page.getByLabel('Rejoindre une alvéole')).toBeVisible();
  await expect(page).not.toHaveURL(/rejoindre/);
  await page.getByRole('button', { name: 'Rejoindre', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('ne mène à aucune alvéole');

  // A good code: joined, then waiting for the alvéole to arrive by sync.
  await page.getByPlaceholder('Lien ou code d’invitation').fill('code-qui-marche-0001');
  await page.getByRole('button', { name: 'Rejoindre', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Arrivée de l’alvéole…' })).toBeVisible();
});
