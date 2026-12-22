import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';

test.setTimeout(90_000);
test.use({ timezoneId: 'Europe/Paris', locale: 'fr-FR' });

type TestDb = { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown>; get<T>(sql: string, args?: unknown[]): Promise<T> } };

const panel = (page: Page) => page.getByTestId('context-panel');
const calendar = (page: Page) => page.getByTestId('calendar-view');
const day = (page: Page, date: string) => calendar(page).locator(`[data-testid="calendar-day"][data-day="${date}"]`);
const item = (page: Page, name: string) => calendar(page).getByTestId('calendar-item').filter({ hasText: name });
const views = (page: Page) => page.getByRole('navigation', { name: 'Vues' });
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });

/** A Tuesday morning, always the same. */
async function start(page: Page, space = 'Alvéa') {
  await page.clock.install({ time: new Date('2026-12-15T09:00:00+01:00') });
  await page.route(/graphql\.anilist\.co|api\.tvmaze\.com|api\.mangabaka\.org|wikidata\.org/, (r) => r.abort());
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: space, exact: true }).click();
  await expect(views(page).getByRole('button', { name: 'Tâches', exact: true })).toBeVisible();
}
/** Things already there, in the alvéole « Alvéa ». */
async function add(page: Page, rows: Array<[type: string, title: string, properties: Record<string, unknown>]>) {
  await page.evaluate(async (rows) => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    const at = new Date().toISOString();
    for (const [type, title, properties] of rows)
      await db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [`t-${title}`, id, `type.${type}`, title, JSON.stringify(properties), at, at]);
  }, rows);
}
const propertiesOf = (page: Page, title: string) =>
  page.evaluate(async (title) => JSON.parse((await (window as unknown as TestDb).alveaTestDb.get<{ properties: string }>('SELECT properties FROM objects WHERE title = ?', [title])).properties) as Record<string, unknown>, title);
const openCalendar = async (page: Page) => {
  await views(page).getByRole('button', { name: 'Calendrier', exact: true }).click();
  await expect(calendar(page)).toBeVisible();
};
async function drag(page: Page, from: Locator, to: Locator, at?: { x: number; y: number }) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + 12, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 24, a.y + a.height / 2 + 4, { steps: 3 });
  const b = (await to.boundingBox())!;
  await page.mouse.move(b.x + (at?.x ?? b.width / 2), b.y + (at?.y ?? b.height / 2), { steps: 8 });
  // The hand stops before it lets go: the day lights up.
  await expect(to).toHaveClass(/is-drop/);
  await page.mouse.up();
}

test('anything takes a date, shows in the calendar, and moves from day to day', async ({ page }) => {
  await start(page);
  await add(page, [['document', 'Rendu du GDD', {}], ['decision', 'Choix du moteur', { date: '2026-12-10' }], ['task', 'Prototype', { due: '2026-12-16/2026-12-18' }]]);
  await openCalendar(page);
  await expect(calendar(page).getByRole('heading', { name: 'décembre 2026' })).toBeVisible();
  await expect(item(page, 'Choix du moteur')).toBeVisible();

  // A document has no date of its own: it can have one all the same.
  await calendar(page).getByRole('button', { name: /^Sans date/ }).click();
  await calendar(page).getByTestId('undated').filter({ hasText: 'Rendu du GDD' }).click();
  await panel(page).getByRole('button', { name: 'Date', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Date' });
  await editor.getByLabel('Début').fill('2026-12-17');
  await expect(item(page, 'Rendu du GDD')).toBeVisible();
  await editor.getByRole('checkbox', { name: 'Heure' }).check();
  await editor.getByLabel('Heure de début').fill('14:30');
  await editor.getByRole('checkbox', { name: 'Fin' }).check();
  await expect(editor.getByLabel('Heure de fin')).toHaveValue('15:30');
  await page.keyboard.press('Escape');
  await expect(item(page, 'Rendu du GDD')).toContainText('14:30');
  expect((await propertiesOf(page, 'Rendu du GDD')).date).toBe('2026-12-17T13:30Z/2026-12-17T14:30Z');

  // Moved: the hour and the length are kept.
  await drag(page, item(page, 'Rendu du GDD'), day(page, '2026-12-22'));
  await expect.poll(async () => (await propertiesOf(page, 'Rendu du GDD')).date).toBe('2026-12-22T13:30Z/2026-12-22T14:30Z');
  // A long one is held by its first day here, so that one lands under the hand.
  await drag(page, item(page, 'Prototype'), day(page, '2026-12-08'));
  await expect.poll(async () => (await propertiesOf(page, 'Prototype')).due).toBe('2026-12-08/2026-12-10');
  // From the tray, a task gets its due date.
  await add(page, [['task', 'Bande-son', {}]]);
  await drag(page, calendar(page).getByTestId('undated').filter({ hasText: 'Bande-son' }), day(page, '2026-12-24'));
  await expect.poll(async () => (await propertiesOf(page, 'Bande-son')).due).toBe('2026-12-24');
  await expect(item(page, 'Bande-son')).toBeVisible();

  // The same date everywhere: the board of tasks shows it too.
  await views(page).getByRole('button', { name: 'Tableau', exact: true }).click();
  await expect(page.getByText('8 – 10 déc.')).toBeVisible();
});

test('the week, hour by hour: made where one points, moved by the quarter', async ({ page }) => {
  await start(page);
  await openCalendar(page);
  await calendar(page).getByRole('radio', { name: 'Semaine' }).click();
  await expect(calendar(page).getByRole('heading', { name: '14 – 20 décembre 2026' })).toBeVisible();
  const column = (date: string) => calendar(page).locator(`[data-hours="${date}"]`);
  await column('2026-12-16').dblclick({ position: { x: 60, y: 10 * 48 + 10 } });
  await panel(page).getByRole('textbox', { name: 'Titre' }).fill('Réunion');
  await panel(page).getByRole('textbox', { name: 'Titre' }).blur();
  await expect(item(page, 'Réunion')).toContainText('10:00');
  expect((await propertiesOf(page, 'Réunion')).date).toBe('2026-12-16T09:00Z/2026-12-16T10:00Z');

  await drag(page, item(page, 'Réunion'), column('2026-12-17'), { x: 30, y: 14 * 48 + 24 + 12 });
  await expect.poll(async () => String((await propertiesOf(page, 'Réunion')).date)).toMatch(/^2026-12-17T1[23]:\d\dZ\/2026-12-17T1[34]:\d\dZ$/);

  // The way it is looked at is kept, on this device.
  await views(page).getByRole('button', { name: 'Tâches', exact: true }).click();
  await openCalendar(page);
  await expect(calendar(page)).toHaveAttribute('data-mode', 'week');
  await calendar(page).getByRole('button', { name: 'Après' }).click();
  await expect(calendar(page).getByRole('heading', { name: '21 – 27 décembre 2026' })).toBeVisible();
  await calendar(page).getByRole('button', { name: 'Aujourd’hui' }).click();
  await calendar(page).getByRole('radio', { name: 'Liste' }).click();
  await expect(item(page, 'Réunion')).toBeVisible();
});

test('a reminder rings before a meeting, in the app, in the browser and under the bell', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await add(page, [['event', 'Point d’équipe', { date: '2026-12-15T09:00Z/2026-12-15T10:00Z' }], ['task', 'Déjà faite', { due: '2026-12-15T09:00Z', status: 'done', reminders: ['due@30'] }]]);
  await openCalendar(page);
  await item(page, 'Point d’équipe').click();
  await panel(page).getByRole('button', { name: 'Date', exact: true }).click();
  await page.getByRole('dialog', { name: 'Date' }).getByLabel('Ajouter un rappel').selectOption({ label: '30 min avant' });
  await page.keyboard.press('Escape');
  await panel(page).getByRole('button', { name: 'Fermer' }).click();
  await bell(page).click();
  await expect(page.getByRole('region', { name: 'À venir' })).toContainText('Point d’équipe');
  await page.keyboard.press('Escape');

  await page.clock.fastForward('25:00');
  await expect(page.getByTestId('notice-toast')).toHaveCount(0);
  await page.clock.fastForward('05:05');
  const toast = page.getByTestId('notice-toast');
  await expect(toast).toContainText('Point d’équipe');
  await expect(bell(page)).toHaveAccessibleName(/1/);
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title));
  await expect.poll(shown).toEqual(['Point d’équipe']);

  // Told once, even after starting again.
  await page.reload();
  await expect(calendar(page)).toBeVisible();
  await page.clock.runFor(2000);
  await expect(toast).toHaveCount(0);
  await bell(page).click();
  await page.getByRole('list', { name: 'Reçues' }).getByRole('button', { name: /Point d’équipe/ }).click();
  await expect(panel(page).getByRole('textbox', { name: 'Titre' })).toHaveValue('Point d’équipe');
  await expect(bell(page)).toHaveAccessibleName('Notifications');

  // An address left by a notification opens its object.
  await page.goto('/?objet=t-D%C3%A9j%C3%A0%20faite');
  await expect(panel(page).getByRole('textbox', { name: 'Titre' })).toHaveValue('Déjà faite');
  await expect(page).toHaveURL(/\/$/);
});

test('an authorisation given in the browser’s settings is seen at once', async ({ page, context }) => {
  await start(page);
  await bell(page).click();
  const blocked = page.getByText(/bloque les notifications|Autoriser les notifications/);
  await expect(blocked).toBeVisible();
  await context.grantPermissions(['notifications']);
  await expect(blocked).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Actives ici' })).toBeVisible();
});

test('an installed app woken by the browser says what comes, without being open', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  await start(page);
  // The service worker lives by the real clock.
  const soon = new Date(Date.now() + 3 * 3_600_000).toISOString();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(async (at) => {
    const cache = await caches.open('alvea-agenda');
    await cache.put(new URL('agenda.json', document.baseURI).href, new Response(JSON.stringify([{ id: 'r1', objectId: 'x', kind: 'reminder', title: 'Dentiste', body: 'Demain', at }])));
  }, soon);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await page.goto('about:blank');
  const wake = () =>
    worker.evaluate(async () => {
      const scope = self as unknown as { registration: { getNotifications(): Promise<Array<{ title: string; close(): void }>> } };
      const event = new Event('periodicsync') as Event & { tag: string; waitUntil(p: Promise<unknown>): void };
      let work: Promise<unknown> = Promise.resolve();
      event.tag = 'alvea-agenda';
      event.waitUntil = (p) => void (work = p);
      self.dispatchEvent(event);
      await work;
      const shown = await scope.registration.getNotifications();
      shown.forEach((n) => n.close());
      return shown.map((n) => n.title);
    });
  expect(await wake()).toEqual(['Dentiste']);
  expect(await wake()).toEqual([]);
});

test('an episode, a chapter and a film of the library are announced when they come out', async ({ page }) => {
  await start(page);
  let episode = { airingAt: Date.parse('2026-12-15T10:00:00Z') / 1000, episode: 5 };
  let chapters = 120;
  await page.route('https://graphql.anilist.co/**', (r) => r.fulfill({ json: { data: { Page: { media: [{ id: 1, idMal: 52991, status: 'RELEASING', nextAiringEpisode: episode }] } } } }));
  await page.route('https://api.mangabaka.org/**', (r) => r.fulfill({ json: { data: { series: [{ total_chapters: String(chapters), status: 'releasing' }] } } }));
  await page.route('https://www.wikidata.org/**', (r) => r.fulfill({ json: { query: { search: [] }, entities: {} } }));
  await add(page, [
    ['media_item', 'Frieren', { media_kind: 'anime', ref: 'mal:anime:52991', mal_id: 52991, status: 'in_progress' }],
    ['media_item', 'Vagabond', { media_kind: 'manga', ref: 'mal:manga:656', mal_id: 656 }],
    ['media_item', 'Dune', { media_kind: 'movie', ref: 'tmdb:movie:9', tmdb_id: 9, release: '2026-12-18', release_label: 'Sortie du film' }],
  ]);
  await openCalendar(page);
  await page.clock.runFor(6000);
  await expect(item(page, 'Frieren')).toContainText('Épisode 5');
  // Unknown to the catalogue that is asked: what is known stays.
  await expect(item(page, 'Dune')).toBeVisible();
  await expect.poll(async () => (await propertiesOf(page, 'Vagabond')).chapters_out).toBe(120);

  episode = { airingAt: Date.parse('2026-12-22T10:00:00Z') / 1000, episode: 6 };
  await page.clock.fastForward('02:01:00');
  const toast = page.getByTestId('notice-toast');
  await expect(toast).toContainText('Frieren');
  await expect(toast).toContainText('Épisode 5 est sorti');

  await item(page, 'Dune').click();
  const out = panel(page).getByTestId('coming-out');
  await expect(out).toContainText('Sortie du film');
  await out.getByRole('button', { name: 'Ne plus me prévenir des sorties' }).click();
  await expect(out.getByRole('button', { name: 'Me prévenir des sorties', exact: true })).toBeVisible();

  chapters = 122;
  // Several days later, in steps, as an open app would live them.
  await page.clock.fastForward(72 * 3_600_000);
  await page.clock.runFor(8000);
  await expect.poll(async () => (await propertiesOf(page, 'Vagabond')).chapters_out).toBe(122);
  await bell(page).click();
  const list = page.getByRole('list', { name: 'Reçues' });
  await expect(list).toContainText('Chapitres 121 à 122 sont sortis');
  await expect(list).toContainText('Frieren');
  await expect(list).not.toContainText('Dune');
});

test('the dates leave for another calendar, with their reminders', async ({ page }) => {
  await start(page);
  await add(page, [['event', 'Vacances', { date: '2026-12-20/2026-12-27', reminders: ['date@1440'] }]]);
  await openCalendar(page);
  const [download] = await Promise.all([page.waitForEvent('download'), calendar(page).getByRole('button', { name: 'Exporter vers un autre agenda' }).click()]);
  expect(download.suggestedFilename()).toBe('Calendrier.ics');
  const text = await readFile((await download.path())!, 'utf8');
  expect(text).toContain('SUMMARY:Vacances');
  expect(text).toContain('DTSTART;VALUE=DATE:20261220');
  expect(text).toContain('DTEND;VALUE=DATE:20261228');
  expect(text).toContain('BEGIN:VALARM');
});

test('an alvéole without a calendar gets one from the menu, about what one chooses', async ({ page }) => {
  await start(page);
  await add(page, [['event', 'Playtest', { date: '2026-12-16' }], ['task', 'Écran noir', { due: '2026-12-16' }]]);
  await openCalendar(page);
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByRole('group', { name: 'Dates montrées' }).getByRole('button', { name: 'Date', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(item(page, 'Écran noir')).toBeVisible();
  await expect(item(page, 'Playtest')).toHaveCount(0);

  await page.evaluate(() => (window as unknown as TestDb).alveaTestDb.execute("DELETE FROM views WHERE renderer = 'calendar'"));
  await expect(views(page).getByRole('button', { name: 'Calendrier', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menu', { name: 'Créer' }).getByRole('menuitem', { name: 'Calendrier', exact: true }).click();
  await expect(item(page, 'Playtest')).toBeVisible();
  await expect(views(page).getByRole('button', { name: 'Calendrier', exact: true })).toHaveCount(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the month, a day under the thumb, and what is on it', async ({ page }) => {
    await start(page);
    await add(page, [['event', 'Playtest', { date: '2026-12-18T14:00Z' }]]);
    await openCalendar(page);
    await day(page, '2026-12-18').tap();
    await expect(calendar(page).getByRole('region', { name: 'vendredi 18 décembre' })).toContainText('Playtest');
    await calendar(page).getByRole('button', { name: 'Ajouter le vendredi 18 décembre' }).tap();
    await expect(panel(page).getByRole('textbox', { name: 'Titre' })).toBeVisible();
    await panel(page).getByRole('textbox', { name: 'Titre' }).fill('Dîner');
    await panel(page).getByRole('button', { name: 'Fermer' }).tap();
    await expect(item(page, 'Dîner')).toBeVisible();
    expect((await propertiesOf(page, 'Dîner')).date).toBe('2026-12-18');
    // Nothing sticks out sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
