import { describe, expect, it } from 'vitest';
import { inverse, reversal, takeBackProperties, together, type RowChange, type StoredRow } from './index';

const row = (over: Record<string, unknown> = {}): StoredRow => ({ id: 'o', title: 'A', properties: '{}', content: null, deleted_at: null, updated_at: '1', ...over }) as StoredRow;
const change = (before: StoredRow | null, after: StoredRow | null, table = 'objects'): RowChange => ({ table, id: 'o', before, after });

describe('taking back an action', () => {
  it('puts back what it changed, and only that', () => {
    const c = change(row({ properties: '{"status":"todo","n":1}' }), row({ title: 'B', properties: '{"status":"done","n":1}', updated_at: '2' }));
    // Someone set another property since.
    const now = row({ title: 'B', properties: '{"status":"done","n":1,"who":"x"}', updated_at: '3' });
    expect(reversal(c, now)).toEqual({ kind: 'update', values: { title: 'A', properties: '{"status":"todo","n":1,"who":"x"}' }, kept: false });
  });
  it('leaves what was changed again since, and says so', () => {
    const c = change(row(), row({ title: 'B' }));
    expect(reversal(c, row({ title: 'C' }))).toEqual({ kind: 'none', kept: true });
    // Already back: nothing to say.
    expect(reversal(c, row())).toEqual({ kind: 'none', kept: false });
    expect(reversal(c, null)).toEqual({ kind: 'none', kept: true });
  });
  it('does again what made an object: it leaves the trash, as it was', () => {
    const again = inverse([change(null, row())])[0]!;
    expect(reversal(again, row({ deleted_at: '5' }))).toEqual({ kind: 'update', values: { deleted_at: null }, kept: false });
    expect(reversal(again, row())).toEqual({ kind: 'none', kept: false });
    // Emptied from the trash since: made again.
    expect(reversal(again, null)).toEqual({ kind: 'insert', row: row() });
  });
  it('sends what was made to the trash, and brings back what was removed', () => {
    expect(reversal(change(null, row()), row({ title: 'later' }))).toEqual({ kind: 'update', values: { deleted_at: true }, kept: false });
    expect(reversal(change(null, row(), 'relations'), row())).toEqual({ kind: 'delete' });
    expect(reversal(change(row(), null, 'relations'), null)).toEqual({ kind: 'insert', row: row() });
    expect(reversal(change(row(), null, 'relations'), row())).toEqual({ kind: 'none', kept: false });
    expect(reversal(change(row(), row({ deleted_at: 'T' })), row({ deleted_at: 'T' }))).toEqual({ kind: 'update', values: { deleted_at: null }, kept: false });
  });
  it('takes from a list only what the action put in it', () => {
    expect(takeBackProperties({ tags: ['a', 'b'] }, { tags: ['a', 'c'] }, { tags: ['a', 'c', 'd'] })).toEqual({ properties: { tags: ['a', 'd', 'b'] }, kept: false });
    expect(takeBackProperties({}, { tags: ['a'] }, { tags: ['a'] })).toEqual({ properties: {}, kept: false });
    expect(takeBackProperties({ due: 'x' }, {}, {})).toEqual({ properties: { due: 'x' }, kept: false });
    expect(takeBackProperties({ s: 1 }, { s: 2 }, { s: 3 })).toEqual({ properties: { s: 3 }, kept: true });
  });
  it('goes back and forth to the same rows', () => {
    const a = row({ properties: '{"x":1,"tags":["a"]}' });
    const b = row({ title: 'B', properties: '{"tags":["a","b"],"y":2}' });
    const undo = reversal(change(a, b), b);
    const undone = { ...b, ...(undo as { values: object }).values };
    expect(JSON.parse(undone.properties as string)).toEqual({ x: 1, tags: ['a'] });
    const redo = reversal(inverse([change(a, b)])[0]!, undone);
    const redone = { ...undone, ...(redo as { values: object }).values };
    expect([redone.title, JSON.parse(redone.properties as string)]).toEqual(['B', { tags: ['a', 'b'], y: 2 }]);
  });
  it('sees as one action making something and placing it', () => {
    const made = [change(null, row())];
    const placed: RowChange[] = [{ table: 'view_items', id: 'v.o', before: null, after: { id: 'v.o', view_id: 'v', object_id: 'o' } }];
    expect(together(made, placed)).toHaveLength(2);
    // The first thing one places there says so in the view too; another view has nothing to do with it.
    const view = (id: string): RowChange => ({ table: 'views', id, before: { id, config: '{"auto":true}' }, after: { id, config: '{}' } });
    expect(together(made, [view('v'), ...placed])).toHaveLength(3);
    expect(together(made, [view('w'), ...placed])).toBeNull();
    expect(together(made, [view('v')])).toBeNull();
    expect(together(made, [change(row(), row({ title: 'B' }))])).toBeNull();
    expect(together([change(row(), row({ title: 'B' }))], placed)).toBeNull();
  });
});
