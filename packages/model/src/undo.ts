import type { Id } from './types';

/**
 * Taking back what was done (decision 0034). An action is kept as the rows it
 * changed, before and after. Undoing it does not put a row back whole: only
 * what the action changed, and only where nobody changed it again since.
 */

export type StoredRow = Record<string, unknown> & { id: Id };

export interface RowChange {
  table: string;
  id: Id;
  /** null: the action made it. */
  before: StoredRow | null;
  /** null: the action removed it. */
  after: StoredRow | null;
}

export type Reversal =
  /** Nothing to do. `kept`: something was changed again since, and stays. */
  | { kind: 'none'; kept: boolean }
  | { kind: 'insert'; row: StoredRow }
  | { kind: 'delete' }
  | { kind: 'update'; values: Record<string, unknown>; kept: boolean };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const read = (json: unknown): Record<string, unknown> => {
  try {
    return typeof json === 'string' && json ? ((JSON.parse(json) as Record<string, unknown> | null) ?? {}) : {};
  } catch {
    return {};
  }
};

/** Properties without what went from `before` to `after`. What was changed since stays. */
export function takeBackProperties(before: Record<string, unknown>, after: Record<string, unknown>, now: Record<string, unknown>): { properties: Record<string, unknown>; kept: boolean } {
  const properties = { ...now };
  let kept = false;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [b, a, n] = [before[key], after[key], now[key]];
    if (same(b, a)) continue;
    let value: unknown;
    if (same(n, a)) value = b;
    else if ([b ?? [], a ?? [], n ?? []].every(isList)) {
      // A list others added to: only what this action put in or took out.
      const [was, then, here] = [b ?? [], a ?? [], n ?? []] as [string[], string[], string[]];
      const list = [...here.filter((x) => was.includes(x) || !then.includes(x)), ...was.filter((x) => !then.includes(x) && !here.includes(x))];
      value = list.length > 0 ? list : null;
    } else {
      kept = true;
      continue;
    }
    if (value === undefined || value === null) delete properties[key];
    else properties[key] = value;
  }
  return { properties, kept };
}

/** What to write so that the action is undone, given the row as it is now. */
export function reversal({ table, before, after }: RowChange, now: StoredRow | null): Reversal {
  // It made the row. An object goes to the trash, where it can be found again.
  if (!before) {
    if (!now) return { kind: 'none', kept: false };
    if (table !== 'objects') return { kind: 'delete' };
    return now.deleted_at ? { kind: 'none', kept: false } : { kind: 'update', values: { deleted_at: true }, kept: false };
  }
  // It removed the row.
  // Taken back, an object that was made is in the trash: doing it again takes it out of there.
  if (!after && now && table === 'objects' && now.deleted_at && !before.deleted_at) return { kind: 'update', values: { deleted_at: null }, kept: false };
  if (!after) return now ? { kind: 'none', kept: false } : { kind: 'insert', row: before };
  if (!now) return { kind: 'none', kept: true };
  const values: Record<string, unknown> = {};
  let kept = false;
  for (const column of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (column === 'updated_at' || same(before[column], after[column])) continue;
    if (table === 'objects' && column === 'properties') {
      const back = takeBackProperties(read(before.properties), read(after.properties), read(now.properties));
      kept ||= back.kept;
      if (!same(back.properties, read(now.properties))) values.properties = JSON.stringify(back.properties);
    } else if (same(now[column], after[column])) values[column] = before[column] ?? null;
    else if (!same(now[column], before[column])) kept = true;
  }
  return Object.keys(values).length > 0 ? { kind: 'update', values, kept } : { kind: 'none', kept };
}

/** The same action the other way: undoing it is doing the first one again. */
export const inverse = (changes: readonly RowChange[]): RowChange[] => changes.map((c) => ({ ...c, before: c.after, after: c.before })).reverse();

/**
 * Several transactions that are one action for the person: what was just made
 * is then placed, or put in a list. Null when they are two.
 */
export function together(last: readonly RowChange[], next: readonly RowChange[]): RowChange[] | null {
  const made = new Set(last.filter((c) => c.table === 'objects' && !c.before).map((c) => c.id));
  if (made.size === 0 || next.length === 0) return null;
  // Placing it can also write the view itself: kept from then on, or no longer as the app laid it out.
  const views = new Set(next.filter((c) => c.table === 'view_items').map((c) => String((c.after ?? c.before)?.view_id)));
  const about = (c: RowChange) => {
    const row = c.after ?? c.before;
    return (c.table === 'views' && views.has(c.id)) || (c.table === 'view_items' && made.has(String(row?.object_id))) || (c.table === 'relations' && (made.has(String(row?.from_id)) || made.has(String(row?.to_id))));
  };
  return next.every(about) ? [...last, ...next] : null;
}
