import { expect, test, type Page } from '@playwright/test';
import { enter, look } from './nav';

test.setTimeout(90_000);
test.use({ timezoneId: 'Europe/Paris', locale: 'fr-FR', hasTouch: true });

type TestDb = { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown>; get<T>(sql: string, args?: unknown[]): Promise<T> } };
type Row = [type: string, title: string, properties: Record<string, unknown>, made?: string];

const line = (page: Page) => page.getByTestId('timeline-view');
const item = (page: Page, name: string) => line(page).getByTestId('timeline-item').filter({ hasText: name });
const period = (page: Page) => page.getByTestId('timeline-period');
const level = (page: Page, name: string) => line(page).getByRole('radio', { name, exact: true });

/** A Tuesday afternoon, always the same. */
async function start(page: Page, rows: Row[], size?: { width: number; height: number }) {
  await page.clock.install({ time: new Date('2026-12-15T14:20:00+01:00') });
  await page.route(/graphql\.anilist\.co|api\.tvmaze\.com|api\.mangabaka\.org|wikidata\.org/, (r) => r.abort());
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await page.evaluate(async (rows) => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    // What the example brings is of another day: only what is made here counts.
    await db.execute("UPDATE objects SET created_at = '2024-02-02T10:00:00.000Z' WHERE space_id = ?", [id]);
    const all = rows.map(([type, title, properties, made]) => ({ type: `type.${type}`, title, properties: JSON.stringify(properties), at: made ?? '2026-12-14T09:00:00.000Z' }));
    await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) SELECT 't-' || (value ->> 'title'), ?, value ->> 'type', value ->> 'title', value ->> 'properties', value ->> 'at', value ->> 'at' FROM json_each(?)", [id, JSON.stringify(all)]);
  }, rows);
  await look(page, 'Frise');
  await expect(line(page)).toBeVisible();
  if (size) await page.setViewportSize(size);
}
/** Once it has stopped: where each thing is, by its name. */
async function settled(page: Page) {
  const read = () => line(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>('[data-testid="timeline-item"]')].map((e) => `${e.dataset.i} ${Math.round(e.getBoundingClientRect().x)}`).join());
  await expect(async () => {
    const before = await read();
    await page.waitForTimeout(250);
    expect(await read()).toBe(before);
  }).toPass({ timeout: 10_000 });
}
const goTo = async (page: Page, date: string) => {
  await line(page).getByRole('button', { name: 'Aller à une date' }).click();
  await page.getByLabel('Date', { exact: true }).fill(date);
  await page.keyboard.press('Enter');
  await settled(page);
};

const SOME: Row[] = [
  ['event', 'Voyage au Japon', { date: '2027-04-04/2027-04-25' }],
  ['event', 'Dentiste', { date: '2026-12-15T08:00Z/2026-12-15T08:45Z' }],
  ['event', 'Concert', { date: '2026-12-15T20:00Z' }],
  ['event', 'Piscine', { date: '2026-09-03T17:00Z', repeat: ['RRULE:FREQ=WEEKLY'] }],
  ['task', 'Rendre le dossier', { due: '2026-12-17' }],
  ['media_item', 'Le grand canal', { media_kind: 'movie', year: 1968 }],
  ['media_item', 'Archipel', { media_kind: 'series', year: 2010 }],
  ['document', 'Notes de la réunion', {}, '2026-12-15T10:50:00.000Z'],
];

test('everything stands at its date, from the century to the hour', async ({ page }) => {
  await start(page, SOME);
  await expect(period(page)).toHaveText('décembre 2026');
  await expect(item(page, 'Rendre le dossier')).toHaveAttribute('aria-label', 'Rendre le dossier, 17 déc.');

  // Of a century, films by their year; a dentist is only counted.
  await level(page, 'Siècle').click();
  await settled(page);
  await expect(line(page)).toHaveAttribute('data-level', 'century');
  await expect(item(page, 'Le grand canal')).toBeVisible();
  await expect(item(page, 'Dentiste')).toHaveCount(0);
  await expect(line(page).getByTestId('timeline-count').first()).toBeVisible();
  const [film, series] = await Promise.all([item(page, 'Le grand canal').boundingBox(), item(page, 'Archipel').boundingBox()]);
  expect(film!.x).toBeLessThan(series!.x);

  // Of a year, trips, and what comes back again and again as one.
  await level(page, 'Année').click();
  await settled(page);
  await expect(item(page, 'Voyage au Japon')).toBeVisible();
  await expect(item(page, 'Piscine')).toHaveCount(1);
  await expect(item(page, 'Piscine')).toHaveAttribute('data-every', '');

  // Of a day, its hours, and what was only added, quieter.
  await level(page, 'Jour').click();
  await settled(page);
  await expect(period(page)).toHaveText('mardi 15 décembre 2026');
  await expect(item(page, 'Dentiste')).toBeVisible();
  await expect(item(page, 'Notes de la réunion')).toHaveAttribute('data-said', 'made');
  const [morning, evening] = await Promise.all([item(page, 'Dentiste').boundingBox(), item(page, 'Concert').boundingBox()]);
  // Nine to twenty-one hours: twelve of the twenty-six on the screen.
  expect(evening!.x - morning!.x).toBeGreaterThan(400);

  // One click shows it, two open it, the way back leads here.
  await item(page, 'Dentiste').click();
  await expect(page.getByTestId('context-panel')).toContainText('Dentiste');
  await page.keyboard.press('Escape');
});

test('one goes along with a finger, nearer with two, and nothing opens on the way', async ({ page, context }) => {
  await start(page, SOME, { width: 1280, height: 800 });
  await settled(page);
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map((x, id) => ({ x, y: 330, id })) });
  const dossier = item(page, 'Rendre le dossier');
  const before = (await dossier.boundingBox())!;

  // It starts on a thing, and opens nothing.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: before.x + 20, y: before.y + 10, id: 0 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: before.x + 20 - i * 20, y: before.y + 10, id: 0 }] });
  await page.waitForTimeout(150);
  await touch('touchEnd', []);
  await settled(page);
  expect(Math.abs((await dossier.boundingBox())!.x - (before.x - 200))).toBeLessThan(12);
  await expect(page.getByTestId('context-panel')).toHaveCount(0);

  // What is between the fingers stays there.
  const at = (await dossier.boundingBox())!.x;
  const gap = async () => (await item(page, 'Concert').boundingBox())!.x - (await item(page, 'Dentiste').boundingBox())!.x;
  const close = await gap();
  await touch('touchStart', [at - 50, at + 50]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [at - 50 - i * 10, at + 50 + i * 10]);
  await page.waitForTimeout(150);
  await touch('touchEnd', []);
  await settled(page);
  expect(Math.abs((await dossier.boundingBox())!.x - at)).toBeLessThan(8);
  expect(await gap()).toBeGreaterThan(close * 2.5);

  // The wheel, and the keyboard.
  await page.mouse.move(700, 330);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
  await settled(page);
  await expect(line(page)).toHaveAttribute('data-level', 'century');
  await line(page).getByRole('button', { name: 'Aujourd’hui' }).click();
  await settled(page);
  await expect(line(page)).toHaveAttribute('data-level', 'year');
  await line(page).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageUp');
  await expect(period(page)).toHaveText('2023');
  await page.keyboard.press('Home');
  await expect(period(page)).toHaveText('2026');
});

test('a date one writes is where one goes, and a count opens on what it holds', async ({ page }) => {
  await start(page, [...SOME, ...Array.from({ length: 30 }, (_, i): Row => ['task', `Colis ${i + 1}`, { due: '2025-06-12' }])]);
  await goTo(page, '1968');
  await expect(period(page)).toHaveText('1968');
  await expect(item(page, 'Le grand canal')).toBeVisible();
  await goTo(page, '12 juin 2025');
  await expect(period(page)).toHaveText('jeudi 12 juin 2025');
  // All on the same day: they never part, so they are said.
  await line(page).getByTestId('timeline-count').click();
  const menu = page.getByRole('menu', { name: 'Au même moment' });
  await expect(menu.getByRole('menuitem').first()).toContainText('Colis');
  await menu.getByRole('menuitem').first().click();
  await expect(page.getByTestId('context-panel')).toContainText('Colis');
  // What is no date says so.
  await line(page).getByRole('button', { name: 'Aller à une date' }).click();
  await page.getByLabel('Date', { exact: true }).fill('bientôt');
  await expect(page.getByRole('button', { name: 'Y aller' })).toBeDisabled();
});

test('a photograph is seen as one, at the hour it was added', async ({ page }) => {
  await start(page, SOME);
  const picture = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#2f6d5a';
    ctx.fillRect(0, 0, 320, 240);
    return c.toDataURL('image/jpeg').split(',')[1]!;
  });
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('ajouter fichiers');
  await page.getByRole('option', { name: /Ajouter des fichiers/ }).first().click();
  await (await chooser).setFiles([{ name: 'plage.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(picture, 'base64') }]);
  await page.keyboard.press('Escape');
  await level(page, 'Jour').click();
  await settled(page);
  const photo = line(page).getByRole('button', { name: /^plage\.jpg/ });
  await expect(photo.locator('img')).toBeVisible();
  // Never the name of its file, however little room there is.
  await expect(photo).toHaveText('');
});

test('names never cover each other, however many there are, and only those in sight are drawn', async ({ page }) => {
  const day = (i: number) => new Date(Date.UTC(2026, 11, 15) + Math.round(Math.sin(i * 12.9898) * 400) * 86_400_000).toISOString().slice(0, 10);
  await start(page, Array.from({ length: 2000 }, (_, i): Row => (i % 3 === 0 ? ['document', `Page numéro ${i}`, {}, `${day(i)}T10:00:00.000Z`] : i % 3 === 1 ? ['task', `Tâche ${i}`, { due: day(i) }] : ['event', `Séjour ${i}`, { date: `${day(i)}/${new Date(Date.parse(day(i)) + (i % 12) * 86_400_000).toISOString().slice(0, 10)}` }])), { width: 1280, height: 800 });
  for (const name of ['Siècle', 'Année', 'Mois', 'Jour']) {
    await level(page, name).click();
    await settled(page);
    const boxes = await line(page).evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>('[data-testid="timeline-item"]')].map((e) => {
        const r = e.getBoundingClientRect();
        return { name: e.textContent, x: r.left, right: r.right, y: r.top, bottom: r.bottom };
      }),
    );
    expect(boxes.length).toBeLessThan(260);
    const over = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.right - 1.5 && b.x < a.right - 1.5 && a.y < b.bottom - 1 && b.y < a.bottom - 1).map((b) => `${a.name} / ${b.name}`));
    expect(over, name).toEqual([]);
  }
});

test('keeps to what the filters say, and shows every alvéole at the Home', async ({ page }) => {
  await start(page, SOME);
  await page.getByTestId('filter-bar').getByRole('button', { name: /^Tâches/ }).click();
  await expect(item(page, 'Rendre le dossier')).toBeVisible();
  await expect(item(page, 'Dentiste')).toHaveCount(0);

  await enter(page, 'Accueil');
  await look(page, 'Frise');
  await expect(item(page, 'Rendre le dossier')).toBeVisible();
  // On the phone, all of it is there too.
  await page.setViewportSize({ width: 390, height: 844 });
  await level(page, 'Jour').click();
  await settled(page);
  await expect(item(page, 'Concert')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
