import { expect, test, type Locator, type Page } from '@playwright/test';
import { goInto, look } from './nav';
import { fingers, from, pen, type At } from './pen';

/** Drawing by hand (decision 0058). */

const screen = (page: Page) => page.getByTestId('sheet-screen');
const tools = (page: Page) => page.getByTestId('ink-tools');
const tool = (page: Page, name: string) => tools(page).getByRole('button', { name, exact: true });
/** What is drawn on the page one is at. */
const lines = (page: Page) => screen(page).locator('.sheet-ink path');

async function blank(page: Page) {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Pages');
  const choice = page.getByRole('button', { name: 'Page blanche', exact: true });
  const add = page.getByTestId('notebook-view').getByRole('button', { name: 'Page', exact: true });
  await expect(choice.or(add)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await choice.click();
  await expect(screen(page)).toHaveAttribute('data-mode', 'edit');
}
async function draw(page: Page) {
  await screen(page).getByRole('button', { name: 'Dessin', exact: true }).click();
  await expect(tools(page)).toBeVisible();
}
/** A point of the page, from 0 to 1 on each side. */
async function on(sheet: Locator): Promise<(u: number, v: number) => At> {
  const box = (await sheet.boundingBox())!;
  return (u, v) => ({ x: box.x + u * box.width, y: box.y + v * box.height });
}
const paper = (page: Page) => screen(page).locator('.sheet').first();

test('one draws on a page with a pen, and finds it again where one left it', async ({ page }) => {
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  await pen(page, from(at(0.2, 0.3), at(0.6, 0.3)));
  await expect(lines(page)).toHaveCount(1);
  await tool(page, 'Bleu').click();
  await tool(page, 'Épais').click();
  await pen(page, from(at(0.2, 0.4), at(0.6, 0.5)));
  await expect(lines(page)).toHaveCount(2);
  await expect(lines(page).nth(1)).toHaveAttribute('fill', '#2f6fc0');
  // Where the pen was, to the pixel.
  const box = (await lines(page).first().boundingBox())!;
  expect(Math.abs(box.x - at(0.2, 0.3).x)).toBeLessThan(4);
  expect(Math.abs(box.x + box.width - at(0.6, 0.3).x)).toBeLessThan(4);

  await screen(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(lines(page)).toHaveCount(1);
  await screen(page).getByRole('button', { name: 'Rétablir' }).click();
  await expect(lines(page)).toHaveCount(2);

  await tool(page, 'Terminer').click();
  await expect(tools(page)).toBeHidden();
  await screen(page).getByRole('button', { name: 'Retour' }).click();
  await expect(page.getByTestId('leaf').locator('.sheet-ink')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^Page 1/ }).click();
  await expect(screen(page)).toHaveAttribute('data-mode', 'read');
  await expect(lines(page)).toHaveCount(2);
  // To read, nothing draws.
  await pen(page, from(at(0.3, 0.6), at(0.5, 0.6)));
  await expect(lines(page)).toHaveCount(2);
});

test('one rubs out whole strokes, and lassoes some to move, recolour or copy them', async ({ page }) => {
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  for (const v of [0.2, 0.3, 0.4]) await pen(page, from(at(0.2, v), at(0.7, v)));
  await expect(lines(page)).toHaveCount(3);

  await tool(page, 'Gomme').click();
  await pen(page, from(at(0.5, 0.18), at(0.5, 0.24)));
  await expect(lines(page)).toHaveCount(2);
  // With the button on its side, whatever the tool.
  await tool(page, 'Stylo').click();
  await pen(page, from(at(0.5, 0.28), at(0.5, 0.33)), { side: true });
  await expect(lines(page)).toHaveCount(1);
  await screen(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(lines(page)).toHaveCount(2);

  await tool(page, 'Lasso').click();
  await pen(page, [at(0.1, 0.25), at(0.8, 0.25), at(0.8, 0.35), at(0.1, 0.35), at(0.1, 0.26)]);
  const frame = page.getByTestId('ink-frame');
  await expect(frame).toBeVisible();
  await tool(page, 'Corail').click();
  await expect(lines(page).filter({ visible: true }).and(page.locator('[fill="#e4573d"]'))).toHaveCount(1);
  const before = (await frame.boundingBox())!;
  await pen(page, from(at(0.45, 0.3), at(0.45, 0.6)));
  await expect.poll(async () => Math.round((await frame.boundingBox())!.y - before.y)).toBeGreaterThan(100);
  await tool(page, 'Dupliquer').click();
  await expect(lines(page)).toHaveCount(3);
  await tool(page, 'Supprimer').click();
  await expect(lines(page)).toHaveCount(2);
  await expect(frame).toBeHidden();
  // Everything one did, one step after the other: the copy, the move, the colour.
  for (const n of [3, 2, 2, 2]) {
    await page.keyboard.press('Control+z');
    await expect(lines(page)).toHaveCount(n);
  }
  await expect(screen(page).locator('.sheet-ink [fill="#e4573d"]')).toHaveCount(0);
});

test('without a pen a finger draws and two move; once a pen is seen, a finger moves', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await blank(page);
  await draw(page);
  const at = await on(paper(page));
  await expect(tools(page)).toContainText('Un doigt dessine');
  await fingers(page, [from(at(0.2, 0.3), at(0.6, 0.3))]);
  await expect(lines(page)).toHaveCount(1);
  const before = (await paper(page).boundingBox())!;
  await fingers(page, [from(at(0.45, 0.5), at(0.2, 0.5)), from(at(0.55, 0.5), at(0.8, 0.5))]);
  await expect.poll(async () => (await paper(page).boundingBox())!.width / before.width).toBeGreaterThan(2);
  await expect(lines(page)).toHaveCount(1);

  const closer = await on(paper(page));
  await pen(page, from({ x: 500, y: 300 }, { x: 700, y: 300 }));
  await expect(lines(page)).toHaveCount(2);
  await page.waitForTimeout(600);
  const x = closer(0, 0).x;
  await fingers(page, [from({ x: 600, y: 400 }, { x: 700, y: 400 })]);
  await expect.poll(async () => (await paper(page).boundingBox())!.x - x).toBeGreaterThan(60);
  await expect(lines(page)).toHaveCount(2);
  await context.close();
});
