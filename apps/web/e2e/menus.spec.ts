import { expect, test, type Page } from '@playwright/test';
import { dock, enter, inApp } from './nav';

test.setTimeout(90_000);

const panel = (page: Page) => page.getByTestId('context-panel');
const menu = (page: Page) => page.getByRole('menu', { name: 'Créer' });
const openMenu = (page: Page) => page.getByRole('button', { name: 'Créer', exact: true }).click();
const pick = async (page: Page, name: string) => {
  const item = menu(page).getByRole('menuitem', { name: new RegExp(`^${name}( ce qu’on fait ici)?$`) });
  if (!(await item.isVisible())) await menu(page).getByRole('menuitem', { name: 'Tout le reste' }).click();
  await item.click();
};

async function start(page: Page, space?: string) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  if (space) await enter(page, space);
}

test('makes each kind of thing from the list, without any shortcut', async ({ page }) => {
  await start(page, 'Alvéa');
  for (const name of ['Tâche', 'Fonctionnalité', 'Bug', 'Jalon', 'Décision']) {
    await openMenu(page);
    await pick(page, name);
    await expect(menu(page)).toHaveCount(0);
    await expect(panel(page).getByTitle('Changer de type')).toHaveText(name);
  }
  for (const name of ['Asset', 'Note']) {
    await openMenu(page);
    await pick(page, name);
    await expect(panel(page).locator('header')).toContainText(name);
  }
  await openMenu(page);
  await pick(page, 'Document');
  await expect(page.getByTestId('page-editor')).toBeVisible();
  await openMenu(page);
  await pick(page, 'Diagramme');
  await expect(page.getByTestId('diagram-page')).toBeVisible();

  await openMenu(page);
  await pick(page, 'Livre');
  const add = page.getByRole('dialog', { name: 'Ajouter un jeu, un film, un lien…' });
  await expect(add).toBeVisible();
  await add.getByRole('button', { name: 'Fermer' }).click();

  await openMenu(page);
  await pick(page, 'Vue');
  await expect(page.getByRole('dialog', { name: 'Réglages de la vue' }).getByLabel('Nom de la vue')).toHaveValue('Nouvelle vue');
  await page.keyboard.press('Escape');

  // A type of one's own joins the list, and the view about it offers it first.
  await openMenu(page);
  await pick(page, 'Nouveau type…');
  const types = page.getByRole('dialog', { name: 'Types et propriétés' });
  await types.getByLabel('Nom du type').fill('Quête');
  await types.getByRole('button', { name: 'Créer le type' }).click();
  await types.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('button', { name: 'Quêtes', exact: true })).toHaveAttribute('aria-current', 'page');
  // From the keyboard too: the first line is ready, Enter takes it.
  await page.getByRole('button', { name: 'Créer', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
  await expect(menu(page).getByRole('menuitem').first()).toHaveText(/^Quête/);
  // An alvéole can always be made, wherever one is.
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('menuitem', { name: 'Alvéole', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await openMenu(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('table-row')).toHaveCount(1);
});

test('from the Home, one chooses the alvéole; settings have a list too', async ({ page }) => {
  await start(page);
  await openMenu(page);
  await menu(page).getByLabel('Alvéole où créer').selectOption({ label: 'Personnel' });
  await pick(page, 'Tâche');
  await expect(panel(page).locator('header')).toContainText('Personnel');
  await panel(page).getByRole('button', { name: 'Fermer' }).click();

  await inApp(page, 'Miel brut', 'menuitemradio');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'miel');
  await dock(page).getByRole('button', { name: 'Rechercher' }).click();
  await expect(page.getByPlaceholder(/Chercher un nom/)).toBeVisible();
});

test('both lists fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await start(page, 'Alvéa');
  for (const name of ['Créer', 'Réglages', 'L’app']) {
    await page.getByRole('button', { name, exact: true }).click();
    const box = (await page.getByRole('menu', { name }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(780);
    await page.keyboard.press('Escape');
  }
  await openMenu(page);
  await pick(page, 'Diagramme');
  await expect(page.getByTestId('diagram-page')).toBeVisible();
});
