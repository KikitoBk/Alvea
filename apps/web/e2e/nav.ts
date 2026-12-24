import { expect, type Page } from '@playwright/test';

export const dock = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
export const alveole = (page: Page, name: string | RegExp) => page.getByTestId('alveole').filter({ hasText: name }).first();
/** The ways every alvéole has (decision 0045). */
export const views = (page: Page) => page.getByRole('navigation', { name: 'Vues' });

/** Another way to look at where one is: a tab, or a line of the list on a phone. */
export async function look(page: Page, way: string) {
  const list = page.getByRole('button', { name: 'Vues', exact: true });
  await expect(views(page).or(list)).toBeVisible();
  if (await list.isVisible()) {
    await list.click();
    await page.getByRole('menu', { name: 'Vues' }).getByText(way, { exact: true }).click();
  } else await views(page).getByRole('button', { name: way, exact: true }).click();
}
export async function looking(page: Page, way: string) {
  const list = page.getByRole('button', { name: 'Vues', exact: true });
  await expect(views(page).or(list)).toBeVisible();
  if (await list.isVisible()) await expect(list).toHaveText(way);
  else await expect(views(page).getByRole('button', { name: way, exact: true })).toHaveAttribute('aria-current', 'page');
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
  // From the views, the comb leads to other views (decision 0041).
  await expect(dock(page)).toBeVisible();
  await look(page, 'Alvéoles');
  if (name === 'Personnel' || name === 'Accueil') await dock(page).getByRole('button', { name, exact: true }).click();
  else {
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
