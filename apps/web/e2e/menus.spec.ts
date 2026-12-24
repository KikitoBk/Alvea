import { expect, test, type Page } from '@playwright/test';
import { enter } from './nav';

test.setTimeout(90_000);

const panel = (page: Page) => page.getByTestId('context-panel');
const menu = (page: Page) => page.getByRole('menu', { name: 'Créer' });
const openMenu = (page: Page) => page.getByRole('button', { name: 'Créer', exact: true }).click();
const pick = (page: Page, group: string, name: string) => menu(page).getByRole('group', { name: group }).getByRole('menuitem', { name, exact: true }).click();

async function start(page: Page, space?: string) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  if (space) await enter(page, space);
}

test('makes each kind of thing from the list, without any shortcut', async ({ page }) => {
  await start(page, 'Alvéa');
  for (const name of ['Tâche', 'Fonctionnalité', 'Bug', 'Jalon', 'Décision']) {
    await openMenu(page);
    await pick(page, 'Travail', name);
    await expect(menu(page)).toHaveCount(0);
    await expect(panel(page).getByTitle('Changer de type')).toHaveText(name);
  }
  for (const name of ['Asset', 'Note']) {
    await openMenu(page);
    await pick(page, 'Écrire et dessiner', name);
    await expect(panel(page).locator('header')).toContainText(name);
  }
  await openMenu(page);
  await pick(page, 'Écrire et dessiner', 'Document');
  await expect(page.getByTestId('page-editor')).toBeVisible();
  await openMenu(page);
  await pick(page, 'Écrire et dessiner', 'Diagramme');
  await expect(page.getByTestId('diagram-page')).toBeVisible();

  await openMenu(page);
  await pick(page, 'Jeux, films, livres', 'Livre');
  const add = page.getByRole('dialog', { name: 'Ajouter un jeu, un film, un lien…' });
  await expect(add).toBeVisible();
  await add.getByRole('button', { name: 'Fermer' }).click();

  await openMenu(page);
  await pick(page, 'Et aussi', 'Vue');
  await expect(page.getByRole('dialog', { name: 'Réglages de la vue' }).getByLabel('Nom de la vue')).toHaveValue('Nouvelle vue');
  await page.keyboard.press('Escape');

  // A type of one's own joins the list, and the view about it offers it first.
  await openMenu(page);
  await pick(page, 'Tes types', 'Nouveau type…');
  const types = page.getByRole('dialog', { name: 'Types et propriétés' });
  await types.getByLabel('Nom du type').fill('Quête');
  await types.getByRole('button', { name: 'Créer le type' }).click();
  await types.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('button', { name: 'Quêtes', exact: true })).toHaveAttribute('aria-current', 'page');
  // From the keyboard too: the first line is ready, Enter takes it.
  await page.getByRole('button', { name: 'Créer', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
  // An alvéole can always be made; then one's own.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('menuitem', { name: 'Quête', exact: true })).toBeFocused();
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
  await pick(page, 'Travail', 'Tâche');
  await expect(panel(page).locator('header')).toContainText('Personnel');
  await panel(page).getByRole('button', { name: 'Fermer' }).click();

  const settings = page.getByRole('button', { name: 'Réglages', exact: true });
  await settings.click();
  await page.getByRole('menuitemradio', { name: 'Miel brut' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'miel');
  await settings.click();
  await page.getByRole('menuitem', { name: 'Rechercher' }).click();
  await expect(page.getByPlaceholder(/Chercher un nom/)).toBeVisible();
});

test('both lists fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await start(page, 'Alvéa');
  for (const name of ['Créer', 'Réglages']) {
    await page.getByRole('button', { name, exact: true }).click();
    const box = (await page.getByRole('menu', { name }).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(780);
    await page.keyboard.press('Escape');
  }
  await openMenu(page);
  await pick(page, 'Écrire et dessiner', 'Diagramme');
  await expect(page.getByTestId('diagram-page')).toBeVisible();
});
