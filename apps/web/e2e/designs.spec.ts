import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';
import { enter } from './nav';

// The editor is not in the repository: `pnpm penpot` brings it (packages/penpot).
test.skip(!existsSync('public/penpot/sw.js'), 'pnpm penpot');
test.setTimeout(150_000);
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

const editor = (page: Page) => page.getByTestId('design-editor');
const penpot = (page: Page) => editor(page).frameLocator('iframe');

async function newDesign(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('nouveau design');
  await page.getByRole('option', { name: 'Nouveau design' }).click();
  await ready(page);
}
async function ready(page: Page) {
  await expect(penpot(page).getByText('Page 1').first()).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(2500); // its canvas comes a moment after its panels
}
/** A board with a rectangle in it, drawn with the mouse like anyone would. */
async function draw(page: Page, key = 'b', [x, y, w, h] = [480, 220, 280, 380]) {
  await page.mouse.move(x - 40, y - 40);
  await page.mouse.click(x - 40, y - 40);
  await page.keyboard.press(key);
  await page.mouse.move(x!, y!);
  await page.mouse.down();
  await page.mouse.move(x! + w! / 2, y! + h! / 2, { steps: 5 });
  await page.mouse.move(x! + w!, y! + h!, { steps: 5 });
  await page.mouse.up();
}
const leave = (page: Page) => editor(page).getByRole('button', { name: 'Personnel' }).click();
/** Its line in the list of layers: its name is also written on the drawing. */
const layerRow = (page: Page, name: string) => penpot(page).locator('[class*="layer_item__layer-row"]').filter({ hasText: name }).last();
const layers = (page: Page, name: string) => penpot(page).getByText(name, { exact: true }).first();

async function start(page: Page) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Personnel');
}

test('one draws in Penpot inside Alvéa, comes back to it, presents it, even offline', async ({ page, context }) => {
  await start(page);
  await newDesign(page);
  await draw(page);
  await expect(layers(page, 'Board')).toBeVisible();
  await draw(page, 'r', [520, 270, 180, 90]);
  await leave(page);
  await expect(editor(page)).toBeHidden({ timeout: 20_000 });

  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('design-preview').getByTestId('file-thumb')).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByTestId('design-preview').getByRole('button', { name: 'Présenter' })).toBeVisible();

  // Its name is the object's.
  await panel.getByLabel('Titre').fill('Accueil');
  await panel.getByLabel('Titre').blur();
  await context.setOffline(true);
  await panel.getByRole('button', { name: 'Modifier' }).click();
  await expect(layers(page, 'Board')).toBeVisible({ timeout: 90_000 });
  await expect(penpot(page).getByText('Accueil').first()).toBeVisible();
  await context.setOffline(false);

  await editor(page).getByRole('button', { name: 'Présenter' }).click();
  await expect(penpot(page).getByText('1 / 1')).toBeVisible({ timeout: 60_000 });
  await leave(page);
  await expect(editor(page)).toBeHidden({ timeout: 20_000 });

  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: '.penpot' }).click();
  expect((await download).suggestedFilename()).toBe('Accueil.penpot');
});

/** What this device holds, by key: stands for what it sent. */
const bytes = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('alvea-files');
      open.onsuccess = () => resolve(open.result);
    });
    const all = await new Promise<Array<{ key: string; blob: Blob }>>((resolve) => {
      const get = db.transaction('blobs').objectStore('blobs').getAll();
      get.onsuccess = () => resolve(get.result as Array<{ key: string; blob: Blob }>);
    });
    db.close();
    return Promise.all(all.map(async ({ key, blob }) => [key, btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))] as const));
  });
const onDesigns = (page: Page, change: 'forget' | 'diverge') =>
  page.evaluate(async (what) => {
    const store = async (name: string, table: string, work: (s: IDBObjectStore) => void) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction(table, 'readwrite');
        work(tx.objectStore(table));
        tx.oncomplete = () => resolve();
      });
      db.close();
    };
    if (what === 'forget') {
      await store('alvea-files', 'blobs', (s) => void s.clear());
      await store('alvea-designs', 'designs', (s) => void s.clear());
    } else
      await store('alvea-designs', 'designs', (s) => {
        const get = s.getAll();
        get.onsuccess = () => (get.result as object[]).forEach((d) => s.put({ ...d, base: 'f'.repeat(64), keptAt: 0, changedAt: Date.now() }));
      });
  }, change);

test('signed in, a design goes online, another device opens it, and two versions both survive', async ({ page }) => {
  const online = new Set<string>();
  let content = new Map<string, string>();
  await fakeBackend(page);
  await page.route('https://supabase.test/storage/v1/object/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?files\/?/, '');
    if (request.method() === 'POST') {
      online.add(path);
      return route.fulfill({ json: { Id: '1', Key: `files/${path}` } });
    }
    if (request.method() === 'DELETE') {
      for (const gone of (request.postDataJSON() as { prefixes: string[] }).prefixes) online.delete(gone);
      return route.fulfill({ json: [] });
    }
    const kept = online.has(path) && content.get(path.split('/').at(-1)!);
    return kept ? route.fulfill({ body: Buffer.from(kept, 'base64'), contentType: 'application/octet-stream' }) : route.fulfill({ status: 400, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } });
  });
  await page.goto('/?ensemble');
  await signIn(page);
  await page.keyboard.press('Escape');
  await enter(page, 'Personnel');
  await newDesign(page);
  await draw(page);
  await expect(layers(page, 'Board')).toBeVisible();
  await leave(page);
  await expect(editor(page)).toBeHidden({ timeout: 20_000 });
  await expect.poll(() => online.size, { timeout: 20_000 }).toBe(2); // the drawing and its picture
  const first = [...online];

  // Edited again: the state it replaces does not stay online.
  const panel = page.getByTestId('context-panel');
  await panel.getByRole('button', { name: 'Modifier' }).click();
  await ready(page);
  await draw(page, 'e', [820, 260, 120, 90]);
  await expect(layers(page, 'Ellipse')).toBeVisible();
  await leave(page);
  await expect(editor(page)).toBeHidden({ timeout: 20_000 });
  await expect.poll(() => first.some((k) => online.has(k)), { timeout: 20_000 }).toBe(false);
  expect(online.size).toBe(2);

  // Another device: the object is there, the drawing comes from online.
  content = new Map(await bytes(page));
  await onDesigns(page, 'forget');
  await panel.getByRole('button', { name: 'Modifier' }).click();
  await expect(layers(page, 'Ellipse')).toBeVisible({ timeout: 90_000 });
  await leave(page);
  await expect(editor(page)).toBeHidden({ timeout: 20_000 });

  // Edited here and there since they last agreed: the design is the other's, this one's is a copy.
  await onDesigns(page, 'diverge');
  await panel.getByRole('button', { name: 'Modifier' }).click();
  await expect(editor(page)).toContainText('ta version est à côté, en copie');
  await expect(layers(page, 'Ellipse')).toBeVisible({ timeout: 90_000 });
  await leave(page);
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('copie de cet appareil');
  await page.getByRole('option', { name: /copie de cet appareil/ }).first().click();
  // On its own page, in large (decision 0052).
  await expect(page.getByLabel('Titre de la page')).toHaveValue(/copie de cet appareil/);
  await page.getByRole('main').getByRole('button', { name: 'Modifier' }).click();
  await expect(layers(page, 'Ellipse')).toBeVisible({ timeout: 90_000 });
});

test('an element of a design is linked to a task, exported in Alvéa, and found again from there', async ({ page }) => {
  await start(page);
  await newDesign(page);
  await draw(page);
  await expect(layers(page, 'Board')).toBeVisible();
  await draw(page, 'r', [520, 270, 180, 90]);
  await expect(layers(page, 'Rectangle')).toBeVisible();

  await editor(page).getByRole('button', { name: /^Contexte/ }).click();
  const context = page.getByTestId('design-context');
  const selected = context.getByTestId('selected-element');
  await expect(selected).toContainText('Rectangle');
  await expect(selected).toContainText('Pas encore relié');

  // A task for it: the element becomes an object of its own, tied to both.
  await selected.getByRole('button', { name: 'Créer une tâche' }).click();
  await selected.getByLabel('Nom de la tâche').fill('Refaire la bannière');
  await selected.getByLabel('Nom de la tâche').press('Enter');
  await expect(context.getByTestId('relations')).toContainText('Refaire la bannière');
  await expect(context.getByTestId('relations')).toContainText(/appartient à/i);
  await expect(selected).not.toContainText('Pas encore relié');

  // Exported twice: one file, up to date.
  await selected.getByRole('button', { name: 'Exporter en PNG' }).click();
  await expect(selected).toContainText('« Rectangle.png » est rangé');
  await selected.getByRole('button', { name: 'Exporter en PNG' }).click();
  await expect(selected).toContainText('« Rectangle.png » est à jour');
  await selected.getByRole('button', { name: 'Exporter en SVG' }).click();
  await expect(selected).toContainText('« Rectangle.svg » est rangé');
  await expect(context.getByTestId('attached-files').getByRole('listitem')).toHaveCount(2);

  // The panel follows the drawing.
  await layerRow(page, 'Board').click();
  await expect(selected).toContainText('Planche');
  await expect(selected).toContainText('Pas encore relié');

  // From the task to the element, and from the element back into the drawing.
  await leave(page);
  await expect(editor(page)).toBeHidden({ timeout: 20_000 });
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Refaire la bannière');
  await page.getByRole('option', { name: /^Refaire la bannière/ }).click();
  const panel = page.getByTestId('context-panel');
  await panel.getByRole('button', { name: 'Rectangle' }).click();
  await expect(panel.getByTestId('element-preview').getByTestId('file-thumb')).toBeVisible();
  await panel.getByRole('button', { name: /Voir dans/ }).click();
  await expect(selected).toContainText('Rectangle', { timeout: 90_000 });
  await expect(context.getByTestId('relations')).toContainText('Refaire la bannière');

  // Gone from the drawing: said, and what was linked to it stays.
  await layerRow(page, 'Rectangle').click();
  await page.keyboard.press('Delete');
  await expect(layerRow(page, 'Rectangle')).toHaveCount(0);
  await context.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await context.getByRole('button', { name: /Voir dans/ }).click();
  await expect(editor(page)).toContainText('n’est plus dans le design');
});

test('Penpot exports to the device by itself, without a server', async ({ page }) => {
  await start(page);
  await newDesign(page);
  await draw(page);
  await expect(layers(page, 'Board')).toBeVisible();
  await penpot(page).locator('[class*="title-bar"]').filter({ hasText: 'Exporter' }).last().getByRole('button').last().click();
  const download = page.waitForEvent('download');
  await penpot(page).getByRole('button', { name: /Exporter 1/ }).click();
  expect((await download).suggestedFilename()).toBe('Board.png');
});

for (const [theme, accent] of [['ambre', '#ffb547'], ['miel', '#1c0f05']] as const)
  test(`Penpot wears the ${theme} theme, with every control in its place`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('alvea.theme', t), theme);
    await start(page);
    await newDesign(page);
    const frame = page.frames().find((f) => f.url().includes('/penpot/'))!;
    const look = () =>
      frame.evaluate(() => ({
        accent: getComputedStyle(document.body).getPropertyValue('--color-accent-primary').trim(),
        caps: getComputedStyle([...document.querySelectorAll('[role=tab] span')].at(0)!).textTransform,
        controls: [...document.querySelectorAll('button, input, [role=tab]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => [r.x, r.y, r.height].map(Math.round)),
      }));
    const dressed = await look();
    expect(dressed.accent).toBe(accent);
    expect(dressed.caps).toBe('none');
    expect(await frame.evaluate(() => document.fonts.check('12px worksans'))).toBe(true);

    // The same page as Penpot made it: nothing added, removed or moved.
    await frame.evaluate(() => { document.querySelector<HTMLLinkElement>('link[href*="alvea.css"]')!.disabled = true; });
    await page.waitForTimeout(500);
    const plain = await look();
    expect(plain.accent).not.toBe(accent);
    expect(plain.controls.length).toBeGreaterThan(20);
    expect(dressed.controls.length).toBe(plain.controls.length);
    dressed.controls.forEach((r, i) => r.forEach((v, k) => expect(Math.abs(v - plain.controls[i]![k]!)).toBeLessThanOrEqual(8)));
  });
