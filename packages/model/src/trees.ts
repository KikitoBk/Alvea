/**
 * Family trees (decision 0037). A tree is an object; what it is made of
 * (people, unions, notes…) are rows of `view_items`, one each, so that a change
 * sends only what it touches. Here a row is an id and a text: what is inside
 * is Hestia's business (modules/hestia). Pure.
 */
import type { Id } from './types';
import type { Row } from './sync';

export const TREE_TYPE = 'type.family_tree';
const HASH = /^[0-9a-f]{64}$/;

/** A row of a tree stands for itself: it is in no view, but in its tree. */
export const treeRowId = (tree: Id, record: Id): Id => `${tree}.${record}`;
export const isTreeRow = (row: Row): boolean => row.view_id != null && row.view_id === row.object_id;

/** Hashes of the files of a tree. Those it no longer shows stay: an undo can bring them back. */
export function treeMedia(object: { typeId: Id; properties: Record<string, unknown> }): string[] {
  const { media } = object.properties;
  return object.typeId === TREE_TYPE && typeof media === 'string' ? media.split(' ').filter((h) => HASH.test(h)) : [];
}
/** With the files it uses now. Null: nothing new. */
export function withMedia(before: readonly string[], now: readonly string[]): string[] | null {
  const all = new Set(before);
  for (const h of now) if (HASH.test(h)) all.add(h);
  return all.size > before.length ? [...all] : null;
}

export interface TreeChange {
  id: Id;
  before: unknown;
  after: unknown;
}
/** What changed in the database since `known` (record → text), which is brought up to date. */
export function treeChanges(known: Map<Id, string>, rows: ReadonlyMap<Id, string>): TreeChange[] {
  const read = (text: string | undefined): unknown => (text === undefined ? null : JSON.parse(text));
  const out: TreeChange[] = [];
  for (const [id, text] of rows) if (known.get(id) !== text) out.push({ id, before: read(known.get(id)), after: read(text) });
  for (const id of known.keys()) if (!rows.has(id)) out.push({ id, before: read(known.get(id)), after: null });
  for (const c of out) {
    if (c.after === null) known.delete(c.id);
    else known.set(c.id, rows.get(c.id)!);
  }
  return out;
}

/** The name of someone in a tree, to find them. All that is read here of what Hestia writes; null for what is not a person. */
export function personIn(text: string | null): string | null {
  try {
    const p = JSON.parse(text ?? 'null') as Record<string, unknown> | null;
    if (p?.kind !== 'person') return null;
    const name = [p.given, p.usedName, p.surname && p.usedName ? `(${String(p.surname)})` : p.surname].filter((x) => typeof x === 'string' && x.trim()).join(' ');
    return name.trim() || null;
  } catch {
    return null;
  }
}
