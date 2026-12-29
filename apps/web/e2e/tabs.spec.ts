import { expect, test, type Page } from '@playwright/test';
import { alveole, dock, goInto, look, looking, views, viewMenu, newPlace } from './nav';

/** The tabs of an alvéole follow what is in it (decision 0049). */

type Db = { get<T>(sql: string, args?: unknown[]): Promise<T>; execute(sql: string, args?: unknown[]): Promise<unknown> };
type Thing = [type: string, title: string, properties?: object];
/** An alvéole in what is mine, with these things in it. */
const make = (page: Page, name: string, things: Thing[]) =>
  page.evaluate(
    async ([name, things]) => {
      const db = (window as unknown as { alveaTestDb: Db }).alveaTestDb;
      const { id: space } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE kind = 'personal'");
      const at = new Date().toISOString();
      const add = async (type: string, title: string, properties: object) => {
        const id = crypto.randomUUID();
        await db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, space, `type.${type}`, title, JSON.stringify(properties), at, at]);
        return id;
      };
      const place = await add('project', name, {});
      for (const [type, title, properties = {}] of things) {
        const id = await add(type, title, properties);
        await db.execute("INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, 'relation.belongs_to', ?)", [crypto.randomUUID(), space, id, place, at]);
      }
    },
    [name, things] as const,
  );
const TASKS: Thing[] = [['task', 'Peindre le mur', { status: 'todo' }], ['task', 'Acheter du bois', { status: 'done' }]];
const FILMS: Thing[] = [['media_item', 'Chihiro', { media_kind: 'movie' }], ['media_item', 'Mononoké', { media_kind: 'movie' }]];
const shown = (page: Page, names: string[]) => expect(views(page).getByRole('button')).toHaveText(names);
const beginning = (page: Page) => page.getByRole('region', { name: 'Par quoi commencer' });
const open = async (page: Page, name: string) => {
  await goInto(page, 'Personnel');
  await alveole(page, name).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeAttached();
};
const add = (page: Page) => page.getByRole('button', { name: 'Options des vues', exact: true });

test('an alvéole opens on what is in it, with the tabs that have something to show', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  const day = new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10);
  await make(page, 'Travaux', TASKS);
  await make(page, 'Films', FILMS);
  await make(page, 'Sorties', [...FILMS, ['media_item', 'À venir', { media_kind: 'movie', release: day }]]);
  await make(page, 'Recettes', [['sheet', 'Tarte aux pommes'], ['sheet', 'Velouté']]);
  await make(page, 'Voyage', [['sheet', 'Le premier jour'], ['task', 'Prendre les billets', { due: day }], ['event', 'Le vol', { date: day }]]);
  // Its alvéoles first, as ever; what is in them makes their tabs, not its own.
  await looking(page, 'Alvéoles');
  await shown(page, ['Alvéoles', 'Documents', 'Kanban', 'Liste']);
  for (const [name, tabs, first] of [
    ['Travaux', ['Kanban', 'Liste'], 'Kanban'],
    ['Films', ['Galerie', 'Liste'], 'Galerie'],
    ['Sorties', ['Galerie', 'Liste', 'Calendrier'], 'Galerie'],
    ['Recettes', ['Pages', 'Liste'], 'Pages'],
    ['Voyage', ['Pages', 'Kanban', 'Liste', 'Calendrier'], 'Pages'],
  ] as const) {
    await open(page, name);
    await shown(page, [...tabs]);
    await looking(page, first);
  }
  // Back is one step, to the alvéole that holds it.
  await page.goBack();
  await expect(alveole(page, 'Voyage')).toBeVisible();
});

test('every other way is behind the dots: kept when one asks, and gone when one takes it away', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await make(page, 'Travaux', TASKS);
  await make(page, 'Jardin', TASKS);
  await open(page, 'Travaux');
  await add(page).click();
  const menu = page.getByRole('menu', { name: 'Options des vues' });
  await expect(menu.getByRole('menuitem')).toHaveText([/^Régler cette vue/, /^Retirer des onglets/, /^Calendrier/, /^Frise/, /^Carte/, /^Tableau/, /^Canvas/, /^Graphe/, /^Bilan/, /^Une vue à toi/]);
  await menu.getByRole('menuitem', { name: /^Tableau/ }).click();
  await looking(page, 'Tableau');
  await expect(page.getByTestId('table-row')).toHaveCount(2);
  await shown(page, ['Kanban', 'Liste', 'Tableau']);
  // To have a look, that is all: it goes with the next one, unless one keeps it.
  await look(page, 'Liste');
  await shown(page, ['Kanban', 'Liste']);
  await look(page, 'Tableau');
  await viewMenu(page, 'Garder dans les onglets');
  await look(page, 'Liste');
  await shown(page, ['Kanban', 'Liste', 'Tableau']);
  await look(page, 'Tableau');
  // Open, it is there at once; closed too soon, the app has not written it yet.
  await expect.poll(() => page.evaluate(async () => (await (window as unknown as { alveaTestDb: Db }).alveaTestDb.get<{ n: number }>(`SELECT count(*) AS n FROM views WHERE config LIKE '%"tab":true%'`)).n)).toBe(1);
  await page.reload();
  await looking(page, 'Tableau');
  // Here, and in no other.
  await open(page, 'Jardin');
  await shown(page, ['Kanban', 'Liste']);
  await open(page, 'Travaux');
  await looking(page, 'Kanban');
  await shown(page, ['Kanban', 'Liste', 'Tableau']);

  // Taken away; that is an action like another.
  await look(page, 'Tableau');
  await viewMenu(page, 'Retirer des onglets');
  await looking(page, 'Kanban');
  await shown(page, ['Kanban', 'Liste']);
  await page.keyboard.press('Control+z');
  await shown(page, ['Kanban', 'Liste', 'Tableau']);
  // One that came by itself too: it opens on the next one.
  await viewMenu(page, 'Retirer des onglets');
  await shown(page, ['Liste', 'Tableau']);
  await looking(page, 'Liste');
});

test('nothing changes under one’s hands: the view one is in stays, and the tabs follow', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await make(page, 'Mélange', TASKS);
  await open(page, 'Mélange');
  await looking(page, 'Kanban');
  // The tasks go one after the other, while one is on their board.
  const erase = (sql: string) => page.evaluate((q) => (window as unknown as { alveaTestDb: Db }).alveaTestDb.execute(q), sql);
  await erase("UPDATE objects SET type_id = 'type.document' WHERE title IN ('Peindre le mur', 'Acheter du bois')");
  await shown(page, ['Documents', 'Kanban', 'Liste']);
  await looking(page, 'Kanban');
  await look(page, 'Liste');
  await shown(page, ['Documents', 'Liste']);
  await open(page, 'Mélange');
  await looking(page, 'Documents');
});

test('an empty one asks what to begin with, and that settles nothing else', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await make(page, 'Rien', []);
  await open(page, 'Rien');
  await expect(beginning(page)).toBeVisible();
  await expect(views(page)).toHaveCount(0);
  await expect(add(page)).toHaveCount(0);
  await beginning(page).getByRole('button', { name: /^Tâches/ }).click();
  await looking(page, 'Kanban');
  await page.getByTestId('kanban-column').first().getByRole('button', { name: 'Ajouter' }).click();
  await page.getByPlaceholder('Un nom, puis Entrée').fill('La première');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('kanban-card')).toHaveText([/La première/]);
  await shown(page, ['Kanban', 'Liste']);

  // An alvéole in it: one goes through it from then on.
  await newPlace(page);
  await page.getByPlaceholder('Nom de l’alvéole').fill('Dedans');
  await page.keyboard.press('Enter');
  await expect(beginning(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Rien', level: 1 })).toBeAttached();
  await expect(views(page).getByRole('button').first()).toHaveText('Alvéoles');
  // Never shown while what is there is being read.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Par quoi commencer"]')) (window as unknown as { begun: boolean }).begun = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await open(page, 'Rien');
  await page.reload();
  await expect(views(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rien', level: 1 })).toBeAttached();
  expect(await page.evaluate(() => (window as unknown as { begun?: boolean }).begun ?? false)).toBe(false);
});

test('the comb keeps the view one chose where there is something for it', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await make(page, 'Films', FILMS);
  await open(page, 'Films');
  // As it opened: nothing to keep.
  await dock(page).getByRole('button', { name: 'Personnel', exact: true }).click();
  await looking(page, 'Alvéoles');
  await alveole(page, 'Films').click();
  await look(page, 'Liste');
  await dock(page).getByRole('button', { name: 'Personnel', exact: true }).click();
  await looking(page, 'Liste');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('one button says where one is and holds them all', async ({ page }) => {
    await page.goto('/');
    await goInto(page, 'Personnel');
    await make(page, 'Travaux', TASKS);
    await open(page, 'Travaux');
    const button = page.getByRole('button', { name: 'Vues', exact: true });
    await expect(button).toHaveText('TravauxKanban');
    await button.click();
    const menu = page.getByRole('menu', { name: 'Vues' });
    await expect(menu.getByRole('menuitemradio')).toHaveText([/^Kanban/, /^Liste/]);
    await menu.getByRole('group', { name: 'Regarder autrement' }).getByRole('menuitem', { name: /^Tableau/ }).click();
    await expect(button).toHaveText('TravauxTableau');
    await button.click();
    await expect(menu.getByRole('menuitemradio')).toHaveText([/^Kanban/, /^Liste/, /^Tableau/]);
    await expect(page.evaluate(() => document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(390);
  });
});
