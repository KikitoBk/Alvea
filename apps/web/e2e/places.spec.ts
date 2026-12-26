import { expect, test, type Page } from '@playwright/test';
import { alveole, dock, goInto, look, looking, only, openSettings, views } from './nav';

/** Alvéoles in alvéoles (decision 0038). */

const here = (page: Page, name: string) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
const way = (page: Page) => page.getByRole('navigation', { name: 'Chemin', exact: true });

test('one goes from the Home to an alvéole in an alvéole, and back up, each step in its place', async ({ page }) => {
  await page.goto('/');
  // Two alvéoles, and nothing else.
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await expect(alveole(page, 'Personnel')).toContainText('2 alvéoles');
  await expect(alveole(page, 'Partagé')).toContainText('1 alvéole');

  await alveole(page, 'Partagé').click();
  await here(page, 'Partagé');
  await expect(page.getByTestId('alveole')).toHaveText([/Alvéa/, 'Nouvelle alvéole']);
  await alveole(page, 'Alvéa').click();
  await here(page, 'Alvéa');
  // The alvéole in it, and beside it only what is in none.
  await expect(alveole(page, 'Projet Alvéa')).toContainText('16 éléments');
  await expect(page.getByRole('region', { name: 'Pages' })).toContainText('Spécification v2');
  await expect(page.getByRole('region', { name: 'Pages' })).not.toContainText('Stack v1');
  await expect(page.getByRole('region', { name: 'Aussi ici' })).not.toContainText('Fichiers et 3D');

  await alveole(page, 'Projet Alvéa').click();
  await here(page, 'Projet Alvéa');
  // None in this one: it opens on what is in it (decision 0049), and the comb says where it is.
  await looking(page, 'Kanban');
  await expect(page.getByTestId('kanban-card').first()).toBeVisible();
  await expect(dock(page).getByRole('button', { name: 'Projet Alvéa' })).toHaveAttribute('aria-current', 'page');

  // A reload stays; the phone's back goes one step up; the way too.
  await page.reload();
  await here(page, 'Projet Alvéa');
  await page.goBack();
  await here(page, 'Alvéa');
  await page.goForward();
  await here(page, 'Projet Alvéa');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Remonter à Alvéa' }).click();
  await here(page, 'Alvéa');
  await way(page).getByRole('button', { name: 'Partagé' }).click();
  await here(page, 'Partagé');
  // Opened again, the app is at its Home.
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
});

test('everything at once is the alvéole’s own: all, a group, one in it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await look(page, 'Tableau');
  await only(page, 'Tâches');
  await expect(page.getByTestId('table-row')).toHaveCount(11);
  await look(page, 'Alvéoles');
  await alveole(page, 'Partagé').click();
  await look(page, 'Tableau');
  await only(page, 'Tâches');
  await expect(page.getByTestId('table-row')).toHaveCount(10);

  await goInto(page, 'Alvéa');
  await look(page, 'Tableau');
  const all = await page.getByTestId('table-row').count();
  await look(page, 'Alvéoles');
  await alveole(page, 'Projet Alvéa').click();
  await look(page, 'Tableau');
  await expect(page.locator('input[value="Fichiers et 3D"]')).toBeVisible();
  await expect(page.locator('input[value="Graphe des relations"]')).toHaveCount(0);
  expect(await page.getByTestId('table-row').count()).toBeLessThan(all);

  // What is made there is in it.
  await only(page, 'Tâches');
  await page.getByRole('button', { name: 'Nouvelle ligne' }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(11);
  await expect(page.getByTestId('context-panel').getByTestId('in-places').getByRole('button', { name: 'Projet Alvéa', exact: true })).toBeVisible();
});

/** Decision 0045: there is only one sort of alvéole. */
test('every alvéole is looked at in the same ways, one that was a list too', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  // As written before: a list of games, in what is mine.
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: { get<T>(sql: string): Promise<T>; execute(sql: string, args?: unknown[]): Promise<unknown> } }).alveaTestDb;
    const { id: space } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE kind = 'personal'");
    const at = new Date().toISOString();
    const add = (id: string, type: string, title: string, properties: object) => db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, space, type, title, JSON.stringify(properties), at, at]);
    await add('vieux', 'type.collection', 'Vieux jeux', {});
    for (const [id, title, status] of [['doom', 'Doom', 'done'], ['myst', 'Myst', 'doing']] as const) {
      await add(id, 'type.media_item', title, { media_kind: 'game', status });
      await db.execute("INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, 'vieux', 'relation.belongs_to', ?)", [`dans-${id}`, space, id, at]);
    }
  });
  await goInto(page, 'Personnel');
  await expect(alveole(page, 'Vieux jeux')).toContainText('2 jeux');
  await alveole(page, 'Vieux jeux').click();
  await here(page, 'Vieux jeux');
  await looking(page, 'Galerie');

  await look(page, 'Liste');
  await expect(page.getByTestId('list-row')).toHaveCount(2);
  await look(page, 'Tableau');
  await expect(page.getByTestId('table-row')).toHaveCount(2);
  await look(page, 'Kanban');
  await expect(page.locator('[data-testid="kanban-column"][data-value="done"]')).toContainText('Doom');
  await look(page, 'Galerie');
  await expect(page.getByTestId('poster')).toHaveCount(2);
  await look(page, 'Canvas');
  await expect(page.getByTestId('canvas-card')).toHaveCount(2);
  // The games give the board nothing to follow: it is there because one asked for it.
  await expect(views(page).getByRole('button')).toHaveText(['Galerie', 'Kanban', 'Liste', 'Tableau', 'Canvas']);

  // Set for this one, and for no other.
  await look(page, 'Liste');
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  await page.getByRole('dialog', { name: 'Réglages de la vue' }).getByLabel('Regrouper par').selectOption({ label: 'Pas de groupes' });
  await expect(page.getByRole('heading', { name: /Terminé/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByTestId('list-row')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: /Terminé/ })).toHaveCount(0);
  await dock(page).getByRole('button', { name: 'Personnel', exact: true }).click();
  await only(page, 'Jeux');
  await expect(page.getByRole('heading', { name: /Terminé/ })).toBeVisible();
  // Never said to be a list, a project or a collection, in its settings either.
  await look(page, 'Alvéoles');
  await alveole(page, 'Vieux jeux').click();
  await openSettings(page);
  await expect(page.getByRole('dialog')).not.toContainText(/liste|projet|collection/i);
  await page.getByRole('dialog').getByLabel('Nom de l’alvéole').fill('Rétro');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await here(page, 'Rétro');
});

test('an alvéole is made where one is, and what is made in it stays there', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Nouvelle alvéole').click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle alvéole' });
  await expect(dialog.getByLabel('Dans').locator('option:checked')).toHaveText('Alvéa');
  await expect(dialog).toContainText('Mêmes membres que « Alvéa ».');
  await dialog.getByPlaceholder('Nom de l’alvéole').fill('Jeu spatial');
  await page.keyboard.press('Enter');
  await here(page, 'Jeu spatial');

  // A page, by what an empty one offers, then a task by the main menu.
  await page.getByRole('button', { name: 'Une page' }).click();
  await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toBeFocused();
  await page.keyboard.type('Game design');
  await page.keyboard.press('Enter');
  await page.getByTestId('page-view').getByRole('button', { name: 'Retour' }).click();
  // Which is how it is looked at from then on.
  await looking(page, 'Pages');
  await expect(page.getByTestId('page-row')).toHaveText([/Game design/]);
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tâche', exact: true }).click();
  await expect(page.getByTestId('context-panel').getByTestId('in-places').getByRole('button', { name: 'Jeu spatial', exact: true })).toBeVisible();
  await page.getByTestId('context-panel').getByRole('button', { name: 'Fermer' }).click();

  // Another one in it.
  await dock(page).getByRole('button', { name: 'Nouvelle alvéole' }).click();
  await expect(dialog.getByLabel('Dans').locator('option:checked')).toHaveText('Jeu spatial');
  await dialog.getByPlaceholder('Nom de l’alvéole').fill('Références');
  await page.keyboard.press('Enter');
  await here(page, 'Références');
  await expect(way(page)).toHaveText('AccueilPartagéAlvéaJeu spatial');
  await way(page).getByRole('button', { name: 'Alvéa' }).click();
  await expect(alveole(page, 'Jeu spatial')).toContainText('1 alvéole');
  await expect(alveole(page, 'Références')).toHaveCount(0);

  // To the trash from its settings: one is back in what held it.
  await alveole(page, 'Jeu spatial').click();
  await page.getByRole('button', { name: 'Réglages de Jeu spatial' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await here(page, 'Alvéa');
  await expect(alveole(page, 'Jeu spatial')).toHaveCount(0);
});

test('the search leads into an alvéole; a phone has it all', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  for (const cell of await page.getByTestId('alveole').all()) {
    const box = (await cell.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await dock(page).getByRole('button', { name: 'Rechercher' }).click();
  await page.getByPlaceholder(/Chercher/).fill('Projet Alvéa');
  await page.getByRole('option', { name: /^Projet Alvéa/ }).click();
  await here(page, 'Projet Alvéa');
  await expect(page.evaluate(() => document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(390);
});
