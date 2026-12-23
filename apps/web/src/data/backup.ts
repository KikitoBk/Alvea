import { BACKUP_TABLES, compareBackup, designMediaPath, designOf, fileOf, makeBackup, newId, planRestore, readBackup, treeMedia, withDesignId, type AlvObject, type Backup, type GitHubPlace, type Id, type Row, type SpaceDiff, type TableRows } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useAccount } from './account';
import { getBlob, putBlob } from './blobs';
import { keepAllDesigns, pack, unpack } from './designs';
import { blobsOf, hashOf, loadBlob, sendFiles } from './files';
import { noteBackup } from './lastBackup';
import { applyRestore } from './repo';
import { toObject } from './rows';
import { currentUserId } from './user';

/**
 * A backup is one ordinary .zip (decision 0034): `alvea.json`, the rows, and
 * `fichiers/`, the bytes, each under the hash of its content. It is made and
 * read here, on the device: nothing goes through a server.
 */

const DATA = 'alvea.json';
const FILES = 'fichiers/';
const README = `Sauvegarde d'Alvéa.

Pour la restaurer : ouvrir Alvéa, menu du nom de l'alvéole, « Sauvegarde », « Restaurer une sauvegarde », puis choisir ce fichier .zip tel quel.

alvea.json : les alvéoles, éléments, pages, liens et vues, en clair.
fichiers/ : le contenu des fichiers joints. Leur nom est dans alvea.json, à côté de leur empreinte (« hash »).
`;

/** The library, on demand. Without workers of its own: it has little to compress. */
async function zipper() {
  const zip = await import('@zip.js/zip.js');
  zip.configure({ useWebWorkers: false });
  return zip;
}

async function rowsNow(db: PowerSyncDatabase): Promise<TableRows> {
  const out: TableRows = {};
  for (const table of BACKUP_TABLES) out[table] = await db.getAll<Row>(`SELECT * FROM ${table}`);
  return out;
}

const objectsIn = (rows: TableRows, spaces: ReadonlySet<Id>): AlvObject[] => (rows.objects ?? []).filter((o) => spaces.has(String(o.space_id))).map((o) => toObject(o as never));

/** What the files of these alvéoles weigh, as far as their objects say. */
export async function filesWeight(db: PowerSyncDatabase, spaces: ReadonlySet<Id>): Promise<{ count: number; bytes: number }> {
  const known = new Map<string, number>();
  for (const o of objectsIn(await rowsNow(db), spaces)) {
    const hash = designOf(o)?.hash ?? fileOf(o)?.hash;
    if (hash) known.set(hash, fileOf(o)?.size ?? 0);
    for (const h of treeMedia(o)) known.set(h, (await getBlob(h))?.blob.size ?? 0);
  }
  return { count: known.size, bytes: [...known.values()].reduce((a, b) => a + b, 0) };
}

export interface Progress {
  text: string;
  /** 0 to 1. */
  part: number;
}

export interface Made {
  blob: Blob;
  name: string;
  objects: number;
  files: number;
  /** Files that are neither here nor online for this device. */
  missing: string[];
}

/** Where a blob of an object is, when a repository keeps it. */
function placeOf(o: AlvObject, key: string): GitHubPlace | null {
  const design = designOf(o);
  if (!design) return fileOf(o)?.stored ?? null;
  return design.stored && (key === design.hash ? design.stored : { ...design.stored, path: designMediaPath(key) });
}

export async function makeArchive(db: PowerSyncDatabase, spaces: ReadonlySet<Id>, withFiles: boolean, progress: (p: Progress) => void): Promise<Made> {
  progress({ text: 'Lecture des éléments…', part: 0 });
  await keepAllDesigns(db);
  const rows = await rowsNow(db);
  const at = new Date();
  const backup = makeBackup(rows, spaces, currentUserId(), at.toISOString());
  const zip = await zipper();
  const writer = new zip.ZipWriter(new zip.BlobWriter('application/zip'));
  await writer.add('LISEZMOI.txt', new zip.TextReader(README));
  await writer.add(DATA, new zip.TextReader(JSON.stringify(backup)));
  const missing: string[] = [];
  const written = new Set<string>();
  if (withFiles) {
    const objects = objectsIn(backup.tables, spaces);
    for (const [i, o] of objects.entries()) {
      const main = new Set([designOf(o)?.hash ?? fileOf(o)?.hash, ...treeMedia(o)]);
      for (const key of blobsOf(o)) {
        if (written.has(key)) continue;
        progress({ text: `Fichier : ${o.title || 'sans titre'}`, part: i / objects.length });
        // A thumbnail is only taken if it is here: it can be drawn again.
        const blob = key.endsWith('.thumb') ? (await getBlob(key))?.blob : await loadBlob(o.spaceId, key, placeOf(o, key)).catch(() => undefined);
        if (blob) {
          await writer.add(`${FILES}${key}`, new zip.BlobReader(blob), { level: 0 });
          written.add(key);
        } else if (main.has(key)) missing.push(o.title || 'sans titre');
      }
    }
  }
  progress({ text: 'Écriture…', part: 1 });
  const blob = await writer.close();
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const all = (rows.spaces ?? []).length === spaces.size;
  const name = all || spaces.size !== 1 ? 'Alvéa' : String((rows.spaces ?? []).find((s) => spaces.has(s.id))?.name ?? 'Alvéa').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-');
  return { blob, name: `Sauvegarde ${name} ${day}.zip`, objects: backup.tables.objects!.length, files: [...written].filter((k) => !k.endsWith('.thumb')).length, missing };
}

/** Gives the file to the browser, which puts it with the other downloads. */
export function download({ blob, name }: Made): void {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  noteBackup();
}

export interface OpenedBackup {
  file: Blob;
  backup: Backup;
  spaces: SpaceDiff[];
  files: number;
}

/** Larger than any real one: a file made to fill the memory. */
const MOST = 1024 * 1024 * 1024;

export async function openBackup(db: PowerSyncDatabase, file: Blob): Promise<OpenedBackup> {
  const zip = await zipper();
  const reader = new zip.ZipReader(new zip.BlobReader(file));
  let entries: Awaited<ReturnType<typeof reader.getEntries>>;
  try {
    entries = await reader.getEntries();
  } catch {
    throw new Error('Ce fichier n’est pas une sauvegarde d’Alvéa, ou il est abîmé.');
  }
  const data = entries.find((e) => e.filename === DATA);
  if (!data || data.directory) throw new Error('Ce fichier .zip n’est pas une sauvegarde d’Alvéa.');
  if (data.uncompressedSize > MOST) throw new Error('Cette sauvegarde est trop grosse pour être lue ici.');
  let raw: unknown;
  try {
    raw = JSON.parse(await data.getData(new zip.TextWriter()));
  } catch {
    throw new Error('Cette sauvegarde est abîmée.');
  }
  await reader.close();
  const backup = readBackup(raw);
  return { file, backup, spaces: compareBackup(backup, await rowsNow(db)), files: entries.filter((e) => /^fichiers\/[0-9a-f]{64}$/.test(e.filename)).length };
}

export async function restore(db: PowerSyncDatabase, { file, backup }: OpenedBackup, spaces: ReadonlySet<Id>, back: boolean, progress: (p: Progress) => void): Promise<{ objects: number; spaces: Id[] }> {
  const mode = useAccount.getState().mode;
  const plan = planRestore(backup, await rowsNow(db), { spaces, back, me: currentUserId(), copies: mode === 'account' || mode === 'expired', newId });

  // The bytes first: an object never shows before what it stands for.
  const wanted = new Map<string, Id>();
  for (const o of objectsIn(backup.tables, spaces)) for (const key of blobsOf(o)) wanted.set(key, o.spaceId);
  const zip = await zipper();
  const reader = new zip.ZipReader(new zip.BlobReader(file));
  const entries = (await reader.getEntries()).filter((e) => !e.directory && e.filename.startsWith(FILES) && wanted.has(e.filename.slice(FILES.length)));
  for (const [i, entry] of entries.entries()) {
    progress({ text: 'Retour des fichiers…', part: (i / entries.length) * 0.7 });
    const key = entry.filename.slice(FILES.length);
    if (entry.directory || (await getBlob(key))) continue;
    const blob = await entry.getData(new zip.BlobWriter('application/octet-stream'));
    // Its name says what it is: anything else would pass for it.
    if (!key.endsWith('.thumb') && !(await isWhole(key, blob))) continue;
    await putBlob(key, blob);
  }
  await reader.close();
  await renameDesigns(plan.insert.objects ?? [], plan.renamed);

  await applyRestore(db, plan, (done, of) => progress({ text: 'Retour des éléments…', part: 0.7 + (0.3 * done) / Math.max(1, of) }));
  void sendFiles(db);
  return { objects: (plan.insert.objects ?? []).length + plan.update.objects.length, spaces: (plan.insert.spaces ?? []).map((s) => s.id) };
}

/** A design is packed: its hash is that of the text inside. */
async function isWhole(hash: string, blob: Blob): Promise<boolean> {
  if ((await hashOf(blob)) === hash) return true;
  try {
    return (await hashOf(new Blob([await unpack(blob)]))) === hash;
  } catch {
    return false;
  }
}

/** Penpot writes the id of a design inside it: a copy is rewritten with its own. */
async function renameDesigns(objects: Row[], renamed: ReadonlyMap<Id, Id>): Promise<void> {
  const before = new Map([...renamed].map(([a, b]) => [b, a]));
  for (const row of objects) {
    const old = before.get(row.id);
    const design = designOf(toObject(row as never));
    const record = old && design && (await getBlob(design.hash));
    if (!record) continue;
    const text = withDesignId(await unpack(record.blob), old, row.id);
    const hash = await hashOf(new Blob([text]));
    await putBlob(hash, await pack(text));
    const thumb = await getBlob(`${design.hash}.thumb`);
    if (thumb) await putBlob(`${hash}.thumb`, thumb.blob);
    const { stored: _, ...properties } = JSON.parse(String(row.properties)) as Record<string, unknown>;
    row.properties = JSON.stringify({ ...properties, hash });
  }
}
