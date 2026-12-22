import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';

test.setTimeout(120_000);

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Types et propriétés' });
const panel = (page: Page) => page.getByTestId('context-panel');
const row = (page: Page, title: string) => page.getByTestId('table-row').filter({ has: page.locator(`input[value="${title}"]`) });

async function palette(page: Page, query: string, option: string | RegExp) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Chercher un objet, une alvéole, une action…').fill(query);
  await page.getByRole('option', { name: option }).first().click();
}
async function enter(page: Page, space: string) {
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: space, exact: true }).click();
}
async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
}
async function newType(page: Page, name: string, starts: string[] = []) {
  await palette(page, 'nouveau type', 'Nouveau type d’objet');
  await dialog(page).getByLabel('Nom du type').fill(name);
  for (const s of starts) await dialog(page).getByRole('button', { name: s, exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Créer le type' }).click();
  await expect(dialog(page).getByLabel('Nom de la nouvelle propriété')).toBeVisible();
}
/** From the form that adds properties, open. */
async function addProperty(page: Page, name: string, kind: string, choices: string[] = []) {
  const open = dialog(page).getByRole('button', { name: 'Ajouter une propriété' });
  if (await open.isVisible()) await open.click();
  await dialog(page).getByLabel('Nom de la nouvelle propriété').fill(name);
  await dialog(page).getByRole('radio', { name: kind, exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(dialog(page).getByTestId('own-property').filter({ hasText: name })).toBeVisible();
  for (const c of choices) {
    await dialog(page).getByLabel('Nouveau choix').fill(c);
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByLabel(`Choix ${c}`, { exact: true })).toBeVisible();
  }
}
async function newRow(page: Page, title: string) {
  const rows = page.getByTestId('table-row');
  const before = await rows.count();
  await page.getByRole('button', { name: 'Nouvelle ligne' }).click();
  await expect(rows).toHaveCount(before + 1);
  await rows.last().getByLabel('Titre').fill(title);
  await page.keyboard.press('Enter');
  await expect(row(page, title)).toBeVisible();
}

test('makes a type with its properties, and uses it in every kind of view', async ({ page }) => {
  await start(page);
  await newType(page, 'Personnage', ['Statut']);
  await expect(dialog(page).getByLabel('Nom au pluriel')).toHaveValue('Personnages');
  await addProperty(page, 'Points de vie', 'Nombre');
  await addProperty(page, 'Camp', 'Choix', ['Allié', 'Ennemi']);
  await dialog(page).getByRole('button', { name: 'Fermer' }).click();

  // Its table was made with it.
  await expect(page.getByRole('button', { name: 'Personnages', exact: true })).toHaveAttribute('aria-current', 'page');
  await newRow(page, 'Mira');
  await newRow(page, 'Orso');
  await row(page, 'Mira').getByLabel('Points de vie').fill('120');
  await page.keyboard.press('Enter');
  await row(page, 'Mira').getByRole('button', { name: 'Camp' }).click();
  await page.getByRole('option', { name: 'Allié' }).click();
  await expect(row(page, 'Mira')).toContainText('Allié');
  // A choice that is missing is made on the spot.
  await row(page, 'Orso').getByRole('button', { name: 'Camp' }).click();
  await page.getByLabel('Chercher ou ajouter : Camp').fill('Neutre');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Orso')).toContainText('Neutre');

  // Kanban by one's own property, the new choice included.
  await page.getByRole('button', { name: 'Régler la vue' }).click();
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByRole('radio', { name: 'Kanban' }).click();
  await settings.getByLabel('Regrouper par').selectOption({ label: 'Camp' });
  await page.keyboard.press('Escape');
  const column = (name: string) => page.getByTestId('kanban-column').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(column('Allié')).toContainText('Mira');
  await expect(column('Neutre')).toContainText('Orso');
  await expect(column('Ennemi')).toBeVisible();

  // On the canvas, a card says its choices; the palette makes another one.
  await page.getByRole('button', { name: 'Canvas', exact: true }).click();
  await expect(page.getByTestId('canvas-card').filter({ hasText: 'Mira' })).toContainText('Allié');
  await palette(page, 'créer personnage', 'Créer : Personnage');
  await expect(panel(page)).toContainText('Personnage');
  await expect(panel(page).getByText('Points de vie', { exact: true })).toBeVisible();

  // All of it is still there after a reload, and seen from the Home.
  await page.reload();
  await enter(page, 'Accueil');
  await palette(page, 'Mira', /^Mira/);
  await expect(panel(page).getByLabel('Points de vie')).toHaveValue('120');
  // Another alvéole does not know the type.
  await enter(page, 'Personnel');
  await palette(page, 'types propriétés', 'Types et propriétés');
  await expect(dialog(page).getByRole('button', { name: 'Tâche', exact: true })).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Personnage', exact: true })).toHaveCount(0);
});

test('adds properties to a built-in type, for one alvéole, and loses no value on the way', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Tâches', exact: true }).click();
  await page.getByTestId('table-view').getByRole('button', { name: 'Ajouter une propriété' }).click();
  await addProperty(page, 'Lieu', 'Texte');
  await dialog(page).getByRole('button', { name: 'Fermer' }).click();
  const table = page.getByTestId('table-view');
  await expect(table.getByRole('columnheader', { name: 'Lieu' })).toBeVisible();
  const lieu = (i: number) => page.getByTestId('table-row').nth(i).getByLabel('Lieu');
  for (const [i, text] of ['Forêt', 'Grotte', 'Forêt'].entries()) {
    await lieu(i).fill(text);
    await page.keyboard.press('Enter');
  }

  // Not in another alvéole.
  await enter(page, 'Personnel');
  await palette(page, 'nouvelle tâche', 'Nouvelle tâche');
  await expect(panel(page).getByText('Échéance')).toBeVisible();
  await expect(panel(page).getByText('Lieu', { exact: true })).toHaveCount(0);

  // Text turned into choices: each text found becomes one.
  await enter(page, 'Alvéa');
  await expect(lieu(0)).toHaveValue('Forêt');
  await page.getByTestId('table-row').first().locator('td').first().click({ position: { x: 5, y: 12 } });
  await expect(panel(page).getByLabel('Lieu')).toHaveValue('Forêt');
  await panel(page).getByRole('button', { name: 'Propriété', exact: true }).click();
  const property = dialog(page).getByTestId('own-property').filter({ hasText: 'Lieu' });
  await property.getByRole('button', { name: /^Lieu/ }).click();
  await property.getByLabel('Sorte de propriété').selectOption({ label: 'Choix' });
  await expect(property.getByLabel('Choix Forêt')).toBeVisible();
  await expect(property.getByLabel('Choix Grotte')).toBeVisible();

  // Taken away, then put back: the values were waiting.
  await property.getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(property).toHaveCount(0);
  await expect(panel(page).getByText('Lieu', { exact: true })).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Lieu' }).click();
  await dialog(page).getByRole('button', { name: 'Fermer' }).click();
  await expect(panel(page).getByRole('button', { name: 'Lieu' })).toHaveText('Forêt');

  // The built-in types are written again at each start: what was added stays.
  await page.reload();
  await expect(page.getByTestId('table-row').nth(1)).toContainText('Grotte');
});

test('changes what an object is, and deletes a type without losing its objects', async ({ page }) => {
  await start(page);
  await newType(page, 'Quête');
  await addProperty(page, 'Récompense', 'Nombre');
  await dialog(page).getByRole('button', { name: 'Fermer' }).click();
  await newRow(page, 'Retrouver la clé');
  await row(page, 'Retrouver la clé').getByLabel('Récompense').fill('50');
  await page.keyboard.press('Enter');

  // A task for a while: the reward waits, unseen.
  await panel(page).getByTitle('Changer de type').click();
  await page.getByRole('menuitem', { name: 'Tâche', exact: true }).click();
  await expect(panel(page).getByText('Échéance')).toBeVisible();
  await expect(panel(page)).toContainText('Devient tâche');
  await panel(page).getByTitle('Changer de type').click();
  await page.getByRole('menuitem', { name: 'Quête' }).click();
  await expect(panel(page).getByLabel('Récompense')).toHaveValue('50');

  await palette(page, 'types propriétés', 'Types et propriétés');
  await dialog(page).getByRole('button', { name: 'Quête', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Supprimer ce type' }).click();
  await dialog(page).getByLabel('Devient').selectOption({ label: 'fonctionnalités' });
  await dialog(page).getByRole('button', { name: 'Supprimer le type' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Quête', exact: true })).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Fermer' }).click();
  await expect(panel(page).getByLabel('Titre')).toHaveValue('Retrouver la clé');
  await expect(panel(page)).toContainText('Fonctionnalité');
});

test('types of one’s own reach the server after the alvéole they belong to', async ({ page }) => {
  const writes = await fakeBackend(page);
  await start(page);
  await newType(page, 'Personnage');
  await dialog(page).getByRole('button', { name: 'Fermer' }).click();
  await enter(page, 'Accueil');
  await signIn(page);
  await expect.poll(() => writes.filter((r) => r.url().includes('/rest/v1/activity')).length, { timeout: 30_000 }).toBeGreaterThan(0);
  const sent = writes.filter((r) => r.method() === 'POST').flatMap((r) => (JSON.parse(r.postData() ?? '[]') as Record<string, unknown>[]).map((row) => ({ table: new URL(r.url()).pathname.split('/').pop(), row })));
  const at = (test: (x: (typeof sent)[number]) => boolean) => sent.findIndex(test);
  const own = at((x) => x.table === 'object_types' && x.row.name === 'Personnage');
  expect(own).toBeGreaterThan(sent.findLastIndex((x) => x.table === 'space_members'));
  expect(own).toBeLessThan(at((x) => x.table === 'objects'));
  expect(at((x) => x.table === 'object_types' && x.row.id === 'type.task')).toBeLessThan(at((x) => x.table === 'spaces'));
});
