import { usePowerSync, useQuery } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import { useMemo } from 'react';
import type { AlvObject, Id, ObjectType, Relation, RelationType, Space, ViewDef } from '@alvea/model';
import { toActivity, toObject, toObjectType, toRelation, toRelationType, toSpace, toView, toViewLayout } from './rows';

/**
 * Reactive reads. Each hook re-renders when its tables change, whoever made
 * the change (this view, another view, another tab, later the sync).
 */

export const useDb = () => usePowerSync() as PowerSyncDatabase;

export function useSpaces(): Space[] {
  const { data } = useQuery('SELECT * FROM spaces ORDER BY created_at, name');
  return useMemo(() => data.map(toSpace), [data]);
}

export interface TypeIndex {
  list: ObjectType[];
  byId: Map<Id, ObjectType>;
  byKey: Map<string, ObjectType>;
}

export function useObjectTypes(): TypeIndex {
  const { data } = useQuery('SELECT * FROM object_types ORDER BY name');
  return useMemo(() => {
    const list = data.map(toObjectType);
    return { list, byId: new Map(list.map((t) => [t.id, t])), byKey: new Map(list.map((t) => [t.key, t])) };
  }, [data]);
}

export function useRelationTypes(): Map<Id, RelationType> {
  const { data } = useQuery('SELECT * FROM relation_types ORDER BY label');
  return useMemo(() => new Map(data.map(toRelationType).map((t) => [t.id, t])), [data]);
}

/** spaceId = null → every space (Home). Deleted objects are excluded. */
export function useObjects(spaceId: Id | null): AlvObject[] {
  const { data } = useQuery(
    spaceId === null
      ? 'SELECT * FROM objects WHERE deleted_at IS NULL'
      : 'SELECT * FROM objects WHERE deleted_at IS NULL AND space_id = ?',
    spaceId === null ? [] : [spaceId],
  );
  return useMemo(() => data.map(toObject), [data]);
}

export function useObject(id: Id | null): AlvObject | null {
  const { data } = useQuery('SELECT * FROM objects WHERE id = ?', [id ?? '']);
  return useMemo(() => (data[0] ? toObject(data[0]) : null), [data]);
}

export function useViews(spaceId: Id | null): ViewDef[] {
  const { data } = useQuery(
    spaceId === null
      ? 'SELECT * FROM views WHERE space_id IS NULL ORDER BY position'
      : 'SELECT * FROM views WHERE space_id = ? ORDER BY position',
    spaceId === null ? [] : [spaceId],
  );
  return useMemo(() => data.map(toView), [data]);
}

/** Relations where the object is the source or the target. */
export function useRelationsOf(objectId: Id | null): Relation[] {
  const { data } = useQuery('SELECT * FROM relations WHERE from_id = ?1 OR to_id = ?1 ORDER BY created_at', [objectId ?? '']);
  return useMemo(() => data.map(toRelation), [data]);
}

/** Every relation; views keep those whose two ends they display. */
export function useAllRelations(): Relation[] {
  const { data } = useQuery('SELECT * FROM relations');
  return useMemo(() => data.map(toRelation), [data]);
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
      // A missing or broken layout just means the object gets auto-placed again.
      const layout = toViewLayout<T>(row.layout);
      if (layout) map.set(row.object_id, layout);
    }
    return map;
  }, [data, isLoading]);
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
