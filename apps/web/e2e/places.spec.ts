import { expect, test, type Page } from '@playwright/test';
import { alveole, dock, goInto, overview } from './nav';

/** Alvéoles in alvéoles (decision 0037). */

const here = (page: Page, name: string) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
const way = (page: Page) => page.getByRole('navigation', { name: 'Chemin', exact: true });

test('one goes from the Home to a project, and back up, each step in its place', async ({ page }) => {
  await page.goto('/');
  // Two alvéoles, and nothing else.
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await expect(alveole(page, 'Personnel')).toContainText('2 listes');
  await expect(alveole(page, 'Partagé')).toContainText('1 groupe');

  await alveole(page, 'Partagé').click();
  await here(page, 'Partagé');
  await expect(page.getByTestId('alveole')).toHaveText([/Alvéa/, 'Nouveau groupe']);
  await alveole(page, 'Alvéa').click();
  await here(page, 'Alvéa');
  // The project, and beside it only what is in none.
  await expect(alveole(page, 'Projet Alvéa')).toContainText('1 page');
  await expect(page.getByRole('region', { name: 'Pages' })).toContainText('Spécification v2');
  await expect(page.getByRole('region', { name: 'Pages' })).not.toContainText('Stack v1');
  await expect(page.getByRole('region', { name: 'Aussi ici' })).not.toContainText('Fichiers et 3D');

  await alveole(page, 'Projet Alvéa').click();
  await here(page, 'Projet Alvéa');
  await expect(way(page)).toHaveText('AccueilPartagéAlvéa');
  await expect(dock(page).getByRole('button', { name: 'Projet Alvéa' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('region', { name: 'Pages' })).toContainText('Stack v1');
  await expect(page.getByRole('region', { name: 'Aussi ici' })).toContainText('Fichiers et 3D');

  // A reload stays; the phone's back goes one step up; the way too.
  await page.reload();
  await here(page, 'Projet Alvéa');
  await page.goBack();
  await here(page, 'Alvéa');
  await page.goForward();
  await here(page, 'Projet Alvéa');
  await way(page).getByRole('button', { name: 'Partagé' }).click();
  await here(page, 'Partagé');
  // Opened again, the app is at its Home.
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
});

test('everything at once is the alvéole’s own: all, a group, one project', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  await overview(page);
  await page.getByRole('button', { name: 'Toutes les tâches' }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(11);
  await page.getByRole('button', { name: 'Alvéoles', exact: true }).click();
  await alveole(page, 'Partagé').click();
  await overview(page);
  await page.getByRole('button', { name: 'Toutes les tâches' }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(10);

  await goInto(page, 'Alvéa');
  await overview(page);
  await page.getByRole('button', { name: 'Tous les objets', exact: true }).click();
  const all = await page.getByTestId('table-row').count();
  await page.getByRole('button', { name: 'Alvéoles', exact: true }).click();
  await alveole(page, 'Projet Alvéa').click();
  await overview(page);
  await page.getByRole('button', { name: 'Tous les objets', exact: true }).click();
  await expect(page.locator('input[value="Fichiers et 3D"]')).toBeVisible();
  await expect(page.locator('input[value="Graphe des relations"]')).toHaveCount(0);
  expect(await page.getByTestId('table-row').count()).toBeLessThan(all);

  // What is made there is of the project.
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  await page.getByRole('button', { name: 'Nouvelle ligne' }).click();
  await expect(page.getByTestId('table-row')).toHaveCount(11);
  await expect(page.getByTestId('context-panel').getByTestId('relations')).toContainText('Projet Alvéa');
});

test('a project and a list are made where one is, and what is made in them stays there', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Nouvelle alvéole').click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle alvéole' });
  await expect(dialog.getByRole('radio', { name: /Projet/ })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog).toContainText('Dans Alvéa, avec les mêmes membres.');
  await dialog.getByPlaceholder('Nom de l’alvéole').fill('Jeu spatial');
  await page.keyboard.press('Enter');
  await here(page, 'Jeu spatial');

  // A page, by the button of the list, then one by the main menu.
  await page.getByRole('region', { name: 'Pages' }).getByRole('button', { name: 'Nouvelle page' }).click();
  await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toBeFocused();
  await page.keyboard.type('Game design');
  await page.keyboard.press('Enter');
  await page.getByTestId('page-view').getByRole('button', { name: 'Retour' }).click();
  await here(page, 'Jeu spatial');
  await expect(page.getByRole('region', { name: 'Pages' })).toContainText('Game design');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Tâche', exact: true }).click();
  await expect(page.getByTestId('context-panel').getByTestId('relations')).toContainText('Jeu spatial');
  await page.getByTestId('context-panel').getByRole('button', { name: 'Fermer' }).click();

  // A list in the project.
  await page.getByRole('button', { name: 'Nouvelle alvéole dedans' }).click();
  await dialog.getByRole('radio', { name: /Liste/ }).click();
  await dialog.getByPlaceholder('Nom de l’alvéole').fill('Références');
  await page.keyboard.press('Enter');
  await here(page, 'Références');
  await expect(way(page)).toHaveText('AccueilPartagéAlvéaJeu spatial');
  await way(page).getByRole('button', { name: 'Alvéa' }).click();
  await expect(alveole(page, 'Jeu spatial')).toContainText('1 page');
  await expect(alveole(page, 'Références')).toHaveCount(0);

  // To the trash from its panel: one is back in what held it.
  await alveole(page, 'Jeu spatial').click();
  await page.getByRole('button', { name: 'Réglages de Jeu spatial' }).click();
  await page.getByTestId('context-panel').getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await here(page, 'Alvéa');
  await expect(alveole(page, 'Jeu spatial')).toHaveCount(0);
});

test('the search leads into a project; a phone has it all', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
  for (const cell of await page.getByTestId('alveole').all()) {
    const box = (await cell.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await dock(page).getByRole('button', { name: 'Rechercher' }).click();
  await page.getByPlaceholder(/Chercher/).fill('Projet Alvéa');
  await page.getByRole('option', { name: /^Projet Alvéa/ }).click();
  await here(page, 'Projet Alvéa');
  await expect(page.evaluate(() => document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(390);
});
