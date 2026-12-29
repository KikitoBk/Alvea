import { describe, expect, it } from 'vitest';
import { compareBackup, makeBackup, newId, pageBlocks, planRestore, readBackup, sinceBackup, type Row, type TableRows } from './index';

const S = '10000000-0000-4000-8000-000000000001';
const T = '10000000-0000-4000-8000-000000000002';
const A = '20000000-0000-4000-8000-00000000000a';
const B = '20000000-0000-4000-8000-00000000000b';
const V = '30000000-0000-4000-8000-000000000001';
const H = '30000000-0000-4000-8000-000000000002';
const ME = '40000000-0000-4000-8000-000000000001';

const page = (text: string, mention = '') => JSON.stringify([{ id: 'b1', type: 'paragraph', content: [{ type: 'text', text, styles: {} }, ...(mention ? [{ type: 'mention', props: { id: mention } }] : [])], children: [], shared: { state: 'AAA', print: 'x' } }]);
const object = (id: string, over: Partial<Row> = {}): Row => ({ id, space_id: S, type_id: 'type.task', title: id.slice(-1), properties: '{"status":"todo"}', content: null, created_at: '1', updated_at: '1', deleted_at: null, ...over });
const base = (): TableRows => ({
  spaces: [{ id: S, name: 'Jeu', kind: 'group', created_by: ME }, { id: T, name: 'Autre' }],
  space_members: [{ id: 'm', space_id: S, user_id: ME, role: 'owner' }],
  object_types: [{ id: 'type.task', key: 'task', space_id: null }, { id: `ext.${S}.type.task`, space_id: S, properties: '[]', renderer: 'extends:type.task' }],
  objects: [object(A, { content: page('salut', B) }), object(B), object('20000000-0000-4000-8000-00000000000c', { space_id: T })],
  relations: [{ id: `mention:${A}:${B}`, space_id: S, from_id: A, to_id: B, type_id: 'relation.mentions' }],
  views: [{ id: V, space_id: S, name: 'Canvas', renderer: 'canvas', query: '{}', config: '{}', position: 0 }, { id: H, space_id: null, owner_id: ME, name: 'Graphe', renderer: 'graph', query: '{}', config: '{}', position: 0 }],
  view_items: [{ id: `${V}.${A}`, view_id: V, space_id: S, object_id: A, layout: '{"x":1}' }],
  activity: [{ id: 'h1', space_id: S, object_id: A, user_id: ME, action: 'create', diff: '{}', at: '1' }, { id: 'h2', space_id: S, object_id: A, user_id: 'someone', action: 'update', diff: '{}', at: '2' }],
});
const backup = () => readBackup(JSON.parse(JSON.stringify(makeBackup(base(), new Set([S]), ME, '2026-01-01T00:00:00Z'))));
const options = { spaces: new Set([S]), back: false, me: ME, copies: false, newId };

describe('a backup', () => {
  it('has the chosen alvéoles, and nothing of the others', () => {
    const { tables } = backup();
    expect(tables.objects!.map((o) => o.id)).toEqual([A, B]);
    expect(tables.object_types!.map((t) => t.id)).toEqual([`ext.${S}.type.task`]);
    expect(tables.views).toHaveLength(2);
    expect(JSON.stringify(tables)).not.toContain(T);
  });
  it('refuses what is not one, and drops what the database would not have written', () => {
    expect(() => readBackup(null)).toThrow(/pas une sauvegarde/);
    expect(() => readBackup({ format: 'alvea', version: 2, tables: {} })).toThrow(/plus récente/);
    const odd = readBackup({ format: 'alvea', version: 1, tables: { spaces: [{ id: S, name: 'x', extra: 1 }], objects: [{ id: A, space_id: S, properties: '{oops', title: 3 }, { id: A, space_id: S }, { id: B, space_id: 'ailleurs' }, 7], object_types: [{ id: 'type.task', space_id: null, name: 'Piège' }] } });
    expect(odd.tables.objects).toEqual([object(A, { type_id: null, title: null, properties: null, created_at: null, updated_at: null })]);
    expect(odd.tables.object_types).toEqual([]);
    expect(odd.tables.spaces![0]).not.toHaveProperty('extra');
  });
  it('changes nothing when nothing changed', () => {
    const here = base();
    expect(compareBackup(backup(), here)[0]).toMatchObject({ name: 'Jeu', here: true, total: 2, missing: 0, trashed: 0, changed: 0, views: 0 });
    const plan = planRestore(backup(), here, { ...options, back: true });
    expect(Object.values(plan.insert).flat()).toEqual([]);
    expect(Object.values(plan.update).flat()).toEqual([]);
  });
  it('brings back what is gone, with its links, its place and one’s own history', () => {
    const here = base();
    here.objects = here.objects!.filter((o) => o.id !== A).map((o) => (o.id === B ? { ...o, title: 'changé', deleted_at: '5' } : o));
    here.relations = [];
    here.view_items = [];
    here.activity = [];
    expect(compareBackup(backup(), here)[0]).toMatchObject({ missing: 1, trashed: 1, changed: 0 });
    const { insert, update } = planRestore(backup(), here, options);
    expect(insert.objects!.map((o) => o.id)).toEqual([A]);
    expect(insert.relations).toHaveLength(1);
    expect(insert.view_items).toHaveLength(1);
    expect(insert.activity!.map((a) => a.id)).toEqual(['h1']);
    // Out of the trash, as it was when it went in.
    expect(update.objects).toEqual([{ id: B, deleted_at: null }]);
  });
  it('brings a voyage back with its view, one’s own words to oneself alone', () => {
    const from = base();
    const step = { voyage: 'v', name: '', rank: 'U', frame: { x: 0, y: 0, w: 10, h: 10 }, card: A, from: { x: 1, y: 1 } };
    const row = (id: string, layout: unknown, over: Partial<Row> = {}): Row => ({ id: `${V}.${id}`, view_id: V, space_id: S, owner_id: null, object_id: id, layout: JSON.stringify(layout), ...over });
    from.view_items!.push(row('voyage:v', { name: 'Visite', rank: 'U' }), row('etape:e', step), row(`mot:e:${ME}`, { text: 'à dire' }, { space_id: null, owner_id: ME }), row('mot:e:autre', { text: 'pas à moi' }, { space_id: null, owner_id: 'autre' }));
    const kept = readBackup(JSON.parse(JSON.stringify(makeBackup(from, new Set([S]), ME, '1'))));
    const { insert, renamed } = planRestore(kept, { ...base(), spaces: [], objects: [], relations: [], view_items: [], object_types: [], activity: [], views: [] }, { ...options, me: 'moi', copies: true });
    const about = (id: string) => insert.view_items!.find((i) => i.object_id === id);
    expect(about('voyage:v')).toMatchObject({ view_id: renamed.get(V), owner_id: null });
    expect(JSON.parse(String(about('etape:e')!.layout))).toMatchObject({ card: renamed.get(A) ?? A });
    expect(about('mot:e:moi')).toMatchObject({ id: `${renamed.get(V)}.mot:e:moi`, space_id: null, owner_id: 'moi' });
    expect(insert.view_items!.filter((i) => String(i.object_id).startsWith('mot:'))).toHaveLength(1);
  });
  it('goes back to how things were only when asked, and keeps what was made since', () => {
    const here = base();
    here.objects![1] = object(B, { title: 'changé', properties: '{"status":"done","position":"p3"}' });
    here.objects!.push(object('20000000-0000-4000-8000-00000000000d'));
    here.relations = [];
    expect(planRestore(backup(), here, options)).toMatchObject({ update: { objects: [] }, insert: { objects: [], relations: [] } });
    const { insert, update } = planRestore(backup(), here, { ...options, back: true });
    expect(update.objects).toEqual([{ id: B, title: 'b', type_id: 'type.task', properties: '{"status":"todo","position":"p3"}' }]);
    expect(insert.objects).toEqual([]);
    expect(insert.relations).toHaveLength(1);
  });
  it('fills again an object that was erased for good', () => {
    const here = base();
    here.objects![0] = object(A, { title: '', properties: '{"erased":true}', deleted_at: '5' });
    expect(compareBackup(backup(), here)[0]).toMatchObject({ missing: 1, trashed: 0 });
    const [row] = planRestore(backup(), here, options).update.objects;
    expect(row).toMatchObject({ id: A, title: 'a', properties: '{"status":"todo"}', deleted_at: null });
    expect(row!.content).toContain('salut');
  });
  it('makes a new alvéole of one that is not here, all its ids following', () => {
    const { insert, renamed } = planRestore(backup(), { ...base(), spaces: [], objects: [], relations: [], view_items: [], object_types: [], activity: [], views: [{ id: 'home', space_id: null, name: 'Graphe', renderer: 'graph' }] }, { ...options, me: 'moi', copies: true });
    const space = insert.spaces![0]!;
    expect(space.id).not.toBe(S);
    expect(space.created_by).toBe('moi');
    expect(insert.space_members).toEqual([{ id: expect.any(String), space_id: space.id, user_id: 'moi', role: 'owner' }]);
    const text = JSON.stringify(insert);
    for (const old of [S, A, B, V]) expect(text).not.toContain(old);
    expect(insert.object_types![0]!.id).toBe(`ext.${space.id}.type.task`);
    const a = renamed.get(A)!;
    const b = renamed.get(B)!;
    expect(insert.relations![0]).toMatchObject({ id: `mention:${a}:${b}`, from_id: a, to_id: b, space_id: space.id });
    expect(insert.view_items![0]!.id).toBe(`${renamed.get(V)}.${a}`);
    const content = JSON.parse(insert.objects![0]!.content as string) as unknown;
    expect(JSON.stringify(pageBlocks(content))).toContain(b);
    // The state had the old ids: made again.
    expect(JSON.stringify(content)).not.toContain('AAA');
    expect(insert.views!.map((v) => v.name)).toEqual(['Canvas']);
    expect(insert.activity!.map((x) => x.user_id)).toEqual(['moi']);
  });
  it('says when the last one was', () => {
    const now = new Date('2026-03-10T12:00:00Z');
    expect([null, '2026-03-10T08:00:00Z', '2026-03-09T08:00:00Z', '2026-03-01T08:00:00Z', '2025-12-01T00:00:00Z'].map((at) => sinceBackup(at, now))).toEqual(['jamais', 'aujourd’hui', 'hier', 'il y a 9 jours', 'il y a 3 mois']);
  });
});
