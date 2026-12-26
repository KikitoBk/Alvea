import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fakeBackend, signIn } from './fake-backend';
import { enter, look, only, inApp, details } from './nav';

/** Taking back, the trash, and backups (decision 0034). */

type Row = Record<string, string | null>;
const sql = (page: Page, text: string, params: unknown[] = []) =>
  page.evaluate(([t, p]) => (window as unknown as { alveaTestDb: { getAll(sql: string, params: unknown[]): Promise<Row[]> } }).alveaTestDb.getAll(t as string, p as unknown[]), [text, params] as const);
const one = async (page: Page, title: string) => (await sql(page, 'SELECT * FROM objects WHERE title = ?', [title]))[0];

async function open(page: Page, view?: string) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  if (view) await look(page, view);
}
async function find(page: Page, title: string) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(title);
  await page.getByRole('option', { name: new RegExp(title) }).first().click();
}
const menu = (page: Page, item: RegExp) =>
  page
    .getByRole('button', { name: 'Réglages', exact: true })
    .click()
    .then(() => page.getByRole('menuitem', { name: item }).click());
const said = (page: Page) => page.getByTestId('act-toast');
const panel = (page: Page) => page.getByTestId('context-panel');

test('Ctrl+Z takes back what was just done, anywhere, and Ctrl+Shift+Z does it again', async ({ page }) => {
  await open(page);
  await only(page, 'Tâches');
  const row = page.getByTestId('table-row').filter({ has: page.locator('input[value^="Intégration GitHub"]') });
  const status = row.getByRole('button', { name: 'Statut' });
  const before = await status.textContent();
  await status.click();
  await page.getByRole('option', { name: 'Terminé' }).click();
  await expect(status).toContainText('Terminé');
  await page.keyboard.press('Control+z');
  await expect(said(page)).toContainText('Annulé : Statut de « Intégration GitHub »');
  await expect(status).toHaveText(before!);
  await said(page).getByRole('button', { name: 'Rétablir' }).click();
  await expect(status).toContainText('Terminé');
  await page.keyboard.press('Control+z');
  await expect(status).toHaveText(before!);
  await page.keyboard.press('Control+Shift+z');
  await expect(status).toContainText('Terminé');

  // In a field being written, the keys are the field's: the title comes back by itself.
  const title = row.locator('input').first();
  await title.click();
  await title.pressSequentially(' bis');
  await page.keyboard.press('Control+z');
  await expect(status).toContainText('Terminé');
  await page.keyboard.press('Escape');

  // To the trash, and back from the message. The place, the links and the history are those it had.
  await find(page, 'Fichiers et 3D');
  const id = (await one(page, 'Fichiers et 3D'))!.id;
  const links = async () => (await sql(page, 'SELECT id FROM relations WHERE from_id = ?1 OR to_id = ?1', [id])).length;
  const had = await links();
  await panel(page).getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await expect(said(page)).toContainText('« Fichiers et 3D » est à la corbeille.');
  await said(page).getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(async () => (await one(page, 'Fichiers et 3D'))!.deleted_at).toBeNull();
  expect(await links()).toBe(had);
  expect((await sql(page, 'SELECT action FROM activity WHERE object_id = ? ORDER BY at DESC LIMIT 2', [id])).map((a) => a.action)).toEqual(['restore', 'delete']);

  // The menu says what it would take back, for who has no keyboard.
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Annuler : Statut de/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Rétablir : mise à la corbeille/ })).toBeVisible();
});

test('on a canvas, a move is taken back, and making something goes as one', async ({ page }) => {
  await open(page, 'Canvas');
  const card = page.locator('.react-flow__node').filter({ hasText: 'Penpot' }).first();
  // Laid out and framed, and no longer moving: one aims at it.
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  const box = async () => JSON.stringify(await card.boundingBox());
  await expect.poll(async () => (await box()) === (await page.waitForTimeout(200), await box())).toBe(true);
  const id = (await card.getAttribute('data-id'))!;
  const layout = async () => (await sql(page, 'SELECT layout FROM view_items WHERE object_id = ?', [id]))[0]?.layout;
  const was = await layout();
  const at = await card.boundingBox();
  await page.mouse.move(at!.x + 40, at!.y + 20);
  await page.mouse.down();
  await page.mouse.move(at!.x + 160, at!.y + 90, { steps: 8 });
  await page.mouse.up();
  await expect.poll(layout).not.toBe(was);
  await expect.poll(async () => Math.round((await card.boundingBox())!.x - at!.x)).toBeGreaterThan(30);
  await page.keyboard.press('Control+z');
  await expect(said(page)).toContainText('Annulé : déplacement de');
  await expect.poll(layout).toBe(was);
  await expect.poll(async () => Math.abs((await card.boundingBox())!.x - at!.x)).toBeLessThan(3);

  const objects = (await sql(page, 'SELECT count(*) AS n FROM objects WHERE deleted_at IS NULL'))[0]!.n;
  await page.getByRole('toolbar', { name: 'Ajouter au canvas' }).getByRole('button', { name: 'Tâche' }).click();
  await expect.poll(async () => (await sql(page, 'SELECT count(*) AS n FROM objects WHERE deleted_at IS NULL'))[0]!.n).not.toBe(objects);
  await page.getByTestId('context-panel').getByRole('button', { name: 'Fermer' }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+z');
  await expect(said(page)).toContainText('Annulé : création (Tâche)');
  await expect.poll(async () => (await sql(page, 'SELECT count(*) AS n FROM objects WHERE deleted_at IS NULL'))[0]!.n).toBe(objects);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAk+Uzr4AAAAASUVORK5CYII=', 'base64');
async function addPicture(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('ajouter fichiers');
  await page.getByRole('option', { name: 'Ajouter des fichiers' }).click();
  await (await chooser).setFiles([{ name: 'carte.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(panel(page)).toContainText('carte.png');
}
const blobs = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open('alvea-files');
        r.onsuccess = () => {
          const count = r.result.transaction('blobs').objectStore('blobs').count();
          count.onsuccess = () => {
            r.result.close();
            resolve(count.result);
          };
        };
      }),
  );

test('the trash gives back, or erases for good', async ({ page }) => {
  await open(page);
  await addPicture(page);
  await expect.poll(() => blobs(page)).toBe(2);
  await panel(page).getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await find(page, 'Spécification v2');
  await expect(page.getByTestId('page-editor')).toBeVisible();
  await details(page);
  await panel(page).getByRole('button', { name: 'Mettre à la corbeille' }).click();
  // The page one is on says where it went.
  await expect(page.getByText('Cette page est à la corbeille.')).toBeVisible();

  await menu(page, /^Corbeille/);
  const dialog = page.getByRole('dialog', { name: 'Corbeille' });
  const line = (name: string) => dialog.getByRole('listitem').filter({ hasText: name });
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await expect(line('Spécification v2')).toContainText('Document, à l’instant');
  await line('Spécification v2').getByRole('button', { name: 'Restaurer' }).click();
  await expect(said(page)).toContainText('« Spécification v2 » est de retour.');
  await expect(page.getByTestId('page-editor')).toBeVisible();

  // For good: asked first, and its bytes go with it.
  await line('carte.png').getByRole('button', { name: /Supprimer définitivement/ }).click();
  await expect(dialog).toContainText('Supprimer « carte.png » pour de bon ?');
  await dialog.getByRole('button', { name: 'Garder' }).click();
  await line('carte.png').getByRole('button', { name: /Supprimer définitivement/ }).click();
  await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(dialog).toContainText('Rien à la corbeille dans Alvéa.');
  await expect.poll(() => blobs(page)).toBe(0);
  expect(await one(page, 'carte.png')).toBeUndefined();
});

test('a backup brings back what is gone, goes back in time, and fills an empty device', async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  await open(page);
  await find(page, 'Spécification v2');
  await expect(page.getByTestId('page-editor')).toBeVisible();
  await page.keyboard.type('Écrit avant la sauvegarde.');
  await expect.poll(async () => (await one(page, 'Spécification v2'))!.content).toContain('avant la sauvegarde');
  await addPicture(page);
  await expect.poll(() => blobs(page)).toBe(2);

  await inApp(page, /^Sauvegarde/);
  const dialog = page.getByRole('dialog', { name: 'Sauvegarde' });
  await expect(dialog).toContainText('jamais');
  await expect(dialog).toContainText('1 fichier');
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Télécharger la sauvegarde' }).click();
  const file = info.outputPath('sauvegarde.zip');
  const download = await downloading;
  await download.saveAs(file);
  // Said here rather than read from the download: this browser has no accents in its file names.
  await expect(dialog.getByRole('status')).toContainText(/Sauvegarde Alvéa \d{4}-\d\d-\d\d\.zip/);
  await expect(dialog.getByRole('status')).toContainText('et 1 fichier');
  // An ordinary .zip, that says what it is.
  expect(readFileSync(file).includes('LISEZMOI.txt')).toBe(true);
  await dialog.getByRole('button', { name: 'Fermer' }).click();

  // One thing erased for good, one in the trash, one changed.
  await find(page, 'carte.png');
  await panel(page).getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await menu(page, /^Corbeille/);
  await page.getByRole('button', { name: /Supprimer définitivement/ }).click();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect.poll(() => blobs(page)).toBe(0);
  await page.keyboard.press('Escape');
  await find(page, 'Fichiers et 3D');
  await panel(page).getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await find(page, 'Spécification v2');
  await page.getByTestId('page-editor').getByText('avant la sauvegarde').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Et après.');
  await expect.poll(async () => (await one(page, 'Spécification v2'))!.content).toContain('Et après');

  // What is missing.
  const restoring = async (p: Page) => {
    await inApp(p, /^Sauvegarde/);
    await p.getByRole('tab', { name: 'Restaurer' }).click();
    await p.getByTestId('backup-file').setInputFiles(file);
    return p.getByRole('dialog', { name: 'Sauvegarde' });
  };
  const again = await restoring(page);
  await expect(again).toContainText('1 disparu, 1 à la corbeille');
  await again.getByRole('button', { name: 'Restaurer', exact: true }).click();
  await expect(said(page)).toContainText('2 éléments sont de retour.');
  expect((await one(page, 'Fichiers et 3D'))!.deleted_at).toBeNull();
  expect(await one(page, 'carte.png')).toBeDefined();
  await expect.poll(() => blobs(page)).toBe(2);
  await expect(page.getByTestId('page-editor')).toContainText('Et après.');

  // As it was. The open page follows, and it can be taken back too.
  const back = await restoring(page);
  await back.getByRole('radio', { name: /Revenir à cette version/ }).click();
  await expect(back).toContainText('1 modifié depuis');
  await back.getByRole('button', { name: 'Restaurer', exact: true }).click();
  await expect(page.getByTestId('page-editor')).not.toContainText('Et après.');
  await expect(page.getByTestId('page-editor')).toContainText('Écrit avant la sauvegarde.');
  await said(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTestId('page-editor')).toContainText('Et après.');
  // The editor does not write its own version over it afterwards.
  await page.waitForTimeout(9000);
  await expect(page.getByTestId('page-editor')).toContainText('Et après.');

  // Another device, that never saw any of it, signed in to another account.
  const other = await (await browser.newContext()).newPage();
  const writes = await fakeBackend(other);
  await open(other);
  await signIn(other);
  await other.keyboard.press('Escape');
  const there = await restoring(other);
  await expect(there).toContainText('plus ici');
  const alvea = there.getByRole('checkbox', { name: /Alvéa/ });
  await alvea.check();
  await there.getByRole('button', { name: 'Restaurer', exact: true }).click();
  await expect(said(other)).toContainText('sont de retour.');
  const spaces = await sql(other, "SELECT id FROM spaces WHERE name = 'Alvéa'");
  expect(spaces).toHaveLength(2);
  const pages = await sql(other, "SELECT * FROM objects WHERE title = 'Spécification v2' AND content LIKE '%avant la sauvegarde%'");
  expect(pages).toHaveLength(1);
  // A new alvéole, of this account, with ids of its own.
  expect(pages[0]!.id).not.toBe((await one(page, 'Spécification v2'))!.id);
  await expect.poll(() => writes.some((r) => r.method() === 'POST' && r.url().includes('/objects') && (r.postData() ?? '').includes(pages[0]!.id!)), { timeout: 30_000 }).toBe(true);
  await find(other, 'carte.png');
  await expect(panel(other).locator('img').first()).toBeVisible();

  // A file that is not one is said to be so.
  await inApp(other, /^Sauvegarde/);
  await other.getByRole('tab', { name: 'Restaurer' }).click();
  await other.getByTestId('backup-file').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('rien') });
  await expect(other.getByRole('alert')).toContainText('n’est pas une sauvegarde d’Alvéa');
});

test('a design restored under another id is that design, inside too', async ({ page, browser }, info) => {
  await open(page);
  const id = '5de51600-0000-4000-8000-000000000001';
  const hash = await page.evaluate(async (id) => {
    const text = JSON.stringify({ file: { id, name: 'Écran' }, data: `page-of-${id}` });
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const blob = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('alvea-files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('blobs', { keyPath: 'key' });
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise((resolve) => (db.transaction('blobs', 'readwrite').objectStore('blobs').put({ key: hash, blob, online: [], usedAt: 1 }).onsuccess = resolve));
    db.close();
    return hash;
  }, id);
  const [{ id: space }] = (await sql(page, "SELECT id FROM spaces WHERE name = 'Alvéa'")) as [{ id: string }];
  await sql(page, "INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, 'type.design', 'Écran', ?, '1', '1') RETURNING id", [id, space, JSON.stringify({ hash, media: '', boards: 1 })]);
  await inApp(page, /^Sauvegarde/);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger la sauvegarde' }).click();
  const file = info.outputPath('sauvegarde.zip');
  await (await downloading).saveAs(file);

  const other = await (await browser.newContext()).newPage();
  await fakeBackend(other);
  await open(other);
  await signIn(other);
  await other.keyboard.press('Escape');
  await inApp(other, /^Sauvegarde/);
  await other.getByRole('tab', { name: 'Restaurer' }).click();
  await other.getByTestId('backup-file').setInputFiles(file);
  await other.getByRole('checkbox', { name: /Alvéa/ }).check();
  await other.getByRole('button', { name: 'Restaurer', exact: true }).click();
  await expect(said(other)).toContainText('de retour');
  const copy = (await one(other, 'Écran'))!;
  expect(copy.id).not.toBe(id);
  const text = await other.evaluate(async (hash) => {
    const db = await new Promise<IDBDatabase>((resolve) => (indexedDB.open('alvea-files').onsuccess = (e) => resolve((e.target as IDBOpenDBRequest).result)));
    const record = await new Promise<{ blob: Blob }>((resolve) => (db.transaction('blobs').objectStore('blobs').get(hash).onsuccess = (e) => resolve((e.target as IDBRequest<{ blob: Blob }>).result)));
    db.close();
    return new Response(record.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }, (JSON.parse(copy.properties!) as { hash: string }).hash);
  expect(text).toContain(`page-of-${copy.id}`);
  expect(text).not.toContain(id);
});
