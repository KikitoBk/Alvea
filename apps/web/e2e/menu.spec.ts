import { expect, test, type Page } from '@playwright/test';
import { SHEET_TEMPLATES, sheetFrom } from '../../../packages/model/src/sheet-templates';
import { sheetContent } from '../../../packages/model/src/sheets';
import { goInto, look, make } from './nav';

/** The menu of the week and what to buy for it (decision 0057). */

interface Recipe {
  title: string;
  items?: string[];
  people?: string;
  tags?: string[];
}
type Meal = [day: string, time: 'noon' | 'evening', recipe: string, people?: number];
type Db = { get(sql: string, p?: unknown[]): Promise<{ id: string }>; execute(sql: string, p?: unknown[]): Promise<unknown>; getAll<T>(sql: string, p?: unknown[]): Promise<T[]> };
const SOUP: Recipe = { title: 'Soupe', items: ['2 oignons', '20 cl de crème', '1/2 citron', 'sel'], people: '4 personnes', tags: ['hiver'] };
const CURRY: Recipe = { title: 'Curry', items: ['1 oignon', '300 g de lentilles', '40 cl de lait de coco', 'sel'], people: '4 personnes', tags: ['rapide'] };

let n = 0;
const id = () => `e${n++}`;
function contentOf({ items, people }: Recipe) {
  const sheet = sheetFrom(SHEET_TEMPLATES.find((t) => t.key === 'recipe')!, id);
  for (const e of sheet.elements) {
    if (e.text === '4 personnes') e.text = people ?? 'Facile';
    if (e.marks === 'box') e.items = (items ?? []).map((text, i) => ({ id: id(), text, done: false, z: String.fromCharCode(65 + i) }));
    // The steps are not things to buy.
    if (e.marks === 'number') e.items = [{ id: id(), text: '3 minutes de cuisson', done: false, z: 'A' }];
  }
  return sheetContent(sheet);
}
/** A Tuesday. */
async function open(page: Page, recipes: Recipe[], meals: Meal[] = []) {
  await page.clock.install({ time: new Date('2026-12-29T14:20:00') });
  await page.goto('/');
  await goInto(page, 'Personnel');
  await page.evaluate(
    async ({ pages, meals }) => {
      const db = (window as unknown as { alveaTestDb: Db }).alveaTestDb;
      const { id: space } = await db.get("SELECT id FROM spaces WHERE name = 'Personnel'");
      const at = '2026-12-01T10:00:00.000Z';
      for (const p of pages)
        await db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [`r-${p.title}`, space, 'type.sheet', p.title, JSON.stringify({ tags: p.tags ?? [] }), JSON.stringify(p.content), at, at]);
      for (const [i, [date, moment, recipe, people]] of meals.entries()) {
        await db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [`m${i}`, space, 'type.meal', '', JSON.stringify({ date, moment, dish: recipe, ...(people ? { people } : {}) }), at, at]);
        await db.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [`l${i}`, space, `m${i}`, `r-${recipe}`, 'relation.cooks', at]);
      }
    },
    { pages: recipes.map((r) => ({ ...r, content: contentOf(r) })), meals },
  );
  await look(page, 'Menu');
  await expect(menu(page)).toBeVisible();
}
const menu = (page: Page) => page.getByTestId('menu-view');
const slot = (page: Page, key: string) => menu(page).locator(`[data-slot="${key}"]`);
const courses = async (page: Page) => {
  await menu(page).getByRole('radio', { name: 'Courses' }).click();
  await expect(page.getByTestId('courses')).toBeVisible();
};
const line = (page: Page, name: string) => page.getByTestId('course').filter({ has: page.getByRole('checkbox', { name: new RegExp(`^${name}(,|$)`) }) });
const more = (page: Page, name: string) => page.getByRole('button', { name: `Plus sur « ${name} »` }).click();
const undo = (page: Page) => page.getByRole('button', { name: 'Annuler', exact: true }).click();
async function drag(page: Page, from: ReturnType<Page['locator']>, to: ReturnType<Page['locator']>) {
  const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!];
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + 30, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}

test('a day is touched, a recipe is chosen, and the meal is in the calendar too', async ({ page }) => {
  await open(page, [SOUP, CURRY]);
  await expect(menu(page).getByRole('heading', { level: 2 })).toHaveText('28 décembre – 3 janvier');
  await menu(page).getByRole('button', { name: 'Ajouter un repas : mercredi 30 décembre, soir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mercredi 30 décembre, soir' });
  await dialog.getByRole('button', { name: 'hiver' }).click();
  await expect(dialog.getByRole('option', { name: /Curry/ })).toHaveCount(0);
  await dialog.getByRole('option', { name: /Soupe/ }).click();
  await expect(slot(page, '2026-12-30 evening')).toContainText('Soupe');

  // A few words are enough: no recipe.
  await menu(page).getByRole('button', { name: 'Ajouter un repas : mardi 29 décembre, midi' }).click();
  await page.getByRole('dialog').getByRole('combobox').fill('Restes');
  await page.getByRole('option', { name: '« Restes », sans recette' }).click();
  await expect(slot(page, '2026-12-29 noon')).toContainText('Restes');

  // The page is the same one, and coming back finds the menu again.
  await slot(page, '2026-12-30 evening').getByRole('button', { name: /^Soupe/ }).click();
  await page.getByRole('menuitem', { name: 'Ouvrir la recette' }).or(page.getByTestId('meal-panel').getByText('Ouvrir la recette')).first().click();
  await expect(page.getByTestId('sheet-screen')).toContainText('20 cl de crème');
  await page.getByTestId('sheet-screen').getByRole('button', { name: 'Retour' }).click();
  await expect(menu(page)).toBeVisible();

  await look(page, 'Calendrier');
  await expect(page.getByTestId('calendar-view')).toContainText('Soupe');
  await expect(page.getByTestId('calendar-view')).toContainText('Restes');
});

test('recipes and meals are dragged from day to day, a past week is taken again, and all of it undone', async ({ page }) => {
  await open(page, [SOUP, CURRY], [['2026-12-15', 'evening', 'Curry', 2], ['2026-12-17', 'noon', 'Soupe', 2]]);
  await drag(page, page.getByTestId('shelf').getByTestId('recipe').filter({ hasText: 'Soupe' }), slot(page, '2026-12-31 noon'));
  await expect(slot(page, '2026-12-31 noon')).toContainText('Soupe');
  await drag(page, slot(page, '2026-12-31 noon').getByTestId('meal'), slot(page, '2027-01-02 evening'));
  await expect(slot(page, '2027-01-02 evening')).toContainText('Soupe');
  await expect(slot(page, '2026-12-31 noon').getByTestId('meal')).toHaveCount(0);
  await undo(page);
  await expect(slot(page, '2026-12-31 noon')).toContainText('Soupe');

  await menu(page).getByRole('button', { name: 'Reprendre une semaine' }).click();
  await page.getByRole('menuitem', { name: /14 – 20 décembre/ }).click();
  await expect(slot(page, '2026-12-29 evening')).toContainText('Curry');
  // There was a meal there: it stays, alone.
  await expect(slot(page, '2026-12-31 noon').getByTestId('meal')).toHaveCount(1);
  await expect(page.getByText('1 repas repris de la semaine du 14 décembre.')).toBeVisible();
  await undo(page);
  await expect(menu(page).getByTestId('meal')).toHaveCount(1);

  await menu(page).getByRole('button', { name: 'Semaine d’avant' }).click();
  await menu(page).getByRole('button', { name: 'Semaine d’avant' }).click();
  await expect(slot(page, '2026-12-15 evening')).toContainText('Curry');
  await menu(page).getByRole('button', { name: 'Cette semaine' }).click();
  await expect(menu(page)).toHaveAttribute('data-week', '2026-12-28');
});

test('what to buy is added up for how many one is, and what is ticked stays so when the menu changes', async ({ page }) => {
  await open(page, [SOUP, CURRY], [['2026-12-29', 'evening', 'Soupe', 4], ['2026-12-30', 'evening', 'Curry', 8]]);
  await courses(page);
  await expect(line(page, 'oignons')).toContainText('4');
  await expect(line(page, 'oignons')).toContainText('Soupe, Curry');
  await expect(line(page, 'lentilles')).toContainText('600 g');
  await expect(line(page, 'citron')).toContainText('1');
  await expect(page.getByTestId('courses')).not.toContainText('cuisson');

  await line(page, 'lentilles').getByRole('checkbox').click();
  await line(page, 'oignons').getByRole('checkbox').click();
  await expect(page.getByRole('status', { name: /^2 sur/ })).toBeVisible();
  // Two more to eat the curry: there are lentils and onions to take again, and it says how many there were.
  await menu(page).getByRole('radio', { name: 'Menu' }).click();
  await slot(page, '2026-12-30 evening').getByRole('button', { name: /^Curry/ }).click();
  const people = page.getByTestId('meal-panel').getByRole('group', { name: 'Nombre de personnes' });
  await people.getByRole('button', { name: 'Une personne de plus' }).click();
  await people.getByRole('button', { name: 'Une personne de plus' }).click();
  await expect(people).toContainText('10');
  await page.keyboard.press('Escape');
  await courses(page);
  await expect(line(page, 'lentilles')).toContainText('750 g');
  await expect(line(page, 'lentilles')).toContainText(/Tu en as pris 600\sg/);
  // Fewer: it is still taken.
  await menu(page).getByRole('radio', { name: 'Menu' }).click();
  await slot(page, '2026-12-30 evening').getByRole('button', { name: /^Curry/ }).click();
  for (let i = 0; i < 5; i++) await people.getByRole('button', { name: 'Une personne de moins' }).click();
  await expect(people).toContainText('5');
  await page.keyboard.press('Escape');
  await courses(page);
  await expect(line(page, 'lentilles').getByRole('checkbox')).toBeChecked();
  await expect(line(page, 'oignons').getByRole('checkbox')).toBeChecked();

  // What someone else ticks at the same time is a row of its own: both are there.
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: Db }).alveaTestDb;
    const [mine] = await db.getAll<Record<string, string>>("SELECT * FROM view_items WHERE object_id LIKE 'courses:%lentille%'");
    const theirs = mine!.object_id!.replace(/lentilles?~g$/, 'creme~ml');
    await db.execute('INSERT INTO view_items (id, space_id, view_id, object_id, layout) VALUES (?, ?, ?, ?, ?)', [`${mine!.view_id}.${theirs}`, mine!.space_id, mine!.view_id, theirs, mine!.layout]);
  });
  await expect(line(page, 'crème').getByRole('checkbox')).toBeChecked();
  await expect(line(page, 'lentilles').getByRole('checkbox')).toBeChecked();
});

test('one adds, puts away, moves to another aisle for good, and undoes', async ({ page }) => {
  await open(page, [SOUP], [['2026-12-29', 'evening', 'Soupe', 4]]);
  await courses(page);
  await page.getByRole('textbox', { name: 'Ajouter aux courses' }).fill('éponges');
  await page.keyboard.press('Enter');
  await expect(line(page, 'éponges')).toContainText('Ajouté à la main');
  await expect(page.getByRole('region', { name: 'Maison' })).toContainText(/éponges/i);

  await more(page, 'crème');
  await page.getByText('J’en ai déjà').click();
  await expect(line(page, 'crème')).toHaveCount(0);
  await page.getByRole('button', { name: /Déjà à la maison/ }).click();
  await page.getByRole('button', { name: 'Remettre « crème » dans les courses' }).click();
  await expect(line(page, 'crème')).toBeVisible();

  const drinks = page.getByRole('region', { name: 'Boissons' });
  await expect(drinks).toHaveCount(0);
  await more(page, 'citron');
  await page.getByRole('menuitem', { name: /Rayon/ }).or(page.getByRole('button', { name: /^Rayon/ })).first().click();
  await page.getByRole('option', { name: 'Boissons' }).click();
  await expect(drinks).toContainText(/citron/i);
  await more(page, 'éponges');
  await page.getByText('Retirer des courses').click();
  await expect(line(page, 'éponges')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(line(page, 'éponges')).toBeVisible();

  // Next week: the lemon is still with the drinks, and the sponges follow until one has them.
  await menu(page).getByRole('radio', { name: 'Menu' }).click();
  await menu(page).getByRole('button', { name: 'Semaine d’après' }).click();
  await menu(page).getByRole('button', { name: 'Ajouter un repas : lundi 4 janvier, midi' }).click();
  await page.getByRole('dialog').getByRole('option', { name: /Soupe/ }).click();
  await courses(page);
  await expect(drinks).toContainText(/citron/i);
  await line(page, 'éponges').getByRole('checkbox').click();
  await expect(line(page, 'éponges').getByRole('checkbox')).toBeChecked();
  await menu(page).getByRole('button', { name: 'Semaine d’après' }).click();
  await expect(page.getByText('Rien à acheter')).toBeVisible();
  await page.reload();
  await expect(menu(page)).toHaveAttribute('data-face', 'courses');
  await expect(line(page, 'crème')).toBeVisible();
});

test('what a recipe does not say is asked for, never made up', async ({ page }) => {
  await open(page, [{ title: 'Blanquette' }, { title: 'Papillotes', items: ['2 citrons'] }], [['2026-12-29', 'evening', 'Blanquette', 6], ['2026-12-30', 'evening', 'Papillotes', 4]]);
  await courses(page);
  const said = page.getByRole('list', { name: 'À savoir' });
  await expect(said).toContainText('Les ingrédients de Blanquette ne sont écrits nulle part.');
  await said.getByRole('button', { name: 'Les écrire' }).click();
  const dialog = page.getByRole('dialog', { name: 'Blanquette' });
  await dialog.getByRole('textbox').fill('1 kg de veau\n4 carottes');
  await expect(dialog).toContainText(/Compris : veau 1\skg, carottes 4/);
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(line(page, 'veau')).toContainText(/1\skg/);

  // For how many is not known: as it is written, until one says so.
  await expect(line(page, 'citrons')).toContainText('2');
  await said.getByRole('listitem').filter({ hasText: 'Papillotes' }).getByRole('button', { name: 'Une personne de plus' }).click();
  await expect(said.getByText('Papillotes')).toHaveCount(0);
  await expect(line(page, 'citrons')).toContainText('2');
  await menu(page).getByRole('radio', { name: 'Menu' }).click();
  await slot(page, '2026-12-30 evening').getByRole('button', { name: /^Papillotes/ }).click();
  await expect(page.getByTestId('meal-panel').getByRole('group', { name: 'Pour combien est la recette' })).toContainText('4');
});

test('an idea is something one has not had for long, and a meal is made from anywhere', async ({ page }) => {
  await open(page, [SOUP, CURRY], [['2026-12-28', 'evening', 'Curry', 2], ['2026-10-01', 'evening', 'Soupe', 2]]);
  await expect(page.getByTestId('recipe').filter({ hasText: 'Soupe' })).toContainText(/2 mois/);
  await page.getByTestId('shelf').getByRole('button', { name: 'Une idée ?' }).click();
  await expect(page.getByTestId('idea')).toContainText('Soupe');
  await expect(page.getByTestId('idea')).toContainText(/2 mois/);
  await look(page, 'Liste');
  await make(page, 'Repas');
  const dialog = page.getByRole('dialog', { name: 'Un repas' });
  await dialog.getByRole('option', { name: /Curry/ }).click();
  await look(page, 'Menu');
  await expect(slot(page, '2026-12-29 evening')).toContainText('Curry');
});

test('on a phone, one day is under the other and today comes first', async ({ page }) => {
  await open(page, [SOUP], [['2026-12-29', 'evening', 'Soupe', 4]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('menu-week')).toHaveAttribute('data-laid', 'stack');
  await expect(menu(page).getByRole('region', { name: 'Mardi 29' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Moved without dragging.
  await slot(page, '2026-12-29 evening').getByRole('button', { name: /^Soupe/ }).click();
  await page.getByTestId('meal-panel').getByRole('radio', { name: 'Midi' }).click();
  await expect(slot(page, '2026-12-29 noon')).toContainText('Soupe');
  await courses(page);
  await expect(line(page, 'crème')).toBeVisible();
});
