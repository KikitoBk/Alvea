import { expect, test, type Page } from '@playwright/test';
import { alveole, dock, goInto, overview } from './nav';

/** Going from one alvéole to the next by the comb on the left, without leaving the views (decision 0041). */

const cell = (page: Page, name: string) => dock(page).getByRole('button', { name, exact: true });
const views = (page: Page) => page.getByRole('navigation', { name: 'Vues' });
const cards = (page: Page) => page.getByTestId('canvas-card');
/** In this alvéole, through this view. */
async function through(page: Page, name: string, view: string) {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeAttached();
  await expect(cell(page, name)).toHaveAttribute('aria-current', 'page');
  await expect(views(page).getByRole('button', { name: view, exact: true })).toHaveAttribute('aria-current', 'page');
}
const count = (page: Page, sql: string) =>
  page.evaluate(async (q) => (await (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<{ n: number }[]> } }).alveaTestDb.getAll(q))[0]!.n, sql);

test('on a canvas, one stays on a canvas: up, across, and back', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Projet Alvéa').click();
  await overview(page);
  await views(page).getByRole('button', { name: 'Canvas', exact: true }).click();
  await through(page, 'Projet Alvéa', 'Canvas');
  await expect(cards(page).first()).toBeVisible();
  const held = await cards(page).count();

  // Up: the same canvas, with all the alvéole holds, framed anew.
  await cell(page, 'Alvéa').click();
  await through(page, 'Alvéa', 'Canvas');
  await expect(cards(page)).toHaveCount(21);
  expect(held).toBeLessThan(21);
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  await expect(cards(page).filter({ hasText: 'Stack v1' })).toBeInViewport();

  // What is shared, and from there its groups.
  await expect(cell(page, 'Alvéa')).toHaveCount(1);
  await cell(page, 'Partagé').click();
  await through(page, 'Partagé', 'Canvas global');
  await expect(cards(page)).toHaveCount(21);
  await cell(page, 'Alvéa').click();
  await through(page, 'Alvéa', 'Canvas');

  // Another one, whose canvas was never opened: only what is in it is laid out there.
  await cell(page, 'Personnel').click();
  await through(page, 'Personnel', 'Canvas');
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  await expect(cards(page)).toHaveCount(await count(page, "SELECT count(*) AS n FROM objects o JOIN spaces s ON s.id = o.space_id WHERE s.kind = 'personal' AND o.deleted_at IS NULL"));
  await expect.poll(() => count(page, "SELECT count(*) AS n FROM view_items i JOIN views v ON v.id = i.view_id JOIN spaces s ON s.id = v.space_id WHERE s.kind = 'personal'")).toBeGreaterThan(0);
  expect(await count(page, 'SELECT count(*) AS n FROM view_items i JOIN views v ON v.id = i.view_id JOIN objects o ON o.id = i.object_id WHERE v.space_id <> o.space_id')).toBe(0);

  await cell(page, 'Accueil').click();
  await through(page, 'Accueil', 'Canvas global');
  await page.goBack();
  await through(page, 'Personnel', 'Canvas');

  // Out of the views when one asks for it, and then the comb goes through the alvéoles as before.
  await page.getByRole('button', { name: 'Alvéoles', exact: true }).click();
  await cell(page, 'Partagé').click();
  await expect(alveole(page, 'Alvéa')).toBeVisible();
  await expect(cell(page, 'Alvéa')).toHaveCount(0);
});

test('a page closes on the view it was opened from; with no such view there, the last one', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await overview(page);
  await views(page).getByRole('button', { name: 'Tableau', exact: true }).click();
  await through(page, 'Personnel', 'Tableau');
  await page.evaluate(() => (window as unknown as { alveaTestDb: { execute(sql: string): Promise<unknown> } }).alveaTestDb.execute("DELETE FROM views WHERE renderer = 'canvas' AND space_id IN (SELECT id FROM spaces WHERE kind = 'personal')"));

  await cell(page, 'Partagé').click();
  await through(page, 'Partagé', 'Tableau global');
  await cell(page, 'Alvéa').click();
  await through(page, 'Alvéa', 'Tableau');
  await views(page).getByRole('button', { name: 'Canvas', exact: true }).click();
  await through(page, 'Alvéa', 'Canvas');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Stack v1');
  await page.getByRole('option', { name: /^Stack v1/ }).first().click();
  await expect(page.getByTestId('page-view')).toBeVisible();
  await cell(page, 'Alvéa').click();
  await expect(page.getByTestId('page-view')).toHaveCount(0);
  await through(page, 'Alvéa', 'Canvas');

  await cell(page, 'Personnel').click();
  await through(page, 'Personnel', 'Tableau');
});

test('on a phone too, and the comb still fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await overview(page);
  await views(page).getByRole('button', { name: 'Canvas', exact: true }).click();
  await cell(page, 'Partagé').click();
  await through(page, 'Partagé', 'Canvas global');
  const comb = (await dock(page).boundingBox())!;
  expect(comb.x).toBeGreaterThanOrEqual(0);
  expect(comb.x + comb.width).toBeLessThanOrEqual(390);
  await cell(page, 'Alvéa').click();
  await through(page, 'Alvéa', 'Canvas');
  await cell(page, 'Personnel').click();
  await through(page, 'Personnel', 'Canvas');
});
