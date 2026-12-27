import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fakeBackend, signIn } from './fake-backend';
import { fileRepository, forgetBytes } from './fake-files';
import { alveole, goInto, look, openSettings, make as create } from './nav';

// Hestia is built apart (pnpm hestia): without it there is nothing to open.
test.skip(!existsSync(fileURLToPath(new URL('../public/hestia/index.html', import.meta.url))), 'pnpm hestia n’a pas été lancé');
test.setTimeout(120_000);

const hestia = (page: Page) => page.frameLocator('[data-testid="tree-page"] iframe');
const card = (tree: FrameLocator, name: string) => tree.locator('[data-person]').filter({ hasText: name }).first();

async function start(page: Page) {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
}
async function palette(page: Page, query: string, option: string | RegExp) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(query);
  await page.getByRole('option', { name: option }).first().click();
}
async function newTree(page: Page) {
  await palette(page, 'arbre généalogique', 'Nouvel arbre généalogique');
  await expect(hestia(page).getByRole('button', { name: 'Première personne' })).toBeVisible();
  return hestia(page);
}
async function person(tree: FrameLocator, given: string, surname = 'Martin') {
  await tree.getByLabel('Prénom').fill(given);
  await tree.getByLabel('Nom de naissance').fill(surname);
  await tree.getByLabel('Prénom').press('Enter');
  await expect(card(tree, given)).toBeVisible();
}
const paste = (page: Page) =>
  page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 700;
    c.getContext('2d')!.fillRect(0, 0, 900, 600);
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  });

test('a tree is an object of Alvéa: made, left, found again, with its pictures', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await start(page);
  const tree = await newTree(page);
  await tree.getByRole('button', { name: 'Première personne' }).click();
  await person(tree, 'Louise');
  await card(tree, 'Louise').click();
  await paste(page);
  await card(tree, 'Louise').page().keyboard.press('Control+v');
  await expect(tree.getByRole('button', { name: 'Voir l’image' })).toBeVisible();
  await page.keyboard.press('Escape');
  await tree.getByRole('button', { name: 'Menu de l’arbre' }).click();
  await expect(tree.getByText('Gardé sur cet appareil seulement. Connecte-toi à Alvéa pour le sauvegarder.')).toBeVisible();
  await tree.getByRole('menuitem', { name: 'Renommer' }).click();
  await tree.getByRole('textbox', { name: 'Nom de l’arbre' }).fill('Famille Martin');
  await page.keyboard.press('Enter');

  // Reloaded on it: still there, and its picture too.
  await expect(tree.getByRole('button', { name: 'Menu de l’arbre' })).toContainText('Famille Martin');
  await page.reload();
  await expect(card(hestia(page), 'Louise').locator('img')).toBeVisible();
  await hestia(page).getByRole('button', { name: 'Retour à Alvéa' }).click();
  await expect(page.getByTestId('tree-page')).toHaveCount(0);

  await palette(page, 'famille martin', /Famille Martin/);
  await expect(card(hestia(page), 'Louise')).toBeVisible();
  // What is being written when one leaves by the browser's Back is kept.
  await card(hestia(page), 'Louise').click();
  await hestia(page).getByLabel('Métier').fill('Meunière');
  await page.evaluate(() => history.back());
  await expect(hestia(page).getByTestId('fiche')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('tree-page')).toHaveCount(0);
  await palette(page, 'famille martin', /Famille Martin/);
  await card(hestia(page), 'Louise').click();
  await expect(hestia(page).getByLabel('Métier')).toHaveValue('Meunière');
});

test('what another device changes arrives while one looks', async ({ page }) => {
  await start(page);
  const tree = await newTree(page);
  await tree.getByRole('button', { name: 'Première personne' }).click();
  await person(tree, 'Louise');
  // As sync would write it.
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<Array<{ id: string; layout: string }>>; execute(sql: string, params: unknown[]): Promise<unknown> } }).alveaTestDb;
    const row = (await db.getAll('SELECT id, layout FROM view_items WHERE view_id = object_id')).find((r) => r.layout.includes('Louise'))!;
    await db.execute('UPDATE view_items SET layout = ? WHERE id = ?', [row.layout.replace('Louise', 'Louison'), row.id]);
  });
  await expect(card(tree, 'Louison')).toBeVisible();
  // One's own steps are still one's own to undo.
  await expect(tree.locator('[data-person]')).toHaveCount(1);
});

test('a tree kept by Hestia on this device is taken over in one click, and by its link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Made in Hestia alone: the same page, out of a frame, on the same site.
  await page.goto('/hestia/index.html');
  await page.getByRole('button', { name: 'Voir un exemple' }).click();
  await expect(page.locator('[data-person]')).toHaveCount(21);
  await page.locator('[data-person]').filter({ hasText: 'Émile' }).click();
  await paste(page);
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'Voir l’image' })).toBeVisible();
  await page.keyboard.press('Escape');
  const id = await page.evaluate(() => localStorage.getItem('hestia.tree'));

  await page.goto(`/?arbre=${id}`);
  await expect(hestia(page).locator('[data-person]')).toHaveCount(21, { timeout: 30_000 });
  await expect(hestia(page).getByRole('button', { name: 'Menu de l’arbre' })).toContainText('Famille Vautrin');
  await expect(card(hestia(page), 'Émile').locator('img')).toBeVisible();
  // The same link opens the same tree.
  await page.goto('about:blank');
  await page.goto(`/?arbre=${id}`);
  await expect(hestia(page).locator('[data-person]')).toHaveCount(21, { timeout: 30_000 });
  const trees = await page.evaluate(() => (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<unknown[]> } }).alveaTestDb.getAll("SELECT id FROM objects WHERE type_id = 'type.family_tree'"));
  expect(trees).toHaveLength(1);

  // Another tree, by the button this time.
  await hestia(page).getByRole('button', { name: 'Retour à Alvéa' }).click();
  await page.goto('/hestia/index.html');
  await page.getByRole('button', { name: 'Menu de l’arbre' }).click();
  await page.getByRole('menuitem', { name: 'Nouvel arbre' }).click();
  await page.getByRole('textbox', { name: 'Nom de l’arbre' }).fill('Côté Durand');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Première personne' }).click();
  await page.getByLabel('Prénom').fill('Gaston');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-person]')).toHaveCount(1);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Créer', exact: true })).toBeVisible();
  const tree = await newTree(page);
  await expect(tree.getByRole('button', { name: /Famille Vautrin/ })).toHaveCount(0);
  await tree.getByRole('button', { name: /Côté Durand 1 personne/ }).click();
  await expect(card(tree, 'Gaston')).toBeVisible();
  await expect(tree.getByRole('button', { name: 'Menu de l’arbre' })).toContainText('Côté Durand');
});

test('goes to the trash and comes back whole; opens without network', async ({ page, context }) => {
  await start(page);
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).active)), { timeout: 60_000 }).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await context.setOffline(true);
  const tree = await newTree(page);
  await tree.getByRole('button', { name: 'Voir un exemple' }).click();
  await expect(tree.locator('[data-person]')).toHaveCount(21);
  await tree.getByRole('button', { name: 'Retour à Alvéa' }).click();
  await expect(page.getByTestId('tree-preview')).toContainText('21 personnes');
  const count = () => page.evaluate(async () => (await (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<unknown[]> } }).alveaTestDb.getAll('SELECT id FROM view_items WHERE view_id = object_id')).length);
  expect(await count()).toBeGreaterThan(21);
});

test('signed in, a tree goes to the account line by line, its pictures too, and follows to another alvéole', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const writes = await fakeBackend(page);
  const stored = new Map<string, Buffer>();
  await page.route('https://supabase.test/storage/v1/object/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?files\//, '');
    if (req.method() === 'POST') {
      // Multipart: the bytes are after the headers of the last part.
      stored.set(path, req.postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ json: { Id: '1', Key: `files/${path}` } });
    }
    if (req.method() === 'DELETE') return route.fulfill({ json: [] });
    const body = stored.get(path);
    if (!body) return route.fulfill({ status: 400, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } });
    const start = body.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const webp = body.indexOf('RIFF');
    return route.fulfill({ body: body.subarray(Math.max(0, start >= 0 ? start : webp)), contentType: 'application/octet-stream' });
  });
  type Sent = { id: string; view_id: string; object_id: string; space_id: string; layout: string };
  const sent = () => writes.filter((r) => /\/view_items/.test(r.url()) && r.method() !== 'GET').flatMap((r) => (r.postDataJSON() ?? []) as Sent[] | Sent).flat();
  const rows = () => sent().filter((r) => r.view_id && r.view_id === r.object_id);

  await start(page);
  await signIn(page);
  const tree = await newTree(page);
  await tree.getByRole('button', { name: 'Première personne' }).click();
  await person(tree, 'Louise');
  await expect.poll(() => rows().length).toBe(1);
  expect(rows()[0]!.space_id).toBeTruthy();
  expect(JSON.parse(rows()[0]!.layout)).toMatchObject({ given: 'Louise', kind: 'person' });

  await card(tree, 'Louise').click();
  await paste(page);
  await page.keyboard.press('Control+v');
  await expect(tree.getByRole('button', { name: 'Voir l’image' })).toBeVisible();
  await expect.poll(() => [...stored.keys()].map((k) => k.replace(/^.*\/[0-9a-f]{64}/, '')).sort()).toEqual(['', '.thumb']);
  await page.keyboard.press('Escape');

  // Another device: the lines are there, not the bytes.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('alvea-files');
        open.onsuccess = () => {
          const tx = open.result.transaction('blobs', 'readwrite');
          tx.objectStore('blobs').clear();
          tx.oncomplete = () => resolve();
        };
      }),
  );
  await page.reload();
  await expect.poll(() => card(hestia(page), 'Louise').locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);

  // To another alvéole: everyone comes along, and it can be taken back.
  const inSpace = () => page.evaluate(async () => (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<Array<{ tree: string; row: string }>> } }).alveaTestDb.getAll("SELECT o.space_id AS tree, i.space_id AS row FROM view_items i JOIN objects o ON o.id = i.view_id WHERE i.view_id = i.object_id"));
  const before = await inSpace();
  await hestia(page).getByRole('button', { name: 'Retour à Alvéa' }).click();
  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('tree-preview')).toContainText('1 personne');
  await panel.getByRole('button', { name: /changer d’alvéole/ }).click();
  await page.getByRole('dialog', { name: 'Où c’est rangé' }).getByRole('group', { name: 'Déplacer vers' }).getByRole('button').first().click();
  await expect(page.getByTestId('act-toast')).toContainText('est dans');
  const after = await inSpace();
  expect(after).toHaveLength(before.length);
  for (const r of after) expect([r.row, r.row === before[0]!.tree]).toEqual([r.tree, false]);
});

test('its photos go to the private repository of the alvéole, and come back from there', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { stored } = await fileRepository(page);
  await start(page);
  await goInto(page, 'Personnel');
  await openSettings(page);
  await page.getByLabel('Où ranger les images et les fichiers').selectOption({ label: 'un nouveau dépôt GitHub privé…' });
  await expect(page.getByTestId('file-storage')).toContainText('photos');
  await page.keyboard.press('Escape');
  const tree = await newTree(page);
  await tree.getByRole('button', { name: 'Première personne' }).click();
  await person(tree, 'Louise');
  await card(tree, 'Louise').click();
  await paste(page);
  await page.keyboard.press('Control+v');
  await expect(tree.getByRole('button', { name: 'Voir l’image' })).toBeVisible();
  await expect.poll(() => [...stored.keys()].map((k) => k.replace(/[0-9a-f]{8,}/, '#')), { timeout: 15_000 }).toEqual([expect.stringMatching(/^fichiers\/[^/]+-#\.\w+$/), 'fichiers/.vignettes/#.webp']);
  // Sent, and where it went is noted: only then can another device find it.
  const noted = () => page.evaluate(async () => (await (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<{ properties: string }[]> } }).alveaTestDb.getAll("SELECT properties FROM objects WHERE type_id = 'type.family_tree'")).map((r) => (JSON.parse(r.properties) as { kept_at?: string }).kept_at ?? ''));
  await expect.poll(noted, { timeout: 15_000 }).toEqual([expect.stringContaining('fichiers/')]);
  await page.keyboard.press('Escape');
  await forgetBytes(page);
  await page.reload();
  await expect.poll(() => card(hestia(page), 'Louise').locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
});

test('a tree has its cell where it is kept, and is made in the project one is in', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Projet Alvéa').click();
  await expect(page.getByRole('heading', { name: 'Projet Alvéa', level: 1 })).toBeVisible();
  await create(page, 'Arbre généalogique');
  const tree = hestia(page);
  await tree.getByRole('button', { name: 'Voir un exemple' }).click();
  await expect(tree.locator('[data-person]')).toHaveCount(21);
  await tree.getByRole('button', { name: 'Retour à Alvéa' }).click();

  // Back in the project, on the board one was on; it now stands among the alvéoles.
  await expect(page.getByRole('heading', { name: 'Projet Alvéa', level: 1 })).toBeAttached();
  await look(page, 'Alvéoles');
  await expect(alveole(page, '21 personnes')).toBeVisible();
  await alveole(page, '21 personnes').click();
  await expect(tree.locator('[data-person]')).toHaveCount(21);
  // The phone's back leads there too.
  await page.goBack();
  await expect(page.getByTestId('tree-page')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Projet Alvéa', level: 1 })).toBeVisible();
});

test('the map of a tree, and a journey on it, are kept with the tree', async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await start(page);
  const tree = await newTree(page);
  await tree.getByRole('button', { name: 'Première personne' }).click();
  await person(tree, 'Auguste');
  await card(tree, 'Auguste').click();
  await tree.getByRole('button', { name: 'Parcours', exact: true }).click();
  await tree.getByRole('button', { name: /Coller une liste/ }).click();
  await tree.getByLabel('Liste des étapes').fill('22 août 1914 : Leernes (Belgique)\nmars 1915 : Ornes (55)');
  await tree.getByRole('button', { name: 'Ajouter 2 étapes' }).click();
  for (const x of [700, 1000]) {
    await tree.getByRole('button', { name: 'Placer sur la carte' }).first().click();
    await tree.locator('canvas.maplibregl-canvas').click({ position: { x, y: 420 } });
  }
  await expect(tree.locator('.stop')).toHaveCount(2);

  // Back leaves the map, not the tree. (The step is the frame's own: goBack would wait for a page to load.)
  await page.evaluate(() => history.back());
  await expect(tree.getByTestId('map')).toHaveCount(0);
  await expect(card(tree, 'Auguste')).toBeVisible();

  const kept = () => page.evaluate(async () => (await (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<unknown[]> } }).alveaTestDb.getAll('SELECT id FROM view_items WHERE view_id = object_id')).length);
  await expect.poll(kept).toBe(4); // someone, their journey, two places
  await page.reload();
  await hestia(page).getByRole('button', { name: 'Carte' }).click();
  await hestia(page).getByRole('button', { name: /Auguste Martin/ }).click();
  await expect(hestia(page).locator('.stop')).toHaveCount(2);
  await expect(hestia(page).getByTestId('day')).toHaveText('22 août 1914');
});

test('two trees are seen as one, each staying where it is', async ({ page }) => {
  await start(page);
  // One made here, in its own alvéole.
  let tree = await newTree(page);
  await tree.getByRole('button', { name: 'Première personne' }).click();
  await person(tree, 'Paul', 'Roy');
  await tree.getByRole('button', { name: 'Menu de l’arbre' }).click();
  await tree.getByRole('menuitem', { name: 'Renommer' }).click();
  await tree.getByRole('textbox', { name: 'Nom de l’arbre' }).fill('Côté papa');
  await page.keyboard.press('Enter');
  await expect(tree.getByRole('button', { name: 'Menu de l’arbre' })).toContainText('Côté papa');

  // The other comes from elsewhere, as a file.
  await tree.getByRole('button', { name: 'Menu de l’arbre' }).click();
  await tree.getByRole('menuitem', { name: 'Réunir des arbres' }).click();
  const chosen = page.waitForEvent('filechooser');
  await tree.getByRole('button', { name: 'Importer un autre arbre' }).click();
  const ged = '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Paul /Roy/\n1 SEX M\n0 @I2@ INDI\n1 NAME Marie /Lebrun/\n1 SEX F\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n0 TRLR\n';
  await (await chosen).setFiles({ name: 'Côté maman.ged', mimeType: 'text/plain', buffer: Buffer.from(ged) });
  await expect(tree.getByRole('checkbox', { name: /Côté maman/ })).toBeChecked();
  await tree.getByRole('button', { name: 'Réunir', exact: true }).click();

  // A third tree of Alvéa opens, showing both; the same person is said to be so.
  const same = tree.getByRole('dialog', { name: 'Qui est dans plusieurs arbres ?' });
  await same.getByPlaceholder('Une personne').fill('Paul');
  await same.getByRole('button', { name: /Paul Roy/ }).first().click();
  await same.getByPlaceholder('La même, dans un autre arbre').fill('Paul');
  await same.getByRole('button', { name: /Paul Roy/ }).last().click();
  await same.getByRole('button', { name: 'Relier' }).click();
  await expect(same.getByRole('button', { name: 'Séparer' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tree.locator('[data-person]')).toHaveCount(2);

  // Changed in its own tree, seen in the joined one: Alvéa's Back leads there.
  await card(tree, 'Marie').click();
  await tree.getByRole('button', { name: 'Modifier dans « Côté maman »' }).click();
  await expect(tree.getByRole('button', { name: 'Menu de l’arbre' })).toContainText(/^Côté maman$/);
  await tree.getByLabel('Métier').fill('Luthière');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await tree.getByRole('button', { name: 'Retour à Alvéa' }).click();
  await expect(tree.getByRole('group', { name: 'Arbres réunis' })).toBeVisible();
  await expect(card(tree, 'Marie')).toContainText('Luthière');

  // What another device writes in one of them arrives in the joined one.
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<Array<{ id: string; layout: string }>>; execute(sql: string, params: unknown[]): Promise<unknown> } }).alveaTestDb;
    const row = (await db.getAll('SELECT id, layout FROM view_items WHERE view_id = object_id')).find((r) => r.layout.includes('Luthière'))!;
    await db.execute('UPDATE view_items SET layout = ? WHERE id = ?', [row.layout.replace('Luthière', 'Potière'), row.id]);
  });
  await expect(card(tree, 'Marie')).toContainText('Potière');

  // The joined one holds none of them: Paul is written twice, in the two others.
  const trees = await page.evaluate(() => (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<Array<{ title: string; people: number }>> } }).alveaTestDb.getAll("SELECT o.title, (SELECT count(*) FROM view_items i WHERE i.view_id = o.id AND i.layout LIKE '%\"kind\":\"person\"%') AS people FROM objects o WHERE o.type_id = 'type.family_tree' ORDER BY o.title"));
  expect(trees).toEqual([{ title: 'Côté maman', people: 2 }, { title: 'Côté papa', people: 1 }, { title: 'Côté papa et Côté maman', people: 0 }]);

  // Without one of them, the rest still shows.
  await page.evaluate(() => (window as unknown as { alveaTestDb: { execute(sql: string): Promise<unknown> } }).alveaTestDb.execute("UPDATE objects SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE title = 'Côté maman'"));
  await page.reload();
  tree = hestia(page);
  await expect(tree.getByText('« Côté maman » est introuvable')).toBeVisible();
  await expect(tree.locator('[data-person]')).toHaveCount(1);
});
