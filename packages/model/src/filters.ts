/**
 * Keeping to some of what a view shows (decision 0053), by what is there: the
 * values one can click on are those the things really have. What one chose is
 * told in words, always. Pure: a filter is part of a query, nothing is copied.
 */
import { isEmptyValue } from './properties';
import { fieldValue, matchesFilter } from './query';
import { byUse } from './tags';
import type { AlvObject, Filter, ObjectType, OptionTone, PropertyDef, PropertyKind, PropertyValue, PropertyValues } from './types';
import { operatorLabel, operatorTakesValue, type ViewField } from './views';
import { dayOf, formatWhen } from './when';

/** Chosen for a field: any of these. "" is having none. */
export type Chosen = Readonly<Record<string, readonly string[]>>;
export const NONE = '';

/** What one asks of a date, without saying which: it stays true tomorrow. */
export const TIMES = [
  { value: 'late', label: 'En retard' },
  { value: 'today', label: 'Aujourd’hui' },
  { value: 'week', label: 'Dans les 7 jours' },
  { value: 'later', label: 'Plus tard' },
] as const;

export interface FilterValue {
  value: string;
  label: string;
  tone?: OptionTone;
  count: number;
}
export interface FilterField {
  key: string;
  label: string;
  kind: PropertyKind;
  values: FilterValue[];
  /** Among those one filters by most: the others wait behind a click. */
  main: boolean;
}

const MAIN = ['status', 'priority', 'tags', 'due', 'date', 'labels', 'assignee', 'assignees', 'rating'];
/** Said by the chips above, or not a thing one keeps to. */
const NEVER = new Set(['media_kind', 'draft', 'number', 'comments']);
/** Beyond this, a text is what each says for itself, not what they share. */
const MANY = 24;

const late = (key: string) => (key === 'date' || key === 'release' ? 'Passé' : 'En retard');

export function asFilters(chosen: Chosen, defs: ReadonlyMap<string, Pick<PropertyDef, 'kind'>> = new Map()): Filter[] {
  return Object.entries(chosen).flatMap(([field, values]): Filter[] => (values.length === 0 ? [] : [{ field, op: defs.get(field)?.kind === 'date' ? 'when' : 'in', value: [...values] }]));
}

/** The properties of these types one can keep to, each once, with the choices of all of them. */
export function filterDefs(types: Iterable<ObjectType>): Map<string, PropertyDef> {
  const defs = new Map<string, PropertyDef>();
  for (const t of types)
    for (const d of t.properties) {
      if (d.hidden || NEVER.has(d.key) || d.multiline || d.kind === 'url' || d.kind === 'number') continue;
      const known = defs.get(d.key);
      if (!known) defs.set(d.key, d);
      // A task and a film both have a status, each its own.
      else if (d.options?.some((o) => !known.options?.some((x) => x.value === o.value))) defs.set(d.key, { ...known, options: [...(known.options ?? []), ...d.options.filter((o) => !known.options?.some((x) => x.value === o.value))] });
    }
  return defs;
}

/** Of what one chose, what makes sense there: from the tasks to the games, "à faire" says nothing any more. */
export function fitChosen(chosen: Chosen | undefined, defs: ReadonlyMap<string, PropertyDef>): Chosen {
  const out: Record<string, readonly string[]> = {};
  for (const [key, values] of Object.entries(chosen ?? {})) {
    const def = defs.get(key);
    if (!def) continue;
    const kept = def.options?.length ? values.filter((v) => v === NONE || def.options!.some((o) => o.value === v)) : values;
    if (kept.length > 0) out[key] = kept;
  }
  return out;
}

/** What to choose from, field by field. The counts are of what is left once the other fields are chosen. */
export function filterFields(objects: readonly AlvObject[], typeOf: (o: AlvObject) => ObjectType | undefined, chosen: Chosen = {}, today = dayOf(new Date())): FilterField[] {
  const defs = filterDefs(new Set(objects.flatMap((o) => typeOf(o) ?? [])));
  const filters = asFilters(chosen, defs);
  const out: FilterField[] = [];
  for (const def of defs.values()) {
    const has = objects.filter((o) => typeOf(o)?.properties.some((d) => d.key === def.key));
    const others = filters.filter((f) => f.field !== def.key);
    const left = has.filter((o) => others.every((f) => matchesFilter(o, f, typeOf(o), today)));
    const count = (value: string) => left.filter((o) => matchesFilter(o, { field: def.key, op: def.kind === 'date' ? 'when' : 'in', value: [value] }, typeOf(o), today)).length;
    const there = new Set(has.flatMap((o) => [fieldValue(o, def.key)].flat().filter((v) => !isEmptyValue(v)).map(String)));
    let values: Omit<FilterValue, 'count'>[];
    if (def.kind === 'date') values = there.size === 0 ? [] : TIMES.map(({ value, label }) => ({ value, label: value === 'late' ? late(def.key) : label }));
    else if (def.kind === 'checkbox') values = there.has('true') ? [{ value: 'true', label: 'Oui' }] : [];
    else if (def.options?.length) values = def.options.filter((o) => there.has(o.value));
    else if (def.kind === 'rating') values = [...there].sort((a, b) => Number(b) - Number(a)).map((v) => ({ value: v, label: '★'.repeat(Math.max(0, Number(v))) || '0' }));
    else if (def.kind === 'multiSelect') values = byUse([...there].map((tag) => ({ tag, count: has.filter((o) => [fieldValue(o, def.key)].flat().includes(tag)).length }))).map(({ tag }) => ({ value: tag, label: tag }));
    // A name several things share: who does it, who made it. Not what each says for itself.
    else values = there.size === 0 || there.size > MANY || (there.size === has.filter((o) => !isEmptyValue(fieldValue(o, def.key))).length && !MAIN.includes(def.key)) ? [] : [...there].sort((a, b) => a.localeCompare(b, 'fr')).map((v) => ({ value: v, label: v }));
    const told = values.map((v): FilterValue => ({ ...v, count: count(v.value) })).filter((v) => def.kind !== 'date' || v.count > 0 || chosen[def.key]?.includes(v.value));
    if (told.length === 0) continue;
    if (has.some((o) => isEmptyValue(fieldValue(o, def.key)) || (def.kind === 'checkbox' && fieldValue(o, def.key) === false))) told.push({ value: NONE, label: without(def), count: count(NONE) });
    // One value, that all have: nothing to keep to.
    if (told.length === 1 && has.length === objects.length && !chosen[def.key]?.length) continue;
    out.push({ key: def.key, label: def.label, kind: def.kind, values: told, main: MAIN.includes(def.key) });
  }
  const at = (f: FilterField) => (f.main ? MAIN.indexOf(f.key) : MAIN.length);
  return out.sort((a, b) => at(a) - at(b));
}

/** "Sans statut", "Sans tag": having none of it. */
export function without(def: Pick<PropertyDef, 'key' | 'label' | 'kind'>): string {
  if (def.kind === 'checkbox') return 'Non';
  if (def.key === 'tags') return 'Sans tag';
  if (def.key === 'labels') return 'Sans étiquette';
  if (def.key === 'assignee' || def.key === 'assignees') return 'À personne';
  return `Sans ${def.label.toLocaleLowerCase('fr')}`;
}

/** A filter in words: "Statut : À faire, En cours", "#jardin", "Titre contient « saut »". */
export function sayFilter({ field, op, value }: Filter, def: Pick<ViewField, 'label' | 'kind' | 'options'> | undefined): string {
  const label = def?.label ?? field;
  const kind = def?.kind ?? 'text';
  const one = (v: PropertyValue | string): string => {
    if (v === NONE) return without({ key: field, label, kind });
    if (kind === 'date') return op === 'when' ? (v === 'late' ? late(field) : (TIMES.find((t) => t.value === v)?.label ?? String(v))) : formatWhen(v) || String(v);
    if (kind === 'rating') return '★'.repeat(Math.max(0, Number(v))) || '0';
    if (typeof v === 'boolean' || kind === 'checkbox') return v === true || v === 'true' ? 'oui' : 'non';
    return def?.options?.find((o) => o.value === v)?.label ?? (kind === 'multiSelect' ? `#${String(v)}` : String(v ?? ''));
  };
  const list = (Array.isArray(value) ? value : [value ?? '']).map(one);
  if (op === 'in' || op === 'when' || op === 'eq') {
    // What says it all by itself: a tag, "en retard", "sans statut".
    const alone = (kind === 'multiSelect' && !def?.options?.length) || op === 'when' || (Array.isArray(value) && value.every((v) => v === NONE) && kind !== 'checkbox');
    return alone ? list.join(', ') : `${label} : ${list.join(', ')}`;
  }
  return `${label} ${operatorLabel(op, kind)}${operatorTakesValue(op) ? ` ${kind === 'text' || kind === 'url' ? `« ${list.join(', ')} »` : list.join(', ')}` : ''}`;
}

/** What one makes among things one keeps to is one of them: it starts with what they all have. */
export function startsWith(filters: readonly Filter[], type: ObjectType, today = dayOf(new Date())): PropertyValues {
  const out: PropertyValues = {};
  for (const { field, op, value } of filters) {
    const def = type.properties.find((d) => d.key === field);
    const only = Array.isArray(value) ? (value.length === 1 ? value[0]! : null) : (value ?? null);
    if (!def || def.source || only === null || only === NONE) continue;
    if (op === 'when' && only === 'today') out[field] = today;
    if (op !== 'in' && op !== 'eq') continue;
    if (def.kind === 'multiSelect') out[field] = [String(only)];
    else if (def.kind === 'checkbox') {
      if (only === true || only === 'true') out[field] = true;
    } else if (def.kind === 'select') {
      if (def.options?.some((o) => o.value === only)) out[field] = only;
    } else if (def.kind === 'rating') out[field] = Number(only);
    else if (def.kind !== 'date') out[field] = only;
  }
  return out;
}
