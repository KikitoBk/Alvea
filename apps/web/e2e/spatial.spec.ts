import { expect, test, type Page } from '@playwright/test';

/** Canvas and graph: the same objects and relations, laid out in space. */

async function openView(page: Page, space: 'Alvéa' | null, view: string) {
  await page.goto('/');
  if (space) await page.getByRole('button', { name: space, exact: true }).click();
  await page.getByRole('button', { name: view, exact: true }).click();
}

test('Home opens on the global graph, with one zone per alvéole', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('graph-view')).toBeVisible();
  await expect(page.getByTestId('graph-node')).toHaveCount(25);
  await expect(page.getByTestId('graph-zone')).toHaveCount(2);
  await expect(page.getByTestId('graph-zone').filter({ hasText: 'Personnel' })).toBeVisible();
});

test('clicking a graph node opens its context', async ({ page }) => {
  await page.goto('/');
  const node = page.getByTestId('graph-node').filter({ hasText: 'Spécification v2' });
  await expect(page.locator('[data-testid="graph-view"][data-settled="true"]')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(900); // the fit animation
  await expect(node).toBeInViewport();
  await node.click({ force: true });
  await expect(page.getByTestId('context-panel')).toContainText('Spécification v2');
  await expect(page.getByTestId('relations')).toContainText('documente');
});

test('the canvas shows every object, and a moved card stays where it was put', async ({ page }) => {
  await openView(page, 'Alvéa', 'Canvas');
  const cards = page.getByTestId('canvas-card');
  await expect(cards).toHaveCount(21);
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();

  const card = cards.filter({ hasText: 'Stack v1' });
  const before = (await card.boundingBox())!;
  await page.mouse.move(before.x + 60, before.y + 40);
  await page.mouse.down();
  await page.mouse.move(before.x + 120, before.y + 120, { steps: 8 });
  await page.mouse.move(before.x + 260, before.y + 200, { steps: 8 });
  await page.mouse.up();
  const moved = (await card.boundingBox())!;
  expect(moved.x - before.x).toBeGreaterThan(150);

  // Positions are saved per view: after a reload the card keeps its offset from a card that did not move.
  const anchor = page.getByTestId('canvas-card').filter({ hasText: 'Spécification v2' });
  // Measured in card widths, so a different zoom after reload doesn't matter.
  const offsetBefore = (moved.x - (await anchor.boundingBox())!.x) / moved.width;
  await page.waitForTimeout(500); // the position is written asynchronously to the local database
  await page.reload();
  const again = page.getByTestId('canvas-card').filter({ hasText: 'Stack v1' });
  await expect(again).toBeVisible();
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  const after = (await again.boundingBox())!;
  const offsetAfter = (after.x - (await anchor.boundingBox())!.x) / after.width;
  expect(Math.abs(offsetAfter - offsetBefore)).toBeLessThan(0.1);
});

test('connecting two cards creates a relation, visible in the graph and the context panel', async ({ page }) => {
  await openView(page, 'Alvéa', 'Canvas');
  await expect(page.getByTestId('canvas-card')).toHaveCount(21);
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();

  const from = page.getByTestId('canvas-card').filter({ hasText: 'Fichiers et 3D' });
  const to = page.getByTestId('canvas-card').filter({ hasText: 'Mode Création UI' });
  // The first layout ends with an animated fit: wait until cards stop moving before aiming at them.
  await expect
    .poll(async () => {
      const a = await to.boundingBox();
      await page.waitForTimeout(150);
      const b = await to.boundingBox();
      return a && b ? Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) : 99;
    })
    .toBeLessThan(0.5);
  // Under a loaded machine a drag can be dropped before React Flow tracks it: try it again rather than fail.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await from.hover();
    const handle = (await from.locator('.react-flow__handle-right').boundingBox())!;
    const target = (await to.boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 40, target.y + 30, { steps: 15 });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByRole('menuitem', { name: 'utilise' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });

  await page.getByRole('menuitem', { name: 'utilise' }).click();
  await from.click();
  await expect(page.getByTestId('relations')).toContainText('Mode Création UI (Penpot)');
  await expect(page.getByTestId('activity')).toContainText('Relation ajoutée');
});

test('double-clicking the canvas creates a task there', async ({ page }) => {
  await openView(page, 'Alvéa', 'Canvas');
  await expect(page.getByTestId('canvas-card')).toHaveCount(21);
  const pane = page.locator('.react-flow__pane');
  const box = (await pane.boundingBox())!;
  await page.mouse.dblclick(box.x + 40, box.y + box.height - 60);
  await expect(page.getByTestId('canvas-card')).toHaveCount(22);
  await expect(page.getByTestId('context-panel')).toContainText('Tâche');
});
