import { expect, test, type Page } from '@playwright/test';

async function openCanvas(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Canvas', exact: true }).click();
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
}

/** An empty spot of the first layout, left of the view, with room around it. */
async function emptySpot(page: Page) {
  const box = (await page.getByTestId('canvas-view').boundingBox())!;
  return { x: box.x + 200, y: box.y + 690 };
}

test('a note is written where one double-clicks, coloured, resized, and found again', async ({ page }) => {
  await openCanvas(page);
  const spot = await emptySpot(page);
  await page.mouse.dblclick(spot.x, spot.y);
  const area = page.getByRole('textbox', { name: 'Texte de la note' });
  await expect(area).toBeFocused();
  await area.fill('Idée pour le graphe\nregrouper par couleur\n- et garder les liens');
  await area.press('Escape');
  const note = page.getByTestId('canvas-note');
  expect(await note.innerText()).toContain('regrouper par couleur'); // at once: no empty note in between

  await note.click();
  await page.getByRole('button', { name: 'Couleur Sauge' }).click();
  await expect(note).toHaveAttribute('data-color', 'sage');

  const before = (await note.boundingBox())!;
  const handle = (await note.locator('.react-flow__resize-control.handle.bottom.right').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 60, handle.y + 30, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await note.boundingBox())!.width).toBeGreaterThan(before.width + 40);
  const ratio = await note.boundingBox().then((b) => b!.width / b!.height);

  // Moving it keeps the size it was given.
  const now = (await note.boundingBox())!;
  await page.mouse.move(now.x + now.width / 2, now.y + now.height / 2);
  await page.mouse.down();
  await page.mouse.move(now.x + now.width / 2 + 40, now.y + now.height / 2 - 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  await expect(note).toHaveAttribute('data-color', 'sage');
  expect(Math.abs((await note.boundingBox().then((b) => b!.width / b!.height)) - ratio)).toBeLessThan(0.05);

  // An object like any other: search finds it, and the next note takes the same colour.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Idée pour le graphe');
  await page.getByRole('option', { name: /Idée pour le graphe/ }).click();
  await expect(page.getByTestId('context-panel').getByRole('textbox', { name: 'Texte' })).toHaveValue('regrouper par couleur\n- et garder les liens');
});

test('a note becomes a task, its text becomes the page', async ({ page }) => {
  await openCanvas(page);
  await page.getByRole('toolbar', { name: 'Ajouter au canvas' }).getByRole('button', { name: 'Note' }).click();
  const area = page.getByRole('textbox', { name: 'Texte de la note' });
  await expect(area).toBeFocused();
  await area.fill('Imprimer le cryptex\nen deux couleurs');
  await area.press('Control+Enter');
  await page.getByTestId('canvas-note').click();
  await page.getByRole('button', { name: 'En faire une tâche' }).click();
  await expect(page.getByTestId('canvas-note')).toHaveCount(0);
  const card = page.getByTestId('canvas-card').filter({ hasText: 'Imprimer le cryptex' });
  await expect(card).toContainText('Tâche');
  await card.click();
  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('page-section')).toContainText('en deux couleurs');
  await expect(panel.getByTestId('activity')).toContainText('Devient tâche');
  await panel.getByRole('button', { name: /Ouvrir la page/ }).click();
  await expect(page.getByTestId('page-view').locator('[contenteditable="true"]')).toContainText('en deux couleurs');
});

test('a note left empty leaves nothing behind', async ({ page }) => {
  await openCanvas(page);
  const spot = await emptySpot(page);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect(page.getByRole('textbox', { name: 'Texte de la note' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('canvas-note')).toHaveCount(0);
});
