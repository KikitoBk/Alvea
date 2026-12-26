import { expect, test, type Page } from '@playwright/test';
import { addTags, enter, look, make, newView, only, setView, tasks, views } from './nav';

/** Tags, filters and sorts: one way for each, wherever one is (decision 0053). */

type Db = { get<T>(sql: string, args?: unknown[]): Promise<T> };
const tagsOf = (page: Page, title: string) =>
  page.evaluate(async (title) => (JSON.parse((await (window as unknown as { alveaTestDb: Db }).alveaTestDb.get<{ properties: string }>('SELECT properties FROM objects WHERE title = ?', [title])).properties) as { tags?: string[] }).tags ?? [], title);
const panel = (page: Page) => page.getByTestId('context-panel');
const picker = (page: Page) => page.getByRole('dialog', { name: 'Tags' });
const field = (page: Page) => page.getByRole('combobox', { name: 'Chercher ou écrire un tag' });
const rows = (page: Page) => page.getByTestId('list-row');

async function start(page: Page) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await look(page, 'Liste');
}
/** One of the list, in the panel. */
async function open(page: Page, title: string) {
  await rows(page).filter({ hasText: title }).click();
  await expect(panel(page).getByRole('textbox', { name: 'Titre' })).toHaveValue(title);
}

test('a tag is written once, offered from then on, renamed and deleted everywhere', async ({ page }) => {
  await start(page);
  await open(page, 'Fichiers et 3D');
  // Several at once, or one by one, with or without the sign.
  await addTags(panel(page), 'urgent, #à montrer');
  await expect.poll(() => tagsOf(page, 'Fichiers et 3D')).toEqual(['urgent', 'à montrer']);
  await expect(rows(page).filter({ hasText: 'Fichiers et 3D' })).toContainText('#urgent');

  // On another one: what exists is offered, and the same word is the same tag.
  await open(page, 'Intégration GitHub');
  await panel(page).getByRole('button', { name: 'Ajouter un tag' }).click();
  await expect(picker(page).getByRole('option', { name: 'urgent' })).toBeVisible();
  await field(page).fill('URG');
  await expect(picker(page).getByRole('option').first()).toContainText('urgent');
  await page.keyboard.press('Enter');
  await expect.poll(() => tagsOf(page, 'Intégration GitHub')).toEqual(['urgent']);

  // Renamed: on each that has it. Undone at once, as any action.
  await picker(page).getByRole('button', { name: 'Renommer, supprimer' }).click();
  await page.getByLabel('Nom du tag urgent').fill('cette semaine');
  await page.keyboard.press('Enter');
  await expect.poll(() => tagsOf(page, 'Fichiers et 3D')).toEqual(['cette semaine', 'à montrer']);
  await expect.poll(() => tagsOf(page, 'Intégration GitHub')).toEqual(['cette semaine']);
  await page.getByRole('button', { name: 'Supprimer le tag à montrer' }).click();
  await expect.poll(() => tagsOf(page, 'Fichiers et 3D')).toEqual(['cette semaine']);
  await page.getByTestId('act-toast').getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => tagsOf(page, 'Fichiers et 3D')).toEqual(['cette semaine', 'à montrer']);
});

test('tags are put from the menu of a thing, and on a document under its title', async ({ page }) => {
  await start(page);
  await rows(page).filter({ hasText: 'Fichiers et 3D' }).click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Tags' }).click();
  await field(page).fill('à relire');
  await page.keyboard.press('Enter');
  await expect.poll(() => tagsOf(page, 'Fichiers et 3D')).toEqual(['à relire']);
  await page.keyboard.press('Escape');

  await make(page, 'Document');
  await page.getByRole('textbox', { name: 'Titre de la page' }).fill('Compte rendu');
  await addTags(page.getByTestId('page-view'), 'à relire');
  await expect(page.getByTestId('page-view').getByRole('group', { name: 'Tags' })).toContainText('#à relire');
  await expect.poll(() => tagsOf(page, 'Compte rendu')).toEqual(['à relire']);
});

test('one keeps to what one looks for: nothing is settled until one makes a view of it', async ({ page }) => {
  await start(page);
  await only(page, 'Tâches');
  const all = await rows(page).count();
  await page.getByRole('button', { name: 'Filtrer', exact: true }).click();
  const filters = page.getByRole('dialog', { name: 'Filtrer' });
  await filters.getByRole('button', { name: 'En cours', exact: true }).click();
  await expect.poll(() => rows(page).count()).toBeLessThan(all);
  const doing = await rows(page).count();
  await page.keyboard.press('Escape');
  const active = page.getByRole('group', { name: 'Filtres actifs' });
  await expect(active).toContainText('En cours');

  // The same thing from another view of the same place.
  await look(page, 'Kanban');
  await expect(page.getByTestId('kanban-card')).toHaveCount(doing);
  await look(page, 'Liste');

  // What is made there is of it: it does not vanish as one writes it.
  await make(page, 'Tâche');
  await panel(page).getByRole('textbox', { name: 'Titre' }).fill('Une de plus');
  await panel(page).getByRole('button', { name: 'Fermer' }).click();
  await expect(rows(page).filter({ hasText: 'Une de plus' })).toBeVisible();

  await active.getByRole('button', { name: 'En faire une vue' }).click();
  // It is named after what it keeps to; one may say it better.
  await expect(views(page).getByRole('button', { name: 'Statut : En cours', exact: true })).toHaveAttribute('aria-current', 'page');
  await setView(page);
  await page.getByRole('dialog', { name: 'Réglages de la vue' }).getByLabel('Nom de la vue').fill('Sur le feu');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(views(page).getByRole('button', { name: 'Sur le feu', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(rows(page)).toHaveCount(doing + 1);
  // The list one came from is whole again.
  await look(page, 'Liste');
  await expect(rows(page)).toHaveCount(all + 1);
});

test('a column sorts by a click, and a property is added where one misses it', async ({ page }) => {
  await start(page);
  await tasks(page);
  const table = page.getByTestId('table-view');
  const titles = () => page.getByTestId('table-row').getByLabel('Titre').evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
  await table.getByRole('columnheader', { name: 'Titre' }).getByRole('button').click();
  const sorted = (await titles()).sort((a, b) => a.localeCompare(b, 'fr'));
  await expect.poll(titles).toEqual(sorted);
  await table.getByRole('columnheader', { name: 'Titre' }).getByRole('button').click();
  await expect.poll(titles).toEqual([...sorted].reverse());

  await table.getByRole('button', { name: 'Ajouter une propriété' }).click();
  const adding = page.getByRole('dialog', { name: 'Nouvelle propriété' });
  await adding.getByRole('combobox', { name: 'Nom de la propriété' }).fill('Atelier');
  await page.keyboard.press('Enter');
  await adding.getByRole('option', { name: 'Texte', exact: true }).click();
  await expect(table.getByRole('columnheader', { name: 'Atelier' })).toBeVisible();
});

test('a view of one’s own is named, and is a view of that place', async ({ page }) => {
  await start(page);
  await newView(page);
  const settings = page.getByRole('dialog', { name: 'Réglages de la vue' });
  await settings.getByLabel('Nom de la vue').fill('Tout ce qui compte');
  await settings.getByRole('button', { name: 'Fermer' }).click();
  await expect(views(page).getByRole('button', { name: 'Tout ce qui compte', exact: true })).toBeVisible();
});
