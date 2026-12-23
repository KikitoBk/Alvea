import { describe, expect, it } from 'vitest';
import { ancestorsOf, canHold, isPage, newPageView, pageTree, pageViewOf, pagesIn, parentsOf, readPageView, subpagesUnder, THIS_PAGE, type AlvObject, type PageNode } from './index';

const o = (id: string, over: Partial<AlvObject> = {}): AlvObject => ({ id, spaceId: 's', typeId: 'type.document', title: id, properties: {}, content: null, createdAt: '1', updatedAt: '1', deletedAt: null, ...over });
const inside = (fromId: string, toId: string, createdAt = '1') => ({ fromId, toId, typeId: 'relation.belongs_to', createdAt });
const text = (t: string) => [{ id: 'b', type: 'paragraph', content: [{ type: 'text', text: t, styles: {} }], children: [] }];
const shape = (nodes: PageNode[]): unknown => Object.fromEntries(nodes.map((n) => [n.object.id, shape(n.children)]));
const map = (list: AlvObject[]) => new Map(list.map((x) => [x.id, x]));

describe('pages in pages', () => {
  it('is a tree read from the relations, in the order of the text, then by title', () => {
    const guide = o('Guide', { content: [{ id: '1', type: 'subpage', props: { page: 'Fin' }, children: [] }, ...text('…')] });
    const list = [guide, o('Fin'), o('Chapitre 10'), o('Chapitre 2'), o('Note'), o('', { id: 'neuf' })];
    const tree = pageTree(list, [inside('Fin', 'Guide'), inside('Chapitre 10', 'Guide'), inside('Chapitre 2', 'Guide'), inside('neuf', 'Guide'), inside('Note', 'Chapitre 2')]);
    expect(shape(tree)).toEqual({ Guide: { Fin: {}, 'Chapitre 2': { Note: {} }, 'Chapitre 10': {}, neuf: {} } });
    expect(tree[0]!.children.map((n) => n.object.id)).toEqual(['Fin', 'Chapitre 2', 'Chapitre 10', 'neuf']);
  });
  it('shows what holds a page, not everything else', () => {
    const list = [o('Jeu', { typeId: 'type.project' }), o('Vide', { typeId: 'type.project' }), o('GDD'), o('Tâche', { typeId: 'type.task' }), o('Écrite', { typeId: 'type.task', content: text('à faire') }), o('github:s:k/a#1', { typeId: 'type.issue', content: text('bug') })];
    expect(shape(pageTree(list, [inside('GDD', 'Jeu'), inside('Tâche', 'Jeu'), inside('Écrite', 'Jeu')]))).toEqual({ Jeu: { GDD: {}, Écrite: {} } });
    expect(isPage(o('x', { typeId: 'type.task', content: text('') }))).toBe(false);
  });
  it('gives a page one place: in a page rather than a project, then the oldest', () => {
    const objects = map([o('a'), o('p', { typeId: 'type.project' }), o('q'), o('r')]);
    expect(parentsOf(objects, [inside('a', 'p', '1'), inside('a', 'r', '3'), inside('a', 'q', '2')]).get('a')).toBe('q');
  });
  it('opens a circle at the same place whatever the order', () => {
    const objects = map([o('a'), o('b'), o('c'), o('d')]);
    const links = [inside('a', 'b'), inside('b', 'c'), inside('c', 'a'), inside('d', 'a')];
    const one = parentsOf(objects, links);
    expect(one).toEqual(parentsOf(objects, [...links].reverse()));
    expect(one.has('a')).toBe(false);
    expect(shape(pageTree([...objects.values()], links))).toEqual({ a: { c: { b: {} }, d: {} } });
  });
  it('knows the way to a page, and where it cannot go', () => {
    const parents = parentsOf(map([o('a'), o('b'), o('c')]), [inside('c', 'b'), inside('b', 'a')]);
    expect(ancestorsOf('c', parents)).toEqual(['a', 'b']);
    expect([canHold('c', 'a', parents), canHold('a', 'a', parents), canHold('a', 'c', parents)]).toEqual([false, false, true]);
  });
  it('takes the written pages under a page, not the tasks of a project', () => {
    const objects = map([o('a'), o('b'), o('c'), o('t', { typeId: 'type.task' }), o('p', { typeId: 'type.project' })]);
    const links = [inside('b', 'a'), inside('c', 'b'), inside('t', 'a'), inside('a', 'p')];
    expect(subpagesUnder('a', objects, links)).toEqual(['b', 'c']);
    expect(subpagesUnder('p', objects, links)).toEqual([]);
  });
  it('finds the pages placed in a text, nested ones too', () => {
    expect(pagesIn([{ id: '1', type: 'bulletListItem', children: [{ id: '2', type: 'subpage', props: { page: 'x' } }] }, { id: '3', type: 'subpage', props: { page: 'y' } }, { id: '4', type: 'subpage', props: { page: 'x' } }])).toEqual(['x', 'y']);
  });
});

describe('a view in a page', () => {
  it('is about the page it is in, wherever it is copied', () => {
    const def = readPageView(JSON.stringify(newPageView('table')))!;
    expect(def.query.within).toBe(THIS_PAGE);
    expect(pageViewOf(def, 'b1', { id: 'page', spaceId: 's' })).toMatchObject({ id: 'page#b1', spaceId: 's', query: { within: 'page', typeKeys: ['task'] } });
    expect(pageViewOf({ ...def, query: { within: 'projet' } }, 'b', { id: 'page', spaceId: 's' }).query.within).toBe('projet');
  });
  it('refuses what is not one, and drops what would break it', () => {
    for (const bad of ['', 'x', 'null', '{"renderer":"canvas"}', 7]) expect(readPageView(bad)).toBeNull();
    expect(readPageView('{"renderer":"list","query":{"filters":[1,{"field":"a","op":"eq"}],"typeKeys":["task",3]},"config":[]}')).toEqual({ name: '', renderer: 'list', query: { filters: [{ field: 'a', op: 'eq' }], typeKeys: ['task'], sort: undefined }, config: { columns: undefined, dates: undefined } });
  });
});
