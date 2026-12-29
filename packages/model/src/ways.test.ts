import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES, readTypeId, readTypeKeys } from './base-types';
import { typesIn } from './own-types';
import { WAYS, isOwnView, isPlainWay, kindsIn, plainWay, seeThrough, tellInside, viewsHere } from './ways';
import type { AlvObject, ObjectType, PropertyValues, ViewDef } from './types';

const types = new Map(typesIn(BASE_OBJECT_TYPES, null).map((t) => [t.id, t]));
const o = (id: string, type: string, properties: PropertyValues = {}): AlvObject => ({ id, spaceId: 's', typeId: `type.${type}`, title: id, properties, content: null, createdAt: '', updatedAt: '', deletedAt: null });
const kinds = (...objects: AlvObject[]) => kindsIn(objects, (x) => types.get(x.typeId));
const v = (patch: Partial<ViewDef>): ViewDef => ({ id: 'v', spaceId: 's', name: '', renderer: 'table', query: {}, config: {}, position: 0, ...patch });
const S = { spaceId: 's', placeId: null };
const P = { spaceId: 's', placeId: 'p' };
const way = (at: typeof S | typeof P, renderer: string, stored: ViewDef[] = []) => viewsHere(stored, at, 'me').find((x) => x.renderer === renderer && x.config.way)!;

describe('the ways of looking', () => {
  it('are the same in an alvéole, in one inside it, and at the Home', () => {
    const names = (at: { spaceId: string | null; placeId: string | null }) => viewsHere([], at, 'me').map((x) => x.name);
    expect(names(S)).toEqual(['Pages', 'Documents', 'Menu', 'Galerie', 'Kanban', 'Liste', 'Calendrier', 'Frise', 'Carte', 'Tableau', 'Canvas', 'Graphe', 'Bilan']);
    expect(names(P)).toEqual(names(S));
    // One plans meals in an alvéole.
    expect(names({ spaceId: null, placeId: null })).toEqual(names(S).filter((n) => n !== 'Menu'));
  });

  it('have an id each device finds by itself, and the Home one for each person', () => {
    expect(way(S, 'list').id).toBe('s:list');
    expect(way(P, 'list').id).toBe('p:list');
    expect(viewsHere([], { spaceId: null, placeId: null }, 'me')[0]!.id).toBe('home:me:notebook');
  });

  it('take over the views given at birth, with what was placed in them', () => {
    const stored = [
      v({ id: 'tasks', name: 'Tâches', query: { typeKeys: ['task'] } }),
      v({ id: 'board', name: 'Tableau', renderer: 'kanban', query: { typeKeys: ['task'] }, config: { groupBy: 'status' } }),
      v({ id: 'canvas', name: 'Canvas', renderer: 'canvas' }),
      v({ id: 'all', name: 'Tous les objets', config: { columns: ['status'] } }),
      v({ id: 'plan', name: 'Plan', renderer: 'canvas' }),
    ];
    const here = viewsHere(stored, S, 'me');
    expect(here).toHaveLength(WAYS.length + 1);
    expect(here.at(-1)!.id).toBe('plan');
    expect(way(S, 'canvas', stored)).toMatchObject({ id: 'canvas', name: 'Canvas' });
    // They were about tasks: now about what is there.
    expect(way(S, 'kanban', stored)).toMatchObject({ id: 'board', name: 'Kanban', query: {} });
    expect(way(S, 'table', stored)).toMatchObject({ id: 'all', name: 'Tableau', query: {}, config: { way: true } });
    // A page that shows one of them still opens it.
    expect(viewsHere(stored, S, 'me', 'tasks').map((x) => x.id)).toContain('tasks');
  });

  it('keep what one had set in them, and a view one changed stays one’s own', () => {
    const stored = [v({ id: 'all', name: 'Tous les objets', config: { columns: ['status', 'due'] } }), v({ id: 'tasks', name: 'Tâches', query: { typeKeys: ['task'], sort: [{ field: 'due', direction: 'asc' }] } })];
    expect(way(S, 'table', stored).config.columns).toEqual(['status', 'due']);
    expect(viewsHere(stored, S, 'me').filter((x) => !x.config.way).map((x) => x.id)).toEqual(['tasks']);
    expect(isOwnView(stored[1]!)).toBe(true);
    expect(isOwnView(stored[0]!)).toBe(false);
  });

  it('are set for one alvéole alone', () => {
    const set = v({ id: 'p:table', name: 'Tableau', query: { typeKeys: ['task'] }, config: { way: true, place: 'p' } });
    expect(way(P, 'table', [set]).query.typeKeys).toEqual(['task']);
    expect(isPlainWay(way(P, 'table', [set]))).toBe(false);
    expect(isPlainWay({ ...set, ...plainWay(set) })).toBe(true);
    // Whether it has a tab is not one of its settings: it is plain, and stays so (decision 0049).
    const kept = way(P, 'graph', [v({ id: 'p:graph', name: 'Graphe', renderer: 'graph', config: { way: true, place: 'p', tab: true } })]);
    expect(isPlainWay(kept)).toBe(true);
    expect(plainWay(kept).config.tab).toBe(true);
    expect(way(S, 'table', [set]).query).toEqual({});
  });

  it('start a canvas from where things were for the whole alvéole', () => {
    const stored = [v({ id: 'canvas', name: 'Canvas', renderer: 'canvas' })];
    expect(way(P, 'canvas', stored)).toMatchObject({ id: 'p:canvas', placedIn: 'canvas' });
    expect(way(S, 'canvas', stored).placedIn).toBeUndefined();
  });
});

describe('what is in it', () => {
  const games = [o('Hades', 'media_item', { media_kind: 'game' }), o('Celeste', 'media_item', { media_kind: 'game' })];
  const film = o('Dune', 'media_item', { media_kind: 'movie' });

  it('is told by kind, the most common first, games apart from films', () => {
    expect(kinds(film, ...games, o('c', 'commit')).map((k) => [k.label, k.count])).toEqual([['Jeux', 2], ['Films', 1]]);
    expect(tellInside(0, kinds(...games))).toBe('2 jeux');
    expect(tellInside(0, kinds(film))).toBe('1 film');
    expect(tellInside(0, kinds(o('a', 'sheet'), o('b', 'sheet')))).toBe('2 pages');
    expect(tellInside(0, kinds(film, ...games))).toBe('3 éléments');
    expect(tellInside(2, kinds(film))).toBe('2 alvéoles');
    expect(tellInside(0, [])).toBe('vide');
  });

  it('does not count what an agenda brought among one’s own things', () => {
    const brought = [1, 2, 3].map((i) => ({ ...o(`e${i}`, 'event', { date: '2026-12-20' }), id: `google:s:k-${i}` }));
    expect(tellInside(0, kinds(...brought))).toBe('3 événements');
    expect(tellInside(0, kinds(film, ...brought))).toBe('1 film');
    expect(tellInside(0, kinds(o('Playtest', 'event', {}), ...brought))).toBe('1 événement');
    expect(tellInside(0, kinds(film, o('Playtest', 'event', {}), ...brought))).toBe('2 éléments');
  });

  it('decides what a view shows: games in their shelves, and it adds games', () => {
    const { view, kinds: choice } = seeThrough(way(P, 'list'), kinds(...games), null);
    expect(view.query.typeKeys).toEqual(['media_item']);
    expect(view.query.filters).toEqual([{ field: 'media_kind', op: 'eq', value: 'game' }]);
    expect(view.config.groupBy).toBe('status');
    // One kind: nothing to choose.
    expect(choice).toEqual([]);
  });

  it('lets one keep to a kind, whatever the view', () => {
    const there = kinds(...games, film, o('t', 'task'));
    expect(seeThrough(way(P, 'canvas'), there, null).view.query).toEqual({});
    expect(seeThrough(way(P, 'canvas'), there, 'task').view.query.typeKeys).toEqual(['task']);
    expect(seeThrough(way(P, 'gallery'), there, 'media_item:movie')).toMatchObject({ kind: { key: 'media_item:movie' }, view: { query: { filters: [{ value: 'movie' }] } } });
    // Gone since: everything again.
    expect(seeThrough(way(P, 'gallery'), there, 'video').kind).toBeNull();
  });

  it('gives a Kanban the columns of one kind', () => {
    const there = kinds(o('a', 'document'), o('b', 'document'), film, o('t', 'task'));
    const seen = seeThrough(way(P, 'kanban'), there, null);
    expect(seen.kind?.key).not.toBe('document');
    expect(seen.view.query.typeKeys).toHaveLength(1);
    expect(seen.view.config.groupBy).toBe('status');
    expect(seeThrough(way(P, 'kanban'), there, 'task').view.query.typeKeys).toEqual(['task']);
  });

  it('shows the things, whatever alvéoles there are beside them', () => {
    // Naming one in the middle of one's games changes nothing to how they are shown.
    expect(kinds(...games, o('p', 'project')).map((k) => k.key)).toEqual(['media_item:game']);
    expect(seeThrough(way(P, 'gallery'), kinds(...games, o('p', 'project')), null).view.config.groupBy).toBe('status');
    // Followed (a status, a date), they are a kind like another, told apart.
    const there = kinds(o('p', 'project', { status: 'active' }), o('q', 'project'), o('t', 'task'));
    expect(there.map((k) => [k.label, k.count])).toEqual([['Alvéoles', 2], ['Tâches', 1]]);
    expect(seeThrough(way(S, 'table'), there, null).view.query.typeKeys).toEqual(['task']);
    expect(seeThrough(way(S, 'table'), there, 'project').view.query.typeKeys).toEqual(['project']);
  });

  it('leaves alone a view that chose its types', () => {
    const there = kinds(o('t', 'task'));
    const own = v({ query: { typeKeys: ['bug'] } });
    expect(seeThrough(own, there, 'task').view).toBe(own);
  });
});

it('reads a list of before as the alvéole it is', () => {
  expect(readTypeId('type.collection')).toBe('type.project');
  expect(readTypeId('type.task')).toBe('type.task');
  expect(readTypeKeys(['collection', 'project', 'task'])).toEqual(['project', 'task']);
  const old = { ...(BASE_OBJECT_TYPES[0] as ObjectType), id: 'type.collection', key: 'collection', name: 'Liste' };
  expect(typesIn([...BASE_OBJECT_TYPES, old], null).some((t) => t.name === 'Liste')).toBe(false);
});
