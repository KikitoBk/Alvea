import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';

/** A 20 mm cube, as a slicer writes it: binary STL. */
function cubeStl(size = 20): Buffer {
  const quads = [
    [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
    [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  ];
  const triangles = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]) as number[][][];
  const out = Buffer.alloc(84 + triangles.length * 50);
  out.writeUInt32LE(triangles.length, 80);
  triangles.forEach((t, i) => t.forEach((v, j) => v.forEach((n, k) => out.writeFloatLE(n * size * (k === 2 ? 0.5 : 1), 84 + i * 50 + 12 + j * 12 + k * 4))));
  return out;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAk+Uzr4AAAAASUVORK5CYII=', 'base64');

async function openAlveole(page: Page, view?: string) {
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  if (view) await page.getByRole('button', { name: view, exact: true }).click();
}

async function palette(page: Page, search: string, option: RegExp) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(search);
  await page.getByRole('option', { name: option }).first().click();
}

type Picked = { name: string; mimeType: string; buffer: Buffer };
async function pick(page: Page, files: Picked[], open: () => Promise<void>) {
  const chooser = page.waitForEvent('filechooser');
  await open();
  await (await chooser).setFiles(files);
}

/** What the browser does when files are dropped on something. */
async function drop(page: Page, selector: string, file: { name: string; type: string; base64: string }, at = { x: 0.5, y: 0.5 }) {
  await page.evaluate(
    ({ selector: s, file: f, at: p }) => {
      const el = document.querySelector(s)!;
      const box = el.getBoundingClientRect();
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      const where = { clientX: box.left + box.width * p.x, clientY: box.top + box.height * p.y, bubbles: true, cancelable: true, dataTransfer: data };
      el.dispatchEvent(new DragEvent('dragover', where));
      el.dispatchEvent(new DragEvent('drop', where));
    },
    { selector, file, at },
  );
}

test('a 3D model is added, measured, seen in large, and still there offline', async ({ page, context }) => {
  await openAlveole(page);
  await pick(page, [{ name: 'Anneau.stl', mimeType: '', buffer: cubeStl() }], () => palette(page, 'ajouter fichiers', /Ajouter des fichiers/));
  const panel = page.getByTestId('context-panel');
  await expect(panel).toContainText('Modèle 3D', { timeout: 15_000 });
  await expect(panel.locator('[data-testid="model-viewer"][data-ready="true"]')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId('model-info')).toHaveText(/20 × 20 × 10 mm, 12 triangles/);
  await expect(panel).toContainText('STL');
  await expect(panel).not.toContainText('Empreinte');

  // Turned the other way up, it stands on another side; the choice is the object's.
  await panel.getByRole('button', { name: 'Fil de fer' }).click();
  await expect(panel.getByRole('button', { name: 'Fil de fer' })).toHaveAttribute('aria-pressed', 'true');

  await panel.getByRole('button', { name: 'Voir en grand' }).click();
  await expect(page.getByTestId('page-view').locator('[data-testid="model-viewer"][data-ready="true"]')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId('model-viewer')).toHaveCount(0);

  // The bytes are on the device: a reload brings them back.
  await page.reload();
  await expect(page.getByTestId('table-row').first()).toBeVisible();
  await context.setOffline(true);
  await palette(page, 'Anneau', /Anneau/);
  await expect(page.getByTestId('model-info').first()).toContainText('mm', { timeout: 20_000 });
});

test('files are attached to the object they are dropped on, and shown for what they are', async ({ page }) => {
  await openAlveole(page);
  await palette(page, 'Fichiers et 3D', /Fichiers et 3D/);
  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('attached-files')).toBeVisible();
  await drop(page, '[data-testid="context-panel"]', { name: 'capture.png', type: 'image/png', base64: PNG.toString('base64') });
  const attached = panel.getByTestId('attached-files');
  await expect(attached.getByRole('button', { name: /capture\.png/ })).toContainText('PNG');
  await pick(page, [{ name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Bonjour <script>alert(1)</script>') }], () => attached.getByRole('button', { name: 'Joindre un fichier' }).click());
  await expect(attached.getByRole('listitem')).toHaveCount(2);
  await expect(attached.getByTestId('file-thumb')).toHaveCount(1);

  await attached.getByRole('button', { name: /notes\.md/ }).click();
  await expect(panel.getByTestId('file-preview')).toContainText('# Bonjour <script>alert(1)</script>');
  await expect(panel.getByRole('link', { name: 'Télécharger' })).toHaveAttribute('download', 'notes.md');
  await expect(panel.getByTestId('relations')).toContainText('Fichiers et 3D');
});

test('a file dropped on the canvas becomes a card with its picture, where it fell', async ({ page }) => {
  await openAlveole(page, 'Canvas');
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
  const before = await page.getByTestId('canvas-card').count();
  await drop(page, '.react-flow__pane', { name: 'socle.stl', type: '', base64: cubeStl().toString('base64') }, { x: 0.4, y: 0.6 });
  const card = page.getByTestId('canvas-card').filter({ hasText: 'socle.stl' });
  await expect(card.getByTestId('file-thumb')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('canvas-card')).toHaveCount(before + 1);
  const box = (await card.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width * 0.4)).toBeLessThan(40);
});

test('a broken model says so', async ({ page }) => {
  await openAlveole(page);
  await pick(page, [{ name: 'casse.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('pas un modèle') }], () => palette(page, 'ajouter fichiers', /Ajouter des fichiers/));
  await expect(page.getByTestId('file-preview').getByRole('alert')).toContainText('n’a pas pu être lu');
});

test('signed in, files go online, and come back from there', async ({ page }) => {
  await fakeBackend(page);
  const stored = new Map<string, Buffer>();
  let ready = false;
  await page.route('https://supabase.test/storage/v1/object/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?files\//, '');
    if (!ready) return route.fulfill({ status: 400, json: { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' } });
    if (req.method() === 'POST') {
      stored.set(path, req.postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ json: { Id: '1', Key: `files/${path}` } });
    }
    return stored.has(path) ? route.fulfill({ body: PNG, contentType: 'application/octet-stream' }) : route.fulfill({ status: 400, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } });
  });
  await openAlveole(page);
  await signIn(page);
  await pick(page, [{ name: 'photo.png', mimeType: 'image/png', buffer: PNG }], () => palette(page, 'ajouter fichiers', /Ajouter des fichiers/));
  const preview = page.getByTestId('file-preview');
  // The server is not set up yet: said, and nothing is lost.
  await expect(preview).toContainText('le stockage en ligne n’est pas encore activé');

  ready = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(preview).not.toContainText('Seulement sur cet appareil');
  await expect.poll(() => stored.size).toBe(2); // the file and its thumbnail
  for (const path of stored.keys()) expect(path).toMatch(/^[\w-]+\/[0-9a-f]{64}(\.thumb)?$/);

  // Another device: the object is there, not the bytes.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('alvea-files');
        open.onsuccess = () => {
          const tx = open.result.transaction('blobs', 'readwrite');
          tx.objectStore('blobs').clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await expect(page.getByTestId('table-row').first()).toBeVisible();
  await palette(page, 'photo.png', /photo\.png/);
  await expect(preview.getByRole('img', { name: 'photo.png' })).toBeVisible();
});
