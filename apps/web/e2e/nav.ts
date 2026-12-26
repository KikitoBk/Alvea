import { expect, type Locator, type Page } from '@playwright/test';

export const dock = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
export const alveole = (page: Page, name: string | RegExp) => page.getByTestId('alveole').filter({ hasText: name }).first();
/** The ways every alvéole has (decision 0045). */
export const views = (page: Page) => page.getByRole('navigation', { name: 'Vues' });

const ADD = 'Options des vues';
/**
 * Another way to look at where one is: a tab, one of those behind the dots (which
 * then has its tab), or a line of the list on a phone (decision 0049).
 */
export async function look(page: Page, way: string) {
  const list = page.getByRole('button', { name: 'Vues', exact: true });
  const tab = views(page).getByRole('button', { name: way, exact: true });
  // The tabs follow from what is there: a moment for it to be read.
  await expect(tab.or(list)).toBeVisible({ timeout: 600 }).catch(() => {});
  if (await tab.isVisible()) return tab.click();
  if (await list.isVisible()) {
    await list.click();
    return page.getByRole('menu', { name: 'Vues' }).getByText(way, { exact: true }).click();
  }
  const add = page.getByRole('button', { name: ADD, exact: true });
  if (await add.isVisible()) {
    await add.click();
    const line = page.getByRole('menu', { name: ADD }).getByText(way, { exact: true });
    if (await line.isVisible()) return line.click();
    await page.keyboard.press('Escape');
  }
  // Nothing for it there yet.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(`Vue : ${way}`);
  await page.getByRole('option', { name: `Vue : ${way}` }).click();
}
/** The Home is there, with its two alvéoles and those behind them. */
export async function atHome(page: Page) {
  for (const name of ['Personnel', 'Partagé']) await expect(alveole(page, name)).toBeVisible();
}
export async function looking(page: Page, way: string) {
  const list = page.getByRole('button', { name: 'Vues', exact: true });
  await expect(views(page).or(list)).toBeVisible();
  if (await list.isVisible()) await expect(list).toContainText(way);
  else await expect(views(page).getByRole('button', { name: way, exact: true })).toHaveAttribute('aria-current', 'page');
}
/** The dialog that makes an alvéole, from anywhere. */
export async function newPlace(page: Page) {
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Alvéole', exact: true }).click();
  return page.getByRole('dialog', { name: 'Nouvelle alvéole' });
}
/** Something from the Créer menu, wherever it is in it. */
export async function make(page: Page, what: string | RegExp) {
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  const menu = page.getByRole('menu', { name: 'Créer' });
  // First of all, what one makes there: it says so.
  const item = menu.getByRole('menuitem', { name: typeof what === 'string' ? new RegExp(`^${what}( ce qu’on fait ici)?$`) : what }).first();
  if (!(await item.isVisible())) await menu.getByRole('menuitem', { name: 'Tout le reste' }).click();
  await item.click();
}
/** The filters, the sort, the columns of the view that is open. */
export async function setView(page: Page) {
  const list = page.getByRole('button', { name: 'Vues', exact: true });
  await ((await list.isVisible()) ? list : page.getByRole('button', { name: ADD, exact: true })).click();
  await page.getByRole('menuitem', { name: /^Régler cette vue/ }).click();
}
/** One of the lines behind the dots: a view of one's own, kept among the tabs, taken away from them. */
export async function viewMenu(page: Page, what: string | RegExp) {
  await page.getByRole('button', { name: ADD, exact: true }).click();
  await page.getByRole('menu', { name: ADD }).getByRole('menuitem', { name: what }).click();
}
/** A view of one's own, with its settings open. */
export const newView = (page: Page) => viewMenu(page, /^Une vue à toi/);
/** What goes with the page that is open: its properties, its relations, its history. A text opens without. */
export async function details(page: Page) {
  const button = page.getByRole('main').getByRole('button', { name: 'Détails', exact: true });
  await expect(button).toBeVisible();
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
}
/** What is about the app: the last cell of the comb. */
export async function inApp(page: Page, what: string | RegExp, role: 'menuitem' | 'menuitemradio' = 'menuitem') {
  await dock(page).getByRole('button', { name: 'L’app', exact: true }).click();
  await page.getByRole('menu', { name: 'L’app' }).getByRole(role, { name: what }).click();
}
/** The settings of the alvéole one is in, wherever one looks at it from. */
export async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
}
/** Only one kind of what is there: the tasks, the games. */
export async function only(page: Page, kind: string) {
  const chip = page.getByRole('group', { name: 'Montrer' }).getByRole('button', { name: kind, exact: true });
  if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
}
export async function tasks(page: Page) {
  await look(page, 'Tableau');
  await only(page, 'Tâches');
}

/** Into an alvéole of the starter content, going through (decision 0038). */
export async function goInto(page: Page, name: string) {
  // From a view one chose, the comb leads to the same one elsewhere (decision 0041): from the alvéoles of the Home, each opens its own way.
  await dock(page).getByRole('button', { name: 'Accueil', exact: true }).click();
  await look(page, 'Alvéoles');
  if (name === 'Personnel') await dock(page).getByRole('button', { name, exact: true }).click();
  else if (name !== 'Accueil') {
    await dock(page).getByRole('button', { name: 'Partagé', exact: true }).click();
    await alveole(page, name).click();
  }
  await expect(page.getByRole('heading', { name, level: 1 })).toBeAttached();
}

/** All that is in it, in a table. */
export async function enter(page: Page, name: string) {
  await goInto(page, name);
  await look(page, 'Tableau');
}

/** Puts tags on what `scope` shows, one after the other as one types them. */
export async function addTags(scope: Locator, ...tags: string[]) {
  const page = scope.page();
  await scope.getByRole('button', { name: 'Ajouter un tag' }).click();
  for (const tag of tags) {
    await page.getByRole('combobox', { name: 'Chercher ou écrire un tag' }).fill(tag);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Escape');
}
/** The alvéole a thing is in, as its panel says it. */
export const isIn = (scope: Locator | Page, name: string) => scope.getByRole('button', { name: new RegExp(`^Dans ${name}.* : changer d’alvéole$`) });
