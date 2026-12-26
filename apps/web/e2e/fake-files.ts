import type { Page } from '@playwright/test';

/**
 * A GitHub repository that keeps files: `kilian/alvea-fichiers`, and what was
 * put in it. `several`: one for each name asked, which comes before the path.
 */
export async function fileRepository(page: Page, { isPrivate = true, several = false } = {}) {
  const stored = new Map<string, Buffer>();
  const messages: string[] = [];
  const called = (name: string) => ({ full_name: `kilian/${name}`, name, private: isPrivate, default_branch: 'main', html_url: `https://github.com/kilian/${name}`, pushed_at: '2026-12-21T10:00:00Z' });
  const repo = called('alvea-fichiers');
  await page.route('https://api.github.com/**', (route) => {
    const req = route.request();
    const path = decodeURIComponent(new URL(req.url()).pathname);
    if (path === '/user') return route.fulfill({ json: { login: 'kilian' } });
    if (path === '/user/repos' && req.method() === 'POST') return route.fulfill({ status: 201, json: several ? called((req.postDataJSON() as { name: string }).name) : repo });
    const [, name = '', inIt] = path.match(/^\/repos\/kilian\/([^/]+)(?:\/contents\/(.+))?$/) ?? [];
    if (name && !inIt) return route.fulfill({ json: several ? called(name) : repo });
    const file = inIt && (several ? `${name}:${inIt}` : inIt);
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
  return { stored, messages, repo };
}

/** The account's own storage: what was sent there, by its path. */
export async function accountStorage(page: Page) {
  const stored = new Map<string, Buffer>();
  await page.route('https://supabase.test/storage/v1/object/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?files\//, '');
    if (req.method() === 'DELETE') return route.fulfill({ json: [] });
    if (req.method() === 'POST') {
      stored.set(path, req.postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ json: { Id: '1', Key: `files/${path}` } });
    }
    return route.fulfill({ status: 400, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } });
  });
  return stored;
}

/** Another device: the objects are there, not the bytes. */
export const forgetBytes = (page: Page) =>
  page.evaluate(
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
