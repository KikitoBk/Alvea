import { expect, test, type Page } from '@playwright/test';
import { look } from './nav';

/** Pages in pages, and views in pages (decision 0036). */

const crumbs = (page: Page) => page.getByRole('navigation', { name: 'Chemin de la page' });
const title = (page: Page) => page.getByRole('textbox', { name: 'Titre de la page' });
const row = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).getByTestId('page-row').first();

async function newDocument(page: Page, name: string) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Document', exact: true }).click();
  await expect(title(page)).toBeFocused();
  await page.keyboard.type(name);
  await expect(page.getByTestId('page-editor')).toBeVisible();
  // From the title to the text.
  await page.keyboard.press('Enter');
  await expect(page.locator('.alv-editor [contenteditable="true"]').first()).toBeFocused();
}

async function slash(page: Page, words: string, option: RegExp | string) {
  await page.keyboard.type(`/${words}`);
  await page.getByRole('option', { name: option }).first().click();
}

test('a sub-page is made in the text, with a way up, back and in the tree', async ({ page }) => {
  await newDocument(page, 'Règles du jeu');
  await page.keyboard.type('Avant.');
  await page.keyboard.press('Enter');
  await slash(page, 'sous', /^Sous-page/);
  await expect(crumbs(page)).toContainText('Règles du jeu');
  await expect(title(page)).toBeFocused();
  await page.keyboard.type('Combat');
  await page.keyboard.press('Enter');
  await page.keyboard.type('On lance un dé.');

  // Back is the page one came from: its text now holds the other one.
  await page.goBack();
  await expect(title(page)).toHaveValue('Règles du jeu');
  const link = page.getByTestId('page-editor').getByTestId('page-link');
  await expect(link).toContainText('Combat');
  await expect(page.getByTestId('page-editor')).toContainText('Avant.');
  await link.click();
  await expect(title(page)).toHaveValue('Combat');
  await expect(page.getByTestId('page-editor')).toContainText('On lance un dé.');
  // A reload stays on the page.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(title(page)).toHaveValue('Combat');
  await crumbs(page).getByRole('button', { name: 'Règles du jeu' }).click();
  await expect(title(page)).toHaveValue('Règles du jeu');

  // Another way: the button under the text. It is listed there, not in the text.
  await page.getByRole('button', { name: 'Nouvelle sous-page' }).click();
  await expect(title(page)).toHaveValue('');
  await page.keyboard.type('Personnages');
  await crumbs(page).getByRole('button', { name: 'Règles du jeu' }).click();
  await expect(page.getByRole('region', { name: 'Sous-pages' })).toContainText('Personnages');
  await expect(page.getByRole('region', { name: 'Sous-pages' })).not.toContainText('Combat');

  // The tree beside.
  await page.getByTestId('page-view').getByRole('button', { name: 'Pages', exact: true }).click();
  const tree = page.getByRole('complementary', { name: 'Pages de l’alvéole' });
  await expect(tree.getByRole('treeitem', { name: 'Règles du jeu' }).getByRole('treeitem')).toHaveCount(2);
  await tree.getByRole('button', { name: 'Personnages', exact: true }).click();
  await expect(title(page)).toHaveValue('Personnages');
  await expect(tree).toBeHidden();
});

test('pages are put elsewhere in the tree, and go to the trash together', async ({ page }) => {
  await newDocument(page, 'Monde');
  for (const name of ['Régions', 'Peuples']) {
    await page.getByRole('button', { name: 'Nouvelle sous-page' }).click();
    await expect(title(page)).toHaveValue('');
    await expect(title(page)).toBeFocused();
    await page.keyboard.type(name);
    await crumbs(page).getByRole('button', { name: 'Monde' }).click();
    await expect(title(page)).toHaveValue('Monde');
  }
  await look(page, 'Pages');
  const pages = page.getByTestId('pages-view');
  await expect(row(page, 'Régions')).toBeVisible();

  // Dragged on another: in it.
  await row(page, 'Peuples').getByRole('button', { name: 'Peuples', exact: true }).hover();
  await page.mouse.down();
  const to = (await row(page, 'Régions').boundingBox())!;
  await page.mouse.move(to.x + 60, to.y + 10, { steps: 6 });
  await page.mouse.move(to.x + 90, to.y + 20, { steps: 3 });
  await expect(page.locator('body > div').getByText('Peuples', { exact: true }).last()).toBeVisible();
  await expect(page.locator('.is-drop')).toHaveCount(1);
  await page.mouse.up();
  await expect(pages.getByRole('treeitem', { name: 'Régions' }).getByRole('treeitem', { name: 'Peuples' })).toBeVisible();
  // Undone like the rest.
  await page.keyboard.press('Control+z');
  await expect(pages.getByRole('treeitem', { name: 'Régions' }).getByRole('treeitem')).toHaveCount(0);

  // From its menu: chosen by name; what it holds is not offered.
  await row(page, 'Monde').hover();
  await row(page, 'Régions').getByRole('button', { name: 'Actions sur Régions' }).click();
  await page.getByRole('menuitem', { name: 'Ranger dans…' }).click();
  const dialog = page.getByRole('dialog', { name: /Ranger/ });
  await dialog.getByRole('searchbox').fill('peup');
  await dialog.getByRole('button', { name: /^Peuples/ }).click();
  await expect(pages.getByRole('treeitem', { name: 'Peuples' }).getByRole('treeitem', { name: 'Régions' })).toBeVisible();

  await row(page, 'Régions').getByRole('button', { name: 'Actions sur Régions' }).click();
  await page.getByRole('menuitem', { name: 'Marquer comme brouillon' }).click();
  await expect(row(page, 'Régions')).toContainText('Brouillon');

  // To the trash with what it holds, and back.
  await row(page, 'Monde').getByRole('button', { name: 'Actions sur Monde' }).click();
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click();
  await expect(page.getByText('« Monde » et ses 2 sous-pages sont à la corbeille.')).toBeVisible();
  await expect(row(page, 'Peuples')).toBeHidden();
  await page.getByRole('button', { name: 'Réglages' }).first().click();
  await page.getByRole('menuitem', { name: /Corbeille/ }).click();
  const bin = page.getByRole('dialog', { name: 'Corbeille' });
  await expect(bin).toContainText('Monde et ses 2 sous-pages');
  await expect(bin.getByText('Peuples')).toHaveCount(0);
  await bin.getByRole('button', { name: /Restaurer/ }).first().click();
  await page.keyboard.press('Escape');
  await expect(row(page, 'Régions')).toBeVisible();
});

test('a table in a page: its own rows, its settings, and the same objects everywhere', async ({ page }) => {
  await newDocument(page, 'Sprint');
  await slash(page, 'base', /^Base de données/);
  // It asks what it shows, once.
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await expect(settings).toBeVisible();
  await expect(settings.getByRole('radio')).toHaveCount(6);
  await expect(settings.getByRole('combobox', { name: 'Seulement ce qui est dans' })).toHaveValue('@page');
  await settings.getByRole('button', { name: 'Fermer' }).click();

  const table = page.getByTestId('embedded-view');
  await expect(table.getByTestId('table-row')).toHaveCount(0);
  for (const [i, name] of ['Dessiner la carte', 'Écrire les dialogues'].entries()) {
    await table.getByRole('button', { name: 'Nouvelle ligne' }).click();
    await expect(table.getByTestId('table-row')).toHaveCount(i + 1);
    await expect(table.getByTestId('table-row').filter({ has: page.locator('input:focus') })).toHaveCount(1);
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(table.getByRole('textbox', { name: 'Titre' }).nth(0)).not.toHaveValue('');
  }
  // Writing in a cell is not writing in the page.
  await expect(table).toHaveCount(1);
  await table.getByRole('textbox', { name: 'Nom de la vue dans la page' }).fill('À faire');
  await page.keyboard.press('Enter');
  await table.getByTestId('table-row').first().getByRole('button', { name: 'Statut' }).click();
  await page.getByRole('option', { name: 'Terminé' }).click();
  await expect(table.getByTestId('table-row').filter({ hasText: 'Terminé' })).toHaveCount(1);

  // A filter, written with the page.
  await table.getByRole('button', { name: 'Régler cette vue' }).click();
  await settings.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await settings.getByTestId('filter-row').getByRole('textbox').fill('carte');
  await expect(table.getByTestId('table-row')).toHaveCount(1);
  await settings.getByRole('button', { name: 'Fermer' }).click();

  await page.waitForTimeout(800);
  await page.reload();
  await expect(table.getByTestId('table-row')).toHaveCount(1);
  await expect(table.getByRole('textbox', { name: 'Nom de la vue dans la page' })).toHaveValue('À faire');

  // The same tasks, in the alvéole's own view.
  await look(page, 'Tableau');
  await expect(page.locator('input[value="Écrire les dialogues"]')).toBeVisible();

  // Removed from the page, the objects stay.
  await page.goBack();
  await table.getByRole('button', { name: 'Régler cette vue' }).click();
  await settings.getByRole('button', { name: 'Retirer de la page' }).click();
  await expect(table).toHaveCount(0);
  await look(page, 'Tableau');
  await expect(page.locator('input[value="Écrire les dialogues"]')).toBeVisible();
});

test('a board in a page: cards drag from one column to the other', async ({ page }) => {
  await newDocument(page, 'Suivi');
  await slash(page, 'kanban', /^Kanban/);
  await page.getByRole('dialog', { name: 'Réglages de la vue' }).getByRole('button', { name: 'Fermer' }).click();
  const board = page.getByTestId('embedded-view');
  await board.getByRole('button', { name: /Ajouter|Nouvelle/ }).first().click();
  const panel = page.getByTestId('context-panel');
  await expect(panel).toContainText('Tâche');
  await panel.getByRole('textbox', { name: 'Titre' }).fill('Carte');
  await page.keyboard.press('Enter');
  const columns = board.getByTestId('kanban-column');
  await expect(columns.nth(0)).toContainText('Carte');
  await board.getByText('Carte', { exact: true }).hover();
  await page.mouse.down();
  await columns.nth(1).hover();
  await columns.nth(1).hover({ position: { x: 60, y: 120 } });
  await page.mouse.up();
  await expect(columns.nth(1)).toContainText('Carte');
  await expect(columns.nth(0)).not.toContainText('Carte');

  // A view one made in the alvéole, shown there too: the same one, opened by its name.
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown> } }).alveaTestDb;
    await db.execute("INSERT INTO views (id, space_id, name, renderer, query, config, position) SELECT 'a-moi', space_id, 'Mes tâches', 'table', ?, '{}', 50 FROM objects WHERE title = 'Suivi'", [JSON.stringify({ typeKeys: ['task'] })]);
  });
  await page.locator('.alv-editor .bn-block-content').last().click();
  // Written straight in the base: the page hears of it a moment later, and an open menu keeps what it had.
  await expect(async () => {
    await page.keyboard.type('/vue');
    try {
      await page.getByRole('option', { name: /^Vue : Mes tâches/ }).first().click({ timeout: 2000 });
    } catch (e) {
      for (let i = 0; i < '/vue'.length; i++) await page.keyboard.press('Backspace');
      throw e;
    }
  }).toPass({ timeout: 20_000 });
  const linked = page.getByTestId('embedded-view').nth(1);
  await expect(linked.getByTestId('table-row').filter({ has: page.locator('input[value="Carte"]') })).toHaveCount(1);
  await linked.getByRole('button', { name: 'Mes tâches' }).click();
  await expect(page.getByTestId('page-view')).toHaveCount(0);
  await expect(page.getByTestId('table-view')).toBeVisible();
  await page.goBack();
  await expect(title(page)).toHaveValue('Suivi');
});
