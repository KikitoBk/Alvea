import { expect, test, type Page } from '@playwright/test';
import { makeRepo } from './fake-github';
import { enter } from './nav';

async function setup(page: Page, prepare?: (repo: ReturnType<typeof makeRepo>) => void) {
  const repo = makeRepo();
  prepare?.(repo);
  await page.route('https://api.github.com/**', repo.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'github_pat_test'));
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill('KikitoBk/Alvea');
  await section.getByRole('button', { name: 'Relier' }).click();
  await expect(section).toContainText('1 ajouté, 0 mis à jour');
  return repo;
}

async function refresh(page: Page, expected: string | RegExp) {
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(section).toContainText(expected);
  await page.keyboard.press('Escape');
}

async function open(page: Page, title: string) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(title);
  await page.getByRole('option', { name: new RegExp(title) }).first().click();
}

const BRANCH = '1-le-graphe-saute-a-l-ouverture';

test('from an issue to its branch, its commits and its pull request', async ({ page }) => {
  const repo = await setup(page);
  await expect(page.getByTestId('github-section')).toContainText('2 nouveaux commits');
  await page.keyboard.press('Escape');

  await open(page, 'Le graphe saute');
  const panel = page.getByTestId('context-panel');
  const work = panel.getByTestId('github-work');
  await expect(panel.getByTestId('commits')).toContainText('Prépare le graphe');

  // The branch: named after the issue, started from the main one.
  await work.getByRole('button', { name: 'Choisir son nom' }).click();
  const name = work.getByRole('textbox', { name: 'Nom de la branche' });
  await expect(name).toHaveValue(BRANCH);
  await name.fill('1 graphe');
  await expect(work.locator('form').getByRole('button', { name: 'Créer la branche' })).toBeDisabled();
  await name.fill(BRANCH);
  await work.locator('form').getByRole('button', { name: 'Créer la branche' }).click();
  await expect.poll(() => repo.branches.has(BRANCH)).toBe(true);
  expect(repo.writes.at(-1)!.body).toEqual({ ref: `refs/heads/${BRANCH}`, sha: 'a2'.padEnd(40, '0') });
  await expect(panel.locator('section').first()).toContainText(BRANCH);
  await expect(page.getByTestId('github-waiting')).toHaveCount(0);

  // Too early for a pull request: GitHub says no, in words; it can be tried again after a push.
  await work.getByRole('button', { name: 'Relire d’abord' }).click();
  await expect(work.getByRole('textbox', { name: 'Description de la pull request' })).toHaveValue('Fixes #1');
  await work.locator('form').getByRole('button', { name: 'Ouvrir la pull request' }).click();
  await expect(page.getByTestId('github-waiting').getByRole('alert')).toContainText('Pousse ton travail');

  repo.push(BRANCH, 'b1', 'Attend la fin du calcul', 3);
  await refresh(page, '1 nouveau commit');
  await expect(panel.getByTestId('commits')).toContainText('Attend la fin du calcul');

  await page.getByTestId('github-waiting').getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByTestId('github-waiting')).toHaveCount(0);
  await expect(page.getByTestId('relations')).toContainText(/implémenté par/i);
  await expect(work.getByRole('button', { name: 'Ouvrir la pull request' })).toHaveCount(0);
  await expect(work.getByRole('button', { name: 'Voir la pull request #2' })).toBeVisible();

  // The pull request has the branch, and its commits after the next import.
  await refresh(page, /Déjà à jour|mis à jour/);
  await page.getByTestId('relations').getByRole('button', { name: 'Le graphe saute à l’ouverture' }).click();
  await expect(panel).toContainText('Pull request');
  await expect(panel.locator('section').first()).toContainText(`${BRANCH} → main`);
  await expect(panel.getByTestId('commits')).toContainText('Attend la fin du calcul');
});

test('commits stay out of the views that do not ask for them, and cannot be renamed', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Tableau', exact: true }).click();
  // 20 seeded objects (the alvéole in it has its tab), the repository and its issue.
  await expect(page.getByTestId('table-row')).toHaveCount(22);

  await open(page, 'Premier jet');
  const panel = page.getByTestId('context-panel');
  await expect(panel).toContainText('Commit');
  await expect(panel.getByRole('textbox', { name: 'Titre' })).not.toBeEditable();
  await expect(panel.getByTestId('github-create')).toHaveCount(0);

  await page.getByTestId('relations').getByRole('button', { name: 'Alvea' }).click();
  await expect(panel.getByTestId('commits')).toContainText('2 commits');
});

test('without access to the code, issues still arrive and the reason is said', async ({ page }) => {
  const repo = await setup(page, (r) => (r.state.codeForbidden = true));
  await expect(page.getByTestId('github-section')).toContainText('Commits et branches non lus');
  repo.state.codeForbidden = false;
  await page.getByTestId('github-section').getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(page.getByTestId('github-section')).toContainText('2 nouveaux commits');
});
