import { expect, test } from '@playwright/test';
import { details } from './nav';

test('writing a page with an @mention links the two objects', async ({ page }) => {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();

  // Documents open on their page from search.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Spécification');
  await page.getByRole('option', { name: /^Spécification v2/ }).click();
  const editor = page.getByTestId('page-editor');
  await expect(editor).toBeVisible();

  await page.keyboard.type('Le graphe vient de ');
  await page.keyboard.type('@graphe des rel');
  await page.getByRole('option', { name: /Graphe des relations/ }).first().click();
  await page.keyboard.type('et du canvas.');
  await expect(editor.locator('.mention-chip')).toHaveText('@Graphe des relations');

  // The mention is a real relation, with its line in the history.
  await details(page);
  const relations = page.getByTestId('relations');
  await expect(relations).toContainText(/mentionne(?!é)/i);
  await expect(relations).toContainText('Graphe des relations');
  await expect(page.getByTestId('activity')).toContainText('Page modifiée');

  // The mentioned object lists the page; opening it goes back.
  await editor.locator('.mention-chip').click();
  await page.getByTestId('page-section').getByRole('button').click();
  await expect(page.getByTestId('page-view')).toContainText('Mentionné dans');
  await page.getByTestId('page-view').getByRole('button', { name: 'Spécification v2' }).click();

  // Saved: still there after a reload.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByTestId('sync-badge')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Spécification');
  await page.getByRole('option', { name: /^Spécification v2/ }).click();
  await expect(page.getByTestId('page-editor')).toContainText('Le graphe vient de @Graphe des relations et du canvas.');

  // Removing the mention removes the relation.
  await page.getByTestId('page-editor').locator('.mention-chip').click();
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('relations')).not.toContainText(/mentionne(?!é)/i);
});
