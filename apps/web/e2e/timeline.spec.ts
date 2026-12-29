import { expect, test, type Page } from '@playwright/test';
import { enter, look, only } from './nav';

test.setTimeout(90_000);
test.use({ timezoneId: 'Europe/Paris', locale: 'fr-FR', hasTouch: true });

type TestDb = { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown>; get<T>(sql: string, args?: unknown[]): Promise<T> } };
type Row = [type: string, title: string, properties: Record<string, unknown>, made?: string, id?: string];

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
    const all = rows.map(([type, title, properties, made, id]) => ({ id: id ?? `t-${title}`, type: `type.${type}`, title, properties: JSON.stringify(properties), at: made ?? '2026-12-14T09:00:00.000Z' }));
    await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) SELECT value ->> 'id', ?, value ->> 'type', value ->> 'title', value ->> 'properties', value ->> 'at', value ->> 'at' FROM json_each(?)", [id, JSON.stringify(all)]);
  }, rows);
  await look(page, 'Frise');
  await expect(line(page)).toBeVisible();
  if (size) await page.setViewportSize(size);
}
/** Once it has stopped: where each thing is, by its name. */
async function settled(page: Page) {
  const read = () => line(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>('[data-testid="timeline-item"]')].map((e) => `${e.dataset.i} ${Math.round(e.getBoundingClientRect().x)} ${Math.round(e.getBoundingClientRect().y)}`).join());
  await expect(async () => {
    const before = await read();
    await page.waitForTimeout(300);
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

const tracks = (page: Page) => line(page).getByTestId('timeline-track');
const names = (page: Page) => tracks(page).evaluateAll((all) => all.sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y).map((el) => el.querySelector('.truncate')!.textContent));
/** Alvéoles in the one that is open, with what is in them. */
const put = (page: Page, places: Record<string, string[]>) =>
  page.evaluate(async (places) => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    // Those of the example would be there too.
    await db.execute("DELETE FROM relations WHERE space_id = ? AND type_id = 'relation.belongs_to'", [id]);
    for (const [name, titles] of Object.entries(places)) {
      await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, 'type.project', ?, '{}', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')", [`p-${name}`, id, name]);
      for (const title of titles) await db.execute("INSERT INTO relations (id, space_id, type_id, from_id, to_id, created_at) VALUES (?, ?, 'relation.belongs_to', ?, ?, '2026-01-01T00:00:00Z')", [`${title}>${name}`, id, `t-${title}`, `p-${name}`]);
    }
  }, places);

test('has a track for each alvéole, that one folds, hides and puts in order', async ({ page }) => {
  await start(page, SOME);
  await put(page, { Voyages: ['Voyage au Japon', 'Rendre le dossier'], Films: ['Le grand canal', 'Archipel'] });
  await expect.poll(() => names(page)).toEqual(['Alvéa', 'Films', 'Voyages']);
  await level(page, 'Année').click();
  await settled(page);
  const y = async (name: string) => (await tracks(page).filter({ hasText: name }).boundingBox())!.y;
  const trip = await item(page, 'Voyage au Japon').boundingBox();
  expect(trip!.y).toBeGreaterThan(await y('Voyages'));

  // Folded, what it holds is a number.
  await tracks(page).getByRole('button', { name: 'Voyages', exact: true }).click();
  await expect(item(page, 'Voyage au Japon')).toHaveCount(0);
  await tracks(page).getByRole('button', { name: 'Voyages', exact: true }).click();
  await expect(item(page, 'Voyage au Japon')).toBeVisible();

  // By its name, to the top.
  const name = tracks(page).getByRole('button', { name: 'Voyages', exact: true });
  await name.hover();
  const held = (await name.boundingBox())!;
  await page.mouse.move(held.x + 30, held.y + 10);
  await page.mouse.down();
  await page.mouse.move(held.x + 30, held.y - 60, { steps: 4 });
  await page.mouse.move(held.x + 30, 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => names(page)).toEqual(['Voyages', 'Alvéa', 'Films']);
  // It was moved, not folded.
  await expect(item(page, 'Voyage au Japon')).toBeVisible();

  // Two of them, to compare.
  await line(page).getByRole('button', { name: 'Pistes', exact: true }).click();
  const list = page.getByTestId('timeline-tracks');
  await list.getByRole('switch', { name: 'Alvéa' }).click();
  await list.getByRole('button', { name: 'Monter Films' }).click();
  await list.getByRole('button', { name: 'Monter Films' }).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => names(page)).toEqual(['Films', 'Voyages']);

  // Kept with the view, on every device; and taken back like the rest.
  await expect.poll(() => page.evaluate(() => (window as unknown as TestDb).alveaTestDb.get<{ tracks: string }>("SELECT config ->> '$.tracks' AS tracks FROM views WHERE renderer = 'timeline' AND config LIKE '%tracks%'").then((r) => JSON.parse(r.tracks) as unknown).catch(() => null))).toEqual({ order: ['p-Films', 'p-Voyages', 'here'], hidden: ['here'] });
  await page.getByRole('button', { name: 'Régler la piste Films' }).click();
  await page.getByRole('menuitem', { name: 'Montrer toutes les pistes' }).click();
  await expect.poll(() => names(page)).toEqual(['Films', 'Voyages', 'Alvéa']);
  await line(page).getByRole('button', { name: 'Pistes', exact: true }).click();
  await list.getByRole('switch', { name: 'Tout sur une seule ligne de temps' }).click();
  await expect(tracks(page)).toHaveCount(0);
  await expect(item(page, 'Voyage au Japon')).toBeVisible();
});

test('setting its tracks while one keeps to a kind does not keep to it for good', async ({ page }) => {
  await start(page, [...SOME, ['task', 'Faire les valises', { due: '2026-12-18' }]]);
  await put(page, { Voyages: ['Faire les valises'] });
  await only(page, 'Tâches');
  await expect.poll(() => names(page)).toEqual(['Alvéa', 'Voyages']);
  await tracks(page).getByRole('button', { name: 'Voyages', exact: true }).click();
  await expect(item(page, 'Faire les valises')).toHaveCount(0);
  const kept = () => page.evaluate(() => (window as unknown as TestDb).alveaTestDb.get<{ query: string }>("SELECT query FROM views WHERE renderer = 'timeline' AND config LIKE '%tracks%'").then((r) => r.query).catch(() => ''));
  await expect.poll(kept).not.toBe('');
  expect(await kept()).not.toContain('task');
  await only(page, 'Tout');
  await expect(item(page, 'Dentiste')).toBeVisible();
});

const dateOf = (page: Page, title: string) => page.evaluate((id) => (window as unknown as TestDb).alveaTestDb.get<{ properties: string }>('SELECT properties FROM objects WHERE id = ?', [id]).then((r) => JSON.parse(r.properties) as Record<string, unknown>), `t-${title}`);
/** Waits on it, then goes along. */
async function carry(page: Page, name: string, by: number, down = 0) {
  const box = (await item(page, name).first().boundingBox())!;
  const [x, y] = [box.x + 20, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.move(x + by / 2, y + down / 2, { steps: 4 });
  await page.mouse.move(x + by, y + down, { steps: 4 });
  // What it says is what it will be, once that is on the screen.
  await page.waitForTimeout(120);
}

test('a thing one waits on goes to another date, and back', async ({ page }) => {
  await start(page, [...SOME, ['issue', 'Un ticket', { state: 'open', date: '2026-12-18' }, undefined, 'github:x:moi/depot#4']]);
  await level(page, 'Mois').click();
  await settled(page);
  const width = (await line(page).evaluate((el) => el.clientWidth)) / 33;

  // At once, it is the time that goes by, not the thing.
  const before = (await item(page, 'Rendre le dossier').boundingBox())!;
  await page.mouse.move(before.x + 20, before.y + 8);
  await page.mouse.down();
  await page.mouse.move(before.x + 90, before.y + 8, { steps: 5 });
  await page.mouse.up();
  await settled(page);
  expect((await item(page, 'Rendre le dossier').boundingBox())!.x).toBeGreaterThan(before.x + 50);
  expect(await dateOf(page, 'Rendre le dossier')).toEqual({ due: '2026-12-17' });

  await carry(page, 'Rendre le dossier', 3 * width);
  await expect(page.getByTestId('timeline-date')).toHaveText(/^(sam\. 19|dim\. 20|lun\. 21) déc\.$/);
  // Given up.
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByTestId('timeline-date')).toHaveCount(0);
  expect(await dateOf(page, 'Rendre le dossier')).toEqual({ due: '2026-12-17' });

  await carry(page, 'Rendre le dossier', 3 * width);
  const said = await page.getByTestId('timeline-date').textContent();
  await page.mouse.up();
  const day = said!.match(/\d+/)![0];
  await expect.poll(() => dateOf(page, 'Rendre le dossier')).toEqual({ due: `2026-12-${day}` });
  await expect(item(page, 'Rendre le dossier')).toHaveAttribute('aria-label', `Rendre le dossier, ${day} déc.`);
  // It was moved, not opened.
  await expect(page.getByLabel('Titre')).toHaveCount(0);
  await page.getByTestId('act-toast').getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => dateOf(page, 'Rendre le dossier')).toEqual({ due: '2026-12-17' });
  await expect(item(page, 'Rendre le dossier')).toHaveAttribute('aria-label', 'Rendre le dossier, 17 déc.');

  // One step at a time, with the keyboard.
  await item(page, 'Rendre le dossier').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => dateOf(page, 'Rendre le dossier')).toEqual({ due: '2026-12-18' });

  // What GitHub says stays, and says why.
  await carry(page, 'Un ticket', 3 * width);
  await expect(page.getByTestId('timeline-date')).toHaveText('Vient de GitHub');
  await page.mouse.up();
  await expect(item(page, 'Un ticket')).toHaveAttribute('aria-label', 'Un ticket, 18 déc.');

  // Of a day, it goes by the quarter of an hour.
  await goTo(page, '15 décembre 2026');
  await level(page, 'Jour').click();
  await settled(page);
  await carry(page, 'Concert', -60);
  await page.mouse.up();
  await expect.poll(async () => (await dateOf(page, 'Concert')).date).toMatch(/^2026-12-15T(18|19):(00|15|30|45)Z$/);
});

test('a finger that waits has the menu, or takes it to an alvéole', async ({ page }) => {
  await start(page, SOME);
  await put(page, { Voyages: ['Voyage au Japon'] });
  await level(page, 'Mois').click();
  await settled(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const box = (await item(page, 'Rendre le dossier').boundingBox())!;
  const at = { x: box.x + 20, y: box.y + 10 };
  await touch('touchStart', at);
  await page.waitForTimeout(400);
  await touch('touchEnd');
  await expect(page.getByRole('menu', { name: 'Rendre le dossier' })).toBeVisible();
  await page.keyboard.press('Escape');

  await touch('touchStart', at);
  await page.waitForTimeout(400);
  await expect(page.getByTestId('carry-tray')).toBeVisible();
  const to = (await page.getByTestId('carry-tray').locator('li').filter({ hasText: 'Voyages' }).boundingBox())!;
  for (let k = 1; k <= 6; k++) await touch('touchMove', { x: at.x + ((to.x + 30 - at.x) * k) / 6, y: at.y + ((to.y + 20 - at.y) * k) / 6 });
  await touch('touchEnd');
  // There, at the same date.
  await expect.poll(() => page.evaluate(() => (window as unknown as TestDb).alveaTestDb.get<{ n: number }>("SELECT count(*) AS n FROM relations WHERE from_id = 't-Rendre le dossier' AND to_id = 'p-Voyages'").then((r) => r.n))).toBe(1);
  expect(await dateOf(page, 'Rendre le dossier')).toEqual({ due: '2026-12-17' });
});

test('a family tree has a track: a band for each, from birth to death, and no date made up', async ({ page }) => {
  await start(page, [...SOME, ['family_tree', 'Famille Vautrin', {}]]);
  await page.evaluate(async () => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    const people = [
      { id: 'lea', given: 'Léa', sex: 'f', birth: { date: '1994-05-17' }, death: { date: '' } },
      { id: 'emile', given: 'Émile', sex: 'm', birth: { date: '1931-01-12' }, death: { date: '2009-07-04' }, dead: true },
      { id: 'berthe', given: 'Berthe', sex: 'f', birth: { date: '~1850' }, death: { date: '' } },
      { id: 'inconnu', given: 'Inconnu', sex: '', birth: { date: '' }, death: { date: '' } },
      // More of them than there are lines.
      ...Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, given: `Cousin ${i}`, sex: 'm', birth: { date: String(1955 + i) }, death: { date: '' } })),
    ].map((p) => ({ kind: 'person', surname: 'Vautrin', usedName: '', facts: [], ...p }));
    for (const p of people) await db.execute("INSERT INTO view_items (id, view_id, object_id, space_id, layout) VALUES (?, 't-Famille Vautrin', 't-Famille Vautrin', ?, ?)", [`t-Famille Vautrin.${p.id}`, id, JSON.stringify(p)]);
  });
  await level(page, 'Siècle').click();
  await settled(page);
  const track = tracks(page).filter({ hasText: 'Famille Vautrin' });
  await expect(track).toBeVisible();
  await track.getByRole('button', { name: 'Régler la piste' }).click();
  await page.getByRole('menuitem', { name: 'Ne montrer qu’elle' }).click();
  const band = (name: string) => line(page).getByRole('button', { name, exact: true });
  await expect(band('Cousin 29 Vautrin, né en 1984')).toBeInViewport();
  await expect(band('Léa Vautrin, née en 1994')).toHaveCount(1);
  await expect(line(page).getByRole('button', { name: /Inconnu/ })).toHaveCount(0);

  // The oldest are farther down: one goes to them when there is nobody else.
  await goTo(page, '1860');
  await expect(band('Berthe Vautrin, vers 1850 – ?')).toBeInViewport();
  await expect(band('Berthe Vautrin, vers 1850 – ?').locator('.timeline-lasts')).toHaveCSS('mask-image', /gradient.*gradient/);
  await expect(track).toBeInViewport();

  // To read: it does not come with the hand, and a touch opens the tree.
  await band('Berthe Vautrin, vers 1850 – ?').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByText('Vient de l’arbre')).toBeVisible();
  await goTo(page, '1935');
  // Longer than the screen, it does not say whether the line still moves: a touch that comes too soon only stops it.
  await expect(async () => {
    await band('Émile Vautrin, 1931 – 2009').click();
    await expect(page.getByTestId('tree-page')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await page.goBack();
  await expect(band('Émile Vautrin, 1931 – 2009')).toBeInViewport();
});
