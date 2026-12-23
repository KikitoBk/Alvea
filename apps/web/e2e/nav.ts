import { expect, type Page } from '@playwright/test';

export const dock = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
export const alveole = (page: Page, name: string | RegExp) => page.getByTestId('alveole').filter({ hasText: name }).first();
export const overview = (page: Page) => page.getByRole('button', { name: 'Vue d’ensemble', exact: true }).click();

/** Into an alvéole of the starter content, going through (decision 0038). */
export async function goInto(page: Page, name: string) {
  // From the views, the comb leads to other views (decision 0041).
  await expect(dock(page)).toBeVisible();
  const through = page.getByRole('button', { name: 'Alvéoles', exact: true });
  if (await through.isVisible()) await through.click();
  if (name === 'Personnel' || name === 'Accueil') await dock(page).getByRole('button', { name, exact: true }).click();
  else {
    await dock(page).getByRole('button', { name: 'Partagé', exact: true }).click();
    await alveole(page, name).click();
  }
  await expect(page.getByRole('heading', { name, level: 1 })).toBeAttached();
}

/** Its views: everything at once. */
export async function enter(page: Page, name: string) {
  await goInto(page, name);
  await overview(page);
}
