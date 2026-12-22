/**
 * The bytes of files, on this device (decision 0016). IndexedDB rather than
 * the SQLite database: files are big, and sync has no business with them.
 * A file is kept under the hash of its content, a thumbnail beside it.
 */
import { clearLocalDesigns } from './designStore';

export interface StoredBlob {
  key: string;
  blob: Blob;
  /** Alvéoles whose online storage has it too. Empty: only here. */
  online: string[];
  usedAt: number;
}

const STORE = 'blobs';
/** Past this, files that are also online leave the device, least recently used first. */
const KEEP_BYTES = 500 * 1024 * 1024;

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('alvea-files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error ?? new Error('IndexedDB indisponible'));
    };
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    // Done when written, not when asked: a full disk is said, never swallowed.
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Écriture interrompue'));
  });
}

type Listener = (key: string) => void;
const listeners = new Set<Listener>();
/** Tells when a blob arrives or changes state. "*" means all of them. */
export function onBlobChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const changed = (key: string) => listeners.forEach((l) => l(key));

export const getBlob = (key: string) => run<StoredBlob | undefined>('readonly', (s) => s.get(key) as IDBRequest<StoredBlob | undefined>);

export async function putBlob(key: string, blob: Blob, online: string[] = []): Promise<void> {
  const before = await getBlob(key);
  await run('readwrite', (s) => s.put({ key, blob, online: [...new Set([...(before?.online ?? []), ...online])], usedAt: Date.now() } satisfies StoredBlob));
  changed(key);
}

export async function markOnline(key: string, spaceId: string): Promise<void> {
  const record = await getBlob(key);
  if (!record || record.online.includes(spaceId)) return;
  await run('readwrite', (s) => s.put({ ...record, online: [...record.online, spaceId] }));
  changed(key);
}

export async function markOffline(key: string, spaceId: string): Promise<void> {
  const record = await getBlob(key);
  if (!record?.online.includes(spaceId)) return;
  await run('readwrite', (s) => s.put({ ...record, online: record.online.filter((x) => x !== spaceId) }));
  changed(key);
}

export async function deleteBlob(key: string): Promise<void> {
  await run('readwrite', (s) => s.delete(key));
}

/** What this browser noted about its files and backups, for the account that leaves. */
export function forgetDeviceNotes(): void {
  try {
    localStorage.removeItem('alvea.forget');
    localStorage.removeItem('alvea.backup');
  } catch {
    // Storage unavailable: nothing was noted.
  }
}

export async function clearBlobs(): Promise<void> {
  await run('readwrite', (s) => s.clear());
  await clearLocalDesigns();
  changed('*');
}

/** Makes room, only ever dropping what can be downloaded again. */
export async function trimBlobs(): Promise<void> {
  const all = (await run<StoredBlob[]>('readonly', (s) => s.getAll() as IDBRequest<StoredBlob[]>)) ?? [];
  let total = all.reduce((n, r) => n + r.blob.size, 0);
  for (const r of all.filter((x) => x.online.length > 0).sort((a, b) => a.usedAt - b.usedAt)) {
    if (total <= KEEP_BYTES) return;
    await run('readwrite', (s) => s.delete(r.key));
    total -= r.blob.size;
  }
}
