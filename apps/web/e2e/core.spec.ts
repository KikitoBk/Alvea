import { expect, test, type Page } from '@playwright/test';

/**
 * The core promise of Alvéa: one piece of data, several views. A change made
 * in one view shows in the others, and survives a reload (local database).
 */

async function openAlveaSpace(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Alvéa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Alvéa' })).toBeVisible();
}

test('seeds the starter content on first launch', async ({ page }) => {
  await openAlveaSpace(page);
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(10);
});

test('a status changed in the table moves the card in the kanban, and persists', async ({ page }) => {
  await openAlveaSpace(page);
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();

  const row = page.getByTestId('table-row').filter({ has: page.locator('input[value^="Intégration GitHub"]') });
  await row.getByRole('button', { name: 'Statut' }).click();
  await page.getByRole('option', { name: 'Terminé' }).click();

  await page.getByRole('button', { name: 'Tableau', exact: true }).click();
  const done = page.locator('[data-testid="kanban-column"][data-value="done"]');
  await expect(done.getByTestId('kanban-card').filter({ hasText: 'Intégration GitHub' })).toBeVisible();

  await page.reload();
  await expect(
    page.locator('[data-testid="kanban-column"][data-value="done"]').getByTestId('kanban-card').filter({ hasText: 'Intégration GitHub' }),
  ).toBeVisible();
});

test('dragging a card changes its status in the table', async ({ page }) => {
  await openAlveaSpace(page);
  await page.getByRole('button', { name: 'Tableau', exact: true }).click();

  const card = page.getByTestId('kanban-card').filter({ hasText: 'Fichiers et 3D' });
  const target = page.locator('[data-testid="kanban-column"][data-value="review"]');
  const from = (await card.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
  await page.mouse.move(to.x + 60, to.y + 80, { steps: 12 }); // left part: the column may be partly scrolled out
  await page.mouse.up();
  await expect(target.getByTestId('kanban-card').filter({ hasText: 'Fichiers et 3D' })).toBeVisible();

  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  const row = page.getByTestId('table-row').filter({ has: page.locator('input[value="Fichiers et 3D"]') });
  await expect(row.getByRole('button', { name: 'Statut' })).toHaveText('En revue');
});

test('the context panel shows relations and history', async ({ page }) => {
  await openAlveaSpace(page);
  await page.getByRole('button', { name: 'Tableau', exact: true }).click();
  await page.getByTestId('kanban-card').filter({ hasText: 'Documentation : éditeur' }).click();

  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('relations')).toContainText('appartient à');
  await expect(panel.getByTestId('relations')).toContainText('v1 — noyau complet');
  await expect(panel.getByTestId('relations')).toContainText('bloqué par');

  await panel.getByRole('button', { name: 'Priorité' }).click();
  await page.getByRole('option', { name: 'Urgente' }).click();
  await expect(panel.getByTestId('activity')).toContainText('Priorité : Moyenne → Urgente');
});

test('Ctrl+K finds an object and opens its context', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.waitForTimeout(1000); // the home graph is still laying itself out
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Chercher un objet').fill('stack v1');
  await expect(page.getByRole('option', { name: /Stack v1/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('context-panel')).toContainText('Décision');
});

test('the reset action wipes local data and recreates the demo', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  const title = page.getByTestId('table-row').first().getByRole('textbox', { name: 'Titre' });
  await title.fill('Titre modifié');
  await title.press('Enter');
  await expect(page.locator('input[value="Titre modifié"]')).toHaveCount(1);

  page.once('dialog', (d) => void d.accept());
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Chercher un objet').fill('réinitialiser');
  await expect(page.getByRole('option', { name: /Réinitialiser/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(page.getByTestId('graph-node').first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(10);
  await expect(page.locator('input[value="Titre modifié"]')).toHaveCount(0);
});

test('the theme is chosen in the palette and remembered on this device', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'ambre');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('miel');
  await page.getByRole('option', { name: /Thème Miel brut/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'miel');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'miel');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();

  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('ambre');
  await page.getByRole('option', { name: /Thème Ambre vivant/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'ambre');
});
