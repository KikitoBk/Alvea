import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';
import { goInto, overview } from './nav';

/** Alvéoles one can put right: things move between them, and one can be deleted (decision 0035). */

type Row = Record<string, string | null>;
const sql = (page: Page, text: string, params: unknown[] = []) =>
  page.evaluate(([t, p]) => (window as unknown as { alveaTestDb: { getAll(sql: string, params: unknown[]): Promise<Row[]> } }).alveaTestDb.getAll(t as string, p as unknown[]), [text, params] as const);
const run = (page: Page, text: string, params: unknown[] = []) =>
  page.evaluate(async ([t, p]) => void (await (window as unknown as { alveaTestDb: { execute(sql: string, params: unknown[]): Promise<unknown> } }).alveaTestDb.execute(t as string, p as unknown[])), [text, params] as const);
const where = async (page: Page, title: string) => (await sql(page, 'SELECT s.name FROM objects o JOIN spaces s ON s.id = o.space_id WHERE o.title = ?', [title])).map((r) => r.name);
const dock = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const panel = (page: Page) => page.getByTestId('context-panel');
const said = (page: Page) => page.getByTestId('act-toast');

async function start(page: Page) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
}
async function newSpace(page: Page, name: string, library = false) {
  await page.getByRole('button', { name: 'Nouvelle alvéole' }).click();
  await page.getByPlaceholder('Nom de l’alvéole').fill(name);
  await page.getByRole('radio', { name: /Groupe/ }).click();
  if (library) await page.getByRole('checkbox', { name: /Médiathèque/ }).check();
  await page.getByRole('button', { name: 'Créer l’alvéole' }).click();
  await expect(dock(page).getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page');
}

test('a list made in the wrong alvéole goes to the right one, with its games', async ({ page }) => {
  await start(page);
  await newSpace(page, 'Films', true);
  await overview(page);
  // In a gallery, a list is named where it is wanted, and shows while it is still empty.
  await page.getByRole('button', { name: 'Jeux', exact: true }).click();
  await page.getByRole('button', { name: 'Nouvelle liste' }).click();
  await page.getByLabel('Nom de la nouvelle liste').fill('Mes jeux');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Mes jeux est vide')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Listes' }).getByRole('button', { name: /Mes jeux/ })).toHaveAttribute('aria-pressed', 'true');

  // What is added from there goes in it.
  await page.route(/wikidata|wikipedia|steam/i, (route) => route.abort());
  await page.getByTestId('gallery-view').getByRole('button', { name: 'Ajouter' }).click();
  const add = page.getByTestId('add-media');
  await expect(add.getByRole('button', { name: 'Mes jeux' })).toHaveAttribute('aria-pressed', 'true');
  await add.getByLabel('Titre ou adresse').fill('Outer Wilds');
  await add.getByRole('button', { name: 'Ajouter Outer Wilds' }).last().click();
  await expect(add.getByRole('button', { name: 'Ajouté' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('poster')).toHaveCount(1);

  // It was meant for elsewhere: one click in its panel.
  await newSpace(page, 'Mes loisirs', true);
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Mes jeux');
  await page.getByRole('option', { name: /Mes jeux/ }).first().click();
  // One is in the list, where its games are; its panel is a click away.
  await expect(page.getByTestId('poster')).toHaveCount(1);
  await page.getByRole('button', { name: 'Réglages de Mes jeux' }).click();
  await panel(page).getByRole('button', { name: 'Dans Films : changer d’alvéole' }).click();
  await panel(page).getByRole('menuitem', { name: 'Mes loisirs' }).click();
  await expect(said(page)).toContainText('« Mes jeux » est dans Mes loisirs, avec l’élément qu’il contient.');
  await expect(panel(page).getByRole('button', { name: /Dans Mes loisirs/ })).toBeVisible();
  expect(await where(page, 'Mes jeux')).toEqual(['Mes loisirs']);
  expect(await where(page, 'Outer Wilds')).toEqual(['Mes loisirs']);
  await expect(page.getByTestId('activity')).toContainText('Déplacé de Films vers Mes loisirs');
  expect(await sql(page, "SELECT r.id FROM relations r JOIN spaces s ON s.id = r.space_id WHERE s.name = 'Films'")).toEqual([]);

  // And back, if that was the mistake.
  await said(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(said(page)).toContainText('Annulé : déplacement de « Mes jeux » vers « Mes loisirs »');
  expect([await where(page, 'Mes jeux'), await where(page, 'Outer Wilds')]).toEqual([['Films'], ['Films']]);
});

test('from the Home, things go to the alvéole last opened, and say where', async ({ page }) => {
  await start(page);
  await dock(page).getByRole('button', { name: 'Personnel', exact: true }).click();
  await dock(page).getByRole('button', { name: 'Accueil', exact: true }).click();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.getByLabel('Alvéole où créer').locator('option:checked')).toHaveText('Personnel');
  await page.getByRole('menuitem', { name: 'Liste, collection' }).click();
  await expect(panel(page).getByRole('button', { name: /Dans Personnel/ })).toBeVisible();
});

test('a type of one’s own and its values follow to the other alvéole', async ({ page }) => {
  await start(page);
  const [{ id: from }] = (await sql(page, "SELECT id FROM spaces WHERE name = 'Alvéa'")) as [{ id: string }];
  await run(page, "INSERT INTO object_types (id, key, name, plural_name, icon, space_id, properties, renderer) VALUES ('perso', 'own.perso', 'Personnage', 'Personnages', 'user', ?, ?, 'default')", [from, JSON.stringify([{ key: 'race', label: 'Race', kind: 'text' }])]);
  await run(page, "INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES ('heros', ?, 'perso', 'Aloy', ?, '1', '1')", [from, JSON.stringify({ race: 'Nora' })]);
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Aloy');
  await page.getByRole('option', { name: /Aloy/ }).first().click();
  await panel(page).getByRole('button', { name: /Dans Alvéa/ }).click();
  await panel(page).getByRole('menuitem', { name: 'Personnel' }).click();
  await expect(panel(page).getByRole('button', { name: /Dans Personnel/ })).toBeVisible();
  await expect(panel(page)).toContainText('Personnage');
  await expect(panel(page)).toContainText('Race');
  expect(await sql(page, "SELECT count(*) AS n FROM object_types WHERE name = 'Personnage'")).toEqual([{ n: 2 }]);
});

test('an alvéole can be deleted, with all that is in it', async ({ page }) => {
  const writes = await fakeBackend(page);
  await start(page);
  await signIn(page);
  await page.keyboard.press('Escape');
  await newSpace(page, 'Film');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tâche', exact: true }).click();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await page.getByRole('button', { name: 'Supprimer l’alvéole…' }).click();
  await expect(page.getByRole('group', { name: 'Supprimer l’alvéole' })).toContainText('Son élément part avec elle');
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(dock(page).getByRole('button', { name: 'Film', exact: true })).toHaveCount(0);
  await expect(said(page)).toContainText('Film est supprimée.');
  expect(await sql(page, "SELECT id FROM spaces WHERE name = 'Film'")).toEqual([]);
  // In one request per kind of thing, not one per thing.
  await expect.poll(() => writes.filter((r) => r.method() === 'DELETE').map((r) => new URL(r.url()).pathname.split('/').pop()), { timeout: 40_000 }).toEqual(['views', 'objects', 'spaces', 'space_members']);
});

test('a file kept online is sent to the other alvéole before it leaves the first', async ({ page }) => {
  await fakeBackend(page);
  const stored = new Set<string>();
  const order: string[] = [];
  await page.route('https://supabase.test/storage/v1/object/**', async (route) => {
    const req = route.request();
    if (req.method() === 'DELETE') {
      for (const path of (req.postDataJSON() as { prefixes: string[] }).prefixes) {
        order.push(`- ${path.split('/')[0]}`);
        stored.delete(path);
      }
      return route.fulfill({ json: [] });
    }
    const path = new URL(req.url()).pathname.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?files\//, '');
    if (req.method() !== 'POST') return route.fulfill({ status: 400, json: { message: 'Object not found' } });
    order.push(`+ ${path.split('/')[0]}`);
    stored.add(path);
    return route.fulfill({ json: { Id: '1', Key: `files/${path}` } });
  });
  await start(page);
  await signIn(page);
  await page.keyboard.press('Escape');
  await goInto(page, 'Alvéa');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAk+Uzr4AAAAASUVORK5CYII=', 'base64');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: /Fichier/ }).click();
  await (await chooser).setFiles([{ name: 'carte.png', mimeType: 'image/png', buffer: png }]);
  await expect.poll(() => stored.size).toBe(2);
  const id = async (name: string) => (await sql(page, 'SELECT id FROM spaces WHERE name = ?', [name]))[0]!.id!;
  const [from, to] = [await id('Alvéa'), await id('Personnel')];
  await panel(page).getByRole('button', { name: /Dans Alvéa/ }).click();
  await panel(page).getByRole('menuitem', { name: 'Personnel' }).click();
  await expect.poll(() => order).toEqual([`+ ${from}`, `+ ${from}`, `+ ${to}`, `+ ${to}`, `- ${from}`, `- ${from}`]);
  expect([...stored].every((p) => p.startsWith(to))).toBe(true);
  // Taken back: the same way round.
  await said(page).getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => stored.size).toBe(4);
  expect([...stored].filter((p) => p.startsWith(from))).toHaveLength(2);
});
