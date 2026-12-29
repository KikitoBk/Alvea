import { QUIET_TYPE_KEYS, insideOf, isPlace, isEmptyValue, runQuery, type AlvObject, type ObjectType, type PropertyDef, type ViewDef, type ViewRenderer } from '@alvea/model';
import { useMemo } from 'react';
import { useMembersOf, type TypeIndex } from '../data/hooks';
import { useHere } from '../data/places';

/** Types a view is about: its typeKeys, or every type but the quiet ones (commits, people) when it has none. */
export function viewTypes(view: ViewDef, types: TypeIndex): ObjectType[] {
  const keys = view.query.typeKeys;
  if (!keys || keys.length === 0) return types.list.filter((t) => !QUIET_TYPE_KEYS.has(t.key));
  return keys.map((k) => types.byKey.get(k)).filter((t): t is ObjectType => !!t);
}

const FIRST_MADE: Partial<Record<ViewRenderer, string>> = { calendar: 'event', timeline: 'event', map: 'document', gallery: 'media_item', pages: 'document', notebook: 'sheet', menu: 'meal' };
/** The type new objects get when created from this view. */
export function defaultTypeFor(view: ViewDef, types: TypeIndex): ObjectType | undefined {
  // Nothing there to go by, or everything there is (canvas, graph): what one most often makes that way.
  const keys = view.query.typeKeys;
  if (!keys || keys.length === 0) return types.byKey.get(FIRST_MADE[view.renderer] ?? 'task');
  return viewTypes(view, types).find((t) => !QUIET_TYPE_KEYS.has(t.key)) ?? types.byKey.get('task');
}

/**
 * Whether one can add there. An issue starts at the first column, the others
 * are what becomes of it; a pull request is opened from its issue.
 */
export function canAdd(view: ViewDef, types: TypeIndex, group?: { def: PropertyDef; value: string | null }): boolean {
  const key = defaultTypeFor(view, types)?.key;
  if (key === 'pull_request') return false;
  return key !== 'issue' || group?.def.source !== 'github' || group.value === group.def.options?.[0]?.value;
}

/**
 * Property columns of a table: the view's explicit list, or every property of
 * the view's types, first definition wins when two types share a key. With
 * several types, only those most of them share: a wall of empty cells says
 * nothing. The date everything has only shows when it is chosen, the tags as
 * soon as one of `rows` has some.
 */
export function propertyColumns(view: ViewDef, types: TypeIndex, rows: readonly AlvObject[] = []): PropertyDef[] {
  const defs = new Map<string, PropertyDef>();
  const shown = viewTypes(view, types);
  for (const t of shown) for (const d of t.properties) if (!d.hidden && !defs.has(d.key)) defs.set(d.key, d);
  const wanted = view.config.columns;
  if (!wanted) {
    const shared = (d: PropertyDef) => shown.length === 1 || COMMON.has(d.key);
    // Only games: it goes without saying on each line.
    const said = view.query.filters?.find((f) => f.op === 'eq' && f.field === 'media_kind')?.field;
    const filled = (d: PropertyDef) => rows.some((o) => !isEmptyValue(o.properties[d.key]));
    // What everything has, and what only GitHub writes: once there is some.
    const used = (d: PropertyDef) => (d.implied ? d.key === 'tags' && filled(d) : !(d.source === 'github' && d.key !== 'labels' && d.key !== 'assignees') || (d.kind !== 'url' && filled(d)));
    return [...defs.values()].filter((d) => used(d) && d.key !== said && shared(d) && (view.renderer !== 'list' || reads(d)));
  }
  return wanted.map((k) => defs.get(k)).filter((d): d is PropertyDef => !!d);
}

/** On a line without headings, a bare number, an address or a branch says nothing until one asks for it. */
const reads = (d: PropertyDef) => !d.multiline && d.kind !== 'url' && (d.kind !== 'number' || !!d.unit || !!d.owner) && !(d.source === 'github' && d.kind === 'text' && d.key !== 'labels');

/** Columns that say something about things of several types. */
const COMMON = new Set(['status', 'priority', 'due', 'tags']);

/** Runs the view's query on live objects. Pure projection: no copy is stored. */
export function useViewObjects(view: ViewDef, objects: AlvObject[], types: TypeIndex): AlvObject[] {
  const { within } = view.query;
  const members = useMembersOf(within ?? null);
  const { places } = useHere();
  // In an alvéole: in those it holds too, as when one is in it.
  const held = useMemo(() => (within && isPlace(places.objects.get(within)) ? insideOf(places, within) : members), [within, places, members]);
  // By date, or by place, is how what an agenda brings is looked for (decision 0046).
  const agendas = view.renderer === 'calendar' || view.renderer === 'timeline' || view.renderer === 'map';
  return useMemo(() => runQuery(objects, view.query, types.byId, held, agendas), [objects, view.query, types.byId, held, agendas]);
}
