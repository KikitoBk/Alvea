import { designOf, fileOf, idThere, movesWith, parseRepo, repoSlug, TREE_TYPE, type AlvObject, type Id } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { noteFinal, say } from './acts';
import { useAccount } from './account';
import { getBlob } from './blobs';
import { blobsOf, filesMoved, forgetFiles, loadBlob, removeSpaceFiles } from './files';
import { deleteSpace, moveObjects } from './repo';
import { toObject, toRelation } from './rows';
import type { ObjectRow, RelationRow } from './schema';

/** Moving an object to another alvéole (decision 0035), with all that comes along: what it holds, and the files of all that. */
export async function moveTo(db: PowerSyncDatabase, id: Id, to: { id: Id; name: string }): Promise<boolean> {
  try {
    const objects = new Map((await db.getAll<ObjectRow & { id: string }>('SELECT * FROM objects WHERE deleted_at IS NULL')).map((r) => [r.id, toObject(r)]));
    const relations = (await db.getAll<RelationRow & { id: string }>("SELECT * FROM relations WHERE type_id = 'relation.belongs_to'")).map(toRelation);
    const going = movesWith(id, objects, relations).map((i) => objects.get(i)!);
    const first = going[0];
    if (!first || first.spaceId === to.id) return false;
    await checkRepositories(db, going, objects, to);
    const here = await bringHere(going);
    await moveObjects(db, going.map((o) => o.id), to.id);
    await filesMoved(db, here);
    const more = going.length - 1;
    const title = first.title.trim() ? `«\u00a0${first.title.trim()}\u00a0»` : 'L’élément';
    const github = going.some((o) => idThere(o.id, to.id) !== o.id);
    if (github) noteFinal(`déplacement de ${title} vers ${to.name}`, 'Pour le remettre où il était, déplace-le de nouveau.');
    say(`${title} est dans ${to.name}${more > 0 ? `, avec ${more > 1 ? `ses ${more} éléments` : 'l’élément qu’il contient'}` : ''}.`, github ? undefined : 'undo');
    return true;
  } catch (e: unknown) {
    say(e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** A repository is once in an alvéole, and what waits to be sent to GitHub still knows it where it was. */
async function checkRepositories(db: PowerSyncDatabase, going: readonly AlvObject[], objects: ReadonlyMap<Id, AlvObject>, to: { id: Id; name: string }) {
  const slug = (o: AlvObject) => {
    const ref = o.typeId === 'type.repository' ? parseRepo(String(o.properties.repo ?? '')) : null;
    return ref && repoSlug(ref);
  };
  const there = new Set([...objects.values()].filter((o) => o.spaceId === to.id).map(slug));
  for (const o of going) {
    const mine = slug(o);
    if (!mine) continue;
    if (there.has(mine)) throw new Error(`Le dépôt ${mine} est déjà dans ${to.name}.`);
    if (await db.getOptional('SELECT id FROM github_outbox WHERE repository_id = ?', [o.id])) throw new Error('Des modifications de ce dépôt attendent encore d’être envoyées à GitHub : déplace-le une fois qu’elles sont parties.');
  }
}

/** The files that are only online come down first: they are kept under their alvéole there. Returns those this device can send again. */
async function bringHere(objects: readonly AlvObject[]): Promise<AlvObject[]> {
  const out: AlvObject[] = [];
  for (const o of objects) {
    const main = designOf(o) ?? fileOf(o);
    // A repository keeps it under its own address: it does not move.
    if (o.typeId !== TREE_TYPE && (!main || main.stored)) continue;
    let whole = true;
    for (const key of blobsOf(o)) {
      if (await getBlob(key)) continue;
      if (useAccount.getState().mode === 'account' && !navigator.onLine) throw new Error('Il faut le réseau pour déplacer cet élément : ses fichiers ne sont pas sur cet appareil.');
      await loadBlob(o.spaceId, key).catch(() => (whole &&= key.endsWith('.thumb')));
    }
    // Nowhere to be found: it waits on the device that has it, which will send it to the right place.
    if (whole) out.push(o);
  }
  return out;
}

export async function eraseSpace(db: PowerSyncDatabase, spaceId: Id): Promise<void> {
  const objects = (await db.getAll<ObjectRow & { id: string }>('SELECT * FROM objects WHERE space_id = ?', [spaceId])).map(toObject);
  await removeSpaceFiles(objects);
  await deleteSpace(db, spaceId);
  await forgetFiles(db, objects);
}
