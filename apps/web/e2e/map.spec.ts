import { expect, test, type Page } from '@playwright/test';
import { mapServices } from './fake-map';
import { dock, enter, look, looking, make, only } from './nav';
import { photo } from './photo';

test.setTimeout(90_000);
test.use({ timezoneId: 'Europe/Paris', locale: 'fr-FR', hasTouch: true });

type TestDb = { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown>; get<T>(sql: string, args?: unknown[]): Promise<T> } };
type Row = [type: string, title: string, properties: Record<string, unknown>, id?: string];

const map = (page: Page) => page.getByTestId('map-view');
const pin = (page: Page, name: string | RegExp) => map(page).getByTestId('map-pin').and(page.getByRole('button', { name }));
const picker = (page: Page) => page.getByTestId('place-picker');
const panel = (page: Page) => page.getByTestId('context-panel');
const place = (page: Page) => panel(page).getByRole('button', { name: /^Lieu : / });
const propertiesOf = (page: Page, title: string) =>
  page.evaluate(async (t) => JSON.parse((await (window as unknown as TestDb).alveaTestDb.get<{ properties: string }>('SELECT properties FROM objects WHERE title = ? AND deleted_at IS NULL', [t])).properties) as Record<string, unknown>, title);

async function start(page: Page, rows: Row[], view = 'Carte') {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await page.evaluate(async (rows) => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    const all = rows.map(([type, title, properties, given]) => ({ id: (given ?? `t-${title}`).replace('{space}', id), type: `type.${type}`, title, properties: JSON.stringify(properties) }));
    await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) SELECT value ->> 'id', ?, value ->> 'type', value ->> 'title', value ->> 'properties', '2027-01-04T10:00:00.000Z', '2027-01-04T10:00:00.000Z' FROM json_each(?)", [id, JSON.stringify(all)]);
  }, rows);
  await look(page, view);
  if (view === 'Carte') await expect(map(page)).toHaveAttribute('data-ready', 'true');
}
/** Once the points have stopped. */
async function settled(page: Page) {
  const read = () => map(page).evaluate((el) => [...el.querySelectorAll('[data-testid="map-pin"]')].map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.x)} ${Math.round(r.y)}`; }).join());
  await expect(async () => {
    const before = await read();
    await page.waitForTimeout(250);
    expect(await read()).toBe(before);
  }).toPass({ timeout: 10_000 });
}
async function openRow(page: Page, title: string) {
  await look(page, 'Liste');
  await page.getByRole('main').getByText(title, { exact: true }).first().click();
  await expect(panel(page)).toBeVisible();
}

const LISBON = 'geo:38.7223,-9.1393';
const TRIP: Row[] = [
  ['event', 'Soirée fado', { date: '2027-04-11', place: 'Alfama, Lisbonne geo:38.7113,-9.1303' }],
  ['document', 'Visite du musée', { date: '2027-04-14', place: 'Madrid geo:40.4168,-3.7038' }],
  ['event', 'Concert', { date: '2027-04-17', place: 'Bordeaux geo:44.8378,-0.5792' }],
  ['document', 'Atelier de reliure', { place: 'Lyon geo:45.764,4.8357' }],
];

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
});

test('what has a place is on the map, and nothing is asked outside before a yes', async ({ page, context }) => {
  const service = await mapServices(context);
  await start(page, TRIP);
  await expect(map(page).locator('canvas.maplibregl-canvas')).toBeVisible();
  for (const name of ['Soirée fado, Alfama', 'Visite du musée, Madrid', 'Concert, Bordeaux', 'Atelier de reliure, Lyon']) await expect(pin(page, name)).toBeInViewport();
  await page.waitForTimeout(600);
  expect(service.asked).toEqual([]);

  // No is an answer: it is not asked again, and the outline of the countries stays.
  await map(page).getByRole('button', { name: 'Garder le contour des pays' }).click();
  await expect(map(page).getByRole('group', { name: 'Services de la carte' })).toHaveCount(0);
  await page.reload();
  await looking(page, 'Carte');
  await expect(pin(page, 'Concert, Bordeaux')).toBeVisible();
  await expect(map(page).getByRole('group', { name: 'Services de la carte' })).toHaveCount(0);
  expect(service.asked).toEqual([]);

  // One can change one's mind where the map is set.
  await map(page).getByRole('button', { name: 'Réglages de la carte' }).click();
  await page.getByLabel(/^Villes et rues/).check();
  await expect.poll(() => service.asked.filter((u) => u.pathname.endsWith('.pbf')).length).toBeGreaterThan(0);
  // What is asked says where one looks, and nothing of what one has.
  expect(service.asked.map((u) => u.href).join(' ')).not.toMatch(/Concert|fado|reliure/i);
});

test('a place is looked for by its name, and only once', async ({ page, context }) => {
  const service = await mapServices(context);
  await start(page, [['document', 'Billets d’avion', {}], ['document', 'Choses à voir', {}]], 'Liste');
  await openRow(page, 'Billets d’avion');
  await place(page).click();
  await picker(page).getByLabel('Nom du lieu').fill('Lisbonne');
  // It says who is asked, before anyone is.
  await expect(picker(page)).toContainText('OpenFreeMap, l’IGN et Open-Meteo');
  await page.waitForTimeout(600);
  expect(service.asked).toEqual([]);
  await picker(page).getByRole('button', { name: 'D’accord' }).click();
  await picker(page).getByRole('list', { name: 'Lieux trouvés' }).getByRole('button', { name: /Lisbonne.*Portugal/ }).click();
  await expect(picker(page).getByTestId('picked-point')).toBeVisible();
  // One can give it one's own name.
  await picker(page).getByLabel('Nom du lieu').fill('Chez Inês');
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  await expect(place(page)).toHaveAccessibleName('Lieu : Chez Inês');
  expect((await propertiesOf(page, 'Billets d’avion')).place).toBe(`Chez Inês ${LISBON}`);

  // The next time it is among one's own places: nobody is asked for it.
  await openRow(page, 'Choses à voir');
  await place(page).click();
  await picker(page).getByLabel('Nom du lieu').fill('Che');
  await picker(page).getByRole('button', { name: /^Chez Inês/ }).click();
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  await expect(place(page)).toHaveAccessibleName('Lieu : Chez Inês');
  expect(service.searched().filter((q) => !/^lisb/i.test(q) && !/^ch/i.test(q))).toEqual([]);

  // It is taken away, and taken back.
  await place(page).click();
  await picker(page).getByRole('button', { name: 'Retirer le lieu' }).click();
  await expect(place(page)).toHaveAccessibleName('Lieu : choisir');
  await page.keyboard.press('Control+z');
  await expect(place(page)).toHaveAccessibleName('Lieu : Chez Inês');
});

test('without network one says so, and the map can still be touched', async ({ page, context }) => {
  const service = await mapServices(context);
  service.down = true;
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'oui'));
  await start(page, [['document', 'Billets d’avion', {}]], 'Liste');
  await openRow(page, 'Billets d’avion');
  await place(page).click();
  await picker(page).getByLabel('Nom du lieu').fill('Lisbonne');
  await expect(picker(page)).toContainText('Pas de réseau pour chercher : touche la carte à cet endroit.');
  await picker(page).locator('canvas').click({ position: { x: 200, y: 120 } });
  // The name one wrote stays.
  await expect(picker(page).getByLabel('Nom du lieu')).toHaveValue('Lisbonne');
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  expect((await propertiesOf(page, 'Billets d’avion')).place).toMatch(/^Lisbonne geo:-?[\d.]+,-?[\d.]+$/);
});

test('« Ici » is where the device is, asked when one touches it', async ({ page, context }) => {
  await mapServices(context);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 46.5821, longitude: 0.3381 });
  await page.addInitScript(() => {
    localStorage.setItem('alvea.map', 'oui');
    const w = window as unknown as { located: number };
    w.located = 0;
    const ask = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...a) => (w.located++, ask(...a));
  });
  await start(page, [['document', 'Billets d’avion', {}]], 'Liste');
  await openRow(page, 'Billets d’avion');
  await place(page).click();
  await expect(picker(page).locator('canvas')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { located: number }).located)).toBe(0);
  await picker(page).getByRole('button', { name: 'Ici' }).click();
  // It has the name of the town that is written there.
  await expect(async () => {
    await picker(page).getByRole('button', { name: 'Ici' }).click();
    await expect(picker(page).getByLabel('Nom du lieu')).toHaveValue('Poitiers', { timeout: 1500 });
  }).toPass();
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  expect((await propertiesOf(page, 'Billets d’avion')).place).toBe('Poitiers geo:46.5821,0.3381');
});

test('one makes something by touching the map, where one touched it', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'oui'));
  await start(page, TRIP);
  await settled(page);
  // Given up, nothing is made.
  await map(page).getByRole('button', { name: 'Ajouter ici' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Touche l’endroit voulu' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(map(page).getByRole('button', { name: 'Ajouter ici' })).toBeVisible();

  // From the menu too. A little beside Lyon: it is there all the same.
  const town = (await pin(page, 'Atelier de reliure, Lyon').boundingBox())!;
  await make(page, 'Note');
  await page.mouse.click(town.x + town.width / 2 + 1, town.y + town.height / 2);
  await expect(panel(page)).toBeVisible();
  const made = await page.evaluate(async () => (window as unknown as TestDb).alveaTestDb.get<{ properties: string }>("SELECT properties FROM objects WHERE type_id = 'type.note' ORDER BY created_at DESC LIMIT 1"));
  const [, name, lat, lon] = /^(.*) geo:(.+),(.+)$/.exec((JSON.parse(made.properties) as { place: string }).place)!;
  expect(name).toBe('Lyon');
  expect(Math.abs(Number(lat) - 45.764) + Math.abs(Number(lon) - 4.8357)).toBeLessThan(0.4);
});

test('from far they are together, from near each has its own, and filters hold', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'non'));
  await start(page, [
    ...TRIP,
    ['task', 'Rendre la voiture', { due: '2027-04-18', place: 'Porto geo:41.16,-8.632' }],
    ['document', 'Où dormir', { place: `Lisbonne ${LISBON}` }],
    ['document', 'Où dîner', { place: `Lisbonne ${LISBON}` }],
    ['document', 'Loin de tout', { place: 'Nouméa geo:-22.2758,166.458' }],
  ]);
  const far = pin(page, /^Lisbonne et \d autres lieux, \d éléments$/);
  await expect(far).toBeVisible();
  // Nearer, they part; those at the very same place are given one by one.
  await far.click();
  await expect(pin(page, 'Rendre la voiture, Porto')).toBeVisible();
  await settled(page);
  await pin(page, 'Lisbonne et 1 autre lieu, 3 éléments').click();
  await expect(pin(page, 'Soirée fado, Alfama')).toBeVisible();
  await settled(page);
  await pin(page, 'Lisbonne, 2 éléments').click();
  await page.getByRole('menu', { name: 'Au même endroit' }).getByText('Où dîner').click();
  await expect(panel(page).getByRole('textbox', { name: 'Titre' })).toHaveValue('Où dîner');
  await panel(page).getByRole('button', { name: 'Fermer' }).click();

  await map(page).getByRole('button', { name: 'Tout voir' }).click();
  await settled(page);
  await expect(pin(page, 'Loin de tout, Nouméa')).toBeInViewport();
  await only(page, 'Tâches');
  await expect(map(page).getByTestId('map-pin')).toHaveCount(1);
  await expect(pin(page, 'Rendre la voiture, Porto')).toBeVisible();
  // Its menu, as everywhere.
  await pin(page, 'Rendre la voiture, Porto').click({ button: 'right' });
  await expect(page.getByRole('menu').getByText('Ouvrir', { exact: false }).first()).toBeVisible();
});

test('one of them is taken to an alvéole, and the map does not come along', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'non'));
  await start(page, TRIP);
  await settled(page);
  const from = (await pin(page, 'Concert, Bordeaux').boundingBox())!;
  const other = (await pin(page, 'Atelier de reliure, Lyon').boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x - 40, from.y + 30, { steps: 5 });
  await expect(page.getByTestId('carry-tray')).toBeVisible();
  expect((await pin(page, 'Atelier de reliure, Lyon').boundingBox())!.x).toBeCloseTo(other.x, 0);
  // The comb makes room for what is carried: it is looked at once one has it.
  const cell = dock(page).getByRole('button', { name: 'Personnel', exact: true });
  await expect(async () => {
    const to = (await cell.boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
    await expect(cell).toHaveAttribute('data-drop', 'over', { timeout: 500 });
  }).toPass();
  await page.mouse.up();
  await expect(pin(page, 'Concert, Bordeaux')).toHaveCount(0);
  const { name } = await page.evaluate(() => (window as unknown as TestDb).alveaTestDb.get<{ name: string }>("SELECT s.name FROM objects o JOIN spaces s ON s.id = o.space_id WHERE o.title = 'Concert' AND o.deleted_at IS NULL"));
  expect(name).toBe('Personnel');
});

test('thousands of them stay light: only those in sight are drawn', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'non'));
  await start(page, Array.from({ length: 3000 }, (_, i): Row => ['document', `Lieu ${i}`, { place: `Lieu ${i} geo:${(36 + ((i * 7.13) % 22)).toFixed(4)},${(-9 + ((i * 3.77) % 33)).toFixed(4)}` }]));
  await expect(map(page).getByTestId('map-pin').first()).toBeVisible();
  await settled(page);
  expect(await map(page).getByTestId('map-pin').count()).toBeLessThan(260);
  for (let i = 0; i < 4; i++) await map(page).getByRole('button', { name: 'Plus près' }).click();
  await settled(page);
  expect(await map(page).getByTestId('map-pin').count()).toBeLessThan(260);
});

test('a photo that knows where it was taken offers its place, and writes nothing by itself', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'oui'));
  await start(page, TRIP);
  const buffer = await photo(page, { lat: 38.7129, lon: -9.1395, taken: '2027:04:12 15:02:10' });
  const again = await photo(page, { lat: 38.713, lon: -9.1396, taken: '2027:04:12 15:04:10', hue: 60 });
  const add = async (files: Array<{ name: string; mimeType: string; buffer: Buffer }>) => {
    const chooser = page.waitForEvent('filechooser');
    await make(page, /^Fichier/);
    await (await chooser).setFiles(files);
  };
  await add([{ name: 'tram.jpg', mimeType: 'image/jpeg', buffer }]);
  const offer = panel(page).getByTestId('photo-place');
  await expect(offer).toContainText('Cette photo sait où elle a été prise.');
  expect(await propertiesOf(page, 'tram.jpg')).not.toHaveProperty('place');
  await offer.getByRole('button', { name: 'Voir le lieu' }).click();
  await expect(picker(page).getByLabel('Nom du lieu')).toHaveValue('Lisbonne');
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  await expect(offer).toHaveCount(0);
  expect(await propertiesOf(page, 'tram.jpg')).toMatchObject({ place: 'Lisbonne geo:38.7129,-9.1395', date: '2027-04-12T13:02Z' });
  await panel(page).getByRole('button', { name: 'Fermer' }).click();

  // Several at once, from the map: one line for those of the same place.
  await add([{ name: 'rue.jpg', mimeType: 'image/jpeg', buffer: again }, { name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }]);
  await map(page).getByRole('button', { name: /^À placer/ }).click();
  const tray = page.getByRole('dialog', { name: 'À placer' });
  await expect(tray.getByRole('button')).toHaveCount(1);
  await tray.getByRole('button', { name: /rue\.jpg/ }).click();
  await picker(page).getByRole('checkbox').uncheck();
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  await expect(map(page).getByRole('button', { name: /^À placer/ })).toHaveCount(0);
  const street = await propertiesOf(page, 'rue.jpg');
  expect(street.place).toBe('Lisbonne geo:38.713,-9.1396');
  expect(street).not.toHaveProperty('date');
});

test('the address of a Google event is put on the map, and stays as Google wrote it', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'oui'));
  await start(page, [
    ...TRIP,
    ['event', 'Exposition', { date: '2027-05-02', place: 'Musée Sainte-Croix, Poitiers' }, 'google:{space}:abc-expo'],
    ['event', 'Visioconférence', { date: '2027-05-03', place: 'https://meet.example.test/abc' }, 'google:{space}:abc-visio'],
  ]);
  await map(page).getByRole('button', { name: /^À placer/ }).click();
  const tray = page.getByRole('dialog', { name: 'À placer' });
  // An address of the web is nowhere.
  await expect(tray.getByRole('button')).toHaveCount(1);
  await tray.getByRole('button', { name: /Musée Sainte-Croix/ }).click();
  await expect(picker(page).getByTestId('picked-point')).toBeVisible();
  await picker(page).getByRole('button', { name: 'Garder', exact: true }).click();
  await expect.poll(async () => (await propertiesOf(page, 'Exposition')).spot).toBe('Musée Sainte-Croix, Poitiers geo:46.5789,0.3465');
  expect((await propertiesOf(page, 'Exposition')).place).toBe('Musée Sainte-Croix, Poitiers');
  await expect(map(page).getByRole('button', { name: /^À placer/ })).toHaveCount(0);
});

test('one goes through the days, and the way is drawn in their order', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'non'));
  await start(page, TRIP);
  await map(page).getByRole('button', { name: 'Réglages de la carte' }).click();
  await page.getByLabel(/^Trajet/).check();
  await page.keyboard.press('Escape');
  await map(page).getByRole('button', { name: 'Dans le temps', exact: true }).click();
  const day = page.getByRole('slider', { name: 'Jour' });
  await expect(map(page).getByText('Un élément sans date n’est pas montré')).toBeVisible();
  await day.fill('0');
  await expect(map(page).getByTestId('map-day')).toHaveText('11 avr. 2027');
  await expect(map(page).getByTestId('map-pin')).toHaveCount(1);
  await day.fill('1');
  await expect(map(page).getByTestId('map-pin')).toHaveCount(2);
  await map(page).getByRole('button', { name: 'Suivre dans l’ordre' }).click();
  await expect(map(page).getByTestId('map-day')).toHaveText('17 avr. 2027');
  await expect(map(page).getByRole('button', { name: 'Suivre dans l’ordre' })).toBeVisible();
  await map(page).getByRole('button', { name: 'Quitter le temps' }).click();
  await expect(map(page).getByTestId('map-pin')).toHaveCount(4);
  // The way is a setting of the view: it is still there when one comes back.
  await page.reload();
  await map(page).getByRole('button', { name: 'Réglages de la carte' }).click();
  await expect(page.getByLabel(/^Trajet/)).toBeChecked();
});

test('the places of a family tree are a layer of their own, off until one asks, only to be read', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'non'));
  await start(page, [...TRIP, ['family_tree', 'Famille Vautrin', {}]]);
  await page.evaluate(async () => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    const tree = 't-Famille Vautrin';
    for (const r of [
      { id: 'place.ornes-55', kind: 'place', name: 'Ornes (55)', lat: 49.256, lon: 5.475, unsure: false },
      { id: 'jeanne', kind: 'person', given: 'Jeanne', surname: 'Vautrin', usedName: '', sex: 'f', facts: [], birth: { date: '1892-03-04', place: 'Ornes (55)' }, death: { date: '', place: '' } },
    ])
      await db.execute('INSERT INTO view_items (id, view_id, object_id, space_id, layout) VALUES (?, ?, ?, ?, ?)', [`${tree}.${r.id}`, tree, tree, id, JSON.stringify(r)]);
  });
  await expect(map(page).getByTestId('map-tree')).toHaveCount(0);
  await map(page).getByRole('button', { name: 'Réglages de la carte' }).click();
  await page.getByLabel(/^Lieux des arbres/).check();
  await page.keyboard.press('Escape');
  await map(page).getByRole('button', { name: 'Tout voir' }).click();
  await settled(page);
  await map(page).getByTestId('map-tree').click();
  await expect(page.getByRole('menu', { name: 'Ce qui s’y est passé' }).getByText('Naissance de Jeanne Vautrin')).toBeVisible();
});

test('in an alvéole one shares, it says who will see the place', async ({ page, context }) => {
  await mapServices(context);
  await start(page, TRIP);
  await page.evaluate(async () => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    for (const n of [1, 2]) await db.execute("INSERT INTO space_members (id, space_id, user_id, role) VALUES (?, ?, ?, 'member')", [`m-${n}`, id, `00000000-0000-4000-8000-00000000000${n}`]);
  });
  await pin(page, 'Concert, Bordeaux').click();
  await place(page).click();
  await expect(picker(page).getByTestId('who-sees')).toHaveText(/^Les \d membres de « Alvéa » verront ce lieu\.$/);
});

test('on a phone, all of it is under the thumb', async ({ page, context }) => {
  await mapServices(context);
  await page.addInitScript(() => localStorage.setItem('alvea.map', 'oui'));
  await start(page, TRIP);
  await page.setViewportSize({ width: 390, height: 844 });
  await settled(page);
  const bar = (await map(page).getByRole('button', { name: 'Ajouter ici' }).boundingBox())!;
  expect(bar.x + bar.width).toBeLessThanOrEqual(390);
  expect((await map(page).getByRole('button', { name: 'Tout voir' }).boundingBox())!.x).toBeGreaterThanOrEqual(0);
  await map(page).getByRole('button', { name: 'Tout voir' }).tap();
  await settled(page);
  await pin(page, 'Concert, Bordeaux').tap();
  await expect(place(page)).toHaveAccessibleName('Lieu : Bordeaux');
  await panel(page).getByRole('button', { name: 'Fermer' }).tap();

  // Laid on its side there is little height: all of them are still seen at once.
  await page.setViewportSize({ width: 844, height: 390 });
  await map(page).getByRole('button', { name: 'Tout voir' }).tap();
  await settled(page);
  await expect(map(page).getByTestId('map-pin').first()).toBeInViewport();
  const seen = await map(page).getByTestId('map-pin').evaluateAll((all) => all.map((e) => { const r = e.getBoundingClientRect(); return { n: Number((e as HTMLElement).dataset.count), in: r.top > 0 && r.bottom < 390 && r.left > 0 && r.right < 844 }; }));
  expect(seen.filter((p) => p.in).reduce((n, p) => n + p.n, 0)).toBe(4);
});
