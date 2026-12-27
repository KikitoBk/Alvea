import { KEPT_AT, MAX_GITHUB_SIZE, MAX_ONLINE_SIZE, describeFile, designMediaPath, designOf, designPath, designPieces, fileKind, fileOf, formatPlace, keptPlace, mediaName, parseRepo, readFileChoices, readPlaces, repoSlug, repositoryPath, storagePath, thumbKey, thumbPath, treeMedia, sheetFiles, SHEET_TYPE, TREE_TYPE, type GitHubPlace, type RepoRef, type AlvObject, type Id, type ObjectType } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { supabase, useAccount } from './account';
import { deleteLocalDesign, getLocalDesigns, patchLocalDesign } from './designStore';
import { deleteBlob, getBlob, markOffline, markOnline, onBlobChange, putBlob, trimBlobs } from './blobs';
import { fetchRepo, getRepositoryFile, githubToken, onGithubTokenChange, putRepositoryFile } from './github';
import { createObject, setFilePlace, setGitHubFields, setKeptPlace } from './repo';
import { toObject, toRelation } from './rows';
import type { ObjectRow, RelationRow } from './schema';
import { useUi } from '../state/ui';

/**
 * Files (decision 0016). Adding one writes it on the device and creates its
 * object at once; its bytes then go to the online storage (Supabase) when
 * signed in, and come down on other devices when someone opens it. Moving to
 * a personal server means another `online` here, not other code in the app.
 */

const BUCKET = 'files';
/** Reading a file whole takes memory: past this, the browser would give up. */
const MAX_SIZE = 500 * 1024 * 1024;

const online = {
  async put(path: string, blob: Blob): Promise<void> {
    const { error } = await (await supabase()).storage.from(BUCKET).upload(path, blob, { contentType: 'application/octet-stream' });
    // Same name, same content: someone sent it already.
    if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  },
  async get(path: string): Promise<Blob> {
    const { data, error } = await (await supabase()).storage.from(BUCKET).download(path);
    if (error) throw error;
    return data;
  },
  async remove(paths: string[]): Promise<void> {
    const { error } = await (await supabase()).storage.from(BUCKET).remove(paths);
    if (error) throw error;
  },
};

interface FilesState {
  /** Files being added, to say so. */
  adding: number;
  error: string | null;
  /** The online storage was never set up on the server: files stay on their device. */
  noStorage: boolean;
  /** Why GitHub did not take the last file sent there, for each repository (`repoSlug`). */
  githubErrors: Readonly<Record<string, string>>;
}
export const useFiles = create<FilesState>(() => ({ adding: 0, error: null, noStorage: false, githubErrors: {} }));

/** What GitHub last said of a repository, as its object names it. */
export function useGitHubError(repository: AlvObject | null | undefined): string | null {
  const errors = useFiles((s) => s.githubErrors);
  const ref = repository ? parseRepo(String(repository.properties.repo ?? '')) : null;
  return (ref && errors[repoSlug(ref)]) ?? null;
}

export async function hashOf(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Adds files to an alvéole, attached to an object if one is given. Returns the
 * ids of the objects made. A file that fails is said, the others go on.
 */
export async function addFiles(
  db: PowerSyncDatabase,
  files: readonly File[],
  { spaceId, types, attachTo, stored, extra }: { spaceId: Id; types: ReadonlyMap<string, ObjectType>; attachTo?: Id; stored?: GitHubPlace; extra?: Record<string, string> },
): Promise<Id[]> {
  const ids: Id[] = [];
  useFiles.setState((s) => ({ adding: s.adding + files.length, error: null }));
  for (const file of files) {
    try {
      if (file.size > MAX_SIZE) throw new Error('il dépasse 500 Mo');
      const hash = await hashOf(file);
      await putBlob(hash, file);
      const made = describeFile(file, hash);
      const type = types.get(made.typeKey);
      if (!type) throw new Error('type introuvable');
      const id = await createObject(db, { spaceId, type, title: made.title, properties: { ...made.properties, ...(stored ? { stored: formatPlace(stored) } : {}), ...extra }, within: attachTo });
      ids.push(id);
      useUi.getState().showMade(made.typeKey);
      // The picture goes along when it is ready soon; a slow one never holds the file back.
      void Promise.race([addThumb(file, file.name, hash), new Promise((r) => setTimeout(r, 8000))]).then(() => sendFiles(db));
    } catch (e) {
      const full = e instanceof DOMException && e.name === 'QuotaExceededError';
      // A folder dropped as a file cannot be read.
      const why = full ? 'il n’y a plus assez de place sur cet appareil' : e instanceof DOMException ? 'il n’a pas pu être lu' : e instanceof Error ? e.message : String(e);
      useFiles.setState({ error: `« ${file.name} » n’a pas été ajouté : ${why}.` });
    } finally {
      useFiles.setState((s) => ({ adding: s.adding - 1 }));
    }
  }
  return ids;
}

/** A small picture for canvas cards and lists. Extra: without it, the icon stays. */
export async function addThumb(file: Blob, name: string, hash: string): Promise<void> {
  // Drawing a model takes the page for a moment: let its panel open first.
  await new Promise((r) => setTimeout(r, 400));
  try {
    const kind = fileKind(name, file.type);
    if (kind === 'image') await putBlob(thumbKey(hash), await imageThumb(file, name));
    else if (kind === 'epub') {
      const { default: ePub } = await import('epubjs');
      const book = ePub(await file.arrayBuffer());
      const cover = await book.coverUrl();
      if (cover) await putBlob(thumbKey(hash), await imageThumb(await (await fetch(cover)).blob(), 'couverture.jpg'));
      book.destroy();
    } else if (kind === 'model3d') {
      const { modelThumb } = await import('../three/viewer');
      await putBlob(thumbKey(hash), await modelThumb(file, name));
    }
  } catch (e) {
    console.warn('No thumbnail for', name, e);
  }
}

const THUMB = 480;
export async function imageThumb(file: Blob, name: string): Promise<Blob> {
  const url = URL.createObjectURL(typed(file, name));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG may have no size of its own.
    const w = img.naturalWidth || THUMB;
    const h = img.naturalHeight || THUMB;
    const k = Math.min(1, THUMB / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('empty'))), 'image/webp', 0.82));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The blob with the type its name calls for, whatever the sender claimed. */
export function typed(blob: Blob, name: string, mime = blob.type): Blob {
  const kind = fileKind(name, mime);
  const type = /\.svg$/i.test(name) ? 'image/svg+xml' : kind === 'pdf' ? 'application/pdf' : kind === 'image' || kind === 'video' || kind === 'audio' ? mime : 'application/octet-stream';
  return new Blob([blob], { type });
}

/** The blobs an object is made of, in the order they are needed. */
export function blobsOf(object: AlvObject): string[] {
  const design = designOf(object);
  if (design) return designPieces(design, '').map((p) => p.key);
  if (object.typeId === TREE_TYPE) return treeMedia(object).flatMap((hash) => [thumbKey(hash), hash]);
  if (object.typeId === SHEET_TYPE) return sheetFiles(object.content).flatMap((hash) => [thumbKey(hash), hash]);
  const file = fileOf(object);
  return file ? [file.hash, thumbKey(file.hash)] : [];
}

/** Where a repository keeps one of the blobs of an object. null: it is on the account, or only here. */
export function placeOf(object: AlvObject, key: string): GitHubPlace | null {
  const hash = key.replace(/\.thumb$/, '');
  const { stored } = designOf(object) ?? {};
  const place = stored ? (hash === object.properties.hash ? stored : { ...stored, path: designMediaPath(hash) }) : (fileOf(object)?.stored ?? keptPlace(object.properties[KEPT_AT], hash));
  return place && key !== hash ? { ...place, path: thumbPath(hash) } : place;
}

/** What the trash was emptied of, until the online storage has let go of it too. */
const FORGET = 'alvea.forget';
type Forgotten = { spaceId: Id; key: string };
const forgotten = (): Forgotten[] => {
  try {
    return JSON.parse(localStorage.getItem(FORGET) ?? '[]') as Forgotten[];
  } catch {
    return [];
  }
};
const setForgotten = (list: readonly Forgotten[]) => {
  try {
    if (list.length > 0) localStorage.setItem(FORGET, JSON.stringify(list));
    else localStorage.removeItem(FORGET);
  } catch {
    // They stay online: room lost, nothing else.
  }
};

/** Objects were erased for good: their bytes go too, unless another object has the same. */
export async function forgetFiles(db: PowerSyncDatabase, objects: readonly AlvObject[]): Promise<void> {
  const gone = objects.flatMap((o) => blobsOf(o).map((key) => ({ spaceId: o.spaceId, key })));
  if (gone.length > 0) {
    const used = await keysInUse(db);
    for (const { key } of gone) if (!used.anywhere.has(key)) await deleteBlob(key);
    if (useAccount.getState().mode !== 'local') setForgotten([...forgotten(), ...gone]);
  }
  for (const o of objects) if (o.typeId === 'type.design') await deleteLocalDesign(o.id);
  void sendFiles(db);
}

/** Objects went to another alvéole: their bytes are sent there, then leave the online place of the one before. */
export async function filesMoved(db: PowerSyncDatabase, objects: readonly AlvObject[]): Promise<void> {
  // Online where they were is not online where they are: this device does not let go of them until they are sent there.
  for (const o of objects) for (const key of blobsOf(o)) await markOffline(key, o.spaceId);
  if (useAccount.getState().mode !== 'local') setForgotten([...forgotten(), ...objects.flatMap((o) => blobsOf(o).map((key) => ({ spaceId: o.spaceId, key })))]);
  void sendFiles(db);
}

/** Before an alvéole is deleted, while one may still touch its files. Without network, they stay online, unseen. */
export async function removeSpaceFiles(objects: readonly AlvObject[]): Promise<void> {
  if (useAccount.getState().mode !== 'account' || !navigator.onLine) return;
  const paths = [...new Set(objects.flatMap((o) => blobsOf(o).map((key) => storagePath(o.spaceId, key))))];
  for (let i = 0; i < paths.length; i += 100) await online.remove(paths.slice(i, i + 100)).catch((e: unknown) => console.warn('Files left online', e));
}

async function keysInUse(db: PowerSyncDatabase) {
  const anywhere = new Set<string>();
  const inSpace = new Set<string>();
  // The trash counts: what is in it can come back.
  for (const row of await db.getAll<Row>("SELECT * FROM objects WHERE type_id IN ('type.file', 'type.model3d', 'type.component', 'type.design', 'type.family_tree', 'type.sheet')")) {
    const o = toObject(row);
    for (const key of blobsOf(o)) {
      anywhere.add(key);
      inSpace.add(storagePath(o.spaceId, key));
    }
  }
  return { anywhere, inSpace };
}

async function forgetOnline(db: PowerSyncDatabase): Promise<void> {
  const list = forgotten();
  if (list.length === 0) return;
  const { inSpace } = await keysInUse(db);
  const gone = [...new Map(list.map((f) => [storagePath(f.spaceId, f.key), f])).entries()].filter(([path]) => !inSpace.has(path));
  for (let i = 0; i < gone.length; i += 100) await online.remove(gone.slice(i, i + 100).map(([path]) => path));
  // The device may still have it, for another alvéole: added here again, it would have to be sent.
  for (const [, f] of gone) await markOffline(f.key, f.spaceId);
  // What was added while they went stays for next time.
  setForgotten(forgotten().slice(list.length));
}

// ---------------------------------------------------------------------------
// Sending

type Row = ObjectRow & { id: string };
const fileRows = (db: PowerSyncDatabase) => db.getAll<Row>("SELECT * FROM objects WHERE deleted_at IS NULL AND type_id IN ('type.file', 'type.model3d', 'type.component')");

const designRows = (db: PowerSyncDatabase) => db.getAll<Row>("SELECT * FROM objects WHERE deleted_at IS NULL AND type_id = 'type.design'");

/** The files an object is made of, that are not objects: those of a family tree, the pictures put on a page. */
export const mediaOf = (object: AlvObject): string[] => (object.typeId === SHEET_TYPE ? sheetFiles(object.content) : treeMedia(object));

/** What is made of several files that are not objects: family trees, pages of a notebook. */
const mediaRows = (db: PowerSyncDatabase) => db.getAll<Row>("SELECT * FROM objects WHERE deleted_at IS NULL AND type_id IN ('type.family_tree', 'type.sheet')");

interface FileRepository extends RepoRef {
  id: Id;
  /** Only those one invites can read it, as far as its last import says. */
  closed: boolean;
}
type Chosen = (object: AlvObject) => FileRepository | null;
/** The repository that takes the files of an object, where one was chosen: for the alvéole it is in, or for one around. Null: nobody chose any. */
async function chosenRepositories(db: PowerSyncDatabase): Promise<Chosen | null> {
  // Where things are, and what was chosen: not what is written in them.
  const rows = await db.getAll<Row>("SELECT id, space_id, type_id, CASE WHEN type_id IN ('type.project', 'type.collection', 'type.repository') THEN properties END AS properties FROM objects WHERE deleted_at IS NULL");
  if (!rows.some((r) => r.type_id === 'type.repository')) return null;
  const objects = new Map(rows.map((r) => [r.id, toObject(r)]));
  const relations = await db.getAll<RelationRow & { id: string }>("SELECT * FROM relations WHERE type_id = 'relation.belongs_to'");
  const choice = readFileChoices(readPlaces(objects, relations.map(toRelation)));
  return ({ spaceId, id }) => {
    const { repository } = choice(spaceId, id);
    const ref = repository && parseRepo(String(repository.properties.repo));
    return ref ? { ...ref, id: repository.id, closed: repository.properties.is_private === true } : null;
  };
}

/** Sends to GitHub the files of the alvéoles that chose it. No Alvéa account needed. Returns whether all went. */
async function sendToGitHub(db: PowerSyncDatabase): Promise<boolean> {
  if (!githubToken()) return true;
  const repositoryOf = await chosenRepositories(db);
  if (!repositoryOf) return true;
  // One repository that refuses does not hold back what goes to another.
  const errors: Record<string, string> = {};
  const to = async (ref: RepoRef, send: () => Promise<void>) => {
    const slug = repoSlug(ref);
    if (errors[slug]) return;
    try {
      await send();
      if (useFiles.getState().githubErrors[slug]) useFiles.setState(({ githubErrors: { [slug]: _, ...others } }) => ({ githubErrors: others }));
    } catch (e) {
      errors[slug] = e instanceof Error ? e.message : String(e);
    }
  };
  for (const row of await fileRows(db)) {
    const object = toObject(row);
    const file = fileOf(object);
    const ref = repositoryOf(object);
    if (!file || !ref || file.stored) continue;
    const record = await getBlob(file.hash);
    // Online already: it was sent before GitHub was chosen, and stays there.
    if (!record || record.online.includes(object.spaceId) || record.blob.size > MAX_GITHUB_SIZE) continue;
    await to(ref, async () => {
      const path = repositoryPath(file.name, file.hash);
      await putRepositoryFile(ref, path, record.blob, file.name);
      const thumb = await getBlob(thumbKey(file.hash));
      if (thumb) await putRepositoryFile(ref, thumbPath(file.hash), thumb.blob, `la vignette de ${file.name}`);
      await setFilePlace(db, object.id, formatPlace({ owner: ref.owner, name: ref.name, path }));
      // It can be fetched again: the device may let go of it.
      await markOnline(file.hash, `github:${ref.owner}/${ref.name}`);
    });
  }
  // A design is a new file each time it is kept, and the pictures it uses once each.
  for (const row of await designRows(db)) {
    const object = toObject(row);
    const design = designOf(object);
    // What is missing of one that is there goes where it is, whatever was chosen since.
    const ref = design?.stored ?? repositoryOf(object);
    if (!design || !ref || !(await getBlob(design.hash))) continue;
    const mark = `github:${ref.owner}/${ref.name}`;
    // Sent already, but its picture can come after it.
    if (design.stored && ((await getBlob(thumbKey(design.hash)))?.online.includes(mark) ?? true)) continue;
    await to(ref, async () => {
      const path = design.stored?.path ?? designPath(object.title, design.hash);
      for (const piece of designPieces(design, path)) {
        const record = await getBlob(piece.key);
        if (!record || record.online.includes(mark) || record.blob.size > MAX_GITHUB_SIZE) continue;
        await putRepositoryFile(ref, piece.path, record.blob, object.title || 'un design');
        await markOnline(piece.key, mark);
      }
      await setFilePlace(db, object.id, formatPlace({ owner: ref.owner, name: ref.name, path }));
    });
  }
  await sendMedia(db, repositoryOf, to);
  useFiles.setState((s) => ({ githubErrors: { ...s.githubErrors, ...errors } }));
  return Object.keys(errors).length === 0;
}

/**
 * The pictures of notebooks and the photos of family trees (decision 0050),
 * each once. Only where those one invites can look: a photo in a repository
 * everyone reads could never be taken back.
 */
async function sendMedia(db: PowerSyncDatabase, repositoryOf: Chosen, to: (ref: RepoRef, send: () => Promise<void>) => Promise<void>): Promise<void> {
  const objects = (await mediaRows(db)).map(toObject).flatMap((object) => {
    const repository = repositoryOf(object);
    return repository?.closed ? [{ object, repository }] : [];
  });
  if (objects.length === 0) return;
  // The same picture on two pages, or a file of the alvéole put on one: it is there already.
  const there = new Map<string, GitHubPlace>();
  const note = (hash: string, place: GitHubPlace | null) => place && there.set(`${repoSlug(place)} ${hash}`, place);
  for (const row of await fileRows(db)) {
    const file = fileOf(toObject(row));
    if (file) note(file.hash, file.stored);
  }
  for (const { object } of objects) for (const hash of mediaOf(object)) note(hash, placeOf(object, hash));
  const asked = new Map<Id, boolean>();
  for (const { object, repository } of objects) {
    const { id, closed: _, ...ref } = repository;
    await to(ref, async () => {
      for (const hash of mediaOf(object)) {
        if (placeOf(object, hash)) continue;
        const record = await getBlob(hash);
        // On the account already: it was sent there before, and stays.
        if (record?.online.includes(object.spaceId)) continue;
        let place = there.get(`${repoSlug(ref)} ${hash}`);
        if (!place) {
          if (!record || record.blob.size > MAX_GITHUB_SIZE) continue;
          // It can have been opened to everyone since it was last imported.
          if (!asked.has(id)) {
            asked.set(id, (await fetchRepo(ref)).isPrivate);
            if (!asked.get(id)) await setGitHubFields(db, id, { is_private: false });
          }
          if (!asked.get(id)) break;
          const title = object.title.trim();
          place = { ...ref, path: repositoryPath(mediaName(title, record.blob.type), hash) };
          await putRepositoryFile(ref, place.path, record.blob, title ? `une image de ${title}` : 'une image');
          const thumb = await getBlob(thumbKey(hash));
          if (thumb) await putRepositoryFile(ref, thumbPath(hash), thumb.blob, 'une vignette');
          await markOnline(hash, `github:${ref.owner}/${ref.name}`);
          note(hash, place);
        }
        await setKeptPlace(db, object.id, hash, place);
      }
    });
  }
}

/** What this device alone has, and could send. */
async function waiting(db: PowerSyncDatabase): Promise<Array<{ spaceId: Id; key: string; blob: Blob }>> {
  const out: Array<{ spaceId: Id; key: string; blob: Blob }> = [];
  const repositoryOf = (await chosenRepositories(db)) ?? (() => null);
  for (const row of await fileRows(db)) {
    const object = toObject(row);
    const file = fileOf(object);
    if (!file || file.stored || repositoryOf(object)) continue;
    for (const key of [thumbKey(file.hash), file.hash]) {
      const record = await getBlob(key);
      if (record && !record.online.includes(object.spaceId) && record.blob.size <= MAX_ONLINE_SIZE) out.push({ spaceId: object.spaceId, key, blob: record.blob });
    }
  }
  for (const row of await designRows(db)) {
    const object = toObject(row);
    const design = designOf(object);
    if (!design || design.stored || repositoryOf(object)) continue;
    for (const { key } of designPieces(design, '')) {
      const record = await getBlob(key);
      if (record && !record.online.includes(object.spaceId) && record.blob.size <= MAX_ONLINE_SIZE) out.push({ spaceId: object.spaceId, key, blob: record.blob });
    }
  }
  for (const row of await mediaRows(db)) {
    const object = toObject(row);
    // To the account too where the repository chosen is one everyone can read, or one this device cannot write to: the others see them.
    if (repositoryOf(object)?.closed && githubToken()) continue;
    for (const key of blobsOf(object)) {
      if (placeOf(object, key)) continue;
      const record = await getBlob(key);
      if (record && !record.online.includes(object.spaceId) && record.blob.size <= MAX_ONLINE_SIZE) out.push({ spaceId: object.spaceId, key, blob: record.blob });
    }
  }
  return out;
}

/** Takes the replaced states of designs off the online storage, once the current one is there. */
async function removeStale(db: PowerSyncDatabase): Promise<void> {
  for (const local of await getLocalDesigns()) {
    if (!local.stale?.length || !local.base) continue;
    const row = await db.getOptional<Row>('SELECT * FROM objects WHERE id = ?', [local.id]);
    if (!row?.space_id || !(await getBlob(local.base))?.online.includes(row.space_id)) continue;
    await online.remove(local.stale.flatMap((hash) => [storagePath(row.space_id!, hash), storagePath(row.space_id!, thumbKey(hash))]));
    await patchLocalDesign(local.id, { stale: [] });
  }
}

/** Files that signing out now would lose. */
export async function unsentFiles(db: PowerSyncDatabase): Promise<number> {
  let n = 0;
  for (const row of await fileRows(db)) {
    const object = toObject(row);
    const file = fileOf(object);
    const record = file && (await getBlob(file.hash));
    if (record && !file.stored && !record.online.includes(object.spaceId)) n++;
  }
  for (const row of await designRows(db)) {
    const object = toObject(row);
    const design = designOf(object);
    const record = design && (await getBlob(design.hash));
    if (record && !design.stored && !record.online.includes(object.spaceId)) n++;
  }
  for (const row of await mediaRows(db)) {
    const object = toObject(row);
    for (const hash of mediaOf(object)) if (!placeOf(object, hash) && (await getBlob(hash))?.online.includes(object.spaceId) === false) n++;
  }
  return n;
}

let sending: Promise<void> | null = null;
let again = false;
let retry: ReturnType<typeof setTimeout> | undefined;

function later(db: PowerSyncDatabase) {
  clearTimeout(retry);
  retry = setTimeout(() => void sendFiles(db), 60_000);
}

/** Sends what waits, one at a time. Failures wait for the network, or for the alvéole itself to reach the server. */
export function sendFiles(db: PowerSyncDatabase): Promise<void> {
  if (sending) {
    again = true;
    return sending;
  }
  sending = (async () => {
    await Promise.resolve(); // so that `sending` is set before the end clears it
    try {
      if (!navigator.onLine) return;
      try {
        if (!(await sendToGitHub(db))) later(db);
      } catch (e) {
        console.warn('Files not sent to GitHub', e);
        later(db);
      }
      if (useAccount.getState().mode !== 'account') return;
      for (const { spaceId, key, blob } of await waiting(db)) {
        await online.put(storagePath(spaceId, key), blob);
        await markOnline(key, spaceId);
        useFiles.setState({ noStorage: false });
      }
      await removeStale(db);
      await forgetOnline(db);
      await trimBlobs();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/bucket not found/i.test(message)) useFiles.setState({ noStorage: true });
      later(db);
    } finally {
      sending = null;
      if (again) {
        again = false;
        void sendFiles(db);
      }
    }
  })();
  return sending;
}

/** Sends on start, once signed in, and when the network comes back. */
export function useFileSender(db: PowerSyncDatabase) {
  const mode = useAccount((s) => s.mode);
  useEffect(() => {
    const send = () => void sendFiles(db);
    send();
    const off = onGithubTokenChange(send);
    window.addEventListener('online', send);
    return () => {
      off();
      window.removeEventListener('online', send);
    };
  }, [db, mode]);
}

// ---------------------------------------------------------------------------
// Reading

const fetching = new Map<string, Promise<Blob>>();
/** Not online either, as far as this visit knows: thumbnails are not asked for again and again. */
const absent = new Set<string>();
// One that arrives is there for whoever looks next, even if nobody was looking when it did.
onBlobChange((key) => {
  for (const asked of absent) if (key === '*' || asked.endsWith(` ${key}`)) absent.delete(asked);
});

export async function loadBlob(spaceId: Id, key: string, place: GitHubPlace | null = null): Promise<Blob> {
  const here = await getBlob(key);
  if (here) return here.blob;
  if (!place && useAccount.getState().mode !== 'account') throw new Error('Ce fichier n’est pas sur cet appareil.');
  if (!navigator.onLine) throw new Error('Ce fichier n’est pas encore sur cet appareil : il s’ouvrira avec le réseau.');
  const path = place ? formatPlace(place) : storagePath(spaceId, key);
  let work = fetching.get(path);
  if (!work) {
    work = (place ? getRepositoryFile(place) : online.get(path))
      .then(async (blob) => {
        // Reading must not fail because the device is full: only keeping it does.
        await putBlob(key, blob, [place ? `github:${place.owner}/${place.name}` : spaceId]).catch(() => undefined);
        void trimBlobs();
        return blob;
      })
      .finally(() => fetching.delete(path));
    fetching.set(path, work);
  }
  return work.catch(() => {
    if (place) throw new Error(`Ce fichier est dans le dépôt ${place.owner}/${place.name}, que ton GitHub ne peut pas lire ici. Connecte GitHub, ou demande l’accès au dépôt.`);
    throw new Error('Ce fichier n’est pas en ligne : il attend sans doute sur l’appareil qui l’a ajouté.');
  });
}

export interface LoadedFile {
  blob: Blob | null;
  error: string | null;
}

/** A file's bytes, from here or from online. Loads again when it arrives. */
export function useBlob(spaceId: Id, key: string | null, { quiet = false, place = null as GitHubPlace | null } = {}): LoadedFile {
  const [state, setState] = useState<LoadedFile>({ blob: null, error: null });
  const shown = useRef<string | null>(null);
  useEffect(() => {
    // Only its place is new: what is shown is still it.
    setState((s) => (shown.current === key && s.blob ? s : { blob: null, error: null }));
    shown.current = key;
    if (!key) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wait = 10_000;
    // What the account does not have, a repository can.
    const asked = `${place ? formatPlace(place) : spaceId} ${key}`;
    const load = () => {
      if (quiet && absent.has(asked)) return;
      clearTimeout(retry);
      loadBlob(spaceId, key, place).then(
        // One key, one content: what is shown already never needs replacing.
        (blob) => alive && setState((s) => (s.blob ? s : { blob, error: null })),
        (e: unknown) => {
          // Unless it came while one was asking elsewhere.
          if (quiet && navigator.onLine) void getBlob(key).then((r) => !r && absent.add(asked));
          if (!alive) return;
          setState((s) => (s.blob ? s : { blob: null, error: e instanceof Error ? e.message : String(e) }));
          // Someone may just be adding it: nothing tells when it reaches the account.
          if (!quiet && !place && useAccount.getState().mode === 'account' && wait < 200_000) retry = setTimeout(load, (wait *= 2));
        },
      );
    };
    load();
    const off = onBlobChange((k) => {
      if (k === key && alive) load();
    });
    window.addEventListener('online', load);
    return () => {
      alive = false;
      clearTimeout(retry);
      off();
      window.removeEventListener('online', load);
    };
    // The place is a new object at each render: its text says whether it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceId, key, quiet, place && formatPlace(place)]);
  return state;
}

/** An address for a blob, given back to the browser when no longer shown. */
export function useBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  return url;
}

/** Whether a file is online for its alvéole. null: not on this device, so it came from there. */
export function useFileOnline(spaceId: Id, hash: string): boolean | null {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () => void getBlob(hash).then((r) => alive && setState(r ? r.online.includes(spaceId) : null));
    read();
    const off = onBlobChange((k) => (k === hash || k === '*') && read());
    return () => {
      alive = false;
      off();
    };
  }, [spaceId, hash]);
  return state;
}
