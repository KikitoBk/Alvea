import { QUIET_TYPE_KEYS, runQuery, type AlvObject, type ObjectType, type PropertyDef, type ViewDef } from '@alvea/model';
import { useMemo } from 'react';
import { useMembersOf, type TypeIndex } from '../data/hooks';

/** Types a view is about: its typeKeys, or every type but the quiet ones (commits, people) when it has none. */
export function viewTypes(view: ViewDef, types: TypeIndex): ObjectType[] {
  const keys = view.query.typeKeys;
  if (!keys || keys.length === 0) return types.list.filter((t) => !QUIET_TYPE_KEYS.has(t.key));
  return keys.map((k) => types.byKey.get(k)).filter((t): t is ObjectType => !!t);
}

/** The type new objects get when created from this view. */
export function defaultTypeFor(view: ViewDef, types: TypeIndex): ObjectType | undefined {
  // A view over every type (canvas, graph, "Tous les objets") creates tasks.
  const keys = view.query.typeKeys;
  if (!keys || keys.length === 0) return types.byKey.get('task');
  return viewTypes(view, types).find((t) => !QUIET_TYPE_KEYS.has(t.key)) ?? types.byKey.get('task');
}

/**
 * Property columns of a table: the view's explicit list, or every property of
 * the view's types, first definition wins when two types share a key.
 */
export function propertyColumns(view: ViewDef, types: TypeIndex): PropertyDef[] {
  const defs = new Map<string, PropertyDef>();
  for (const t of viewTypes(view, types)) for (const d of t.properties) if (!d.hidden && !defs.has(d.key)) defs.set(d.key, d);
  const wanted = view.config.columns;
  if (wanted) return wanted.map((k) => defs.get(k)).filter((d): d is PropertyDef => !!d);
  return [...defs.values()];
}

/** Runs the view's query on live objects. Pure projection: no copy is stored. */
export function useViewObjects(view: ViewDef, objects: AlvObject[], types: TypeIndex): AlvObject[] {
  const members = useMembersOf(view.query.within ?? null);
  return useMemo(() => runQuery(objects, view.query, types.byId, members), [objects, view.query, types.byId, members]);
}
