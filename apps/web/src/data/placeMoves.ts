import { FILES_IN, PLACE_TYPE, canGoIn, canMove, idThere, isPage, isPlace, looseIn, readFileChoices, type AlvObject, type Destination, type Id, type Places, type Space, type SpaceKind } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useUi } from '../state/ui';
import { asOne, noteFinal, say } from './acts';
import { eraseSpace, moveTo } from './move';
import type { Here } from './places';
import { createSpace, dropWrapper, giveViews, setFileRepository, setParent, setPlaceFiles, setSpaceKind, unwrapPlace, wrapSpace } from './repo';

/**
 * An alvéole changes place (decision 0039). For the person they are all
 * alvéoles; here, some are alvéoles with their own members (`spaces`), the
 * others are objects in one of these. Going from one kind to the other is
 * asked first: who can see it changes.
 */

const quoted = (name: string) => (name.trim() ? `«\u00a0${name.trim()}\u00a0»` : 'Cette alvéole');

export type Moved = { space: Space; object: null } | { space: null; object: AlvObject };

export function movedOf(here: Here, id: Id): Moved | null {
  const space = here.spaces.find((s) => s.id === id);
  if (space) return { space, object: null };
  const object = here.places.objects.get(id);
  return object ? { space: null, object } : null;
}
export const nameOfMoved = (m: Moved) => (m.space ? m.space.name : m.object.title || 'Sans titre');

/** The one it is seen in: that link is the one that changes. */
const holderOf = ({ places, inside }: Here, id: Id): Id | null => (inside && places.held.get(inside.id)?.includes(id) ? inside.id : (places.parents.get(id) ?? null));

/** Whether it would change anything, and is possible at all. */
export function canMovePlace(here: Here, id: Id, to: Destination): boolean {
  const m = movedOf(here, id);
  if (!m) return false;
  // By itself, only an alvéole can be.
  if ('alone' in to) return m.space ? m.space.kind !== to.alone : isPlace(m.object);
  if (m.object && to.spaceId !== m.object.spaceId && !canMove(m.object) && !isPlace(m.object)) return false;
  if (m.space) return to.spaceId !== id && (to.parentId === null || isPlace(here.places.objects.get(to.parentId)));
  if (to.parentId !== null) return canGoIn(here.places, id, to.parentId) && holderOf(here, id) !== to.parentId;
  return to.spaceId !== m.object.spaceId || holderOf(here, id) !== null;
}

/** From one kind of alvéole to the other: its members change. */
export const asksFirst = (m: Moved, to: Destination): boolean => ('alone' in to ? m.object !== null : m.space !== null);

/** At once when it can be taken back; else the dialog says what will change. */
export function movePlace(db: PowerSyncDatabase, here: Here, id: Id, to: Destination) {
  const m = movedOf(here, id);
  if (!m || !canMovePlace(here, id, to)) return;
  if (asksFirst(m, to)) return useUi.getState().setMovingPlace({ id, to });
  if (m.space) void turnSpace(db, m.space, (to as { alone: SpaceKind }).alone);
  else void putObject(db, here, m.object, to as { spaceId: Id; parentId: Id | null });
}

export async function turnSpace(db: PowerSyncDatabase, space: Space, kind: SpaceKind) {
  if (kind === 'personal') {
    const { n } = await db.get<{ n: number }>('SELECT count(*) AS n FROM space_members WHERE space_id = ?', [space.id]);
    if (n > 1) return say(`${space.name} a d’autres membres : elle reste dans Partagé tant qu’ils y sont.`);
  }
  await setSpaceKind(db, space.id, kind);
  say(`${space.name} est dans ${kind === 'group' ? 'Partagé' : 'Personnel'}.`, 'undo');
}

async function putObject(db: PowerSyncDatabase, here: Here, object: AlvObject, to: { spaceId: Id; parentId: Id | null }) {
  const space = here.spaces.find((s) => s.id === to.spaceId);
  if (!space) return;
  const from = holderOf(here, object.id);
  const parent = to.parentId ? here.places.objects.get(to.parentId) : undefined;
  const there = parent ? parent.title || 'Sans titre' : space.name;
  await asOne(`déplacement de ${quoted(object.title)} vers ${quoted(there)}`, async () => {
    await setParent(db, object.id, from, to.parentId);
    if (object.spaceId === space.id) say(`${quoted(object.title)} est dans ${there}.`, 'undo');
    // It could not leave: it is where it was.
    else if (!(await moveTo(db, object.id, space))) {
      await setParent(db, object.id, to.parentId, from);
      return false;
    } else if (here.inside?.id === object.id) useUi.getState().enter({ id: idThere(object.id, space.id), spaceId: space.id });
    return true;
  });
}

/** An alvéole with its members goes in another one, whose members it then has. */
export async function nestSpace(db: PowerSyncDatabase, places: Places, space: Space, to: { space: Space; parentId: Id | null }): Promise<boolean> {
  return asOne('', async () => {
    const loose = looseIn(places, space.id).map((id) => places.objects.get(id)!);
    // Made for one repository, or for one alvéole of the same name: that one goes, with nothing around it.
    const only = loose.length === 1 && isPlace(loose[0]) && loose[0]!.title.trim().toLocaleLowerCase('fr') === space.name.trim().toLocaleLowerCase('fr') ? loose[0]! : null;
    const id = only?.id ?? (await wrapSpace(db, space.id, space.name, loose.map((o) => o.id)));
    if (!(await moveTo(db, id, to.space))) {
      if (!only) await dropWrapper(db, id);
      return false;
    }
    const there = idThere(id, to.space.id);
    // What it chose for its files stays its choice.
    const { repository } = readFileChoices(places)(space.id, null);
    if (repository && !only?.properties[FILES_IN]) await setPlaceFiles(db, there, String(repository.properties.repo));
    if (to.parentId) await setParent(db, there, null, to.parentId);
    await giveViews(db, { spaceId: space.id, placeId: null }, { spaceId: to.space.id, placeId: there });
    const left = await db.get<{ n: number }>("SELECT count(*) AS n FROM objects WHERE space_id = ? AND deleted_at IS NULL AND id NOT LIKE 'person:%'", [space.id]);
    // Never erased with something in it.
    if (left.n === 0) await eraseSpace(db, space.id);
    noteFinal(`déplacement de ${quoted(space.name)} dans ${quoted(to.space.name)}`, 'Pour en refaire une alvéole à part, déplace-la de nouveau.');
    useUi.getState().enter({ id: there, spaceId: to.space.id });
    say(left.n === 0 ? `${quoted(space.name)} est dans ${to.space.name}.` : `${quoted(space.name)} est dans ${to.space.name}, mais tout n’a pas pu suivre : l’ancienne alvéole reste, avec ${left.n} élément${left.n > 1 ? 's' : ''}.`);
    return true;
  });
}

/** One that was in another stands by itself, with members of its own. */
export async function raisePlace(db: PowerSyncDatabase, here: Here, object: AlvObject, kind: SpaceKind): Promise<boolean> {
  return asOne('', async () => {
    const name = object.title.trim() || 'Sans titre';
    const from = holderOf(here, object.id);
    const { repository } = readFileChoices(here.places)(object.spaceId, object.id);
    const spaceId = await createSpace(db, name, kind);
    await setParent(db, object.id, from, null);
    if (!(await moveTo(db, object.id, { id: spaceId, name }))) {
      await setParent(db, object.id, null, from);
      await eraseSpace(db, spaceId);
      return false;
    }
    if (object.typeId === PLACE_TYPE) await unwrapPlace(db, spaceId, object.id, isPage(object));
    // Its files go on where they went, if that repository came along.
    const kept = repository !== null && (await setFileRepository(db, spaceId, repository.id));
    noteFinal(`passage de ${quoted(name)} en alvéole à part`, 'Pour la remettre où elle était, déplace-la de nouveau.');
    useUi.getState().goToSpace(spaceId);
    say(`${quoted(name)} est une alvéole à part, dans ${kind === 'group' ? 'Partagé' : 'Personnel'}.${repository && !kept ? ` Ses nouvelles images et ses nouveaux fichiers vont sur Alvéa : un dépôt GitHub se choisit dans ses réglages.` : ''}`);
    return true;
  });
}

/** What a cell stands for, for the one carried over it. Null: nothing to put there. */
export function targetOf(here: Here, key: string, carried: Id): Destination | { door: SpaceKind } | null {
  const door = here.doors.findIndex((d) => d.key === key);
  const space = here.spaces.find((s) => s.id === key);
  // The door of one's only alvéole: another alvéole goes beside it, not in it.
  if (door >= 0 && (!space || movedOf(here, carried)?.space)) return { door: door === 0 ? 'personal' : 'group' };
  if (space) return { spaceId: space.id, parentId: null };
  const object = here.places.objects.get(key);
  return object && isPlace(object) ? { spaceId: object.spaceId, parentId: object.id } : null;
}
export const canDrop = (here: Here, id: Id, target: Destination | { door: SpaceKind } | null): boolean => target !== null && ('door' in target ? (movedOf(here, id)?.space ? canMovePlace(here, id, { alone: target.door }) : movedOf(here, id) !== null) : canMovePlace(here, id, target));

export function dropPlace(db: PowerSyncDatabase, here: Here, id: Id, target: Destination | { door: SpaceKind }) {
  if (!('door' in target)) movePlace(db, here, id, target);
  else if (movedOf(here, id)?.space) movePlace(db, here, id, { alone: target.door });
  // Behind the door there are several: which one is asked.
  else useUi.getState().setMovingPlace({ id, door: target.door });
}
