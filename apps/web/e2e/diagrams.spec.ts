import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.setTimeout(120_000);

const editor = (page: Page) => page.getByTestId('page-editor');
const drawing = (page: Page) => page.getByTestId('diagram-page').getByTestId('diagram');
/** The words a drawing holds. */
const words = (page: Page, selector: string) => page.locator(selector).first().evaluate((img: HTMLImageElement) => decodeURIComponent(img.src));

async function palette(page: Page, query: string, option: string | RegExp) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(query);
  await page.getByRole('option', { name: option }).first().click();
}
async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
}

test('writes a diagram, sees it drawn, and finds it again without network', async ({ page, context }) => {
  const outside: string[] = [];
  page.on('request', (r) => !/^(http:\/\/localhost|data:|blob:)/.test(r.url()) && outside.push(r.url()));
  await start(page);
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).active)), { timeout: 60_000 }).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  // The engine itself was never opened: it comes from what the first visit kept.
  await context.setOffline(true);

  await palette(page, 'nouveau diagramme', 'Nouveau diagramme');
  await page.getByLabel('Titre de la page').fill('Classes du jeu');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Classes', exact: true }).click();
  await expect(drawing(page)).toBeVisible({ timeout: 30_000 });
  const text = page.getByLabel('Texte du diagramme');
  const source = await text.inputValue();
  await text.fill(source.replaceAll('Ennemi', 'Gardien'));
  await expect.poll(() => words(page, '[data-testid=diagram-page] [data-testid=diagram]')).toContain('Gardien');

  // A mistake is said on its line, and leads to it; the last drawing stays.
  await text.fill(source.replace('Joueur o-- Arme', 'Joueur o-- Arme {{'));
  const error = page.getByRole('alert').getByRole('button', { name: 'Ligne 12 : cette ligne n’est pas comprise.' });
  await expect(error).toBeVisible();
  await expect(drawing(page)).toBeVisible();
  await error.click();
  await expect.poll(() => text.evaluate((t: HTMLTextAreaElement) => t.value.slice(t.selectionStart, t.selectionEnd))).toBe('Joueur o-- Arme {{');
  await text.fill(`${source}\n@startmindmap\n* Carte\n@endmindmap`);
  await page.getByRole('tab', { name: '2' }).click();
  await expect.poll(() => words(page, '[data-testid=diagram-page] [data-testid=diagram]')).toContain('Carte');

  // As an image, for elsewhere.
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger en PNG' }).click()]);
  expect(png.suggestedFilename()).toBe('Classes du jeu.png');
  expect(readFileSync(await png.path()).subarray(1, 4).toString()).toBe('PNG');

  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await palette(page, 'Classes du jeu', /^Classes du jeu/);
  await expect(text).toHaveValue(/@startmindmap/);
  await expect(page.getByTestId('context-panel')).toContainText('Diagramme modifié');
  // Its picture is on its card.
  await page.getByRole('button', { name: 'Retour' }).click();
  await page.getByRole('button', { name: 'Canvas', exact: true }).click();
  await expect(page.getByTestId('canvas-card').filter({ hasText: 'Classes du jeu' }).getByTestId('diagram')).toBeVisible();
  expect(outside).toEqual([]);
});

test('a page draws its PlantUML blocks, and gives the text back to who clicks', async ({ page }) => {
  await start(page);
  await palette(page, 'nouveau document', 'Nouveau document');
  await editor(page).locator('.bn-editor').click();
  await page.keyboard.type('Avant');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/plantuml');
  await page.getByRole('option', { name: /Diagramme PlantUML/ }).or(page.locator('.bn-suggestion-menu-item', { hasText: 'Diagramme PlantUML' })).first().click();
  const figure = editor(page).getByRole('button', { name: 'Modifier le diagramme' });
  const code = editor(page).locator('.puml-code');
  await expect(figure.locator('img')).toBeVisible({ timeout: 30_000 });
  await expect(code).toHaveAttribute('data-editing', '');

  // Somewhere else, only the drawing is left.
  await editor(page).getByText('Avant').click();
  await expect(code).not.toHaveAttribute('data-editing', '');
  await expect.poll(async () => (await code.boundingBox())?.height ?? 0).toBeLessThan(2);
  await figure.click();
  await expect(code).toHaveAttribute('data-editing', '');
  await expect(editor(page).getByText('Menu --> Jeu : Jouer')).toBeVisible();

  // A mistake shows the text again, wherever one is.
  await page.keyboard.press('Control+End');
  await editor(page).getByText('Menu --> Jeu : Jouer').click();
  await page.keyboard.press('End');
  await page.keyboard.type('\n{{{');
  await expect(figure).toContainText(/Ligne \d/);
  await editor(page).getByText('Avant').click();
  await expect(editor(page).getByText('{{{')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(figure).not.toContainText('Ligne');

  // Both themes draw it in their colours.
  const before = await words(page, '.puml-figure img');
  await palette(page, 'thème miel', /Miel brut/);
  await expect.poll(() => words(page, '.puml-figure img')).not.toBe(before);
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await palette(page, 'Sans titre Document', /^Sans titre/);
  await expect(figure.locator('img')).toBeVisible({ timeout: 30_000 });
});

test('a .puml file is drawn, and becomes a diagram one can change', async ({ page }) => {
  await start(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), palette(page, 'ajouter fichiers', 'Ajouter des fichiers')]);
  // C4 comes with the app; what a drawing links to never runs.
  await chooser.setFiles({ name: 'systeme.puml', mimeType: '', buffer: Buffer.from('@startuml\n!include <C4/C4_Context>\nPerson(joueur, "Joueuse")\nSystem(jeu, "Le jeu", $link="javascript:alert(1)")\nRel(joueur, jeu, "joue")\n@enduml') });
  const preview = page.getByTestId('file-preview');
  await expect(preview.getByTestId('diagram')).toBeVisible({ timeout: 30_000 });
  expect(await words(page, '[data-testid=file-preview] [data-testid=diagram]')).toContain('Joueuse');
  await preview.getByRole('button', { name: 'En faire un diagramme modifiable' }).click();
  await expect(page.getByLabel('Titre de la page')).toHaveValue('systeme');
  await expect(page.getByLabel('Texte du diagramme')).toHaveValue(/Joueuse/);
  await expect(drawing(page)).toBeVisible();
  // A library that is not there is said, not waited for.
  await page.getByLabel('Texte du diagramme').fill('@startuml\n!include <tupadr3/common>\nA -> B\n@enduml');
  await expect(page.getByRole('alert')).toContainText('Ligne 2');
});
