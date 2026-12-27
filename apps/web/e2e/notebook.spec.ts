import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { addElement, readSheet, writeSheet } from '../../../packages/model/src/sheet-doc';
import { fakeBackend, signIn } from './fake-backend';
import { accountStorage, fileRepository, forgetBytes } from './fake-files';
import { alveole, dock, goInto, look, openSettings, newPlace } from './nav';

/** Notebooks (decision 0048). */

const screen = (page: Page) => page.getByTestId('sheet-screen');
const on = (page: Page, kind: string) => screen(page).locator(`[data-kind="${kind}"]`);
const leaves = (page: Page) => page.getByTestId('leaf');

async function notebook(page: Page) {
  await page.goto('/');
  await goInto(page, 'Personnel');
  await look(page, 'Pages');
}
async function make(page: Page, template: string, title: string) {
  const choice = page.getByRole('button', { name: template, exact: true });
  const add = page.getByTestId('notebook-view').getByRole('button', { name: 'Page', exact: true });
  // Offered at once by an empty notebook.
  await expect(choice.or(add)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await choice.click();
  await expect(screen(page)).toHaveAttribute('data-mode', 'edit');
  if (title) {
    const words = on(page, 'text').filter({ hasText: 'Titre' });
    await words.click();
    await words.click();
    await page.keyboard.type(title);
    await page.keyboard.press('Escape');
  }
}
const back = (page: Page) => screen(page).getByRole('button', { name: 'Retour' }).click();

test('a recipe is written on its page, kept, read and found', async ({ page }) => {
  await notebook(page);
  await make(page, 'Recette', 'Soupe au pistou');
  const list = on(page, 'checklist').first();
  await list.click();
  await list.click();
  await page.keyboard.type('Haricots blancs');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Basilic frais');
  await page.keyboard.press('Escape');
  await back(page);
  await expect(leaves(page)).toHaveCount(1);
  await expect(leaves(page)).toContainText('Basilic frais');

  await page.reload();
  await page.getByRole('button', { name: 'Page 1, Soupe au pistou' }).click();
  await expect(screen(page)).toHaveAttribute('data-mode', 'read');
  await screen(page).getByRole('checkbox', { name: 'Haricots blancs' }).click();
  await expect(screen(page).getByRole('checkbox', { name: 'Haricots blancs' })).toBeChecked();
  await screen(page).getByRole('button', { name: 'Tout décocher' }).click();
  await expect(screen(page).getByRole('checkbox', { name: 'Haricots blancs' })).not.toBeChecked();
  await back(page);

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('basilic');
  await expect(page.getByRole('option', { name: /Soupe au pistou/ })).toBeVisible();
});

test('one writes where one touches, line after line, and the search opens the page on the word', async ({ page }) => {
  await notebook(page);
  await make(page, 'Page blanche', '');
  // A list just laid: each line after the other.
  await screen(page).getByRole('button', { name: 'Liste', exact: true }).click();
  for (const [i, line] of ['Farine', 'Ail', 'Œufs'].entries()) {
    if (i > 0) await page.keyboard.press('Enter');
    await page.keyboard.type(line, { delay: 15 });
  }
  const lines = on(page, 'checklist').locator('[data-item]');
  await expect(lines).toHaveText(['Farine', 'Ail', 'Œufs']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // A note is written wherever one touches it, and does not come over the list.
  await screen(page).getByRole('button', { name: 'Note', exact: true }).click();
  const note = on(page, 'note');
  await note.click();
  await page.keyboard.type('Demander à Mamie');
  await expect(note).toContainText('Demander à Mamie');
  const [a, b] = [(await note.boundingBox())!, (await on(page, 'checklist').boundingBox())!];
  expect(a.y >= b.y + b.height || a.y + a.height <= b.y || a.x >= b.x + b.width || a.x + a.width <= b.x).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Touched twice, the line one touched is the one that is written.
  await lines.nth(1).getByText('Ail').click();
  await lines.nth(1).getByText('Ail').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' rose');
  await expect(lines).toHaveText(['Farine', 'Ail rose', 'Œufs']);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  await back(page);

  // Found by any of its words, short ones too, and lit where they are.
  const lit = () => page.evaluate(() => [...(CSS.highlights.get('alvea-found') ?? [])].map((r) => (r as Range).toString()));
  for (const [asked, words] of [['mamie', ['Mamie']], ['ail', ['Ail']], ['oeuf farine', ['Farine', 'Œufs']]] as const) {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill(asked);
    // Before what one could do that only begins the same.
    const first = page.getByRole('option').first();
    await expect(first).toHaveAccessibleName(/^Sans titre/);
    await first.click();
    await expect(screen(page)).toHaveAttribute('data-mode', 'read');
    await expect.poll(lit).toEqual(words);
    await back(page);
    await expect.poll(lit).toEqual([]);
  }
});

test('what is on a page is carried, doubled, taken off, and one can go back', async ({ page }) => {
  await notebook(page);
  await make(page, 'Page blanche', '');
  await screen(page).getByRole('button', { name: 'Forme', exact: true }).click();
  const shape = on(page, 'shape');
  await expect(shape).toHaveCount(1);
  const from = (await shape.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 60, from.y + from.height / 2 + 90, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await shape.boundingBox())!.y - from.y).toBeGreaterThan(80);

  // Pulled by a corner, it grows from the other one.
  const at = (await shape.boundingBox())!;
  await page.mouse.move(at.x + at.width, at.y + at.height);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width + 50, at.y + at.height + 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await shape.boundingBox())!.width - at.width).toBeGreaterThan(40);
  expect(Math.abs((await shape.boundingBox())!.x - at.x)).toBeLessThan(1);

  await screen(page).getByRole('button', { name: 'Dupliquer' }).click();
  await expect(shape).toHaveCount(2);
  await screen(page).getByRole('button', { name: 'Supprimer' }).click();
  await expect(shape).toHaveCount(1);
  await screen(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(shape).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(shape).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Math.abs((await shape.boundingBox())!.width - at.width)).toBeLessThan(1);
});

test('pages take the order one gives them, of this notebook, and tags keep some', async ({ page }) => {
  await notebook(page);
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: { get<T>(sql: string): Promise<T>; execute(sql: string, args?: unknown[]): Promise<unknown> } }).alveaTestDb;
    const { id: space } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE kind = 'personal' LIMIT 1");
    for (const [i, [title, tag]] of [['Une', 'Dessert'], ['Deux', 'Soupe'], ['Trois', 'Dessert']].entries())
      await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at) VALUES (?, ?, 'type.sheet', ?, ?, NULL, ?, ?)", [crypto.randomUUID(), space, title, JSON.stringify({ tags: [tag] }), `2026-01-0${i + 1}T00:00:00.000Z`, `2026-01-0${i + 1}T00:00:00.000Z`]);
  });
  const order = () => leaves(page).evaluateAll((all) => all.map((l) => l.querySelector('button')!.getAttribute('aria-label')!.split(', ')[1]));
  await expect.poll(order).toEqual(['Une', 'Deux', 'Trois']);
  const [a, c] = [(await leaves(page).nth(0).boundingBox())!, (await leaves(page).nth(2).boundingBox())!];
  await page.mouse.move(c.x + 40, c.y + 60);
  await page.mouse.down();
  await page.mouse.move(c.x + 20, c.y + 70, { steps: 4 });
  await page.mouse.move(a.x + 50, a.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect.poll(order).toEqual(['Trois', 'Une', 'Deux']);
  await page.reload();
  await expect.poll(order).toEqual(['Trois', 'Une', 'Deux']);

  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'Dessert' }).click();
  await expect.poll(order).toEqual(['Trois', 'Une']);
  // One reads those one kept to.
  await page.getByTestId('notebook-view').getByRole('button', { name: 'Lire' }).click();
  await expect(screen(page)).toContainText('1 sur 2');
  await page.keyboard.press('ArrowRight');
  await expect(screen(page)).toContainText('2 sur 2');
  await expect(screen(page)).toHaveAttribute('aria-label', 'Une');

  // Turned by hand: let go too early it falls back, taken further it goes over.
  const strips = page.getByTestId('sheet-turning').locator('.sheet-strip');
  await expect(strips).toHaveCount(0);
  const stage = (await page.getByTestId('sheet-stage').boundingBox())!;
  const [x, y] = [stage.x + stage.width / 2, stage.y + stage.height / 2];
  const pull = async (dx: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 6 });
    await expect(strips.first()).toBeAttached();
    // Held still: it is not thrown.
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect(strips).toHaveCount(0);
  };
  await pull(40);
  await expect(screen(page)).toContainText('2 sur 2');
  await pull(330);
  await expect(screen(page)).toContainText('1 sur 2');
  await expect(screen(page)).toHaveAttribute('aria-label', 'Trois');
  // Two in a hurry: the first lands, the second goes.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(strips).toHaveCount(0);
  await expect(screen(page)).toContainText('1 sur 2');
  // Whoever asks their device for less movement sees the next page at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowRight');
  await expect(screen(page)).toContainText('2 sur 2');
  await expect(strips).toHaveCount(0);

  // The page one turned to goes to the trash: one is at the one that is left, not at what is gone.
  await expect(screen(page)).toHaveAttribute('aria-label', 'Une');
  await screen(page).getByRole('button', { name: 'Détails' }).click();
  await page.getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await expect(screen(page)).toHaveAttribute('aria-label', 'Trois');
  await expect(screen(page)).toContainText('1 sur 1');
});

test('someone else changes the same page: what each did stays', async ({ page }) => {
  await notebook(page);
  await make(page, 'Page blanche', '');
  await screen(page).getByRole('button', { name: 'Forme', exact: true }).click();
  await expect(on(page, 'shape')).toHaveCount(1);
  type Db = { get<T>(sql: string): Promise<T>; execute(sql: string, args?: unknown[]): Promise<unknown> };
  const kept = () => page.evaluate(() => (window as unknown as { alveaTestDb: Db }).alveaTestDb.get<{ id: string; content: string }>("SELECT id, content FROM objects WHERE type_id = 'type.sheet'"));
  await expect.poll(async () => (await kept()).content).toContain('sheet:shape');
  const { id, content } = await kept();
  const theirs = (text: string, z: string) => {
    const doc = readSheet(JSON.parse(content), id);
    addElement(doc, { id: text, kind: 'text', x: 10, y: 20, w: 90, text, z });
    return JSON.stringify(writeSheet(doc));
  };
  const write = (next: string) => page.evaluate(({ id, next }) => (window as unknown as { alveaTestDb: Db }).alveaTestDb.execute('UPDATE objects SET content = ?, updated_at = ? WHERE id = ?', [next, new Date().toISOString(), id]), { id, next });

  // It comes while one looks at the page.
  await write(theirs('Écrit ailleurs', 'x'));
  await expect(on(page, 'text')).toContainText('Écrit ailleurs');
  // It comes while one is changing it, from before one's own change.
  await screen(page).getByRole('button', { name: 'Dupliquer' }).click();
  await write(theirs('Écrit en même temps', 'y'));
  await expect(on(page, 'shape')).toHaveCount(2);
  await expect(on(page, 'text').filter({ hasText: 'Écrit en même temps' })).toBeVisible();
  await expect.poll(async () => {
    const now = (await kept()).content;
    return [now.split('"sheet:shape"').length - 1, now.includes('Écrit ailleurs'), now.includes('Écrit en même temps')];
  }).toEqual([2, true, true]);
  await page.reload();
  await expect(on(page, 'shape')).toHaveCount(2);
  await expect(on(page, 'text')).toHaveCount(2);
});

/** A picture drawn by the browser, put on the page one is changing. */
async function putPicture(page: Page, slot = on(page, 'picture').first(), color = '#7a9') {
  const png = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [640, 480];
    const g = canvas.getContext('2d')!;
    g.fillStyle = fill;
    g.fillRect(0, 0, 640, 480);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, color);
  await slot.click();
  const device = screen(page).getByRole('button', { name: 'Depuis l’appareil' });
  if (!(await device.isVisible())) await screen(page).getByRole('button', { name: 'Choisir l’image' }).click();
  const chooser = page.waitForEvent('filechooser');
  await device.click();
  await (await chooser).setFiles([{ name: 'IMG_2041.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }]);
  await expect(slot.locator('img')).toBeVisible();
}
const drawn = (page: Page, where = screen(page)) => where.locator('.sheet-picture img').first().evaluate((i: HTMLImageElement) => i.naturalWidth);

test('the pictures of a page go to the repository of the alvéole, and come back from there', async ({ page }) => {
  const { stored, messages } = await fileRepository(page);
  await notebook(page);
  await openSettings(page);
  const storage = page.getByTestId('file-storage');
  await storage.getByLabel('Où ranger les images et les fichiers').selectOption({ label: 'un nouveau dépôt GitHub privé…' });
  await expect(storage).toContainText('images des carnets');
  await page.keyboard.press('Escape');

  await make(page, 'Recette', 'Tarte aux pommes');
  await putPicture(page);
  await expect.poll(() => stored.size, { timeout: 15_000 }).toBe(2);
  const [path, thumb] = [...stored.keys()];
  expect(path).toMatch(/^fichiers\/Tarte-aux-pommes-[0-9a-f]{8}\.png$/);
  expect(thumb).toMatch(/^fichiers\/\.vignettes\/[0-9a-f]{64}\.webp$/);
  expect(messages[0]).toBe('Ajoute une image de Tarte aux pommes [skip ci]');
  await back(page);
  await expect(leaves(page)).toHaveCount(1);

  // Another device: the page is there, not the bytes. The small one first, then the large one.
  type Db = { getAll<T>(sql: string): Promise<T[]> };
  const kept = () => page.evaluate(async () => (await (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll<{ properties: string }>("SELECT properties FROM objects WHERE type_id = 'type.sheet'")).map((r) => (JSON.parse(r.properties) as { kept_at?: string }).kept_at ?? ''));
  await expect.poll(kept).toEqual([expect.stringContaining(`github:kilian/alvea-fichiers:${path}`)]);
  await forgetBytes(page);
  await page.reload();
  await expect.poll(() => drawn(page, leaves(page).first())).toBe(480);
  await page.getByRole('button', { name: /Tarte aux pommes/ }).click();
  await expect.poll(() => drawn(page)).toBe(640);

  // Without access to the repository, one is told what is missing.
  await page.addInitScript(() => localStorage.removeItem('alvea.github.token'));
  await page.route('https://api.github.com/**', (route) => route.fulfill({ status: 404, json: { message: 'Not Found' } }));
  await forgetBytes(page);
  await page.reload();
  await expect(on(page, 'picture').first()).toContainText('Ce fichier est dans le dépôt kilian/alvea-fichiers');
});

test('they stay on the account when the repository is one everyone can read', async ({ page }) => {
  await fakeBackend(page);
  const online = await accountStorage(page);
  const { stored } = await fileRepository(page, { isPrivate: false });
  await notebook(page);
  await signIn(page);
  await openSettings(page);
  const storage = page.getByTestId('file-storage');
  await storage.getByLabel('Où ranger les images et les fichiers').selectOption({ label: 'un nouveau dépôt GitHub privé…' });
  await expect(storage).toContainText('Ce dépôt est public');
  await page.keyboard.press('Escape');

  await make(page, 'Recette', 'Tarte aux pommes');
  await putPicture(page);
  // At once, not the next time the app is opened.
  await expect.poll(() => online.size, { timeout: 15_000 }).toBe(2);
  for (const path of online.keys()) expect(path).toMatch(/^[\w-]+\/[0-9a-f]{64}(\.thumb)?$/);
  expect(stored.size).toBe(0);
});

test('an alvéole in another has a repository of its own, the others keep to the one around', async ({ page }) => {
  const { stored } = await fileRepository(page, { several: true });
  const nouns = () => [...stored.keys()].filter((k) => !k.includes('.vignettes')).map((k) => k.replace(/-[0-9a-f]{8}\.png$/, '')).sort();
  await notebook(page);
  const storage = page.getByTestId('file-storage');
  const choice = storage.getByLabel('Où ranger les images et les fichiers');
  const picked = () => choice.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]!.textContent);
  await openSettings(page);
  await choice.selectOption({ label: 'un nouveau dépôt GitHub privé…' });
  await expect(storage).toContainText('sauf celles qui ont leur propre choix');
  await page.keyboard.press('Escape');

  const create = async (name: string) => {
    await newPlace(page);
    const dialog = page.getByRole('dialog', { name: 'Nouvelle alvéole' });
    await dialog.getByRole('textbox').first().fill(name);
    await dialog.getByRole('button', { name: 'Créer l’alvéole' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await look(page, 'Pages');
  };
  await create('Cuisine');
  // Nothing chosen here: the same as around.
  await openSettings(page);
  await expect.poll(picked).toBe('Comme Personnel : kilian/personnel-fichiers');
  await page.keyboard.press('Escape');
  await make(page, 'Recette', 'Tarte');
  await putPicture(page);
  await expect.poll(nouns, { timeout: 15_000 }).toEqual(['personnel-fichiers:fichiers/Tarte']);
  await back(page);

  await openSettings(page);
  await choice.selectOption({ label: 'un nouveau dépôt GitHub privé…' });
  await expect.poll(picked).toBe('GitHub : kilian/cuisine-fichiers');
  await page.keyboard.press('Escape');
  await make(page, 'Recette', 'Soupe');
  await putPicture(page);
  await expect.poll(nouns, { timeout: 15_000 }).toEqual(['cuisine-fichiers:fichiers/Soupe', 'personnel-fichiers:fichiers/Tarte']);
  await back(page);

  // Right in the one around, nothing changed.
  await goInto(page, 'Personnel');
  await openSettings(page);
  await expect.poll(picked).toBe('GitHub : kilian/personnel-fichiers');
  await page.keyboard.press('Escape');
  await look(page, 'Pages');
  await make(page, 'Recette', 'Plage');
  await putPicture(page, undefined, '#a57');
  await expect.poll(nouns, { timeout: 15_000 }).toEqual(['cuisine-fichiers:fichiers/Soupe', 'personnel-fichiers:fichiers/Plage', 'personnel-fichiers:fichiers/Tarte']);
  await back(page);

  // Each comes back from where it is.
  await forgetBytes(page);
  await page.reload();
  await alveole(page, 'Cuisine').or(leaves(page).first()).first().waitFor();
  await look(page, 'Alvéoles');
  await alveole(page, 'Cuisine').click();
  await look(page, 'Pages');
  await expect(leaves(page)).toHaveCount(2);
  for (const i of [0, 1]) await expect.poll(() => drawn(page, leaves(page).nth(i))).toBe(480);

  // And back to the one around.
  await openSettings(page);
  await choice.selectOption({ label: 'Comme Personnel : kilian/personnel-fichiers' });
  await expect(storage).toContainText('Un autre choix ici ne vaudrait que pour Cuisine');
  await choice.selectOption({ label: 'Alvéa (1 Go en tout)' });
  await expect(storage).toContainText('Un dépôt GitHub laisse plus de place');
});

test('a notebook becomes a PDF: all of it, or only the pages one kept to', async ({ page, context }) => {
  await notebook(page);
  await make(page, 'Recette', 'Tarte aux pommes');
  await putPicture(page);
  await back(page);
  await make(page, 'Page blanche', '');
  await screen(page).getByRole('button', { name: 'Note', exact: true }).click();
  await expect(on(page, 'note')).toHaveCount(1);
  await back(page);
  await expect(leaves(page)).toHaveCount(2);
  type Db = { execute(sql: string): Promise<unknown> };
  await page.evaluate(() => (window as unknown as { alveaTestDb: Db }).alveaTestDb.execute(`UPDATE objects SET properties = '{"tags":["Dessert"]}' WHERE title = 'Tarte aux pommes'`));

  const pdf = async (pages: number) => {
    const coming = page.waitForEvent('download');
    await page.getByRole('button', { name: `Exporter en PDF, ${pages} page${pages > 1 ? 's' : ''}` }).click();
    const file = await coming;
    const doc = await PDFDocument.load(await readFile(await file.path()), { updateMetadata: false });
    const kinds = doc.context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream ? [String(o.dict.get(PDFName.of('Subtype')) ?? '')] : []));
    return { name: file.suggestedFilename(), title: doc.getTitle(), sizes: doc.getPages().map((p) => [Math.round((p.getWidth() / 72) * 25.4), Math.round((p.getHeight() / 72) * 25.4)]), images: kinds.filter((k) => k === '/Image').length };
  };
  expect(await pdf(2)).toEqual({ name: 'Personnel.pdf', title: 'Personnel', sizes: [[148, 210], [148, 210]], images: 1 });
  await page.getByRole('group', { name: 'Tags' }).getByRole('button', { name: 'Dessert' }).click();
  expect(await pdf(1)).toEqual({ name: 'Personnel, Dessert.pdf', title: 'Personnel, Dessert', sizes: [[148, 210]], images: 1 });

  // Without network too: what makes it is on the device since the app is.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(leaves(page)).toHaveCount(2);
  expect((await pdf(2)).images).toBe(1);

  // A picture that is nowhere: the PDF is made without it, and says so.
  await forgetBytes(page);
  await pdf(2);
  await expect(page.getByRole('status').filter({ hasText: 'Le PDF est prêt' })).toContainText('1 image manque');
});
