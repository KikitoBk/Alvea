import { describe, expect, it } from 'vitest';
import {
  BASE_OBJECT_TYPES,
  BASE_RELATION_TYPES,
  applyPatch,
  baseTypeId,
  coercePropertyValue,
  formatPropertyValue,
  groupBySelect,
  runQuery,
  type AlvObject,
  type ObjectType,
  type PropertyDef,
} from './index';

const now = '2026-12-20T18:00:00.000Z';
const types = new Map<string, ObjectType>(BASE_OBJECT_TYPES.map((t) => [t.id, t]));
const taskType = types.get(baseTypeId('task'))!;
const statusDef = taskType.properties.find((p) => p.key === 'status')!;

function task(id: string, title: string, properties: AlvObject['properties'] = {}, createdAt = now): AlvObject {
  return {
    id,
    spaceId: 'space-1',
    typeId: taskType.id,
    title,
    properties,
    content: null,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
  };
}

describe('base types', () => {
  it('have unique keys and stable ids', () => {
    const keys = BASE_OBJECT_TYPES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of BASE_OBJECT_TYPES) expect(t.id).toBe(`type.${t.key}`);
    for (const r of BASE_RELATION_TYPES) expect(r.id).toBe(`relation.${r.key}`);
  });
});

describe('coercePropertyValue', () => {
  it('rejects select values that are not options', () => {
    expect(coercePropertyValue(statusDef, 'done')).toBe('done');
    expect(coercePropertyValue(statusDef, 'nope')).toBeNull();
  });

  it('clamps ratings and keeps calendar dates', () => {
    const rating: PropertyDef = { key: 'r', label: 'R', kind: 'rating', max: 5 };
    expect(coercePropertyValue(rating, '7')).toBe(5);
    expect(coercePropertyValue(rating, 3.6)).toBe(4);
    const date: PropertyDef = { key: 'd', label: 'D', kind: 'date' };
    expect(coercePropertyValue(date, '2026-12-31')).toBe('2026-12-31');
    expect(coercePropertyValue(date, '31/12/2026')).toBeNull();
  });

  it('accepts free-form tags when no options are defined', () => {
    const tags: PropertyDef = { key: 't', label: 'T', kind: 'multiSelect', options: [] };
    expect(coercePropertyValue(tags, ['a', 'b', 'a', ''])).toEqual(['a', 'b']);
  });

  it('formats select values with their label', () => {
    expect(formatPropertyValue(statusDef, 'in_progress')).toBe('En cours');
  });
});

describe('runQuery', () => {
  const objects = [
    task('a', 'Écrire le modèle', { status: 'done', priority: 'high' }, '2026-12-01T00:00:00.000Z'),
    task('b', 'Brancher la base', { status: 'in_progress' }, '2026-12-02T00:00:00.000Z'),
    { ...task('c', 'Supprimée', { status: 'todo' }), deletedAt: now },
    { ...task('d', 'Un projet'), typeId: baseTypeId('project') },
  ];

  it('filters by type and hides deleted objects', () => {
    const result = runQuery(objects, { typeKeys: ['task'] }, types);
    expect(result.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('takes what was never ticked for not ticked', () => {
    const ticks = [task('yes', 'Oui', { urgent: true }), task('no', 'Non', { urgent: false }), task('never', 'Jamais')];
    const ids = (value: boolean) => runQuery(ticks, { filters: [{ field: 'urgent', op: 'eq', value }] }, types).map((o) => o.id);
    expect(ids(true)).toEqual(['yes']);
    expect(ids(false).sort()).toEqual(['never', 'no']);
  });

  it('applies filters and sorts, empty values last', () => {
    const byStatus = runQuery(objects, { typeKeys: ['task'], filters: [{ field: 'status', op: 'eq', value: 'in_progress' }] }, types);
    expect(byStatus.map((o) => o.id)).toEqual(['b']);

    const byPriority = runQuery(objects, { typeKeys: ['task'], sort: [{ field: 'priority', direction: 'desc' }] }, types);
    expect(byPriority.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('sorts select values by option order, not alphabetically', () => {
    const list = [task('x', 'X', { status: 'todo' }), task('y', 'Y', { status: 'done' }), task('z', 'Z', { status: 'in_progress' })];
    const sorted = runQuery(list, { sort: [{ field: 'status', direction: 'asc' }] }, types);
    expect(sorted.map((o) => o.id)).toEqual(['x', 'z', 'y']);
  });

  it('never mutates its input', () => {
    const copy = JSON.stringify(objects);
    runQuery(objects, { sort: [{ field: 'title', direction: 'desc' }] }, types);
    expect(JSON.stringify(objects)).toBe(copy);
  });
});

describe('groupBySelect', () => {
  it('gives every option a column and puts unknown values in a leading column', () => {
    const groups = groupBySelect([task('a', 'A', { status: 'done' }), task('b', 'B'), task('c', 'C', { status: 'gone' })], statusDef);
    expect(groups.map((g) => g.value)).toEqual([null, 'todo', 'in_progress', 'review', 'done']);
    expect(groups[0]!.objects.map((o) => o.id)).toEqual(['b', 'c']);
    expect(groups.at(-1)!.objects.map((o) => o.id)).toEqual(['a']);
  });
});

describe('applyPatch', () => {
  it('records a per-field diff and coerces values', () => {
    const { object, diff } = applyPatch(task('a', 'A', { status: 'todo' }), { properties: { status: 'done', priority: 'bogus' } }, taskType, 'later');
    expect(object.properties).toEqual({ status: 'done' });
    expect(diff).toEqual({ 'properties.status': ['todo', 'done'] });
    expect(object.updatedAt).toBe('later');
  });

  it('returns the same object when nothing changes', () => {
    const original = task('a', 'A', { status: 'todo' });
    const { object, diff } = applyPatch(original, { title: ' A ', properties: { status: 'todo' } }, taskType, 'later');
    expect(object).toBe(original);
    expect(diff).toEqual({});
  });

  it('keeps values of properties the type no longer defines', () => {
    const { object } = applyPatch(task('a', 'A', { legacy: 'x' }), { properties: { other: 'y' } }, taskType, 'later');
    expect(object.properties).toEqual({ legacy: 'x', other: 'y' });
  });
});
