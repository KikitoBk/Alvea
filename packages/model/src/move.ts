import { parseRepo, repoSlug } from './github';
import type { AlvObject, Id, ObjectType, PropertyDef, Relation } from './types';

/**
 * Moving to another alvéole (decision 0035). What an object holds goes with
 * it: a list's games, a project's tasks, the files attached to them.
 */

const HOLDS = 'relation.belongs_to';

/** An id made of its alvéole and of something outside: GitHub, Google or the members would make it again where it was. */
export const staysPut = (id: Id): boolean => /^(github|person|google):/.test(id);

/** Whether an object can be sent to another alvéole by itself. An issue goes with its repository. */
export const canMove = (object: Pick<AlvObject, 'id'>): boolean => !staysPut(object.id);

/** What an id becomes in another alvéole: the same, but for what comes from GitHub or Google, which the next import must find there. */
export const idThere = (id: Id, to: Id): Id => id.replace(/^(github|google):[^:]+:/, (_, from: string) => `${from}:${to}:`);

type Held = Pick<AlvObject, 'id' | 'typeId' | 'spaceId' | 'deletedAt'> & { properties?: Record<string, unknown> };

/** The issues, pull requests and commits of a repository, in its alvéole. */
function ofRepository(repository: Held, objects: ReadonlyMap<Id, Held>): Id[] {
  const ref = repository.typeId === 'type.repository' ? parseRepo(String(repository.properties?.repo ?? '')) : null;
  if (!ref) return [];
  const start = `github:${repository.spaceId}:${repoSlug(ref)}`;
  return [...objects.values()].filter((o) => !o.deletedAt && (o.id.startsWith(`${start}#`) || o.id.startsWith(`${start}@`))).map((o) => o.id);
}

/**
 * What goes along with `id`, itself first. Something also held by another
 * object that stays (a game in two lists) stays too: its links cross alvéoles.
 */
export function movesWith(id: Id, objects: ReadonlyMap<Id, Held>, relations: readonly Pick<Relation, 'fromId' | 'toId' | 'typeId'>[]): Id[] {
  const start = objects.get(id);
  if (!start || !canMove(start)) return [];
  const here = (o: Held | undefined): o is Held => o !== undefined && !o.deletedAt && o.spaceId === start.spaceId;
  const inside = new Map<Id, Id[]>();
  const holders = new Map<Id, Id[]>();
  for (const r of relations) {
    if (r.typeId !== HOLDS || !here(objects.get(r.fromId)) || !here(objects.get(r.toId))) continue;
    inside.set(r.toId, [...(inside.get(r.toId) ?? []), r.fromId]);
    holders.set(r.fromId, [...(holders.get(r.fromId) ?? []), r.toId]);
  }
  // Everything under it, then without what something else holds, until nothing more has to stay.
  const all = new Set<Id>([id]);
  for (const at of all) for (const held of inside.get(at) ?? []) if (canMove(objects.get(held)!) || held.startsWith('google:')) all.add(held);
  for (let changed = true; changed; ) {
    changed = false;
    for (const at of all)
      if (at !== id && holders.get(at)!.some((h) => !all.has(h))) {
        all.delete(at);
        changed = true;
      }
  }
  // What comes from GitHub follows its repository, whatever else holds it.
  for (const at of [...all]) for (const item of ofRepository(objects.get(at)!, objects)) all.add(item);
  return [...all];
}

export interface TypeMove {
  /** The type there. Null: it has to be made, like the one here. */
  typeId: Id | null;
  /** Properties the objects have a value for, and that the type there does not know. */
  missing: PropertyDef[];
}

/** What a type of one alvéole becomes in another: the same one, one of the same name, or a new one. */
export function typeThere(type: ObjectType, objects: readonly Pick<AlvObject, 'properties'>[], there: readonly ObjectType[]): TypeMove {
  const same = type.spaceId === null ? there.find((t) => t.id === type.id) : there.find((t) => t.spaceId !== null && !t.extends && t.name.trim().toLocaleLowerCase('fr') === type.name.trim().toLocaleLowerCase('fr'));
  if (!same) return { typeId: null, missing: [] };
  const known = new Set(same.properties.map((d) => d.key));
  const used = new Set(objects.flatMap((o) => Object.keys(o.properties).filter((k) => o.properties[k] != null)));
  return { typeId: same.id, missing: type.properties.filter((d) => used.has(d.key) && !known.has(d.key) && !d.implied && !d.hidden) };
}
