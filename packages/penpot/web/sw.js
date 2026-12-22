// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Stands where Penpot's server would be (decision 0022): answers its API from
 * the design kept on this device, serves its pictures, and keeps the editor's
 * own files so that it opens without network.
 */
import { strToU8, zipSync } from 'fflate';
import * as server from '../dist/server.js';

const VERSION = '__VERSION__';
const STATIC = `penpot-${VERSION}`;
const FONTS = 'penpot-fonts';
const scope = new URL('./', self.location.href).pathname;

self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('penpot-') && name !== STATIC && name !== FONTS) await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);

// --- What is on the device

const opened = new Map();
function database(name, version, upgrade) {
  let db = opened.get(name);
  if (!db) {
    db = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, version);
      request.onupgradeneeded = () => upgrade(request.result);
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          opened.delete(name);
        };
        resolve(request.result);
      };
      request.onerror = () => {
        opened.delete(name);
        reject(request.error);
      };
    });
    opened.set(name, db);
  }
  return db;
}
/** The same two databases as Alvéa's: apps/web/src/data/designs.ts and blobs.ts. */
const designs = () => database('alvea-designs', 1, (db) => db.createObjectStore('designs', { keyPath: 'id' }));
const files = () => database('alvea-files', 1, (db) => db.createObjectStore('blobs', { keyPath: 'key' }));

async function run(opening, store, mode, work) {
  const db = await opening();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
const getBlob = async (key) => (await run(files, 'blobs', 'readonly', (s) => s.get(key)))?.blob;
async function putBlob(key, blob) {
  if (await getBlob(key)) return;
  await run(files, 'blobs', 'readwrite', (s) => s.put({ key, blob, online: [], usedAt: Date.now() }));
}
async function hashOf(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// --- Designs in memory, and written back

const channel = new BroadcastChannel('alvea-designs');
/** id → the `openedAt` it was loaded for: opened again by Alvéa, it is read again. */
const loaded = new Map();
let loading = null;

/** Every design Alvéa has open. The worker may have been stopped and started since. */
function ready() {
  loading ??= (async () => {
    const open = (await run(designs, 'designs', 'readonly', (s) => s.getAll())).filter((d) => d.openedAt);
    for (const d of open) {
      if (loaded.get(d.id) === d.openedAt) continue;
      server.open(d.id, d.text, { name: d.name, person: d.person, theme: d.theme, thumbnails: d.thumbnails });
      // Pictures of boards and components are made on each device, not sent.
      const lost = [];
      for (const t of server.describe(d.id).thumbnails) if (!(await getBlob(t.hash))) lost.push(t.object);
      if (lost.length) server.call('delete-file-object-thumbnails', JSON.stringify({ '~:object-ids': lost }), {});
      loaded.set(d.id, d.openedAt);
    }
    for (const id of loaded.keys())
      if (!open.some((d) => d.id === id)) {
        server.close(id);
        loaded.delete(id);
      }
  })().finally(() => {
    loading = null;
  });
  return loading;
}

const writing = new Map();
/** Writes a design on the device. Edits that come meanwhile share the next write. */
function keep(id) {
  const now = writing.get(id);
  if (now?.waiting) return now.waiting;
  const after = now?.work ?? Promise.resolve();
  const work = after
    .catch(() => undefined)
    .then(async () => {
      const entry = writing.get(id);
      if (entry) entry.waiting = null;
      const text = server.dump(id);
      const made = server.thumbnails(id);
      const { name, media, thumbnails, boards } = server.describe(id);
      // The first board one reads: its picture stands for the design in Alvéa.
      const first = [...boards].sort((a, b) => a.y - b.y || a.x - b.x).map((b) => thumbnails.find((t) => t.object.includes(b.id))).find(Boolean);
      const db = await designs();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('designs', 'readwrite');
        const store = tx.objectStore('designs');
        const get = store.get(id);
        get.onsuccess = () => store.put({ ...get.result, id, text, thumbnails: made, name, media: [...new Set(media.map((m) => m.hash))], preview: first?.hash ?? null, boards: boards.length, changedAt: Date.now() });
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      channel.postMessage({ type: 'changed', id, name });
    });
  writing.set(id, { work, waiting: now ? work : null });
  return work;
}

// --- Answers

const TRANSIT = { 'Content-Type': 'application/transit+json', 'Cache-Control': 'no-store' };
const reply = ({ status, body }) => new Response(body, { status, headers: TRANSIT });
const refuse = (status, code, hint) => new Response(JSON.stringify({ '~:type': '~:validation', '~:code': `~:${code}`, '~:hint': hint }), { status, headers: TRANSIT });

async function sizeOf(blob) {
  if (/svg/.test(blob.type)) {
    // No page here to lay an SVG out: its own words say its size.
    const root = (await blob.text()).match(/<svg[^>]*>/i)?.[0] ?? '';
    const side = (name) => Number(root.match(new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`, 'i'))?.[1]) || 0;
    const box = root.match(/viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    return { width: Math.round(side('width') || Number(box?.[1]) || 100), height: Math.round(side('height') || Number(box?.[2]) || 100) };
  }
  const picture = await createImageBitmap(blob);
  const size = { width: picture.width, height: picture.height };
  picture.close();
  return size;
}

async function addMedia(fileId, blob, name, isLocal) {
  let size;
  try {
    size = await sizeOf(blob);
  } catch {
    return refuse(400, 'invalid-image', 'Cette image ne peut pas être lue.');
  }
  const hash = await hashOf(blob);
  await putBlob(hash, blob);
  const made = server.addMedia(fileId, { name, ...size, mtype: blob.type, hash, isLocal });
  if (made.status === 200) await keep(fileId);
  return reply(made);
}

const uploads = new Map();

async function method(request, name, url) {
  await ready();
  const query = Object.fromEntries(url.searchParams);
  const form = /multipart\/form-data/.test(request.headers.get('content-type') ?? '') ? await request.formData() : null;
  switch (name) {
    case 'upload-file-media-object': {
      const content = form.get('content');
      return addMedia(String(form.get('file-id')), content, String(form.get('name') ?? content.name ?? 'image').slice(0, 250), form.get('is-local') === 'true');
    }
    case 'create-file-object-thumbnail': {
      const fileId = String(form?.get('file-id') ?? query['file-id']);
      const media = form.get('media');
      const hash = await hashOf(media);
      const objectId = String(form.get('object-id') ?? query['object-id']);
      const old = server.describe(fileId).thumbnails.find((t) => t.object === objectId)?.hash;
      await putBlob(hash, media);
      const made = server.addThumbnail(fileId, objectId, String(form.get('tag') ?? query.tag ?? 'frame'), hash);
      if (made.status === 200) await keep(fileId);
      // Redrawn at each edit: the one it replaces would pile up.
      if (old && old !== hash && !server.describe(fileId).thumbnails.some((t) => t.hash === old)) await run(files, 'blobs', 'readwrite', (s) => s.delete(old));
      return reply(made);
    }
    case 'create-upload-session': {
      const id = crypto.randomUUID();
      uploads.set(id, new Map());
      return reply({ status: 200, body: JSON.stringify({ '~:session-id': `~u${id}` }) });
    }
    case 'upload-chunk': {
      uploads.get(String(form.get('session-id')))?.set(Number(form.get('index')), form.get('content'));
      return reply({ status: 200, body: JSON.stringify({ '~:session-id': `~u${String(form.get('session-id'))}` }) });
    }
    case 'assemble-file-media-object': {
      const ask = JSON.parse(await request.text());
      const session = String(ask['~:session-id']).slice(2);
      const parts = [...(uploads.get(session) ?? [])].sort((a, b) => a[0] - b[0]).map((p) => p[1]);
      uploads.delete(session);
      return addMedia(String(ask['~:file-id']).slice(2), new Blob(parts, { type: ask['~:mtype'] }), String(ask['~:name'] ?? 'image'), ask['~:is-local'] === true);
    }
  }
  const result = server.call(name, request.method === 'GET' ? null : await request.text(), query);
  // Answered once written: what Penpot shows as saved is.
  if (result.changed) await Promise.all(result.changed.map(keep));
  return reply(result);
}

/** The design as a .penpot file: to keep elsewhere, or open in any Penpot. */
async function penpotFile(id) {
  await ready();
  const { media, name } = server.describe(id);
  const blobs = new Map();
  for (const { hash } of media) {
    const blob = await getBlob(hash);
    if (blob) blobs.set(hash, blob);
  }
  const entries = {};
  for (const [path, data] of server.toPenpot(id, blobs)) entries[path] = typeof data === 'string' ? strToU8(data) : [new Uint8Array(await data.arrayBuffer()), { level: 0 }];
  const blob = new Blob([zipSync(entries)]);
  return new Response(blob, { headers: { 'Content-Type': 'application/zip', 'X-Name': encodeURIComponent(name) } });
}

async function asset(path) {
  await ready();
  const id = path.match(/\/(?:by-id|by-file-media-id)\/([\da-f-]{36})/)?.[1];
  const found = id && server.asset(id);
  const blob = found && (await getBlob(found.hash));
  if (!blob) return new Response(null, { status: 404 });
  return new Response(blob, { headers: { 'Content-Type': found.mtype ?? blob.type, 'Cache-Control': 'private, max-age=31536000, immutable' } });
}

/** Google's fonts, asked for only when a design uses one, then kept. */
async function font(url) {
  const cache = await caches.open(FONTS);
  const kept = await cache.match(url.href);
  if (kept) return kept;
  const rest = url.pathname.split('/internal/gfonts/')[1] ?? '';
  const from = rest === 'css' ? `https://fonts.googleapis.com/css${url.search}` : `https://fonts.gstatic.com/${rest.replace(/^font\//, '')}`;
  const got = await fetch(from, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (got.ok) await cache.put(url.href, got.clone());
  return got;
}

/** The editor's own files, one version at a time. */
async function editorFile(request, url) {
  const cache = await caches.open(STATIC);
  const page = request.mode === 'navigate';
  const key = page ? new URL(url.pathname.endsWith('.html') ? url.pathname : `${scope}index.html`, url).href : url.href;
  const kept = await cache.match(key);
  if (kept) return kept;
  const got = await fetch(page ? key : request);
  if (got.ok && got.status === 200) await cache.put(key, got.clone());
  return got;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scope)) return;
  const path = url.pathname.slice(scope.length);
  const answer = (work) => event.respondWith(work.catch((e) => refuse(500, 'unexpected', e instanceof Error ? e.message : String(e))));
  const name = path.match(/^api\/main\/methods\/([\w-]+)$/)?.[1];
  if (name) return answer(method(request, name, url));
  if (path.startsWith('alvea/file/')) return answer(penpotFile(path.slice('alvea/file/'.length)));
  if (path.startsWith('api/')) return answer(Promise.resolve(refuse(400, 'method-not-available', 'Pas disponible dans Alvéa.')));
  if (path.startsWith('assets/')) return answer(asset(path));
  if (path.startsWith('internal/gfonts/')) return answer(font(url));
  if (request.method === 'GET') event.respondWith(editorFile(request, url));
});

self.addEventListener('message', (event) => {
  const { type, files: list } = event.data ?? {};
  // What the viewer and the font list need, fetched ahead so they open offline too.
  if (type === 'warm')
    event.waitUntil(
      (async () => {
        const cache = await caches.open(STATIC);
        for (const file of list) {
          const href = new URL(file, self.location.href).href;
          if (!(await cache.match(href))) await cache.add(href).catch(() => undefined);
        }
      })(),
    );
});
