import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';
import { DENTIST, google, MOVED, TEAM } from './fake-google';
import { alveole, dock, goInto, look, looking, only } from './nav';

test.setTimeout(90_000);
test.use({ timezoneId: 'Europe/Paris', locale: 'fr-FR' });

type TestDb = { alveaTestDb: { execute(sql: string): Promise<unknown>; get<T>(sql: string, args?: unknown[]): Promise<T> } };
const count = (page: Page, where = '1') => page.evaluate(async (w) => (await (window as unknown as TestDb).alveaTestDb.get<{ n: number }>(`SELECT count(*) AS n FROM objects WHERE id LIKE 'google:%' AND ${w}`)).n, where);
const calendar = (page: Page) => page.getByTestId('calendar-view');
const item = (page: Page, name: string) => calendar(page).getByTestId('calendar-item').filter({ hasText: name });
const panel = (page: Page) => page.getByTestId('context-panel');

async function start(page: Page) {
  await page.clock.install({ time: new Date('2026-12-15T09:00:00+01:00') });
  await fakeBackend(page);
  await page.goto('/?ensemble');
  await signIn(page);
  await page.keyboard.press('Escape');
  await goInto(page, 'Personnel');
  await look(page, 'Calendrier');
}
async function openAccounts(page: Page) {
  await calendar(page).getByRole('button', { name: 'Autres agendas' }).click();
  await page.getByRole('menuitem', { name: 'Montrer Google Agenda ici' }).click();
  return page.getByRole('dialog', { name: 'Comptes reliés' }).getByTestId('account-google');
}

test('the agendas of Google come in the calendar, follow what changes there, and leave when one asks', async ({ page }) => {
  const g = await google(page, { on: false });
  await start(page);
  const before = await page.evaluate(async () => (await (window as unknown as TestDb).alveaTestDb.get<{ n: number }>('SELECT count(*) AS n FROM activity')).n);
  const account = await openAccounts(page);

  // Without its keys, the app says how to give them.
  await expect(account.getByRole('link', { name: 'ajoute deux secrets' })).toHaveAttribute('href', /supabase\.com\/dashboard\/project\/_\/functions\/secrets/);
  await expect(account.getByRole('button', { name: `Copier ${new URL('/', page.url()).href}`, exact: true })).toBeVisible();
  await account.getByRole('button', { name: 'C’est fait' }).click();
  await expect(account.getByRole('status')).toContainText('pas encore dans Supabase');
  g.on = true;
  await account.getByRole('button', { name: 'C’est fait' }).click();

  g.accepts = false;
  await account.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await expect(account.getByRole('alert')).toContainText('refusée ou annulée');
  g.accepts = true;
  await account.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await expect(account).toContainText('moi@example.test');
  expect(new URL(page.url()).search).toBe('');
  // One only sees when others are busy: nothing to show of it.
  await expect(account.getByRole('checkbox')).toHaveCount(2);

  await account.getByRole('checkbox', { name: 'moi@example.test' }).check();
  await expect.poll(() => count(page)).toBe(3);
  // One's own alvéole, unless one says another.
  await expect(account.getByLabel('Alvéole de moi@example.test').locator('option:checked')).toHaveText('Personnel');
  await page.keyboard.press('Escape');

  await expect(item(page, 'Dentiste')).toHaveCount(1);
  // One event, on each of its days: 30 November, then the 7, 14, 22 (moved) and 28.
  await expect(item(page, 'Point d’équipe')).toHaveCount(5);
  await expect(item(page, 'Vacances').first()).toBeVisible();

  // It is read here, and changed there.
  await item(page, 'Dentiste').click();
  await expect(panel(page)).toContainText('Vient de Google Agenda');
  await expect(panel(page).getByLabel('Titre')).toHaveAttribute('readonly', '');
  await expect(panel(page)).toContainText('16 déc., 14:30 – 15:00');
  await expect(panel(page)).toContainText('3 rue des Lilas');
  await expect(panel(page)).toContainText('Apporter la radio');
  await expect(panel(page).getByRole('link', { name: 'meet.example.test/abc' })).toHaveAttribute('href', 'https://meet.example.test/abc');
  await expect(panel(page).getByRole('link', { name: 'Le modifier' })).toHaveAttribute('href', /google\.com\/calendar/);
  await panel(page).getByRole('button', { name: 'Fermer' }).click();
  await item(page, 'Point d’équipe').first().click();
  await expect(panel(page)).toContainText('Chaque lundi');
  await expect(panel(page)).toContainText('22 déc., 11:00 – 11:30');
  // But for its reminders, that are one's own.
  await panel(page).getByRole('button', { name: 'Date', exact: true }).click();
  await page.getByLabel('Ajouter un rappel').selectOption({ label: '1 h avant' });
  await expect(page.getByRole('group', { name: 'Rappels' })).toContainText('1 h avant');
  await page.keyboard.press('Escape');
  await panel(page).getByRole('button', { name: 'Fermer' }).click();

  // The next time: only what changed. A title, a time cancelled, and one that is gone.
  g.news = [{ ...DENTIST, summary: 'Dentiste (reporté)', start: { dateTime: '2026-12-17T09:00:00+01:00' }, end: { dateTime: '2026-12-17T09:30:00+01:00' } }, { id: 'team_20261228T090000Z', recurringEventId: 'team', status: 'cancelled', originalStartTime: { dateTime: '2026-12-28T10:00:00+01:00' } }, { id: 'vac', status: 'cancelled' }];
  await (await openAccounts(page)).getByRole('button', { name: 'Mettre à jour' }).click();
  await expect.poll(() => count(page)).toBe(2);
  // On a slow machine it can have been read once more before: what matters is that it goes on from there.
  expect(g.calls.at(-1)!.searchParams.get('syncToken')).toMatch(/^s\d$/);
  await page.keyboard.press('Escape');
  await expect(item(page, 'Dentiste (reporté)')).toContainText('09:00');
  await expect(item(page, 'Point d’équipe')).toHaveCount(4);
  await expect(item(page, 'Vacances')).toHaveCount(0);

  // Google forgot what it had told: all of it again, twice nowhere.
  g.forgets = true;
  g.all = [{ ...DENTIST }, TEAM, MOVED];
  await (await openAccounts(page)).getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(item(page, 'Dentiste (reporté)')).toHaveCount(0);
  await expect(item(page, 'Dentiste')).toHaveCount(1);
  expect(await count(page)).toBe(2);
  // None of that is an action of one's own.
  expect(await page.evaluate(async () => (await (window as unknown as TestDb).alveaTestDb.get<{ n: number }>("SELECT count(*) AS n FROM activity WHERE object_id LIKE 'google:%'")).n)).toBe(1);
  expect(before).toBeGreaterThan(0);

  // Unticked, they go; the one with a reminder waits in the trash, and comes back with its agenda.
  await account.getByRole('checkbox', { name: 'moi@example.test' }).uncheck();
  await expect(page.getByTestId('act-toast')).toContainText('1 événement où tu avais ajouté quelque chose');
  await expect.poll(() => count(page, 'deleted_at IS NULL')).toBe(0);
  await account.getByRole('checkbox', { name: 'moi@example.test' }).check();
  await expect.poll(() => count(page, 'deleted_at IS NULL')).toBe(2);
  expect(await count(page, `properties LIKE '%date@60%'`)).toBe(1);
});

test('an agenda goes in the alvéole one chooses, which says what comes next, and only that', async ({ page }) => {
  await google(page);
  await start(page);
  const account = await openAccounts(page);
  await account.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await account.getByRole('checkbox', { name: 'moi@example.test' }).check();
  await expect.poll(() => count(page)).toBe(3);

  // The others of a shared one read it: said before one chooses.
  const where = account.getByLabel('Alvéole de moi@example.test');
  await expect(where.locator('optgroup').nth(1)).toHaveAttribute('label', /ses membres verront/);
  await where.selectOption({ label: '\u2003Lectures' });
  await expect.poll(() => page.evaluate(async () => (await (window as unknown as TestDb).alveaTestDb.get<{ n: number }>("SELECT count(*) AS n FROM relations WHERE from_id LIKE 'google:%'")).n)).toBe(3);
  await page.keyboard.press('Escape');

  await goInto(page, 'Personnel');
  await alveole(page, 'Lectures').click();
  // Nothing but events: it opens on its calendar. With an alvéole in it, one sees that first, and what comes next beside.
  await looking(page, 'Calendrier');
  await expect(item(page, 'Point d’équipe')).toHaveCount(5);
  await dock(page).getByRole('button', { name: 'Nouvelle alvéole', exact: true }).click();
  await page.getByPlaceholder('Nom de l’alvéole').fill('Romans');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Par quoi commencer' })).toBeVisible();
  await goInto(page, 'Personnel');
  await alveole(page, 'Lectures').click();
  const coming = page.getByRole('region', { name: 'À venir' });
  await expect(coming.getByRole('listitem')).toHaveCount(5);
  await expect(coming.getByRole('listitem').first()).toContainText('Dentiste');
  await expect(coming.getByRole('listitem').nth(1)).toContainText('Point d’équipe');
  await coming.getByRole('button', { name: /Tout voir dans le calendrier/ }).click();
  await expect(item(page, 'Point d’équipe')).toHaveCount(5);
  // Hundreds of them do not bury the rest: they are found when one asks.
  await goInto(page, 'Personnel');
  await look(page, 'Liste');
  await expect(page.getByTestId('list-row').first()).toBeVisible();
  await expect(page.getByTestId('list-row').filter({ hasText: 'Dentiste' })).toHaveCount(0);
  await only(page, 'Événements');
  await expect(page.getByTestId('list-row').filter({ hasText: 'Dentiste' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('lilas');
  await expect(page.getByRole('option', { name: /Dentiste/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // Another alvéole altogether, shared this time.
  await look(page, 'Calendrier');
  const again = await openAccounts(page);
  await again.getByLabel('Alvéole de moi@example.test').selectOption({ label: 'Alvéa' });
  await expect.poll(() => count(page, "space_id = (SELECT id FROM spaces WHERE name = 'Alvéa')")).toBe(3);
  expect(await count(page)).toBe(3);
  await again.getByRole('button', { name: 'Déconnecter' }).click();
  await expect(again.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  expect(await count(page)).toBe(3);
  // Signed in again, or on another device: it goes on where it was.
  await again.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await expect(again.getByRole('checkbox', { name: 'moi@example.test' })).toBeChecked();
  await expect(again.getByLabel('Alvéole de moi@example.test').locator('option:checked')).toHaveText('Alvéa');
  await expect(again).toContainText(', à jour');
  expect(await count(page)).toBe(3);
});

test('Google asks to sign in again: said once, and what is here stays', async ({ page }) => {
  const g = await google(page);
  await start(page);
  const account = await openAccounts(page);
  await account.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await account.getByRole('checkbox', { name: 'moi@example.test' }).check();
  await expect.poll(() => count(page)).toBe(3);
  g.expired = true;
  await account.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(account.getByRole('alert')).toContainText('demande de te reconnecter');
  expect(await count(page)).toBe(3);
  g.expired = false;
  await account.getByRole('button', { name: 'Se reconnecter' }).click();
  await expect(account.getByRole('button', { name: 'Mettre à jour' })).toBeEnabled();
  await expect(account.getByRole('checkbox', { name: 'moi@example.test' })).toBeChecked();
  expect(await count(page)).toBe(3);

  // Unticked on another device: so it is here, and nothing comes back.
  await page.evaluate(() => (window as unknown as TestDb).alveaTestDb.execute("DELETE FROM objects WHERE id LIKE 'google:%'"));
  g.news = [DENTIST];
  await account.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(account.getByRole('checkbox', { name: 'moi@example.test' })).not.toBeChecked();
  await expect(account.getByRole('button', { name: 'Mettre à jour' })).toBeEnabled();
  expect(await count(page)).toBe(0);
});
