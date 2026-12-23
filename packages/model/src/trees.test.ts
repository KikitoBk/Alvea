import { describe, expect, it } from 'vitest';
import { makeBackup, planRestore, readBackup, compareBackup } from './backup';
import { adoptRows, type Row, type TableRows } from './sync';
import { isTreeRow, treeChanges, treeMedia, treeRowId, withMedia } from './trees';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const tree: Row = { id: 't1', space_id: 's1', type_id: 'type.family_tree', title: 'Martin', properties: JSON.stringify({ people: 2, media: A }), content: null, created_at: '1', updated_at: '1', deleted_at: null };
const person = (id: string, given: string, space = 's1'): Row => ({ id: treeRowId('t1', id), view_id: 't1', space_id: space, owner_id: null, object_id: 't1', layout: JSON.stringify({ id, given }) });
const tables = (more: TableRows = {}): TableRows => ({
  spaces: [{ id: 's1', name: 'Perso' }],
  objects: [tree, { ...tree, id: 'n1', type_id: 'type.note', title: 'Note', properties: '{}' }],
  views: [{ id: 'v1', space_id: 's1', name: 'Canvas' }],
  view_items: [person('p1', 'Jean'), person('p2', 'Rose'), { id: 'v1.n1', view_id: 'v1', space_id: 's1', owner_id: null, object_id: 'n1', layout: '{"x":1}' }],
  ...more,
});

describe('family trees', () => {
  it('tells its rows from places in a view', () => {
    expect(tables().view_items!.map(isTreeRow)).toEqual([true, true, false]);
  });
  it('knows its files, and never forgets one', () => {
    const object = { typeId: 'type.family_tree', properties: { media: `${A} nonsense` } };
    expect(treeMedia(object)).toEqual([A]);
    expect(treeMedia({ ...object, typeId: 'type.note' })).toEqual([]);
    expect(withMedia([A], [A])).toBeNull();
    expect(withMedia([A], [B, 'x'])).toEqual([A, B]);
    expect(withMedia([A, B], [B])).toBeNull();
  });
  it('finds what changed elsewhere, once', () => {
    const known = new Map([['p1', '{"n":1}'], ['p2', '{"n":2}']]);
    const rows = new Map([['p1', '{"n":1}'], ['p3', '{"n":3}']]);
    expect(treeChanges(known, rows)).toEqual([
      { id: 'p3', before: null, after: { n: 3 } },
      { id: 'p2', before: { n: 2 }, after: null },
    ]);
    expect(treeChanges(known, rows)).toEqual([]);
  });
  it('joins an account with its people', () => {
    const rows = adoptRows(tables(), 'local', 'me').view_items!;
    expect(rows.map((r) => r.space_id)).toEqual(['s1', 's1', 's1']);
  });

  const backup = () => readBackup(JSON.parse(JSON.stringify(makeBackup(tables(), new Set(['s1']), 'me', 'now'))));
  const options = { spaces: new Set(['s1']), back: false, me: 'me', copies: false, newId: () => crypto.randomUUID() };
  it('is backed up whole, and comes back whole', () => {
    expect(backup().tables.view_items!.filter(isTreeRow)).toHaveLength(2);
    const gone = tables({ objects: [], view_items: [] });
    expect(planRestore(backup(), gone, options).insert.view_items!.filter(isTreeRow).map((r) => r.id)).toEqual(['t1.p1', 't1.p2']);
  });
  it('is put back as it was only when asked', () => {
    const here = tables({ view_items: [person('p1', 'Jeanne')] });
    expect(compareBackup(backup(), here)[0]).toMatchObject({ changed: 1 });
    const kept = planRestore(backup(), here, options);
    expect([kept.insert.view_items!.filter(isTreeRow), kept.update.view_items]).toEqual([[], []]);
    const back = planRestore(backup(), here, { ...options, back: true });
    expect(back.insert.view_items!.filter(isTreeRow).map((r) => r.id)).toEqual(['t1.p2']);
    expect(back.update.view_items).toEqual([{ id: 't1.p1', layout: '{"id":"p1","given":"Jean"}' }]);
  });
  it('follows its tree to the alvéole where it is now, and to a copy', () => {
    const there = tables({ spaces: [{ id: 's1' }, { id: 's2' }], objects: [{ ...tree, space_id: 's2' }], view_items: [person('p1', 'Jean', 's2')] });
    expect(planRestore(backup(), there, { ...options, back: true }).insert.view_items!.filter(isTreeRow).map((r) => r.space_id)).toEqual(['s2']);
    const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] as const;
    const text = JSON.stringify(makeBackup(tables(), new Set(['s1']), 'me', 'now')).replaceAll('"s1"', `"${ids[0]}"`).replaceAll('t1', ids[1]);
    const copy = planRestore(readBackup(JSON.parse(text)), { spaces: [], objects: [], views: [], view_items: [] }, { ...options, spaces: new Set([ids[0]]), copies: true });
    const [object] = copy.insert.objects!.filter((o) => o.type_id === 'type.family_tree');
    expect(object!.id).not.toBe(ids[1]);
    const rows = copy.insert.view_items!.filter(isTreeRow);
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ view_id: object!.id, object_id: object!.id, space_id: object!.space_id });
  });
});
