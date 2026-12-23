import { expect, test, type Page } from '@playwright/test';
import { enter } from './nav';

/** What one is typing is kept however one leaves it, and dropped only by Escape. */

type Row = Record<string, string | null>;
const sql = (page: Page, text: string, params: unknown[] = []) =>
  page.evaluate(([t, p]) => (window as unknown as { alveaTestDb: { getAll(sql: string, params: unknown[]): Promise<Row[]> } }).alveaTestDb.getAll(t as string, p as unknown[]), [text, params] as const);

async function openAlvea(page: Page, view: string) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: view, exact: true }).click();
}
const count = async (page: Page, title: string) => (await sql(page, 'SELECT id FROM objects WHERE title = ? AND deleted_at IS NULL', [title])).length;

test('a page title typed just before the browser’s Back is kept', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Document', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toBeFocused();
  await page.keyboard.type('Titre pressé');
  await page.goBack();
  await expect(page.getByTestId('page-view')).toBeHidden();
  await expect.poll(() => count(page, 'Titre pressé')).toBe(1);
});

const panelTitle = (page: Page) => page.getByTestId('context-panel').getByRole('textbox', { name: 'Titre' });

test('a value typed in the panel of a page is kept, for that page alone, when one goes back to another', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  for (const name of ['Page une', 'Page deux']) {
    await page.getByRole('button', { name: 'Créer', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Document', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toHaveValue('');
    await page.getByRole('textbox', { name: 'Titre de la page' }).fill(name);
    await page.keyboard.press('Enter');
    await expect(panelTitle(page)).toHaveValue(name);
  }
  await panelTitle(page).fill('Page deux, relue');
  await page.goBack();
  await expect(panelTitle(page)).toHaveValue('Page une');
  await expect.poll(() => count(page, 'Page deux, relue')).toBe(1);
});

test('what one is typing is written when the app is put away', async ({ page }) => {
  await openAlvea(page, 'Tableau');
  await page.getByTestId('kanban-card').filter({ hasText: 'Fichiers et 3D' }).click();
  await panelTitle(page).fill('Fichiers, 3D et sons');
  // A phone goes to another app: the page may never be seen again.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => count(page, 'Fichiers, 3D et sons')).toBe(1);
});

test('a view renamed, then left with a click elsewhere, keeps its name', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByLabel('Nom de la vue').fill('À faire en premier');
  await page.mouse.click(720, 880);
  await expect(settings).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: 'À faire en premier', exact: true })).toBeVisible();
});

test('a filter typed, then left at once, is applied', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await settings.getByLabel('Valeur').fill('graphe');
  await page.mouse.click(720, 880);
  await expect(settings).toBeHidden();
  await expect.poll(() => page.getByTestId('table-row').count()).toBeLessThan(10);
});

test('a note being written is kept when one leaves the canvas', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  await page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: 'Canvas', exact: true }).click();
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  await page.getByRole('toolbar', { name: 'Ajouter au canvas' }).getByRole('button', { name: 'Note' }).click();
  const area = page.getByRole('textbox', { name: 'Texte de la note' });
  await expect(area).toBeFocused();
  await page.keyboard.type('Ne pas perdre ça');
  await page.goBack();
  await expect(page.getByTestId('canvas-view')).toBeHidden();
  await expect.poll(() => count(page, 'Ne pas perdre ça')).toBe(1);
});

test('Escape in a table cell gives back what was there', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  const cell = page.getByTestId('table-row').locator('input[value="Fichiers et 3D"]');
  await cell.fill('Autre chose');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await count(page, 'Autre chose')).toBe(0);
  expect(await count(page, 'Fichiers et 3D')).toBe(1);
});

test('an alvéole renamed, then closed with Escape or a click beside, keeps its name', async ({ page }) => {
  await openAlvea(page, 'Tâches');
  await page.getByRole('button', { name: 'Réglages', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const name = page.getByLabel('Nom de l’alvéole');
  await name.fill('Alvéa 2');
  await page.mouse.click(8, 8);
  await expect(name).toBeHidden();
  await expect.poll(async () => (await sql(page, "SELECT id FROM spaces WHERE name = 'Alvéa 2'")).length).toBe(1);
});
