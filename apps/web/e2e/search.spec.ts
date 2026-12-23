import { expect, test, type Page } from '@playwright/test';
import { goInto } from './nav';

/** Finding anything (decision 0040): by name, by what is written, by what it is linked to. */

type Db = { getAll<T>(sql: string, args?: unknown[]): Promise<T[]>; execute(sql: string, args?: unknown[]): Promise<unknown> };
const text = (id: string, t: string) => ({ id, type: 'paragraph', props: {}, content: [{ type: 'text', text: t, styles: {} }], children: [] });

/** In « Alvéa »: a long page in the project, and a family tree. */
async function fill(page: Page) {
  const content = [...Array.from({ length: 60 }, (_, i) => text(`l${i}`, `Ligne ${i} : rien de particulier à signaler ici.`)), text('cible', 'Le bouclier absorbe les dégâts énergétiques des vaisseaux.'), ...Array.from({ length: 40 }, (_, i) => text(`m${i}`, `Suite ${i}.`))];
  await page.evaluate(async (json) => {
    const db = (window as unknown as { alveaTestDb: Db }).alveaTestDb;
    const one = async (sql: string) => (await db.getAll<{ id: string }>(sql))[0]!.id;
    const space = await one("SELECT id FROM spaces WHERE name = 'Alvéa'");
    const project = await one("SELECT id FROM objects WHERE title = 'Projet Alvéa'");
    const at = new Date().toISOString();
    const add = (id: string, type: string, title: string, body: string | null) => db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, space, type, title, '{}', body, at, at]);
    await add('combat', 'type.document', 'Combat', json);
    await db.execute("INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES ('r', ?, 'combat', ?, 'relation.belongs_to', ?)", [space, project, at]);
    await add('arbre', 'type.family_tree', 'Côté maternel', null);
    await db.execute("INSERT INTO view_items (id, view_id, space_id, object_id, layout) VALUES ('arbre.p', 'arbre', ?, 'arbre', ?)", [space, JSON.stringify({ id: 'p', kind: 'person', given: 'Jeanne', surname: 'Corbier', usedName: '' })]);
  }, JSON.stringify(content));
}
async function look(page: Page, query: string) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(query);
}
const palette = (page: Page) => page.getByRole('dialog', { name: 'Palette de commandes' });
const lit = (page: Page) => page.evaluate(() => [...(CSS.highlights.get('alvea-found') ?? [])].map((r) => (r as Range).toString()));

test('a word written in a page opens it there, and it is lit', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await fill(page);
  await look(page, 'degats energetique');
  const hit = palette(page).getByRole('group', { name: 'Dans le contenu' }).getByRole('option', { name: /^Combat/ });
  await expect(hit).toContainText('Le bouclier absorbe les dégâts énergétiques');
  await expect(hit.locator('mark')).toHaveText(['dégâts', 'énergétiques']);
  await expect(hit).toContainText('Document, Projet Alvéa');
  // The first line is the one Enter opens.
  await expect(hit).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Titre de la page')).toHaveValue('Combat');
  await expect(page.getByText('Le bouclier absorbe')).toBeInViewport();
  await expect.poll(() => lit(page)).toEqual(['dégâts', 'énergétiques']);
  // It is only paint: nothing was written.
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll<{ n: number }>("SELECT count(*) AS n FROM activity WHERE object_id = 'combat'"))).toEqual([{ n: 0 }]);
  await page.keyboard.press('Escape');
  await expect.poll(() => lit(page)).toEqual([]);
  // Opened again by its name, the page is as ever.
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await look(page, 'combat');
  await palette(page).getByRole('option', { name: /^Combat/ }).click();
  await expect(page.getByText('Ligne 0 :')).toBeInViewport();
  expect(await lit(page)).toEqual([]);
});

test('names, links and people answer, each in its place, and one can narrow', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await fill(page);
  // One word is its own, the other of the project it is in.
  await look(page, 'projet bouclier');
  await expect(palette(page).getByRole('group', { name: 'Liés' }).getByRole('option', { name: /^Combat/ })).toContainText('appartient à : Projet Alvéa');
  await page.getByPlaceholder(/Chercher/).fill('corbier');
  await expect(palette(page).getByRole('option', { name: /^Côté maternel/ })).toContainText('Dans l’arbre : Jeanne Corbier');

  // A single one, from the Home: nothing to narrow.
  await expect(palette(page).getByRole('group', { name: 'Filtrer les résultats' })).toHaveCount(0);

  await page.getByPlaceholder(/Chercher/).fill('projet alvéa');
  await expect(palette(page).getByRole('option').first()).toContainText('Projet Alvéa');
  const filters = palette(page).getByRole('group', { name: 'Filtrer les résultats' });
  await filters.getByRole('button', { name: /^Documents/ }).click();
  await expect(filters.getByRole('button', { name: /^Documents/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(palette(page).getByRole('option', { name: /^Combat/ })).toBeVisible();
  await expect(palette(page).getByRole('group', { name: 'Actions' })).toHaveCount(0);
  // The keyboard is still in the field.
  await expect(page.getByPlaceholder(/Chercher/)).toBeFocused();
  await page.keyboard.press('Escape');

  await goInto(page, 'Personnel');
  await look(page, 'bouclier');
  await expect(palette(page).getByRole('option', { name: /^Combat/ })).toBeVisible();
  await palette(page).getByRole('button', { name: 'Dans Personnel' }).click();
  await expect(palette(page).getByText('Rien trouvé dans Personnel.')).toBeVisible();
  await palette(page).getByRole('button', { name: 'Dans Personnel' }).click();
  await expect(palette(page).getByRole('option', { name: /^Combat/ })).toBeVisible();
});

test('nothing typed: what changed last, then what one can do', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await fill(page);
  await page.keyboard.press('Control+k');
  await expect(palette(page).getByRole('group', { name: 'Modifiés récemment' }).getByRole('option').first()).toContainText(/Combat|Côté maternel/);
  await expect(palette(page).getByRole('option').first()).toHaveAttribute('data-selected', 'true');
  await expect(palette(page).getByRole('option', { name: 'Nouvelle tâche' })).toBeAttached();
  await page.getByPlaceholder(/Chercher/).fill('introuvable zzz');
  await expect(palette(page).getByText('Rien trouvé.')).toBeVisible();
});
