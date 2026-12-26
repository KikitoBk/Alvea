import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES } from './base-types';
import { asFilters, filterDefs, filterFields, fitChosen, sayFilter, startsWith } from './filters';
import { foldFields } from './own-types';
import { typesIn } from './own-types';
import { matchesFilter, runQuery } from './query';
import type { AlvObject, ObjectType, PropertyValues } from './types';
import { nextSort, summarize, viewFields } from './views';

const types = typesIn([...BASE_OBJECT_TYPES], 's1');
const byId = new Map(types.map((t) => [t.id, t]));
const typeOf = (o: AlvObject) => byId.get(o.typeId);
let n = 0;
const obj = (type: string, properties: PropertyValues = {}): AlvObject =>
  ({ id: `o${++n}`, spaceId: 's1', typeId: `type.${type}`, title: `Objet ${n}`, properties, content: null, createdBy: 'me', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', deletedAt: null }) as unknown as AlvObject;
const TODAY = '2026-03-10';
const task = types.find((t) => t.key === 'task')!;
const defs = new Map(task.properties.map((d) => [d.key, d]));

const things = [
  obj('task', { status: 'todo', tags: ['jardin', 'été'], due: '2026-03-01' }),
  obj('task', { status: 'done', tags: ['jardin'], due: '2026-03-02' }),
  obj('task', { status: 'todo', due: TODAY, assignee: 'Lou' }),
  obj('file', { tags: ['été'] }),
];

describe('filters', () => {
  it('offer what is there, and nothing else', () => {
    const fields = filterFields(things, typeOf, {}, TODAY);
    expect(fields.map((f) => f.key)).toEqual(['status', 'tags', 'due', 'assignee']);
    expect(fields[0]!.values.map((v) => [v.label, v.count])).toEqual([['À faire', 2], ['Terminé', 1]]);
    expect(fields[1]!.values.map((v) => [v.label, v.count])).toEqual([['été', 2], ['jardin', 2], ['Sans tag', 1]]);
    // What is done is never late.
    expect(fields[2]!.values.map((v) => [v.label, v.count])).toEqual([['En retard', 1], ['Aujourd’hui', 1], ['Dans les 7 jours', 1]]);
  });

  it('count what is left once the others are chosen', () => {
    const fields = filterFields(things, typeOf, { status: ['done'] }, TODAY);
    expect(fields[0]!.values.map((v) => v.count)).toEqual([2, 1]);
    expect(fields[1]!.values.map((v) => [v.value, v.count])).toEqual([['été', 0], ['jardin', 1], ['', 0]]);
  });

  it('keep any of the values of a field, and all the fields', () => {
    const run = (chosen: Record<string, string[]>) => runQuery(things, { filters: asFilters(chosen, defs) }, byId).map((o) => things.indexOf(o));
    expect(run({ tags: ['jardin', 'été'] })).toEqual([0, 1, 3]);
    expect(run({ tags: ['jardin'], status: ['todo'] })).toEqual([0]);
    expect(run({ tags: [''] })).toEqual([2]);
    expect(run({ tags: ['', 'été'] })).toEqual([0, 2, 3]);
    expect(run({ status: [] })).toEqual([0, 1, 2, 3]);
  });

  it('read the labels of an issue one by one', () => {
    const issue = obj('issue', { labels: 'bug, ui' });
    expect(matchesFilter(issue, { field: 'labels', op: 'in', value: ['ui'] })).toBe(true);
    expect(matchesFilter(issue, { field: 'labels', op: 'in', value: ['u'] })).toBe(false);
    expect(filterFields([issue, obj('issue', {})], typeOf).find((f) => f.key === 'labels')!.values.map((v) => v.label)).toEqual(['bug', 'ui', 'Sans étiquette']);
  });

  it('are said in words', () => {
    const fields = new Map(viewFields([task]).map((f) => [f.key, f]));
    const say = (chosen: Record<string, string[]>) => asFilters(chosen, defs).map((f) => sayFilter(f, fields.get(f.field)));
    expect(say({ status: ['todo', 'in_progress'], tags: ['jardin', 'été'], due: ['late'] })).toEqual(['Statut : À faire, En cours', '#jardin, #été', 'En retard']);
    expect(say({ status: [''], tags: [''] })).toEqual(['Sans statut', 'Sans tag']);
    expect(sayFilter({ field: 'title', op: 'contains', value: 'saut' }, fields.get('title'))).toBe('Titre contient « saut »');
    expect(sayFilter({ field: 'due', op: 'lt', value: '2026-03-02' }, fields.get('due'))).toMatch(/^Échéance avant le 2 mars/);
  });

  it('give what one makes there what it needs to stay', () => {
    expect(startsWith(asFilters({ status: ['review'], tags: ['jardin'], due: ['today'], priority: ['low', 'high'] }, defs), task, TODAY)).toEqual({ status: 'review', tags: ['jardin'], due: TODAY });
    expect(startsWith([{ field: 'status', op: 'in', value: [''] }, { field: 'title', op: 'contains', value: 'x' }], task, TODAY)).toEqual({});
  });
});

it('what one kept to only stays where it means something', () => {
  const [film, file] = ['media_item', 'file'].map((k) => types.find((t) => t.key === k)!);
  const chosen = { status: ['todo', ''], tags: ['jardin'] };
  expect(fitChosen(chosen, filterDefs([task]))).toEqual(chosen);
  expect(fitChosen(chosen, filterDefs([film!]))).toEqual({ status: [''], tags: ['jardin'] });
  expect(fitChosen(chosen, filterDefs([file!]))).toEqual({ tags: ['jardin'] });
  // Together, a film and a task have the choices of both.
  expect(filterDefs([task, film!]).get('status')!.options!.length).toBeGreaterThan(task.properties[0]!.options!.length);
});

it('a panel opens on what a thing has, and what one looks for first', () => {
  const game = types.find((t) => t.key === 'media_item')!;
  const { shown, folded } = foldFields(game.properties, { title: 'x', status: 'todo', tags: ['a'] });
  expect(shown.map((d) => d.key)).toEqual(expect.arrayContaining(['status', 'rating', 'tags']));
  expect(folded.length).toBeGreaterThan(2);
  expect(folded.some((d) => shown.includes(d))).toBe(false);
  // Two empty ones are read as quickly as they are opened, and what one added is always there.
  expect(foldFields(task.properties, {}).folded).toEqual([]);
  const own = [1, 2, 3, 4].map((n) => ({ key: `p${n}`, label: `P${n}`, kind: 'text' as const, owner: 'x' }));
  expect(foldFields(own, {}).shown).toHaveLength(4);
});

it('a column sorts, then the other way, then not', () => {
  expect(nextSort([], 'due')).toEqual([{ field: 'due', direction: 'asc' }]);
  expect(nextSort([{ field: 'due', direction: 'asc' }], 'due')).toEqual([{ field: 'due', direction: 'desc' }]);
  expect(nextSort([{ field: 'due', direction: 'desc' }], 'due')).toEqual([]);
  expect(nextSort([{ field: 'due', direction: 'desc' }], 'title')).toEqual([{ field: 'title', direction: 'asc' }]);
});

it('a summary does not say a file lacks a status', () => {
  const { byGroup } = summarize([...things, obj('task')], byId, 'status', TODAY);
  expect(byGroup.at(-1)).toEqual({ item: null, count: 1 });
});

it('of an issue, shows the labels even empty and nothing GitHub left empty', () => {
  const issue = typesIn(BASE_OBJECT_TYPES, 's').find((t) => t.key === 'issue')!;
  const shown = foldFields(issue.properties, { number: 4, url: 'https://github.com/a/b/issues/4' }).shown.map((d) => d.key);
  expect(shown).toEqual(expect.arrayContaining(['labels', 'assignees']));
  for (const d of issue.properties) if (d.source === 'github' && !['labels', 'assignees', 'number', 'url', 'status'].includes(d.key)) expect(shown).not.toContain(d.key);
});
