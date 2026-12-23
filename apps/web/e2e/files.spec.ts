import { expect, test, type Page } from '@playwright/test';
import { crc32 } from 'node:zlib';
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
  await expect(page.getByTestId('model-info').first()).toContainText('mm', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Retour' }).click();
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

/** A zip without compression: enough for a book. */
function zip(entries: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const body = Buffer.from(text);
    const file = Buffer.from(name);
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt32LE(crc32(body), 10);
    facts.writeUInt32LE(body.length, 14);
    facts.writeUInt32LE(body.length, 18);
    facts.writeUInt16LE(file.length, 22);
    parts.push(Buffer.from('PK\x03\x04'), facts, file, body);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), facts, end, file);
    at += 30 + file.length + body.length;
  }
  const directory = Buffer.concat(index);
  const last = Buffer.alloc(18);
  last.writeUInt16LE(Object.keys(entries).length, 4);
  last.writeUInt16LE(Object.keys(entries).length, 6);
  last.writeUInt32LE(directory.length, 8);
  last.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06'), last]);
}
const chapter = (n: number) => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapitre ${n}</title></head><body><h1>Chapitre ${n}</h1><script>parent.document.title = 'pirate'</script>${`<p>Le vaisseau du chapitre ${n} poursuit sa route entre les étoiles, lentement.</p>`.repeat(60)}</body></html>`;
const EPUB = zip({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="livre.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'livre.opf': '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>Le long voyage</dc:title><dc:language>fr</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
  'nav.xhtml': '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>n</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Chapitre 1</a></li><li><a href="c2.xhtml">Chapitre 2</a></li></ol></nav></body></html>',
  'c1.xhtml': chapter(1),
  'c2.xhtml': chapter(2),
});

test('an EPUB is read here, and opens again where it was left', async ({ page }) => {
  await openAlveole(page);
  await pick(page, [{ name: 'Le long voyage.epub', mimeType: 'application/epub+zip', buffer: EPUB }], () => palette(page, 'ajouter des fichiers', /Ajouter des fichiers/));
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
  const reader = page.getByTestId('epub-reader');
  const text = reader.frameLocator('iframe');
  await expect(text.getByRole('heading', { name: 'Chapitre 1' })).toBeVisible();
  // Or the browser paints the page white behind the theme's light text.
  await expect(reader.locator('iframe')).toHaveCSS('color-scheme', 'light');
  await reader.getByLabel('Chapitre').selectOption('Chapitre 2');
  await expect(text.getByRole('heading', { name: 'Chapitre 2' })).toBeVisible();
  await reader.getByRole('button', { name: 'Page suivante' }).click();
  await expect(reader.locator('footer')).toContainText(/\d+ %/);
  expect(await page.title()).not.toBe('pirate'); // a book's scripts do not run
  await page.waitForTimeout(900);
  await reader.getByRole('button', { name: 'Fermer le livre' }).click();
  await page.getByRole('button', { name: 'Reprendre la lecture' }).click();
  await expect(reader.getByLabel('Chapitre')).toHaveValue(/c2/);
});

test('files are kept in a GitHub repository, and come from one', async ({ page }) => {
  // Without a graphics card, drawing a model freezes the page for a while.
  test.setTimeout(180_000);
  const stored = new Map<string, Buffer>();
  const messages: string[] = [];
  const repo = { full_name: 'kilian/alvea-fichiers', name: 'alvea-fichiers', private: true, default_branch: 'main', html_url: 'https://github.com/kilian/alvea-fichiers', pushed_at: '2026-12-21T10:00:00Z' };
  await page.route('https://api.github.com/**', (route) => {
    const req = route.request();
    const path = decodeURIComponent(new URL(req.url()).pathname);
    if (path === '/user') return route.fulfill({ json: { login: 'kilian' } });
    if (path === '/user/repos' && req.method() === 'POST') return route.fulfill({ status: 201, json: repo });
    if (path === '/repos/kilian/alvea-fichiers') return route.fulfill({ json: repo });
    const file = path.match(/\/contents\/(.+)$/)?.[1];
    if (file && req.method() === 'PUT') {
      const body = req.postDataJSON() as { content: string; message: string };
      stored.set(file, Buffer.from(body.content, 'base64'));
      messages.push(body.message);
      return route.fulfill({ status: 201, json: {} });
    }
    if (file) return stored.has(file) ? route.fulfill({ body: stored.get(file)!, contentType: 'application/octet-stream' }) : route.fulfill({ status: 404, json: {} });
    if (path.includes('/git/trees/')) return route.fulfill({ json: { tree: [{ type: 'blob', path: 'pieces/roue.stl', size: 684 }, { type: 'blob', path: 'README.md', size: 3 }] } });
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'jeton-de-test'));
  await openAlveole(page, 'Tous les objets');
  await palette(page, 'réglages', /Réglages et membres/);
  await page.getByLabel('Où ranger les fichiers').selectOption({ label: 'un nouveau dépôt GitHub privé…' });
  await expect(page.getByTestId('file-storage')).toContainText('Les nouveaux fichiers et modèles 3D y sont ajoutés');
  await page.keyboard.press('Escape');

  const cube = cubeStl();
  await pick(page, [{ name: 'Pièce n°1.stl', mimeType: '', buffer: cube }], () => palette(page, 'ajouter fichiers', /Ajouter des fichiers/));
  await expect(page.getByTestId('file-preview')).toContainText('Rangé dans kilian/alvea-fichiers', { timeout: 45_000 });
  const path = [...stored.keys()].find((k) => k.endsWith('.stl'))!;
  expect(path).toMatch(/^fichiers\/Piece-n-1-[0-9a-f]{8}\.stl$/);
  expect(stored.get(path)!.equals(cube)).toBe(true);
  expect(messages.every((m) => m.includes('[skip ci]'))).toBe(true);

  // A model the repository already holds.
  stored.set('pieces/roue.stl', cubeStl(35));
  await palette(page, 'alvea-fichiers', /alvea-fichiers/);
  await page.getByRole('button', { name: 'Parcourir ses modèles 3D et fichiers' }).click();
  await page.getByRole('button', { name: 'Ajouter pieces/roue.stl' }).click();
  await expect(page.getByTestId('context-panel').getByLabel('Titre')).toHaveValue(/roue/, { timeout: 45_000 });
  await expect(page.getByTestId('file-preview')).toContainText('Rangé dans');
  await expect(page.getByTestId('file-preview').locator('canvas')).toBeVisible();
});
