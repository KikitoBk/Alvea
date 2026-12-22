import type { Id, LocalDesign } from '@alvea/model';

/**
 * The designs Penpot works on, on this device (decision 0022). Shared with
 * its service worker (packages/penpot/web/sw.js), which writes `text` and what
 * describes it at each edit: same database, same shape, on both sides.
 */
export interface DesignRecord extends LocalDesign {
  id: Id;
  /** The design as Penpot's server module writes it. null: to be made. */
  text: string | null;
  /** Pictures of boards made on this device, for the same module. Not part of the design. */
  thumbnails?: string;
  name: string;
  person?: string;
  theme?: 'dark' | 'light';
  /** Set while the editor has it. */
  openedAt: number | null;
  /** Hashes of its pictures, and of the picture of its first board. */
  media?: string[];
  preview?: string | null;
  boards?: number;
  /** Kept states that a newer one replaced, still online. */
  stale?: string[];
}

export const DESIGN_CHANNEL = 'alvea-designs';
const STORE = 'designs';

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('alvea-designs', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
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
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Écriture interrompue'));
  });
}

export const getLocalDesign = (id: Id) => run<DesignRecord | undefined>('readonly', (s) => s.get(id) as IDBRequest<DesignRecord | undefined>);
export const getLocalDesigns = async () => (await run<DesignRecord[]>('readonly', (s) => s.getAll() as IDBRequest<DesignRecord[]>)) ?? [];
export const putLocalDesign = (design: DesignRecord) => run('readwrite', (s) => s.put(design)).then(() => undefined);
export const deleteLocalDesign = (id: Id) => run('readwrite', (s) => s.delete(id)).then(() => undefined);
export const clearLocalDesigns = () => run('readwrite', (s) => s.clear()).then(() => undefined);

/** Changes some fields, leaving those the service worker may be writing at the same time. */
export async function patchLocalDesign(id: Id, patch: Partial<DesignRecord>): Promise<void> {
  await run('readwrite', (s) => {
    const get = s.get(id) as IDBRequest<DesignRecord | undefined>;
    get.onsuccess = () => get.result && s.put({ ...get.result, ...patch });
  });
}
