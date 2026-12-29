import { usePowerSync, useQuery } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import { useMemo } from 'react';
import { isFromGoogle, typeFromGoogle, typesIn, type AlvObject, type Id, type ObjectType, type Relation, type RelationType, type Space, type ViewDef, isVoyageRow, lifeIn, personIn, readVoyages, viewsHere, type Life } from '@alvea/model';
import { currentUserId } from './user';
import { dish, toActivity, toCached, toGitHubName, toObject, toObjectType, toOutboxEntry, toRelation, toRelationType, toSpace, toView, toViewLayout, type OutboxEntry } from './rows';

/**
 * Reactive reads. Each hook re-renders when its tables change, whoever made
 * the change (this view, another view, another tab, later the sync).
 */

/** Nothing read yet, which is not the same as nothing there. */
const UNREAD: never[] = [];
export const isRead = (rows: readonly unknown[]) => rows !== UNREAD;

export const useDb = () => usePowerSync() as PowerSyncDatabase;

export function useSpaces(): Space[] {
  const { data } = useQuery('SELECT * FROM spaces ORDER BY created_at, name');
  return useMemo(() => data.map(toSpace), [data]);
}

export interface TypeIndex {
  list: ObjectType[];
  byId: Map<Id, ObjectType>;
  byKey: Map<string, ObjectType>;
  /** The types as an alvéole sees them, with what it added; null: the Home, which sees them all. */
  in(spaceId: Id | null): TypeIndex;
  /** An object's type, as its own alvéole sees it: to be preferred to `byId` whenever there is an object. */
  of(object: Pick<AlvObject, 'typeId' | 'spaceId'> & Partial<Pick<AlvObject, 'id' | 'properties'>>): ObjectType | undefined;
}

export function indexTypes(rows: readonly ObjectType[]): TypeIndex {
  const scopes = new Map<Id | null, TypeIndex>();
  const scope = (spaceId: Id | null): TypeIndex => {
    const known = scopes.get(spaceId);
    if (known) return known;
    const list = typesIn(rows, spaceId);
    const index: TypeIndex = {
      list,
      byId: new Map(list.map((t) => [t.id, t])),
      byKey: new Map(list.map((t) => [t.key, t])),
      in: scope,
      of: (o) => {
        const type = scope(o.spaceId).byId.get(o.typeId);
        // What Google brought is Google's to change (decision 0046).
        return type && o.id && o.properties && isFromGoogle({ id: o.id, properties: o.properties }) ? typeFromGoogle(type) : type;
      },
    };
    scopes.set(spaceId, index);
    return index;
  };
  return scope(null);
}

/**
 * What was last read of the types. A panel that just opened has not read them
 * yet: without this, what one does in its first moment fails (« type introuvable »).
 */
let lastTypes: TypeIndex = indexTypes([]);

/** Every type of every alvéole, as the Home sees them: `in` and `of` narrow it. */
export function useObjectTypes(): TypeIndex {
  const { data } = useQuery('SELECT * FROM object_types ORDER BY name');
  // There are always some once the app has started: none means « not read yet ».
  return useMemo(() => (data.length > 0 ? (lastTypes = indexTypes(data.map(toObjectType))) : lastTypes), [data]);
}

export function useRelationTypes(): Map<Id, RelationType> {
  const { data } = useQuery('SELECT * FROM relation_types ORDER BY label');
  return useMemo(() => new Map(data.map(toRelationType).map((t) => [t.id, t])), [data]);
}

/** spaceId = null → every space (Home). Deleted objects are excluded. */
export function useObjects(spaceId: Id | null): AlvObject[] {
  const { data, isLoading } = useQuery(
    spaceId === null
      ? `SELECT *, ${dish()} AS dish FROM objects WHERE deleted_at IS NULL`
      : `SELECT *, ${dish()} AS dish FROM objects WHERE deleted_at IS NULL AND space_id = ?`,
    spaceId === null ? [] : [spaceId],
  );
  return useMemo(() => (isLoading ? UNREAD : data.map(toObject)), [data, isLoading]);
}

export function useObject(id: Id | null): AlvObject | null {
  const { data } = useQuery(`SELECT *, ${dish()} AS dish FROM objects WHERE id = ?`, [id ?? '']);
  return useMemo(() => (data[0] ? toObject(data[0]) : null), [data]);
}

export interface TrashedObject {
  object: AlvObject;
  /** Who put it there, when the history knows. */
  by: string | null;
}

/** What is in the trash, last one first. */
export function useTrash(spaceId: Id | null): TrashedObject[] {
  const { data } = useQuery(
    `SELECT o.*, ${dish('o')} AS dish, (SELECT a.user_id FROM activity a WHERE a.object_id = o.id AND a.action = 'delete' ORDER BY a.at DESC LIMIT 1) AS trashed_by
     FROM objects o WHERE o.deleted_at IS NOT NULL AND json_extract(o.properties, '$.erased') IS NULL AND (?1 IS NULL OR o.space_id = ?1) ORDER BY o.deleted_at DESC`,
    [spaceId],
  );
  return useMemo(() => data.map((r) => ({ object: toObject(r), by: (r as { trashed_by: string | null }).trashed_by })), [data]);
}

/** The views of everywhere; those of the Home have no alvéole. */
export function useAllViews(): ViewDef[] {
  const { data } = useQuery('SELECT * FROM views ORDER BY position');
  return useMemo(() => data.map(toView), [data]);
}

/**
 * The views of where one is (decision 0045). Taken out of all of them: from one
 * alvéole to the next, those of the first are never shown for a moment.
 */
export function useViews(spaceId: Id | null, placeId: Id | null = null, asked?: Id): ViewDef[] {
  const all = useAllViews();
  return useMemo(() => viewsHere(all, { spaceId, placeId }, currentUserId(), asked), [all, spaceId, placeId, asked]);
}

/** Relations where the object is the source or the target. */
export function useRelationsOf(objectId: Id | null): Relation[] {
  const { data } = useQuery('SELECT * FROM relations WHERE from_id = ?1 OR to_id = ?1 ORDER BY created_at', [objectId ?? '']);
  return useMemo(() => data.map(toRelation), [data]);
}

/** Ids of what belongs to an object: what is right in an alvéole. */
export function useMembersOf(objectId: Id | null): ReadonlySet<Id> {
  const { data } = useQuery<{ from_id: string }>("SELECT from_id FROM relations WHERE to_id = ? AND type_id = 'relation.belongs_to'", [objectId ?? '']);
  return useMemo(() => new Set(data.map((r) => r.from_id)), [data]);
}

/** Every relation; views keep those whose two ends they display. */
export function useAllRelations(): Relation[] {
  const { data, isLoading } = useQuery('SELECT * FROM relations');
  return useMemo(() => (isLoading ? UNREAD : data.map(toRelation)), [data, isLoading]);
}

/** Who is in each family tree, by name. */
export function useTreePeople(): ReadonlyMap<Id, readonly string[]> {
  const { data } = useQuery<{ view_id: string; layout: string | null }>("SELECT view_id, layout FROM view_items WHERE view_id = object_id AND id NOT LIKE '%.ink.%'");
  return useMemo(() => {
    const out = new Map<Id, string[]>();
    for (const r of data) {
      const name = personIn(r.layout);
      if (name) out.set(r.view_id, [...(out.get(r.view_id) ?? []), name]);
    }
    return out;
  }, [data]);
}

/** The people of the family trees, with their dates, by tree. */
export function useLives(): ReadonlyMap<Id, readonly Life[]> {
  const { data } = useQuery<{ id: string; view_id: string; layout: string | null }>("SELECT id, view_id, layout FROM view_items WHERE view_id = object_id AND id NOT LIKE '%.ink.%' AND layout LIKE '%person%'");
  return useMemo(() => {
    const out = new Map<Id, Life[]>();
    for (const r of data) {
      const life = lifeIn(r.view_id, r.id.slice(r.view_id.length + 1), r.layout);
      if (life) out.set(r.view_id, [...(out.get(r.view_id) ?? []), life]);
    }
    return out;
  }, [data]);
}

/** View-owned data (canvas positions…), keyed by object id. null until loaded. */
export function useViewLayouts<T>(viewId: Id): Map<Id, T> | null {
  const { data, isLoading } = useQuery<{ object_id: string; layout: string | null }>(
    'SELECT object_id, layout FROM view_items WHERE view_id = ?',
    [viewId],
  );
  return useMemo(() => {
    if (isLoading) return null;
    const map = new Map<Id, T>();
    for (const row of data) {
      // The voyages one makes there are rows of the view too.
      if (isVoyageRow(row)) continue;
      // A missing or broken layout just means the object gets auto-placed again.
      const layout = toViewLayout<T>(row.layout);
      if (layout) map.set(row.object_id, layout);
    }
    return map;
  }, [data, isLoading]);
}

/** The voyages of a canvas, and one's own words on their steps (decision 0059). */
export function useVoyages(viewId: Id): ReturnType<typeof readVoyages> {
  const { data } = useQuery<{ object_id: string; layout: string | null }>("SELECT object_id, layout FROM view_items WHERE view_id = ? AND (object_id LIKE 'voyage:%' OR object_id LIKE 'etape:%' OR object_id LIKE 'mot:%')", [viewId]);
  return useMemo(() => readVoyages(data, currentUserId()), [data]);
}

/** Lightweight index of every live object, for relation pickers and search. */
export function useObjectIndex(): Map<Id, AlvObject> {
  const all = useObjects(null);
  return useMemo(() => new Map(all.map((o) => [o.id, o])), [all]);
}

export function useActivity(objectId: Id | null, limit = 12) {
  const { data } = useQuery('SELECT * FROM activity WHERE object_id = ? ORDER BY at DESC LIMIT ?', [objectId ?? '', limit]);
  return useMemo(() => data.map(toActivity), [data]);
}

/** How many changes each object had, by the hour (in universal time): what the timeline shows of the history. */
export function useChangesByHour(spaceId: Id | null): Array<{ objectId: Id; hour: string; count: number }> {
  const { data } = useQuery<{ object_id: string; hour: string; n: number }>(
    `SELECT object_id, substr(at, 1, 13) AS hour, count(*) AS n FROM activity ${spaceId === null ? '' : 'WHERE space_id = ?'} GROUP BY object_id, hour`,
    spaceId === null ? [] : [spaceId],
    { throttleMs: 1000 },
  );
  return useMemo(() => data.map((r) => ({ objectId: r.object_id, hour: r.hour, count: r.n })), [data]);
}

/** What one worked on last, on any device, the latest first. */
export function useMyRecent(limit = 40): Id[] {
  const { data } = useQuery<{ object_id: string }>('SELECT object_id FROM activity WHERE user_id = ? GROUP BY object_id ORDER BY max(at) DESC LIMIT ?', [currentUserId(), limit]);
  return useMemo(() => data.map((r) => r.object_id), [data]);
}

export interface NoticeLine {
  id: string;
  objectId: Id;
  kind: string;
  title: string;
  body: string;
  at: string;
  read: boolean;
}
/** What this device has told, newest first. */
export function useNotices(limit = 40): NoticeLine[] {
  const { data } = useQuery<{ id: string; object_id: string; kind: string; title: string; body: string; at: string; read_at: string | null }>('SELECT * FROM notices ORDER BY at DESC LIMIT ?', [limit]);
  return useMemo(() => data.map((r) => ({ id: r.id, objectId: r.object_id, kind: r.kind, title: r.title, body: r.body, at: r.at, read: r.read_at !== null })), [data]);
}

export interface Member {
  id: Id;
  userId: string;
  role: string;
  /** Display name, when known (profiles arrive with sync). */
  name: string | null;
  /** Their GitHub name, when they connected it or someone gave it. */
  github: string | null;
}

/** People in an alvéole, owners first. */
export function useMembers(spaceId: Id | null): Member[] {
  const { data } = useQuery<{ id: string; user_id: string; role: string | null; name: string | null; person: string | null }>(
    `SELECT m.id, m.user_id, m.role, p.name, o.properties AS person FROM space_members m LEFT JOIN profiles p ON p.id = m.user_id
     LEFT JOIN objects o ON o.id = 'person:' || m.space_id || ':' || m.user_id
     WHERE m.space_id = ? ORDER BY m.role = 'owner' DESC, p.name`,
    [spaceId ?? ''],
  );
  return useMemo(() => data.map((r) => ({ id: r.id, userId: r.user_id, role: r.role ?? 'member', name: r.name, github: toGitHubName(r.person) })), [data]);
}

/** How many people are in my alvéoles, all told: changes when someone joins. */
export function useMembershipCount(): number {
  const { data } = useQuery<{ n: number }>('SELECT count(*) AS n FROM space_members');
  return data[0]?.n ?? 0;
}

/** The alvéole's current invitation code, if any (the newest). */
export function useInviteCode(spaceId: Id | null): string | null {
  const { data } = useQuery<{ id: string }>('SELECT id FROM space_invites WHERE space_id = ? ORDER BY created_at DESC LIMIT 1', [spaceId ?? '']);
  return data[0]?.id ?? null;
}

/** Account id → display name. */
export function useProfileNames(): Map<string, string> {
  const { data } = useQuery<{ id: string; name: string | null }>('SELECT id, name FROM profiles');
  return useMemo(() => new Map(data.filter((p) => p.name).map((p) => [p.id, p.name!])), [data]);
}

/** What was last read from GitHub under this key. undefined while the database answers. */
export function useGitHubCache<T>(key: string): T | null | undefined {
  const { data, isLoading } = useQuery<{ body: string | null }>('SELECT body FROM github_cache WHERE id = ?', [key]);
  return useMemo(() => (isLoading ? undefined : toCached<T>(data[0])), [data, isLoading]);
}

/** Changes for GitHub still waiting on this device, for one object (or all of them). */
export function useGitHubOutbox(objectId?: Id): OutboxEntry[] {
  const { data } = useQuery(
    objectId ? 'SELECT * FROM github_outbox WHERE object_id = ? ORDER BY created_at' : 'SELECT * FROM github_outbox ORDER BY created_at',
    objectId ? [objectId] : [],
  );
  return useMemo(() => data.map((r) => toOutboxEntry(r as never)), [data]);
}
