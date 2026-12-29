import { formatWhen, parseWhen, writeWhen } from './when';
import { parseWhere, PLACE_KEY, sayWhere, SPOT_KEY, writeWhere } from './where';
import type { PropertyDef, PropertyValue, SelectOption } from './types';

/**
 * Normalises a raw value (from a form field, an import, a sync payload…) to
 * what the property kind accepts. Invalid input becomes null rather than
 * throwing: a bad value must never corrupt an object.
 */
export function coercePropertyValue(def: PropertyDef, raw: unknown): PropertyValue {
  if (raw === undefined || raw === null || raw === '') return null;

  switch (def.kind) {
    case 'text':
    case 'url':
      return typeof raw === 'string' ? raw : String(raw);

    case 'number':
    case 'rating': {
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(n)) return null;
      const min = def.min ?? (def.kind === 'rating' ? 0 : -Infinity);
      const max = def.max ?? (def.kind === 'rating' ? 5 : Infinity);
      return Math.min(max, Math.max(min, def.kind === 'rating' ? Math.round(n) : n));
    }

    case 'checkbox':
      if (typeof raw === 'boolean') return raw;
      if (raw === 'true' || raw === 1 || raw === '1') return true;
      if (raw === 'false' || raw === 0 || raw === '0') return false;
      return null;

    case 'date': {
      const when = parseWhen(String(raw));
      return when && writeWhen(when);
    }

    case 'place': {
      const where = parseWhere(String(raw));
      return where && writeWhere(where);
    }

    case 'select': {
      const s = String(raw);
      return def.options?.some((o) => o.value === s) ? s : null;
    }

    case 'multiSelect': {
      const list = Array.isArray(raw) ? raw : [raw];
      const values = list.map(String).filter((v) => v.length > 0);
      // Tags can be free-form when the definition lists no options.
      const allowed = def.options && def.options.length > 0 ? new Set(def.options.map((o) => o.value)) : null;
      const kept = allowed ? values.filter((v) => allowed.has(v)) : values;
      return [...new Set(kept)];
    }
  }
}

/** Kept as a text by what copies them from GitHub: "bug, ui". */
export function splitList(value: unknown): string[] {
  return typeof value === 'string'
    ? value
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
}
const LISTS = new Set(['labels', 'assignees']);
const PLACES = new Set([PLACE_KEY, SPOT_KEY]);
/** As one looks for it: several things in one text are read one by one, and a place by its name. */
export const asList = (key: string, value: PropertyValue): PropertyValue => (typeof value !== 'string' ? value : LISTS.has(key) ? splitList(value) : PLACES.has(key) ? sayWhere(value) : value);

export function findOption(def: PropertyDef, value: PropertyValue): SelectOption | undefined {
  if (typeof value !== 'string') return undefined;
  return def.options?.find((o) => o.value === value);
}

export function isEmptyValue(value: PropertyValue | undefined): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

/** "820 o", "2,4 Mo": sizes the way French speakers write them. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  const units = ['o', 'ko', 'Mo', 'Go'];
  let n = bytes;
  let i = 0;
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000;
    i++;
  }
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: i === 0 || n >= 100 ? 0 : 1 })} ${units[i]}`;
}

/** Playing time: "45 min", "3,5 h", "128 h". */
export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return '';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  return `${hours.toLocaleString('fr-FR', { maximumFractionDigits: hours < 10 ? 1 : 0 })} h`;
}

/** Human-readable value, used by search and plain-text renderers. */
export function formatPropertyValue(def: PropertyDef, value: PropertyValue | undefined): string {
  if (isEmptyValue(value)) return '';
  switch (def.kind) {
    case 'select':
      return findOption(def, value ?? null)?.label ?? String(value);
    case 'multiSelect':
      return (Array.isArray(value) ? value : [String(value)])
        .map((v) => def.options?.find((o) => o.value === v)?.label ?? v)
        .join(', ');
    case 'date':
      return formatWhen(value);
    case 'place':
      return sayWhere(value);
    case 'checkbox':
      return value ? 'Oui' : 'Non';
    case 'rating':
      return `${value}/${def.max ?? 5}`;
    case 'number':
      return def.unit === 'bytes' ? formatBytes(Number(value)) : def.unit === 'minutes' ? formatMinutes(Number(value)) : `${String(value)}${def.suffix ? `\u00a0${def.suffix}` : ''}`;
    default:
      return String(value);
  }
}
