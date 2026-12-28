import { isAgendaOnly } from './agenda';
import { QUIET_TYPE_KEYS } from './base-types';
import { asList, coercePropertyValue, isEmptyValue } from './properties';
import { occurrences, repeats, shownValue } from './repeat';
import { addDays, dayOf, daysOf, parseWhen } from './when';
import type {
  AlvObject,
  Filter,
  ObjectType,
  PropertyDef,
  PropertyValue,
  PropertyValues,
  SelectOption,
  Sort,
  ViewQuery,
} from './types';

/** Reads "title" or a property key from an object. Of what happens again, the next time. */
export function fieldValue(object: AlvObject, field: string): PropertyValue {
  if (field === 'title') return object.title;
  return asList(field, shownValue(object, field) ?? null);
}

/** Made once: asking for one at each comparison takes a second for five thousand objects. */
const inWords = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
function compare(a: PropertyValue, b: PropertyValue): number {
  // Empty values always sort last, whatever the direction.
  const ea = isEmptyValue(a);
  const eb = isEmptyValue(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return a === b ? 0 : inWords.compare(String(a), String(b));
}

/** A date with a time or an end, looked at by the day the filter asks about. */
function onDay(value: PropertyValue, { op, value: day }: Filter): PropertyValue {
  if (typeof value !== 'string' || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || value.length <= 10) return value;
  const when = parseWhen(value);
  if (!when) return value;
  const { first, last } = daysOf(when);
  return (op === 'eq' || op === 'neq') && first <= day && day <= last ? day : first;
}

/** What a date is, seen from today. What is done is never late. */
function isWhen(value: PropertyValue, wanted: string, today: string, done: boolean): boolean {
  if (wanted === '') return isEmptyValue(value);
  const when = typeof value === 'string' ? parseWhen(value) : null;
  if (!when) return false;
  const { first, last } = daysOf(when);
  if (wanted === 'late') return last < today && !done;
  if (wanted === 'today') return first <= today && today <= last;
  const week = addDays(today, 7);
  return wanted === 'week' ? last >= today && first <= week : wanted === 'later' && first > week;
}

/** `type`: what the object is, to know when it is done. */
export function matchesFilter(object: AlvObject, filter: Filter, type?: ObjectType, today = dayOf(new Date())): boolean {
  let value = onDay(fieldValue(object, filter.field), filter);
  // Any of its times is that day.
  const day = filter.value;
  if (filter.field === 'date' && (filter.op === 'eq' || filter.op === 'neq') && typeof day === 'string' && parseWhen(day)?.start === day && repeats(object.properties) && occurrences(object.properties, day, day).length > 0) value = day;
  switch (filter.op) {
    case 'isEmpty':
      return isEmptyValue(value);
    case 'isNotEmpty':
      return !isEmptyValue(value);
    case 'eq':
      // Never ticked is not ticked.
      if (typeof filter.value === 'boolean') return (value === true) === filter.value;
      return Array.isArray(value) ? value.includes(String(filter.value)) : value === filter.value;
    case 'neq':
      return Array.isArray(value) ? !value.includes(String(filter.value)) : value !== filter.value;
    case 'in': {
      const wanted = filter.value;
      if (!Array.isArray(wanted)) return false;
      // Nothing chosen yet: it keeps to nothing.
      if (wanted.length === 0) return true;
      // "" is having none, and never ticked is not ticked.
      if (isEmptyValue(value) || value === false) return wanted.includes('');
      return Array.isArray(value) ? value.some((v) => wanted.includes(v)) : wanted.includes(String(value));
    }
    case 'when':
      return [filter.value ?? []].flat().length === 0 || [filter.value ?? []].flat().some((w) => isWhen(value, String(w), today, type?.properties.find((d) => d.key === 'status')?.options?.find((o) => o.value === object.properties.status)?.tone === 'success'));
    case 'contains': {
      const needle = String(filter.value ?? '').toLocaleLowerCase('fr');
      const hay = Array.isArray(value) ? value.join(' ') : String(value ?? '');
      return hay.toLocaleLowerCase('fr').includes(needle);
    }
    case 'gt':
      return !isEmptyValue(value) && compare(value, filter.value ?? null) > 0;
    case 'lt':
      return !isEmptyValue(value) && compare(value, filter.value ?? null) < 0;
  }
}

/**
 * Applies a view query to a list of objects. Pure: the same objects can be
 * run through any number of views without being copied or modified.
 */
export function runQuery(
  objects: readonly AlvObject[],
  query: ViewQuery,
  typesById: ReadonlyMap<string, ObjectType>,
  /** Ids of what belongs to `query.within`. */
  members: ReadonlySet<string> = new Set(),
  /** Where what an agenda brings has its place among the rest: a calendar. */
  agendas = false,
): AlvObject[] {
  const typeKeys = query.typeKeys && query.typeKeys.length > 0 ? new Set(query.typeKeys) : null;
  const filters = query.filters ?? [];

  const kept = objects.filter((o) => {
    if (o.deletedAt || (query.within && !members.has(o.id))) return false;
    const type = typesById.get(o.typeId);
    if (typeKeys ? !type || !typeKeys.has(type.key) : type && QUIET_TYPE_KEYS.has(type.key)) return false;
    if (!agendas && (!typeKeys || query.mixed) && isAgendaOnly(o)) return false;
    return filters.every((f) => matchesFilter(o, f, type));
  });

  const sorts: Sort[] = query.sort && query.sort.length > 0 ? query.sort : [{ field: 'createdAt', direction: 'asc' }];

  // Select values sort by option order (À faire < En cours < Terminé), not alphabetically.
  const sortValue = (o: AlvObject, field: string): PropertyValue => {
    if (field === 'createdAt') return o.createdAt;
    if (field === 'updatedAt') return o.updatedAt;
    const value = fieldValue(o, field);
    const def = typesById.get(o.typeId)?.properties.find((d) => d.key === field);
    if (def?.kind === 'select' && typeof value === 'string') {
      const index = def.options?.findIndex((opt) => opt.value === value) ?? -1;
      return index >= 0 ? index : value;
    }
    return value;
  };

  return kept.sort((a, b) => {
    for (const s of sorts) {
      const va = sortValue(a, s.field);
      const vb = sortValue(b, s.field);
      const ea = isEmptyValue(va);
      const eb = isEmptyValue(vb);
      if (ea !== eb) return ea ? 1 : -1; // empty last in both directions
      const c = compare(va, vb);
      if (c !== 0) return s.direction === 'asc' ? c : -c;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export interface Group {
  /** null = objects with no value for the grouping property. */
  value: string | null;
  option: SelectOption | null;
  objects: AlvObject[];
}

/**
 * Splits objects into kanban columns. Every option gets a column, even when
 * empty, so the board keeps a stable shape; objects with no value (or a value
 * no longer listed) go to a leading "no value" column.
 */
export function groupBySelect(objects: readonly AlvObject[], def: PropertyDef): Group[] {
  const options = def.options ?? [];
  const groups: Group[] = options.map((option) => ({ value: option.value, option, objects: [] }));
  const byValue = new Map(groups.map((g) => [g.value, g]));
  const none: Group = { value: null, option: null, objects: [] };

  for (const object of objects) {
    const value = object.properties[def.key];
    const group = typeof value === 'string' ? byValue.get(value) : undefined;
    (group ?? none).objects.push(object);
  }
  return none.objects.length > 0 ? [none, ...groups] : groups;
}

// ---------------------------------------------------------------------------
// Patches — edits travel as per-field patches, so two people editing two
// different fields of the same object never overwrite each other.
// ---------------------------------------------------------------------------

export interface ObjectPatch {
  title?: string;
  properties?: PropertyValues;
  content?: unknown;
}

export interface PatchResult {
  object: AlvObject;
  /** field → [before, after]; empty when nothing changed. */
  diff: Record<string, [unknown, unknown]>;
}

export function applyPatch(
  object: AlvObject,
  patch: ObjectPatch,
  type: ObjectType | undefined,
  now: string,
): PatchResult {
  const diff: Record<string, [unknown, unknown]> = {};
  let title = object.title;
  let properties = object.properties;
  let content = object.content;

  if (patch.title !== undefined) {
    const next = patch.title.trim();
    if (next !== object.title) {
      diff.title = [object.title, next];
      title = next;
    }
  }

  if (patch.properties) {
    const defs = new Map((type?.properties ?? []).map((d) => [d.key, d]));
    const nextProps: PropertyValues = { ...object.properties };
    for (const [key, raw] of Object.entries(patch.properties)) {
      const def = defs.get(key);
      // Unknown keys are kept as-is: a type may have lost a property, the
      // value must not silently disappear.
      const value = def ? coercePropertyValue(def, raw) : raw;
      const before = object.properties[key] ?? null;
      if (JSON.stringify(before) !== JSON.stringify(value)) {
        diff[`properties.${key}`] = [before, value];
        if (value === null) delete nextProps[key];
        else nextProps[key] = value;
      }
    }
    properties = nextProps;
  }

  if (patch.content !== undefined && JSON.stringify(patch.content) !== JSON.stringify(object.content)) {
    diff.content = [null, null]; // body diffs are not stored, only the fact it changed
    content = patch.content;
  }

  if (Object.keys(diff).length === 0) return { object, diff };
  return { object: { ...object, title, properties, content, updatedAt: now }, diff };
}
