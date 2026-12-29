/**
 * Types and properties people make themselves (decision 0026). Two kinds of
 * rows, both in `object_types` and both an alvéole's own:
 * - a type of its own ("Personnage");
 * - an extension: the properties an alvéole adds to a built-in type, whose own
 *   row is rewritten at each start and so cannot hold them.
 * Everything else sees ordinary types, put together here. Pure.
 */
import { baseTypeId, QUIET_TYPE_KEYS, LIST_TYPE } from './base-types';
import { coercePropertyValue, isEmptyValue } from './properties';
import { TAGS } from './tags';
import { PLACE, PLACE_KEY, SPOT } from './where';
import type { AlvObject, Id, ObjectType, OptionTone, PropertyDef, PropertyKind, PropertyValue, PropertyValues, SelectOption } from './types';

/** The row that holds what an alvéole adds to a built-in type: the same id on every device. */
export const extensionId = (spaceId: Id, typeId: Id): Id => `ext.${spaceId}.${typeId}`;

/** The colours a type can take; the themes say what they look like. */
export const TYPE_COLORS = ['miel', 'corail', 'rose', 'violet', 'bleu', 'lagon', 'vert', 'pierre'] as const;
export type TypeColor = (typeof TYPE_COLORS)[number];

/** `object_types.icon` holds the icon, and the colour after a "/" for the types that choose theirs. */
export const formatIcon = (icon: string, color?: string) => (color ? `${icon}/${color}` : icon);
export function parseIcon(value: string | null | undefined): { icon: string; color?: TypeColor } {
  const [icon = '', color] = (value ?? '').split('/');
  return { icon: icon || 'box', ...((TYPE_COLORS as readonly string[]).includes(color ?? '') ? { color: color as TypeColor } : {}) };
}

/**
 * Everything can have a date (decision 0029). A task already has its own; the
 * other types get this one without it being written anywhere.
 */
const DATE: PropertyDef = { key: 'date', label: 'Date', kind: 'date', implied: true };
/** A place too (decision 0060). Beside a « Lieu » one made oneself, in words, it says what it is for. */
const ON_MAP: PropertyDef = { ...PLACE, label: SPOT.label };
const placeAmong = (defs: readonly PropertyDef[]): PropertyDef => (defs.some((d) => !d.archived && d.key !== PLACE_KEY && /^lieux?$/i.test(d.label.trim())) ? ON_MAP : PLACE);

/**
 * The types as an alvéole sees them: the built-in ones with what it adds, and
 * its own. `null` is the Home, which sees every alvéole's.
 */
export function typesIn(rows: readonly ObjectType[], spaceId: Id | null): ObjectType[] {
  const mine = (t: ObjectType) => t.spaceId === null || spaceId === null || t.spaceId === spaceId;
  const extensions = new Map<Id, ObjectType[]>();
  for (const t of rows) if (t.extends && mine(t)) extensions.set(t.extends, [...(extensions.get(t.extends) ?? []), t]);

  return rows
    .filter((t) => !t.extends && mine(t) && t.id !== LIST_TYPE)
    .map((t) => {
      const added = extensions.get(t.id) ?? [];
      const plain = !QUIET_TYPE_KEYS.has(t.key) && t.key !== 'component';
      const dated = plain && !t.properties.some((d) => d.key === 'date' || (d.key === 'due' && t.spaceId === null));
      // Tags too (decision 0053), but where GitHub has its own, and where one took them away.
      const every = [t, ...added].flatMap((x) => x.properties);
      const tagged = plain && !every.some((d) => d.key === TAGS.key || d.key === 'labels');
      const placed = plain && !every.some((d) => d.key === PLACE_KEY);
      const implied = [...(dated ? [DATE] : []), ...(placed ? [placeAmong(every)] : [])];
      if (added.length === 0 && t.spaceId === null) return tagged || implied.length > 0 ? { ...t, properties: [...t.properties, ...(tagged ? [TAGS] : []), ...implied] } : t;
      const properties: PropertyDef[] = [];
      const archived: PropertyDef[] = [];
      for (const source of [t, ...added]) {
        for (const d of source.properties) {
          if (d.archived) {
            archived.push(d);
            continue;
          }
          const def = source.spaceId === null ? d : { ...d, owner: source.id };
          const at = properties.findIndex((x) => x.key === d.key);
          if (at < 0) properties.push(def);
          // The Home, where two alvéoles added the same one with choices of their own.
          else if (properties[at]!.owner && def.kind === properties[at]!.kind) properties[at] = { ...properties[at]!, options: mergeOptions(properties[at]!.options, d.options) };
        }
        if (source === t && tagged) properties.push(TAGS);
      }
      return { ...t, properties: [...properties, ...implied], archived };
    });
}

function mergeOptions(a: SelectOption[] | undefined, b: SelectOption[] | undefined): SelectOption[] | undefined {
  if (!a || !b) return a ?? b;
  return [...a, ...b.filter((o) => !a.some((x) => x.value === o.value))];
}

// ---------------------------------------------------------------------------
// Properties

export const KIND_LABELS: Record<PropertyKind, string> = {
  text: 'Texte',
  number: 'Nombre',
  select: 'Choix',
  multiSelect: 'Plusieurs choix',
  checkbox: 'Case à cocher',
  date: 'Date',
  url: 'Lien',
  rating: 'Étoiles',
  place: 'Lieu',
};
/** Those one can make a property of: everything has a place already. */
export const MADE_KINDS = (Object.keys(KIND_LABELS) as PropertyKind[]).filter((k) => k !== 'place');

/**
 * Properties the built-in types share. Taken as they are, under the same key,
 * a type of one's own works with the rest: a Kanban of tasks and quests, a due
 * date on the dashboard, a priority on a card.
 */
export const COMMON_PROPERTIES: readonly PropertyDef[] = [
  {
    key: 'status',
    label: 'Statut',
    kind: 'select',
    options: [
      { value: 'todo', label: 'À faire', tone: 'neutral' },
      { value: 'in_progress', label: 'En cours', tone: 'accent' },
      { value: 'review', label: 'En revue', tone: 'info' },
      { value: 'done', label: 'Terminé', tone: 'success' },
    ],
  },
  {
    key: 'priority',
    label: 'Priorité',
    kind: 'select',
    options: [
      { value: 'low', label: 'Basse', tone: 'neutral' },
      { value: 'medium', label: 'Moyenne', tone: 'info' },
      { value: 'high', label: 'Haute', tone: 'warning' },
      { value: 'urgent', label: 'Urgente', tone: 'danger' },
    ],
  },
  { key: 'due', label: 'Échéance', kind: 'date' },
  { key: 'assignee', label: 'Assigné à', kind: 'text' },
  { key: 'tags', label: 'Tags', kind: 'multiSelect', options: [] },
];

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');

/** A property under a key nobody else has: renaming it never touches a value. */
export function newProperty(kind: PropertyKind, label: string): PropertyDef {
  return { key: `p_${random()}`, label: label.trim() || KIND_LABELS[kind], kind, ...(kind === 'select' || kind === 'multiSelect' ? { options: [] } : {}) };
}

type Defs = readonly PropertyDef[];

/** Adds one, or brings back the one that was removed under the same key. */
export function withProperty(defs: Defs, def: PropertyDef): PropertyDef[] {
  const at = defs.findIndex((d) => d.key === def.key);
  if (at < 0) return [...defs, stored(def)];
  return defs.map((d, i) => (i === at ? withoutArchive(d) : d));
}

export const editProperty = (defs: Defs, key: string, patch: Partial<PropertyDef>): PropertyDef[] => defs.map((d) => (d.key === key ? stored({ ...d, ...patch, key }) : d));

/** Removed from the type, not from the objects: its values wait for it to come back. */
export const archiveProperty = (defs: Defs, key: string): PropertyDef[] => defs.map((d) => (d.key === key ? { ...d, archived: true } : d));

/** Puts a property before another one, or last. */
export function moveProperty(defs: Defs, key: string, before: string | null): PropertyDef[] {
  const moved = defs.find((d) => d.key === key);
  if (!moved || key === before) return [...defs];
  const rest = defs.filter((d) => d.key !== key);
  const at = before === null ? -1 : rest.findIndex((d) => d.key === before);
  return at < 0 ? [...rest, moved] : [...rest.slice(0, at), moved, ...rest.slice(at)];
}

function withoutArchive({ archived: _, ...def }: PropertyDef): PropertyDef {
  return def;
}
/** What is written: where a property comes from is worked out, never kept. */
function stored({ owner: _, ...def }: PropertyDef): PropertyDef {
  return def;
}

const TONES: OptionTone[] = ['accent', 'info', 'success', 'warning', 'danger', 'neutral'];

/** A choice for a label, or the one that already reads the same. Its value never changes afterwards. */
export function withOption(options: readonly SelectOption[], label: string): { options: SelectOption[]; option: SelectOption } {
  const text = label.trim();
  const same = options.find((o) => o.label.toLocaleLowerCase('fr') === text.toLocaleLowerCase('fr'));
  if (same) return { options: [...options], option: same };
  const base = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\d]+/g, '_').replace(/^_+|_+$/g, '') || 'choix';
  let value = base;
  for (let n = 2; options.some((o) => o.value === value); n++) value = `${base}_${n}`;
  const option: SelectOption = { value, label: text, tone: TONES[options.length % TONES.length]! };
  return { options: [...options, option], option };
}

// ---------------------------------------------------------------------------
// Another kind for a property that has values

/** The value as another kind reads it, or null when it says nothing there. Never throws. */
function convertValue(from: PropertyDef, to: PropertyDef, value: PropertyValue): PropertyValue {
  if (value === null) return null;
  const list = Array.isArray(value) ? value : [value];
  const labels = list.map((v) => from.options?.find((o) => o.value === v)?.label ?? String(v));
  switch (to.kind) {
    case 'text':
      return typeof value === 'boolean' ? (value ? 'Oui' : 'Non') : labels.join(', ');
    case 'select':
    case 'multiSelect': {
      const values = labels.map((l) => to.options?.find((o) => o.label === l)?.value ?? l);
      return coercePropertyValue(to, to.kind === 'select' ? values[0] : values);
    }
    case 'checkbox':
      return typeof value === 'boolean' ? value : typeof value === 'number' ? value > 0 : /^(oui|vrai|true|x|1)$/i.test(labels[0] ?? '') ? true : /^(non|faux|false|0)$/i.test(labels[0] ?? '') ? false : null;
    case 'number':
    case 'rating':
      return typeof value === 'boolean' ? Number(value) : coercePropertyValue(to, typeof value === 'number' ? value : (labels[0] ?? '').replace(/\s/g, '').replace(',', '.'));
    case 'place':
      return coercePropertyValue(to, labels[0] ?? '');
    case 'url':
      return /^https?:\/\//i.test(labels[0] ?? '') ? labels[0]! : null;
    case 'date': {
      const text = labels[0] ?? '';
      const fr = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      return coercePropertyValue(to, fr ? `${fr[3]}-${fr[2]!.padStart(2, '0')}-${fr[1]!.padStart(2, '0')}` : text.slice(0, 10));
    }
  }
}

export interface KindChange {
  def: PropertyDef;
  /** Object id → its new value (null: it does not fit). */
  values: Map<Id, PropertyValue>;
  /** How many values do not fit, and would be lost. */
  lost: number;
}

/**
 * What changing a property's kind does to the objects that have it. Turning
 * text into a choice makes a choice of each text found, the most used first.
 */
export function changeKind(def: PropertyDef, kind: PropertyKind, objects: ReadonlyArray<Pick<AlvObject, 'id' | 'properties'>>): KindChange {
  const next: PropertyDef = stored({ key: def.key, label: def.label, kind, ...(def.owner ? { owner: def.owner } : {}) });
  if (kind === 'select' || kind === 'multiSelect') {
    const counts = new Map<string, number>();
    for (const o of objects) {
      const value = o.properties[def.key];
      if (value === undefined || value === null || typeof value === 'boolean' || (def.options?.length ?? 0) > 0) continue;
      for (const text of (Array.isArray(value) ? value : [String(value)]).map((t) => t.trim())) if (text) counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    next.options = def.options ? [...def.options] : [];
    for (const [label] of [...counts].sort((a, b) => b[1] - a[1])) next.options = withOption(next.options, label).options;
    // Free tags stay free.
    if (kind === 'multiSelect' && def.kind === 'multiSelect') next.options = def.options ?? [];
  }
  const values = new Map<Id, PropertyValue>();
  let lost = 0;
  for (const o of objects) {
    const value = o.properties[def.key];
    if (value === undefined || value === null) continue;
    const converted = convertValue(def, next, value);
    values.set(o.id, converted);
    if (converted === null || (Array.isArray(converted) && converted.length === 0 && String(value))) lost++;
  }
  return { def: next, values, lost };
}

// ---------------------------------------------------------------------------
// Names

const INVARIABLE = new Set("de du des d' à au aux en pour sur sous avec sans par et ou".split(' '));
const S_AFTER_AL = new Set('bal carnaval festival récital régal cal chacal'.split(' '));

/** "Carte de jeu" → "Cartes de jeu": a first guess, which can be changed. */
export function pluralOf(name: string): string {
  let done = false;
  return name
    .trim()
    .split(/(\s+)/)
    .map((word) => {
      const low = word.toLocaleLowerCase('fr');
      if (done || !/\p{L}/u.test(word)) return word;
      if (INVARIABLE.has(low) || /^[dl]['’]/.test(low)) {
        done = true;
        return word;
      }
      // PNJ, HUD… and what already ends like a plural.
      if (/[sxz]$/.test(low) || (word.length > 1 && word === word.toLocaleUpperCase('fr'))) return word;
      if (/al$/.test(low) && !S_AFTER_AL.has(low)) return `${word.slice(0, -2)}aux`;
      if (/(eau|au|eu)$/.test(low)) return `${word}x`;
      return `${word}s`;
    })
    .join('');
}

/** Types an object can be turned into another of: things one describes oneself, not copies or drawings. */
const CONVERTIBLE = new Set(['project', 'task', 'event', 'feature', 'bug', 'milestone', 'document', 'decision', 'note'].map(baseTypeId));
export const canChangeType = (type: ObjectType): boolean => (type.spaceId !== null && !type.extends) || CONVERTIBLE.has(type.id);

/** The choices a card has room to show: those of the properties one added, except what it already says. */
export function cardChoices(object: Pick<AlvObject, 'properties'>, type: ObjectType | undefined, except: readonly string[] = [], limit = 3): SelectOption[] {
  const shown: SelectOption[] = [];
  for (const def of type?.properties ?? []) {
    if (!def.owner || except.includes(def.key) || (def.kind !== 'select' && def.kind !== 'multiSelect')) continue;
    const value = object.properties[def.key];
    for (const v of Array.isArray(value) ? value : [value]) {
      const option = def.options?.find((o) => o.value === v);
      if (option) shown.push(option);
    }
  }
  return shown.slice(0, limit);
}

/** What one looks for first in anything: always there, even empty. A place is one of them where the type has its own: an event, not a book. */
const FIRST = new Set(['status', 'priority', 'due', 'date', 'place', 'assignee', 'tags', 'rating', 'labels', 'assignees']);
/** Brought by something else: with nothing in it, there is nothing one could write. */
const BROUGHT = new Set(['steam', 'catalog', 'google', 'github']);

/** What the panel of an object shows (decision 0053): what it has, what comes first and what one added oneself; the other empty ones wait together. */
export function foldFields(defs: readonly PropertyDef[], properties: PropertyValues): { shown: PropertyDef[]; folded: PropertyDef[] } {
  const dated = defs.some((d) => d.key === 'due');
  const there = defs.filter((d) => {
    if (d.hidden) return false;
    const empty = properties[d.key] === null || properties[d.key] === undefined;
    // The date everything has says nothing beside a due date.
    return !(empty && ((d.source !== undefined && BROUGHT.has(d.source) && !FIRST.has(d.key)) || (d.implied && d.key === 'date' && dated)));
  });
  const first = (d: PropertyDef) => FIRST.has(d.key) && !(d.implied && d.key === PLACE_KEY);
  const waits = there.filter((d) => isEmptyValue(properties[d.key]) && !first(d) && !d.owner);
  // One or two are quicker to read than to open.
  const folded = waits.length > 2 ? waits : [];
  return { shown: there.filter((d) => !folded.includes(d)), folded };
}
