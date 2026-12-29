/**
 * Configuring views (which filters fit which property) and summarising what a
 * view shows (the dashboard). Pure: views stay a query over live objects.
 */
import { isEmptyValue } from './properties';
import { fieldValue } from './query';
import { addDays, lastDay } from './when';
import type { AlvObject, FilterOperator, Id, ObjectType, PropertyDef, PropertyKind, SelectOption, Sort, ViewDef, ViewRenderer } from './types';

export const RENDERER_LABELS: Record<ViewRenderer, string> = {
  table: 'Tableau',
  list: 'Liste',
  kanban: 'Kanban',
  canvas: 'Canvas',
  graph: 'Graphe',
  dashboard: 'Bilan',
  gallery: 'Galerie',
  calendar: 'Calendrier',
  timeline: 'Frise',
  map: 'Carte',
  pages: 'Documents',
  notebook: 'Pages',
  menu: 'Menu',
};

/**
 * Going elsewhere without leaving the views (decision 0041): which one to open
 * there. The very same if it is there too (a project has those of its alvéole);
 * else one drawn the same way, rather of the same name, or of the same types, or
 * the last looked at there; else, with none drawn that way, the last one, or the first.
 */
export function viewLike(there: readonly ViewDef[], from: ViewDef | undefined, last?: Id): ViewDef | undefined {
  const typesOf = (v: ViewDef) => [...(v.query.typeKeys ?? [])].sort().join(' ');
  const worth = (v: ViewDef) => {
    const seen = v.id === last ? 1 : 0;
    if (!from || v.renderer !== from.renderer) return seen;
    return v.id === from.id ? 100 : 8 + (v.name === from.name ? 4 : 0) + (typesOf(v) === typesOf(from) ? 2 : 0) + seen;
  };
  return there.reduce<ViewDef | undefined>((best, v) => (best && worth(best) >= worth(v) ? best : v), undefined);
}

/** A field a view can filter or sort on: the title, or a property of its types. */
export interface ViewField {
  key: string;
  label: string;
  kind: PropertyKind;
  options?: SelectOption[];
}

/** Title first, then each property once (first definition wins), in type order. */
export function viewFields(types: readonly ObjectType[]): ViewField[] {
  const fields: ViewField[] = [{ key: 'title', label: 'Titre', kind: 'text' }];
  const seen = new Set(['title']);
  for (const t of types)
    for (const d of t.properties)
      if (!d.hidden && !seen.has(d.key)) {
        seen.add(d.key);
        fields.push({ key: d.key, label: d.label, kind: d.kind, options: d.options });
      }
  return fields;
}

const OPERATORS: Record<PropertyKind, FilterOperator[]> = {
  text: ['contains', 'eq', 'isEmpty', 'isNotEmpty'],
  url: ['contains', 'isEmpty', 'isNotEmpty'],
  place: ['contains', 'eq', 'isEmpty', 'isNotEmpty'],
  number: ['eq', 'gt', 'lt', 'isEmpty', 'isNotEmpty'],
  rating: ['eq', 'gt', 'lt', 'isEmpty', 'isNotEmpty'],
  checkbox: ['eq'],
  date: ['when', 'lt', 'gt', 'eq', 'isEmpty', 'isNotEmpty'],
  select: ['in', 'eq', 'neq', 'isEmpty', 'isNotEmpty'],
  multiSelect: ['in', 'eq', 'neq', 'isEmpty', 'isNotEmpty'],
};

/** Operators that make sense for a kind of property, most useful first. */
export function operatorsFor(kind: PropertyKind): FilterOperator[] {
  return OPERATORS[kind];
}

/** How an operator reads in French, for a kind of property. */
export function operatorLabel(op: FilterOperator, kind: PropertyKind): string {
  const dated = kind === 'date';
  const multi = kind === 'multiSelect';
  switch (op) {
    case 'eq':
      return multi ? 'contient' : kind === 'checkbox' ? 'est' : dated ? 'le' : 'est';
    case 'neq':
      return multi ? 'ne contient pas' : "n'est pas";
    case 'in':
      return 'est parmi';
    case 'contains':
      return 'contient';
    case 'gt':
      return dated ? 'après le' : 'plus de';
    case 'lt':
      return dated ? 'avant le' : 'moins de';
    case 'when':
      return 'est';
    case 'isEmpty':
      return 'est vide';
    case 'isNotEmpty':
      return "n'est pas vide";
  }
}

/** Operators that need no value. */
export function operatorTakesValue(op: FilterOperator): boolean {
  return op !== 'isEmpty' && op !== 'isNotEmpty';
}

/** What clicking the head of a column does: sorted by it, then the other way round, then as before. */
export function nextSort(sorts: readonly Sort[], field: string): Sort[] {
  const now = sorts[0]?.field === field ? sorts[0].direction : null;
  return now === 'desc' ? [] : [{ field, direction: now === 'asc' ? 'desc' : 'asc' }];
}

/** Kanban and list group by a single-choice property: the candidates, status first. */
export function groupableFields(types: readonly ObjectType[]): PropertyDef[] {
  const out: PropertyDef[] = [];
  const seen = new Set<string>();
  for (const t of types)
    for (const d of t.properties)
      if (d.kind === 'select' && !seen.has(d.key)) {
        seen.add(d.key);
        out.push(d);
      }
  return out.sort((a, b) => Number(b.key === 'status') - Number(a.key === 'status'));
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export interface Count<T> {
  item: T;
  count: number;
}

export interface DashboardSummary {
  total: number;
  /** Done: the status option toned "success" (Terminé, Acceptée…). */
  done: number;
  /** Not done, due before today. */
  overdue: AlvObject[];
  /** Not done, due today or within `soonDays` days. */
  upcoming: AlvObject[];
  byType: Count<ObjectType>[];
  /** Per option of the grouping property, in option order, then "no value". */
  byGroup: Count<SelectOption | null>[];
  recent: AlvObject[];
}

/**
 * What a dashboard shows for the objects of a view. `today` is a YYYY-MM-DD
 * date; due dates compare as dates, so a task due today is not overdue.
 */
export function summarize(
  objects: readonly AlvObject[],
  typesById: ReadonlyMap<string, ObjectType>,
  groupBy: string | undefined,
  today: string,
  soonDays = 14,
): DashboardSummary {
  const optionOf = (o: AlvObject, key: string): SelectOption | undefined => {
    const def = typesById.get(o.typeId)?.properties.find((d) => d.key === key);
    const value = fieldValue(o, key);
    return def?.options?.find((opt) => opt.value === value);
  };
  const isDone = (o: AlvObject) => optionOf(o, 'status')?.tone === 'success';
  const dueOf = (o: AlvObject) => lastDay(fieldValue(o, 'due'));
  const soon = addDays(today, soonDays);

  const open = objects.filter((o) => !isDone(o));
  const byDue = (a: AlvObject, b: AlvObject) => dueOf(a)!.localeCompare(dueOf(b)!);
  const overdue = open.filter((o) => dueOf(o) !== null && dueOf(o)! < today).sort(byDue);
  const upcoming = open.filter((o) => dueOf(o) !== null && dueOf(o)! >= today && dueOf(o)! <= soon).sort(byDue);

  const typeCounts = new Map<string, number>();
  for (const o of objects) typeCounts.set(o.typeId, (typeCounts.get(o.typeId) ?? 0) + 1);
  const byType = [...typeCounts]
    .map(([id, count]) => ({ item: typesById.get(id), count }))
    .filter((c): c is Count<ObjectType> => c.item !== undefined)
    .sort((a, b) => b.count - a.count);

  const byGroup: Count<SelectOption | null>[] = [];
  if (groupBy) {
    const options: SelectOption[] = [];
    for (const o of objects) {
      const def = typesById.get(o.typeId)?.properties.find((d) => d.key === groupBy);
      for (const opt of def?.options ?? []) if (!options.some((x) => x.value === opt.value)) options.push(opt);
    }
    for (const opt of options) byGroup.push({ item: opt, count: objects.filter((o) => fieldValue(o, groupBy) === opt.value).length });
    // A file has no status at all: it is not one that lacks it.
    const can = objects.filter((o) => typesById.get(o.typeId)?.properties.some((d) => d.key === groupBy));
    const none = can.filter((o) => isEmptyValue(fieldValue(o, groupBy)) || !options.some((x) => x.value === fieldValue(o, groupBy))).length;
    if (none > 0) byGroup.push({ item: null, count: none });
  }

  const recent = [...objects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8);

  return { total: objects.length, done: objects.length - open.length, overdue, upcoming, byType, byGroup, recent };
}
