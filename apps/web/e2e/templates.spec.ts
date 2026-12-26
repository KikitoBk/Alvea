import { expect, test, type Page } from '@playwright/test';
import { details, isIn } from './nav';

test.setTimeout(120_000);

const editor = (page: Page) => page.getByTestId('page-editor');
/** What a document is modelled on, from the button under its title. */
async function model(page: Page, what: string) {
  await page.getByTestId('page-view').getByRole('button', { name: 'Modèle', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: what }).click();
}
const bar = (page: Page) => page.getByTestId('template-bar');
const heading = (page: Page, name: string) => editor(page).getByRole('heading', { name, exact: true });
const saved = (page: Page) => page.waitForTimeout(900); // a page is saved a moment after the last key

async function palette(page: Page, query: string, option: string | RegExp) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(query);
  await page.getByRole('option', { name: option }).first().click();
}
async function open(page: Page, title: string) {
  await palette(page, title, new RegExp(`^${title}`));
  await expect(page.getByLabel('Titre de la page')).toHaveValue(title);
  await expect(editor(page)).toBeVisible();
}
async function rewrite(page: Page, from: string, to: string) {
  await editor(page).getByText(from, { exact: true }).click({ clickCount: 3 });
  await page.keyboard.type(to);
}
async function gddFor(page: Page, title: string, project?: string) {
  await palette(page, 'depuis un modèle', /depuis un modèle/);
  const dialog = page.getByRole('dialog', { name: 'Nouveau document depuis un modèle' });
  if (project) await dialog.getByLabel('Pour').selectOption({ label: project });
  await dialog.getByLabel('Titre').fill(title);
  await dialog.getByRole('button', { name: 'Créer le document' }).click();
  await expect(page.getByLabel('Titre de la page')).toHaveValue(title);
  await expect(heading(page, 'En bref')).toBeVisible();
}

test('projects follow one GDD template: each keeps what it wrote, and takes the rest', async ({ page, context }) => {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await palette(page, 'modèle de gdd', 'Créer un modèle de GDD');
  await expect(bar(page)).toContainText('Aucun document ne le suit');

  await gddFor(page, 'GDD Phare', 'Projet Alvéa');
  await expect(bar(page)).toContainText('Suit le modèle GDD');
  await details(page);
  await expect(isIn(page.getByTestId('context-panel'), 'Projet Alvéa')).toBeVisible();
  await rewrite(page, 'Le jeu en une phrase.', 'Un gardien répare son phare.');
  await saved(page);
  await gddFor(page, 'GDD Orbite');
  // One project's words are nobody else's.
  await expect(editor(page)).toContainText('Le jeu en une phrase.');
  await expect(editor(page)).not.toContainText('Un gardien');

  // Kept open in another tab while the template changes: it follows there too.
  const other = await context.newPage();
  await other.goto('/?ensemble');
  await expect(other.getByTestId('sync-badge')).toBeVisible({ timeout: 15_000 });
  await open(other, 'GDD Orbite');

  await palette(page, 'GDD Document', /^GDD\s*Document/);
  await expect(bar(page)).toContainText('2 documents le suivent');
  await expect(editor(page)).toContainText('Le jeu en une phrase.');
  await rewrite(page, 'Le jeu en une phrase.', 'Le jeu en dix mots.');
  await heading(page, 'Piliers').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' du jeu');
  await expect(heading(other, 'Piliers du jeu')).toBeVisible({ timeout: 15_000 });
  await expect(editor(other)).toContainText('Le jeu en dix mots.');
  await other.close();

  await open(page, 'GDD Phare');
  await expect(heading(page, 'Piliers du jeu')).toBeVisible();
  await expect(editor(page)).toContainText('Un gardien répare son phare.');
  await expect(editor(page)).not.toContainText('Le jeu en dix mots.');

  // Changed on both sides: said, and settled by whoever wrote it.
  const change = bar(page).getByTestId('template-change');
  await expect(change).toContainText('Un gardien répare son phare.');
  await expect(change).toContainText('Le jeu en dix mots.');
  await change.getByRole('button', { name: 'Garder la mienne' }).click();
  await expect(change).toHaveCount(0);
  await expect(editor(page)).toContainText('Un gardien répare son phare.');

  // A part taken out stays out, and can come back.
  await editor(page).getByText('Ce qui n’est pas encore décidé.').click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(bar(page).getByRole('button', { name: /Remettre 1 partie retirée/ })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('sync-badge')).toBeVisible();
  await open(page, 'GDD Phare');
  await expect(editor(page)).not.toContainText('Ce qui n’est pas encore décidé.');
  await bar(page).getByRole('button', { name: /Remettre 1 partie retirée/ }).click();
  await expect(editor(page)).toContainText('Ce qui n’est pas encore décidé.');

  // On its own from now on: the text stays, the template no longer reaches it.
  await bar(page).getByRole('button', { name: 'Ne plus suivre' }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(editor(page)).toContainText('Un gardien répare son phare.');
  await open(page, 'GDD Orbite');
  await bar(page).getByRole('button', { name: 'Ouvrir le modèle' }).click();
  await expect(bar(page)).toContainText('1 document le suit');
});

test('any document becomes a template, and one already written can follow it', async ({ page }) => {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  const write = async (title: string, lines: string[]) => {
    await palette(page, 'nouveau document', 'Nouveau document');
    // The page before stays until the new one is made: what is typed too soon is its title.
    await expect(page.getByLabel('Titre de la page')).toHaveValue('');
    await page.getByLabel('Titre de la page').fill(title);
    await editor(page).locator('[contenteditable="true"]').click();
    for (const line of lines) {
      await page.keyboard.type(line);
      await page.keyboard.press('Enter');
    }
    await saved(page);
  };
  await write('Fiche', ['## Résumé', 'En trois lignes', '## Suite']);
  await model(page, 'En faire un modèle');
  await expect(bar(page)).toContainText('Aucun document ne le suit');

  await write('Réunion', ['## Résumé', 'On garde le phare']);
  await model(page, 'Fiche');
  await expect(bar(page)).toContainText('Suit le modèle Fiche');
  await expect(heading(page, 'Suite')).toBeVisible();
  await expect(heading(page, 'Résumé')).toHaveCount(1);
  await expect(editor(page)).toContainText('On garde le phare');
  await expect(page.getByLabel('Titre de la page')).toHaveValue('Réunion');
  // A template cannot follow what follows it.
  await bar(page).getByRole('button', { name: 'Ouvrir le modèle' }).click();
  await expect(bar(page)).toContainText('1 document le suit');
});
