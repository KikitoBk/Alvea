import { expect, test } from '@playwright/test';

test('once visited, the app opens and works without network', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  // The first visit installs the service worker; it serves the app from the next load on.
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).active)), { timeout: 30_000 }).toBe(true);
  await expect(page.getByText('Alvéa s’ouvre maintenant aussi sans réseau.')).toBeVisible();
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('graph-node')).toHaveCount(25);

  // Views loaded on demand are there too, and writing works.
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Tableau', exact: true }).click();
  await expect(page.getByTestId('kanban-card').first()).toBeVisible();
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tâche ce que montre cette vue' }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(11);

  // So is the page editor.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Spécification');
  await page.getByRole('option', { name: /Spécification v2/ }).click();
  await expect(page.getByTestId('page-editor')).toBeVisible();

  await context.setOffline(false);
});

test('the palette offers to install the app', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('installer');
  await page.getByRole('option', { name: /Installer l’app/ }).click();
  await expect(page.getByRole('dialog', { name: 'Installer Alvéa' })).toBeVisible();
});
