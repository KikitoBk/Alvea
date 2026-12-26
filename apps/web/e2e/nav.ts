import { expect, type Page } from '@playwright/test';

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
    return page.getByRole('menu', { name: ADD }).getByText(way, { exact: true }).click();
  }
  // Nothing there yet, so no tabs.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(`Vue : ${way}`);
  await page.getByRole('option', { name: `Vue : ${way}` }).click();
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
  const item = menu.getByRole('menuitem', typeof what === 'string' ? { name: what, exact: true } : { name: what }).first();
  if (!(await item.isVisible())) await menu.getByRole('menuitem', { name: 'Tout le reste' }).click();
  await item.click();
}
/** The filters, the sort, the columns of the view that is open. */
export async function setView(page: Page) {
  const list = page.getByRole('button', { name: 'Vues', exact: true });
  await ((await list.isVisible()) ? list : page.getByRole('button', { name: ADD, exact: true })).click();
  await page.getByRole('menuitem', { name: /^Régler cette vue/ }).click();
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
