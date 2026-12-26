import { PLACE_TYPE } from './base-types';
import { parseRepo, repoSlug } from './github';
import { isPage, parentsOf } from './pages';
import type { AlvObject, Id, Relation } from './types';

/**
 * Alvéoles in alvéoles (decision 0038). One goes in, and finds what belongs to
 * it. Nothing is stored for that: like the tree of pages, it is read from
 * "belongs to". A repository is one too, that GitHub fills.
 */

const HOLDS = 'relation.belongs_to';
const PLACES = new Set([PLACE_TYPE, 'type.repository']);

export const isPlace = (o: Pick<AlvObject, 'typeId' | 'deletedAt'> | null | undefined): boolean => Boolean(o && !o.deletedAt && PLACES.has(o.typeId));

type Link = Pick<Relation, 'fromId' | 'toId' | 'typeId' | 'createdAt'>;
type Objects = ReadonlyMap<Id, AlvObject>;

export interface Places {
  objects: Objects;
  parents: ReadonlyMap<Id, Id>;
  /** What each object holds: several can hold the same thing (a film in two alvéoles). */
  held: ReadonlyMap<Id, readonly Id[]>;
}

export function readPlaces(objects: Objects, relations: readonly Link[]): Places {
  const held = new Map<Id, Id[]>();
  for (const r of relations) if (r.typeId === HOLDS && r.fromId !== r.toId && objects.has(r.fromId) && objects.has(r.toId)) held.set(r.toId, [...(held.get(r.toId) ?? []), r.fromId]);
  return { objects, parents: parentsOf(objects, relations), held };
}

/** Everything in it, at any depth. */
export function insideOf({ held }: Pick<Places, 'held'>, id: Id): Set<Id> {
  const out = new Set<Id>();
  const queue = [id];
  for (const at of queue)
    for (const child of held.get(at) ?? [])
      if (child !== id && !out.has(child)) {
        out.add(child);
        queue.push(child);
      }
  return out;
}

/**
 * What is in an alvéole itself, not in one that is in it: that is what it is
 * about. A repository is not one: what GitHub says of it is followed from here.
 */
export function ownIn(places: Pick<Places, 'objects' | 'held'>, spaceId: Id, insideId: Id | null): AlvObject[] {
  const { objects, held } = places;
  const isAlveole = (id: Id) => objects.get(id)?.typeId === PLACE_TYPE;
  if (insideId) {
    const own = new Set<Id>();
    const queue = [insideId];
    for (const at of queue)
      for (const id of held.get(at) ?? [])
        if (id !== insideId && !own.has(id)) {
          own.add(id);
          if (!isAlveole(id)) queue.push(id);
        }
    return [...own].map((id) => objects.get(id)!);
  }
  const here = [...objects.values()].filter((o) => o.spaceId === spaceId && !o.deletedAt);
  const alveoles = here.filter((o) => isAlveole(o.id));
  const elsewhere = new Set<Id>();
  for (const { id } of alveoles) if (!elsewhere.has(id)) for (const inIt of insideOf(places, id)) elsewhere.add(inIt);
  // Of two that hold each other, the first one read stays.
  return here.filter((o) => !elsewhere.has(o.id));
}

/** The places around an object, outermost first. */
export function placesAround({ objects, parents }: Pick<Places, 'objects' | 'parents'>, id: Id): Id[] {
  const out: Id[] = [];
  const seen = new Set([id]);
  for (let at = parents.get(id); at !== undefined && !seen.has(at); at = parents.get(at)) {
    seen.add(at);
    if (isPlace(objects.get(at))) out.unshift(at);
  }
  return out;
}

export interface PlaceContent {
  /** The places right in it. */
  places: AlvObject[];
  /** The pages that are in none of these. */
  pages: AlvObject[];
  /** All the rest that is in none of these, last changed first. */
  others: AlvObject[];
}

/**
 * What one finds on going in: an alvéole (`insideId` null), or a place in it.
 * Whatever is there is in one of the three, so that nothing seems lost.
 * `quiet`: what is only read elsewhere (commits, people).
 */
export function contentOf(places: Places, spaceId: Id, insideId: Id | null, quiet: (o: AlvObject) => boolean): PlaceContent {
  const { objects, held } = places;
  const byName = (a: AlvObject, b: AlvObject) => a.title.localeCompare(b.title, 'fr', { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id);
  const subs: AlvObject[] = [];
  const loose: AlvObject[] = [];
  if (insideId) {
    // As far as the next place, not through it: what is in there is seen there.
    const seen = new Set([insideId]);
    for (const at of seen)
      if (at === insideId || !isPlace(objects.get(at)))
        for (const id of held.get(at) ?? [])
          if (!seen.has(id)) {
            seen.add(id);
            (isPlace(objects.get(id)) ? subs : loose).push(objects.get(id)!);
          }
  } else {
    const here = [...objects.values()].filter((o) => o.spaceId === spaceId && !o.deletedAt);
    const reached = new Set<Id>();
    const show = (o: AlvObject) => {
      subs.push(o);
      reached.add(o.id);
      for (const id of insideOf(places, o.id)) reached.add(id);
    };
    const found = here.filter(isPlace).sort(byName);
    for (const o of found) if (placesAround(places, o.id).length === 0) show(o);
    // Two that hold each other: one of them comes first, or neither would be seen.
    for (const o of found) if (!reached.has(o.id)) show(o);
    loose.push(...here.filter((o) => !isPlace(o) && !reached.has(o.id)));
  }
  return {
    places: subs.sort((a, b) => Number(!a.title) - Number(!b.title) || byName(a, b)),
    pages: loose.filter(isPage),
    others: loose.filter((o) => !isPage(o) && !quiet(o)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)),
  };
}

// ---------------------------------------------------------------------------
// Changing place (decision 0039)

/** Where an alvéole can go: in another one (at its top, or in one of its places), or by itself, mine or shared. */
export type Destination = { spaceId: Id; parentId: Id | null } | { alone: 'personal' | 'group' };

/** Whether an object can go in a place: not in itself, nor in what it holds. A repository holds what GitHub says, nothing else. */
export function canGoIn(places: Pick<Places, 'objects' | 'held'>, id: Id, parentId: Id): boolean {
  const parent = places.objects.get(parentId);
  return isPlace(parent) && parent!.typeId !== 'type.repository' && parentId !== id && !insideOf(places, id).has(parentId);
}

export interface PlaceRow {
  object: AlvObject;
  depth: number;
}
/** The places of an alvéole one can put `moving` in, each under the one that holds it. */
export function placeRows(places: Places, spaceId: Id, moving: Id): PlaceRow[] {
  const out: PlaceRow[] = [];
  const seen = new Set<Id>();
  const visit = (insideId: Id | null, depth: number) => {
    for (const object of contentOf(places, spaceId, insideId, () => true).places) {
      if (seen.has(object.id) || object.spaceId !== spaceId || !canGoIn(places, moving, object.id)) continue;
      seen.add(object.id);
      out.push({ object, depth });
      visit(object.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

/**
 * What to put right in a project so that it holds a whole alvéole: what is in
 * nothing else, and one of each circle. What comes from GitHub follows its
 * repository, and people are of the alvéole itself.
 */
export function looseIn({ objects, held }: Pick<Places, 'objects' | 'held'>, spaceId: Id): Id[] {
  const here = [...objects.values()].filter((o) => o.spaceId === spaceId && !o.deletedAt && !/^(github|person):/.test(o.id));
  const inSomething = new Set(here.flatMap((o) => held.get(o.id) ?? []));
  const out = here.filter((o) => !inSomething.has(o.id)).map((o) => o.id);
  const reached = new Set<Id>();
  const reach = (id: Id) => {
    reached.add(id);
    for (const x of insideOf({ held }, id)) reached.add(x);
  };
  out.forEach(reach);
  for (const o of here)
    if (!reached.has(o.id)) {
      out.push(o.id);
      reach(o.id);
    }
  return out;
}

// ---------------------------------------------------------------------------
// Where files go (decisions 0017, 0050)

/** On an alvéole that is in another: where its files and pictures go, when that is not where those around it do. A repository, `owner/name`, or the account. */
export const FILES_IN = 'files_in';
export const ON_ACCOUNT = 'alvea';

export interface FileChoice {
  /** The repository that takes them. Null: the account. */
  repository: AlvObject | null;
  /** The alvéole it was chosen for, when that is one in the other. Null: the whole. */
  at: Id | null;
}

/**
 * Where what is added goes: to what the nearest alvéole around it chose, else
 * to what was chosen for the whole. A choice whose repository is no longer
 * there does not count. `id`: what is added, or where; null, in the whole itself.
 */
export function readFileChoices(places: Pick<Places, 'objects' | 'parents'>): (spaceId: Id, id: Id | null) => FileChoice {
  const { objects } = places;
  const repositories = new Map<string, AlvObject>();
  const whole = new Map<Id, AlvObject>();
  for (const o of [...objects.values()].filter((x) => x.typeId === 'type.repository' && !x.deletedAt).sort((a, b) => (a.id < b.id ? 1 : -1))) {
    const ref = parseRepo(String(o.properties.repo ?? ''));
    if (!ref) continue;
    repositories.set(`${o.spaceId} ${repoSlug(ref)}`, o);
    if (o.properties.stores_files === true) whole.set(o.spaceId, o);
  }
  return (spaceId, id) => {
    for (const at of id ? [id, ...placesAround(places, id).reverse()] : []) {
      const place = objects.get(at);
      const said = isPlace(place) && place!.spaceId === spaceId ? place!.properties[FILES_IN] : null;
      if (typeof said !== 'string') continue;
      if (said === ON_ACCOUNT) return { repository: null, at };
      const ref = parseRepo(said);
      const repository = ref && repositories.get(`${spaceId} ${repoSlug(ref)}`);
      if (repository) return { repository, at };
    }
    return { repository: whole.get(spaceId) ?? null, at: null };
  };
}
