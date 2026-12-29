import { expect, test, type Page } from '@playwright/test';
import { goInto, look } from './nav';
import { fingers, from, pen, type At } from './pen';

/** Drawing by hand on a canvas (decision 0058). */

const view = (page: Page) => page.getByTestId('canvas-view');
const drawings = (page: Page) => page.getByTestId('canvas-drawing');
const tools = (page: Page) => page.getByTestId('ink-tools');
const tool = (page: Page, name: string) => tools(page).getByRole('button', { name, exact: true });

async function canvas(page: Page) {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Canvas');
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
}
async function draw(page: Page) {
  await view(page).getByRole('button', { name: 'Dessin', exact: true }).click();
  await expect(tools(page)).toBeVisible();
}
async function done(page: Page) {
  await tool(page, 'Terminer').click();
  await expect(tools(page)).toBeHidden();
}
/** Somewhere with nothing on it, from the view's top left corner. */
async function spot(page: Page): Promise<(x: number, y: number) => At> {
  const box = (await view(page).boundingBox())!;
  return (x, y) => ({ x: box.x + x, y: box.y + y });
}

test('one draws anywhere on a canvas: what is close is one drawing, what is far is another', async ({ page }) => {
  await canvas(page);
  await draw(page);
  const at = await spot(page);
  await pen(page, from(at(200, 150), at(300, 150)));
  await pen(page, from(at(200, 180), at(300, 180)));
  await expect(drawings(page)).toHaveCount(1);
  await pen(page, from(at(200, 560), at(300, 600)));
  await expect(drawings(page)).toHaveCount(2);

  await tool(page, 'Annuler').click();
  await expect(drawings(page)).toHaveCount(1);
  await tool(page, 'Rétablir').click();
  await expect(drawings(page)).toHaveCount(2);
  await done(page);

  // Where the pen was, still there after a reload.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(drawings(page)).toHaveCount(2);
});

test('a drawing moves and grows like a note, and what is behind it stays in reach', async ({ page }) => {
  await canvas(page);
  await draw(page);
  const at = await spot(page);
  // A large frame, with a card's room in the middle of it.
  await pen(page, [at(150, 520), at(420, 520), at(420, 700), at(150, 700), at(150, 520)].flatMap((p, i, all) => (i === 0 ? [] : from(all[i - 1]!, p, 8))));
  await done(page);
  const one = drawings(page);
  const before = (await one.boundingBox())!;

  // By its line.
  const edge = at(285, 520);
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 60, edge.y - 30, { steps: 8 });
  await page.mouse.up();
  // Less the few pixels it takes to tell a drag from a click.
  await expect.poll(async () => (await one.boundingBox())!.x - before.x).toBeGreaterThan(45);
  const by = { x: (await one.boundingBox())!.x - before.x, y: (await one.boundingBox())!.y - before.y };

  // Not by the room inside: that is the canvas, that one drags to look around.
  const inside = { x: at(285, 600).x + by.x, y: at(285, 600).y + by.y };
  await page.mouse.dblclick(inside.x, inside.y);
  await expect(page.getByRole('textbox', { name: 'Texte de la note' })).toBeFocused();
  await page.keyboard.press('Escape');

  // Larger, from its corner; its lines grow with it.
  await page.mouse.click(edge.x + by.x, edge.y + by.y);
  const now = (await one.boundingBox())!;
  const handle = (await one.locator('.react-flow__resize-control.handle.bottom.right').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 80, handle.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await one.boundingBox())!.width).toBeGreaterThan(now.width + 50);
  const larger = (await one.boundingBox())!;
  expect(Math.abs(larger.x - now.x)).toBeLessThan(2);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(one).toBeVisible();
  expect(Math.abs((await one.boundingBox())!.width / (await one.boundingBox())!.height - larger.width / larger.height)).toBeLessThan(0.02);
});

test('what is drawn on a card goes with it', async ({ page }) => {
  await canvas(page);
  const card = page.getByTestId('canvas-card').filter({ hasText: 'Trier les notes de la semaine' });
  const box = (await card.boundingBox())!;
  await draw(page);
  await pen(page, from({ x: box.x + 30, y: box.y + 60 }, { x: box.x + 160, y: box.y + 60 }));
  await done(page);
  const drawn = (await drawings(page).boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 280, box.y + 70, { steps: 8 });
  await page.mouse.up();
  const together = async () => {
    const [c, d] = [(await card.boundingBox())!, (await drawings(page).boundingBox())!];
    return [Math.round(d.x - c.x - (drawn.x - box.x)), Math.round(d.y - c.y - (drawn.y - box.y))];
  };
  await expect.poll(async () => (await card.boundingBox())!.x - box.x).toBeGreaterThan(60);
  expect(await together()).toEqual([0, 0]);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(drawings(page)).toBeVisible();
  await page.waitForTimeout(600);
  const off = await together();
  expect(Math.abs(off[0]!)).toBeLessThanOrEqual(2);
  expect(Math.abs(off[1]!)).toBeLessThanOrEqual(2);
});

test('a drawing is an object like any other, and one takes back all of it at once', async ({ page }) => {
  await canvas(page);
  await draw(page);
  const at = await spot(page);
  await pen(page, from(at(180, 560), at(280, 560)));
  await pen(page, from(at(180, 590), at(280, 590)));
  await done(page);
  await expect(drawings(page)).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(drawings(page)).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(drawings(page)).toHaveCount(1);
  await expect(drawings(page).locator('svg g path')).toHaveCount(2);

  // Named, and found by its name.
  await page.mouse.click(at(230, 560).x, at(230, 560).y);
  await page.getByRole('toolbar', { name: 'Dessin', exact: true }).getByRole('button', { name: 'Ouvrir' }).click();
  const panel = page.getByTestId('context-panel');
  await panel.getByRole('textbox', { name: 'Titre' }).fill('Plan de la cabane');
  await panel.getByRole('textbox', { name: 'Titre' }).press('Enter');
  await expect(panel.getByTestId('drawing-thumb')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('cabane');
  await expect(page.getByRole('option', { name: /^Plan de la cabane/ })).toBeVisible();
});

test('nothing drawn is nothing kept', async ({ page }) => {
  await canvas(page);
  await draw(page);
  const at = await spot(page);
  await pen(page, from(at(180, 560), at(280, 560)));
  await expect(drawings(page)).toHaveCount(1);
  await tool(page, 'Annuler').click();
  await done(page);
  await expect(page.getByRole('button', { name: /^Dessins/ })).toHaveCount(0);
  await expect(drawings(page)).toHaveCount(0);
});

test('a finger looks around, the pen goes on where it looks', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await canvas(page);
  await draw(page);
  const at = await spot(page);
  await pen(page, from(at(200, 500), at(300, 500)));
  const before = (await drawings(page).boundingBox())!;
  // Right after the pen, it would be the palm.
  await page.waitForTimeout(600);
  await fingers(page, [from(at(600, 300), at(700, 250))]);
  await expect.poll(async () => Math.round((await drawings(page).boundingBox())!.x - before.x)).toBeGreaterThan(60);
  await expect(drawings(page)).toHaveCount(1);
  await fingers(page, [from(at(600, 400), at(500, 400)), from(at(700, 400), at(800, 400))]);
  await expect.poll(async () => (await drawings(page).boundingBox())!.width).toBeGreaterThan(before.width * 1.5);
  await context.close();
});

test('from the « Créer » menu, one draws on the canvas of where one is', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tout le reste' }).click();
  await page.getByRole('menuitem', { name: 'Dessin', exact: true }).click();
  await expect(view(page)).toBeVisible();
  await expect(tools(page)).toBeVisible();
});

test('a drawing is linked to a card, like a note', async ({ page }) => {
  await canvas(page);
  await draw(page);
  const at = await spot(page);
  await pen(page, from(at(180, 560), at(280, 600)));
  await done(page);
  const edges = page.locator('.react-flow__edge');
  const before = await edges.count();
  await page.mouse.click(at(230, 580).x, at(230, 580).y);
  const handle = (await drawings(page).locator('.react-flow__handle.source').boundingBox())!;
  const card = (await page.getByTestId('canvas-card').filter({ hasText: 'Trier les notes de la semaine' }).boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + 5, card.y + card.height / 2, { steps: 10 });
  await page.mouse.up();
  const kind = page.getByRole('menuitem').or(page.getByRole('dialog').getByRole('button')).first();
  await kind.click();
  await expect(edges).toHaveCount(before + 1);
});
