import { expect, test } from '@playwright/test';

test('a view is configured in place: display, types, grouping, filters', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Vues' }).getByRole('button', { name: 'Tâches', exact: true })).toBeVisible();

  // A new view, made a list of features, grouped by priority.
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  await page.getByRole('button', { name: 'Nouvelle vue' }).click();
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  const name = settings.getByLabel('Nom de la vue');
  await expect(name).toHaveValue('Nouvelle vue');
  await name.fill('Fonctionnalités');
  await name.press('Enter');
  await settings.getByRole('radio', { name: 'Liste' }).click();
  await settings.getByRole('button', { name: 'Fonctionnalités' }).click();
  await settings.getByLabel('Regrouper par').selectOption('priority');
  await expect(page.getByTestId('list-row')).toHaveCount(5);
  await expect(page.getByTestId('list-view')).toContainText('Haute');

  // Quick changes in a row build on each other: field, condition, value.
  await settings.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await settings.getByLabel('Champ').selectOption('priority');
  await settings.getByLabel('Condition').selectOption('neq');
  await settings.getByLabel('Valeur').selectOption('low');
  await expect(settings.getByLabel('Condition')).toHaveValue('neq');
  await expect(page.getByTestId('list-row')).toHaveCount(4);

  // A typed filter waits for the end of typing, and keeps every letter.
  await settings.getByRole('button', { name: 'Ajouter un filtre' }).click();
  const row = settings.getByTestId('filter-row').nth(1);
  await row.getByLabel('Valeur').pressSequentially('graphe', { delay: 30 });
  await expect(page.getByTestId('list-row')).toHaveCount(1);
  await expect(row.getByLabel('Valeur')).toHaveValue('graphe');
  await row.getByRole('button', { name: 'Retirer ce filtre' }).click();
  await expect(page.getByTestId('list-row')).toHaveCount(4);

  // The view is saved: it is there after a reload, with its settings.
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Fonctionnalités', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('list-row')).toHaveCount(4);

  // Deleting it leaves the objects alone.
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  await page.getByRole('button', { name: 'Supprimer la vue' }).click();
  await expect(page.getByRole('button', { name: 'Fonctionnalités', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tous les objets', exact: true }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(21);
});

test('the dashboard sums up what its view selects', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Bilan', exact: true }).click();
  const dash = page.getByTestId('dashboard-view');
  await expect(dash).toContainText('21Objets dans cette vue');
  await expect(dash.getByRole('row', { name: /Tâches/ })).toContainText('10');

  // Same filters as any view: only tasks.
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  await page.getByRole('dialog', { name: 'Réglages de la vue' }).getByRole('button', { name: 'Tâches' }).click();
  await expect(dash).toContainText('10Objets dans cette vue');
  // One type: every status keeps its row, even at zero.
  await expect(dash.getByRole('row', { name: /En revue/ })).toBeVisible();
});
