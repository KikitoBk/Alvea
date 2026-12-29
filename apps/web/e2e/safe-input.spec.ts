import { expect, test, type Page } from '@playwright/test';
import { enter, look, tasks, setView, newView, make as create } from './nav';

/** What one is typing is kept however one leaves it, and dropped only by Escape. */

type Row = Record<string, string | null>;
const sql = (page: Page, text: string, params: unknown[] = []) =>
  page.evaluate(([t, p]) => (window as unknown as { alveaTestDb: { getAll(sql: string, params: unknown[]): Promise<Row[]> } }).alveaTestDb.getAll(t as string, p as unknown[]), [text, params] as const);

async function openAlvea(page: Page, view?: string) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  if (view) await look(page, view);
  else await tasks(page);
}
const count = async (page: Page, title: string) => (await sql(page, 'SELECT id FROM objects WHERE title = ? AND deleted_at IS NULL', [title])).length;

test('a page title typed just before the browser’s Back is kept', async ({ page }) => {
  await openAlvea(page);
  await create(page, 'Document');
  await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toBeFocused();
  await page.keyboard.type('Titre pressé');
  await page.goBack();
  await expect(page.getByTestId('page-view')).toBeHidden();
  await expect.poll(() => count(page, 'Titre pressé')).toBe(1);
});

const panelTitle = (page: Page) => page.getByTestId('context-panel').getByRole('textbox', { name: 'Titre' });

test('a value typed in the panel of a page is kept, for that page alone, when one goes back to another', async ({ page }) => {
  await openAlvea(page);
  const panel = page.getByTestId('context-panel');
  const others = panel.getByRole('textbox', { name: 'Avec' });
  for (const name of ['Page une', 'Page deux']) {
    await create(page, 'Événement');
    await expect(panelTitle(page)).toHaveValue('');
    await panelTitle(page).fill(name);
    await page.keyboard.press('Enter');
    await panel.getByTestId('page-section').getByRole('button').click();
    await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toHaveValue(name);
    // The page says its title: beside it, the rest.
    await expect(panelTitle(page)).toHaveCount(0);
    await expect(others).toHaveValue('');
  }
  await others.fill('Léa et Tom');
  await page.goBack();
  await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toHaveValue('Page une');
  await expect(others).toHaveValue('');
  await expect.poll(() => page.evaluate(async () => (await (window as unknown as { alveaTestDb: { getAll<T>(sql: string): Promise<T[]> } }).alveaTestDb.getAll<{ title: string }>("SELECT title FROM objects WHERE json_extract(properties, '$.people') = 'Léa et Tom'")).map((r) => r.title))).toEqual(['Page deux']);
});

test('what one is typing is written when the app is put away', async ({ page }) => {
  await openAlvea(page, 'Kanban');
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
  await openAlvea(page);
  await newView(page);
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByLabel('Nom de la vue').fill('À faire en premier');
  await page.mouse.click(720, 880);
  await expect(settings).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: 'À faire en premier', exact: true })).toBeVisible();
});

test('a filter typed, then left at once, is applied', async ({ page }) => {
  await openAlvea(page);
  await setView(page);
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await settings.getByLabel('Champ').selectOption('title');
  await settings.getByLabel('Valeur').fill('graphe');
  await page.mouse.click(720, 880);
  await expect(settings).toBeHidden();
  await expect.poll(() => page.getByTestId('table-row').count()).toBeLessThan(10);
});

test('a note being written is kept when one leaves the canvas', async ({ page }) => {
  await openAlvea(page);
  // Only the tasks: what one makes is seen all the same.
  await look(page, 'Canvas');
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
  await openAlvea(page);
  const cell = page.getByTestId('table-row').locator('input[value="Fichiers et 3D"]');
  await cell.fill('Autre chose');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await count(page, 'Autre chose')).toBe(0);
  expect(await count(page, 'Fichiers et 3D')).toBe(1);
});

test('an alvéole renamed, then closed with Escape or a click beside, keeps its name', async ({ page }) => {
  await openAlvea(page);
  await page.getByRole('button', { name: 'Réglages', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const name = page.getByLabel('Nom de l’alvéole');
  await name.fill('Alvéa 2');
  await page.mouse.click(8, 8);
  await expect(name).toBeHidden();
  await expect.poll(async () => (await sql(page, "SELECT id FROM spaces WHERE name = 'Alvéa 2'")).length).toBe(1);
});
