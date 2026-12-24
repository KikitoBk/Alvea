import { expect, test, type Page } from '@playwright/test';
import { alveole, dock, goInto, look, looking } from './nav';

/** Going from one alvéole to the next by the comb on the left, without leaving the views (decision 0041). */

const cell = (page: Page, name: string) => dock(page).getByRole('button', { name, exact: true });
const cards = (page: Page) => page.getByTestId('canvas-card');
/** In this alvéole, through this view. */
async function through(page: Page, name: string, view: string) {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeAttached();
  await expect(cell(page, name)).toHaveAttribute('aria-current', 'page');
  await looking(page, view);
}
const count = (page: Page, sql: string) =>
  page.evaluate(async (q) => (await (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<{ n: number }[]> } }).alveaTestDb.getAll(q))[0]!.n, sql);

test('on a canvas, one stays on a canvas: up, across, and back', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Projet Alvéa').click();
  await look(page, 'Canvas');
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
  await through(page, 'Partagé', 'Canvas');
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
  await through(page, 'Accueil', 'Canvas');
  await page.goBack();
  await through(page, 'Personnel', 'Canvas');

  // Out of the views when one asks for it, and then the comb goes through the alvéoles as before.
  await look(page, 'Alvéoles');
  await cell(page, 'Partagé').click();
  await expect(alveole(page, 'Alvéa')).toBeVisible();
  await expect(cell(page, 'Alvéa')).toHaveCount(0);
});

test('a page closes on the view it was opened from; a view of one’s own stays where it is', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Kanban');
  await through(page, 'Personnel', 'Kanban');
  // One of one's own, there only.
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  await page.getByRole('button', { name: 'Nouvelle vue' }).click();
  await page.keyboard.press('Escape');
  await looking(page, 'Nouvelle vue');

  // It is a table: the table there, then.
  await cell(page, 'Partagé').click();
  await through(page, 'Partagé', 'Tableau');
  await cell(page, 'Alvéa').click();
  await through(page, 'Alvéa', 'Tableau');
  await look(page, 'Canvas');
  await through(page, 'Alvéa', 'Canvas');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Stack v1');
  await page.getByRole('option', { name: /^Stack v1/ }).first().click();
  await expect(page.getByTestId('page-view')).toBeVisible();
  await cell(page, 'Alvéa').click();
  await expect(page.getByTestId('page-view')).toHaveCount(0);
  await through(page, 'Alvéa', 'Canvas');

  await cell(page, 'Personnel').click();
  await through(page, 'Personnel', 'Canvas');
});

test('on a phone too, and the comb still fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await look(page, 'Canvas');
  await cell(page, 'Partagé').click();
  await through(page, 'Partagé', 'Canvas');
  const comb = (await dock(page).boundingBox())!;
  expect(comb.x).toBeGreaterThanOrEqual(0);
  expect(comb.x + comb.width).toBeLessThanOrEqual(390);
  await cell(page, 'Alvéa').click();
  await through(page, 'Alvéa', 'Canvas');
  await cell(page, 'Personnel').click();
  await through(page, 'Personnel', 'Canvas');
});
