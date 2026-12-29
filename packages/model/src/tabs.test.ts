import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES } from './base-types';
import { typesIn } from './own-types';
import { fits, holdsIn, opensOn, staysIn, tabOf, tabsFor } from './tabs';
import type { AlvObject, Id, ObjectType, PropertyValues, ViewDef } from './types';
import { kindsIn, viewsHere, withIssues } from './ways';

const own: ObjectType = { id: 'type.plant', spaceId: 's', key: 'plant', name: 'Plante', pluralName: 'Plantes', icon: 'box', renderer: 'default', properties: [{ key: 'where', label: 'Où', kind: 'select', options: [] }] };
const types = new Map(typesIn([...BASE_OBJECT_TYPES, own], 's').map((t) => [t.id, t]));
const typeOf = (x: AlvObject) => types.get(x.typeId);
let n = 0;
const o = (type: string, properties: PropertyValues = {}, title = 'x'): AlvObject => ({ id: `o${n++}`, spaceId: 's', typeId: `type.${type}`, title, properties, content: null, createdAt: '', updatedAt: '', deletedAt: null });
const many = (count: number, type: string, properties?: PropertyValues) => Array.from({ length: count }, () => o(type, properties));
const agenda = (count: number) => Array.from({ length: count }, (_, i) => ({ ...o('event', { date: '2026-12-20' }), id: `google:s:k-${i}` }));
const v = (patch: Partial<ViewDef>): ViewDef => ({ id: 'v', spaceId: 's', name: '', renderer: 'table', query: {}, config: {}, position: 0, ...patch });
const S = { spaceId: 's', placeId: null };

const holds = (objects: AlvObject[], home = false) => holdsIn(objects, withIssues(kindsIn(objects, typeOf), objects, types.get('type.issue')), typeOf, { home, today: '2026-12-26' });
const tabs = (objects: AlvObject[], { home, stored = [], placed, openId }: { home?: boolean; stored?: ViewDef[]; placed?: ReadonlySet<Id>; openId?: Id } = {}) => {
  const views = viewsHere(stored, S, 'me');
  const at = holds(objects, home);
  const t = tabsFor(views, at, placed, openId);
  const opens = opensOn(views, at);
  const names = (list: ViewDef[]) => list.map((x) => x.name);
  return { cells: t.cells, shown: names(t.shown), more: names(t.more), opens: views.find((x) => x.id === opens)?.name ?? opens };
};

describe('the tabs of an alvéole', () => {
  it('follow from what is in it, and it opens on the one that is about it', () => {
    expect(tabs(many(4, 'sheet'))).toMatchObject({ shown: ['Pages', 'Liste'], opens: 'Pages' });
    expect(tabs(many(4, 'media_item', { media_kind: 'manga', status: 'in_progress' }))).toMatchObject({ shown: ['Galerie', 'Liste'], opens: 'Galerie' });
    expect(tabs(many(4, 'task'))).toMatchObject({ shown: ['Kanban', 'Liste'], opens: 'Kanban' });
    expect(tabs(many(4, 'document'))).toMatchObject({ shown: ['Documents', 'Liste'], opens: 'Documents' });
    expect(tabs(many(4, 'link'))).toMatchObject({ shown: ['Liste'], opens: 'Liste' });
    expect(tabs(many(4, 'note'))).toMatchObject({ shown: ['Liste', 'Canvas'], opens: 'Canvas' });
    // Rows and columns of one's own, and the Kanban when there is something to choose.
    expect(tabs(many(4, 'plant'))).toMatchObject({ shown: ['Kanban', 'Liste', 'Tableau'], opens: 'Tableau' });
  });

  it('leave the others one click away, those that would show something', () => {
    // No pages for what is no notebook, no columns for what has no stages.
    expect(tabs(many(4, 'sheet')).more).toEqual(['Frise', 'Tableau', 'Canvas', 'Graphe', 'Bilan']);
    expect(tabs(many(4, 'media_item')).more).toEqual(['Kanban', 'Calendrier', 'Frise', 'Tableau', 'Canvas', 'Graphe', 'Bilan']);
    // A task has no date yet: a calendar is where one gives it one.
    expect(tabs(many(4, 'task')).more).toEqual(['Calendrier', 'Frise', 'Carte', 'Tableau', 'Canvas', 'Graphe', 'Bilan']);
  });

  it('have a calendar as soon as there is a date, but not for films already out', () => {
    expect(tabs([o('task', { due: '2026-12-30' })]).shown).toEqual(['Kanban', 'Liste', 'Calendrier']);
    expect(tabs([o('media_item', { release: '2027-03-01' })]).shown).toContain('Calendrier');
    expect(tabs([o('media_item', { release: '2020-03-01' })]).shown).not.toContain('Calendrier');
    expect(tabs([o('event', { date: '2020-03-01' })])).toMatchObject({ shown: ['Liste', 'Calendrier'], opens: 'Calendrier' });
  });

  it('have a map as soon as something is on it', () => {
    expect(tabs([o('document', { place: 'Rome geo:41.9,12.5' })]).shown).toEqual(['Documents', 'Liste', 'Carte']);
    // An address is not on the map yet: that is where one puts it.
    expect(tabs([o('event', { place: 'Rome' })])).toMatchObject({ shown: ['Liste', 'Calendrier'], more: expect.arrayContaining(['Carte']) as string[] });
    expect(tabs(many(4, 'media_item')).more).not.toContain('Carte');
    expect(staysIn('map', holds([o('event')]))).toBe(false);
  });

  it('count a page for more than a line, and an agenda for nothing beside one’s own', () => {
    expect(tabs([...many(5, 'sheet'), ...many(12, 'event', { date: '2027-05-02' })])).toMatchObject({ shown: ['Pages', 'Liste', 'Calendrier'], opens: 'Pages' });
    expect(tabs([o('sheet'), ...many(12, 'task')]).opens).toBe('Kanban');
    expect(tabs([o('task'), ...agenda(200)])).toMatchObject({ shown: ['Kanban', 'Liste', 'Calendrier'], opens: 'Kanban' });
    expect(tabs(agenda(200)).opens).toBe('Calendrier');
  });

  it('show photos as covers, and papers as lines', () => {
    const photo = () => o('file', { mime: 'image/jpeg' }, 'plage.jpg');
    const paper = () => o('file', { mime: 'application/pdf' }, 'devis.pdf');
    expect(tabs([photo(), photo(), paper()])).toMatchObject({ shown: ['Galerie', 'Liste'], opens: 'Galerie' });
    expect(tabs([photo(), paper(), paper()])).toMatchObject({ shown: ['Galerie', 'Liste'], opens: 'Liste' });
    expect(tabs([paper()]).shown).toEqual(['Liste']);
  });

  it('go through the alvéoles there are in it first', () => {
    expect(tabs([...many(4, 'task'), o('project')])).toMatchObject({ cells: true, shown: ['Kanban', 'Liste'], opens: 'cells' });
    expect(tabs([o('family_tree')])).toMatchObject({ cells: true, opens: 'cells' });
    expect(tabs(many(4, 'task')).cells).toBe(false);
    // Nothing in it yet: one chooses what to begin with. At the Home there are always the alvéoles.
    expect(tabs([])).toMatchObject({ cells: false, opens: 'start' });
    expect(tabs([], { home: true })).toMatchObject({ cells: true, opens: 'cells' });
    // What is only read elsewhere is nothing to look at.
    expect(tabs([o('commit'), o('person')]).opens).toBe('start');
  });

  it('have the columns of the issues to fill where there is a repository', () => {
    // One can go in it, but its issues are seen from here.
    expect(tabs([o('repository', { repo: 'a/b' })])).toMatchObject({ cells: true, shown: ['Kanban', 'Liste'], opens: 'Kanban' });
    expect(tabs([o('repository', { repo: 'a/b' }), o('project')]).opens).toBe('cells');
  });

  it('keep what one set, what one added, and the one that is open', () => {
    const tasks = many(2, 'task');
    const way = (renderer: ViewDef['renderer'], patch: Partial<ViewDef> = {}) => v({ id: `s:${renderer}`, renderer, ...patch, config: { way: true, ...(renderer === 'dashboard' ? { groupBy: 'status' } : {}), ...patch.config } });
    expect(tabs(tasks, { stored: [way('table', { config: { columns: ['due'] } })] }).shown).toEqual(['Kanban', 'Liste', 'Tableau']);
    expect(tabs(tasks, { stored: [way('graph', { config: { tab: true } })] }).shown).toEqual(['Kanban', 'Liste', 'Graphe']);
    expect(tabs(tasks, { openId: 's:dashboard' })).toMatchObject({ shown: ['Kanban', 'Liste', 'Bilan'], more: expect.arrayContaining(['Bilan']) });
    // One's own are always there.
    expect(tabs(tasks, { stored: [v({ id: 'mine', name: 'À rendre' })] }).shown).toEqual(['Kanban', 'Liste', 'À rendre']);
    // Taken away: it opens on the next that is about what is there.
    expect(tabs([...tasks, o('document')], { stored: [way('pages', { config: { tab: false } })] })).toMatchObject({ shown: ['Kanban', 'Liste'], opens: 'Kanban' });
    expect(tabs(tasks, { stored: [way('kanban', { config: { tab: false } })] })).toMatchObject({ shown: ['Liste'], opens: 'Liste' });
    // The list is what shows everything: it stays.
    expect(tabs(tasks, { stored: [way('list', { config: { tab: false } })] }).shown).toContain('Liste');
  });

  it('keep a canvas where one placed things, not where the app did', () => {
    const canvas = (auto?: boolean) => [v({ id: 's:canvas', renderer: 'canvas', config: { way: true, ...(auto ? { auto } : {}) } })];
    const placed = new Set(['s:canvas']);
    expect(tabs(many(2, 'task'), { stored: canvas(), placed }).shown).toContain('Canvas');
    expect(tabs(many(2, 'task'), { stored: canvas(true), placed }).shown).not.toContain('Canvas');
    expect(tabs(many(2, 'task'), { stored: canvas() }).shown).not.toContain('Canvas');
  });

  it('store nothing for what is so by itself', () => {
    const at = holds(many(2, 'task'));
    const [kanban, graph] = ['kanban', 'graph'].map((r) => viewsHere([], S, 'me').find((x) => x.renderer === r)!) as [ViewDef, ViewDef];
    expect(tabOf(graph, true, at)).toBe(true);
    expect(tabOf({ ...graph, config: { ...graph.config, tab: true } }, false, at)).toBeUndefined();
    expect(tabOf(kanban, false, at)).toBe(false);
    expect(tabOf({ ...kanban, config: { ...kanban.config, tab: false } }, true, at)).toBeUndefined();
  });

  it('know where one can stay in a view from one alvéole to the next', () => {
    const recipes = holds(many(2, 'sheet'));
    expect(staysIn('canvas', recipes)).toBe(true);
    expect(staysIn('table', recipes)).toBe(true);
    expect(staysIn('kanban', recipes)).toBe(false);
    expect(fits('notebook', recipes)).toBe(true);
  });
});
