import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES, groupableFields, operatorLabel, operatorsFor, summarize, viewFields, viewLike, type AlvObject, type ViewDef } from './index';

const types = new Map(BASE_OBJECT_TYPES.map((t) => [t.id, t]));
const task = BASE_OBJECT_TYPES.find((t) => t.key === 'task')!;
const doc = BASE_OBJECT_TYPES.find((t) => t.key === 'document')!;

let n = 0;
function obj(type = task, properties: AlvObject['properties'] = {}, updatedAt = '2026-12-01T10:00:00Z'): AlvObject {
  n++;
  return { id: `o${n}`, spaceId: 's', typeId: type.id, title: `Objet ${n}`, properties, content: null, createdAt: updatedAt, updatedAt, deletedAt: null };
}

describe('view settings', () => {
  it('lists the title then each property once', () => {
    const fields = viewFields([task, doc]);
    expect(fields[0]!.key).toBe('title');
    expect(new Set(fields.map((f) => f.key)).size).toBe(fields.length);
    expect(fields.some((f) => f.key === 'status')).toBe(true);
  });

  it('offers operators that fit, in words that read', () => {
    expect(operatorsFor('checkbox')).toEqual(['eq']);
    expect(operatorLabel('lt', 'date')).toBe('avant le');
    expect(operatorLabel('eq', 'multiSelect')).toBe('contient');
  });

  it('groups by single-choice properties, status first', () => {
    expect(groupableFields([task]).map((d) => d.key)[0]).toBe('status');
  });
});

describe('dashboard', () => {
  const today = '2026-12-21';
  const objects = [
    obj(task, { status: 'done', due: '2026-12-01' }),
    obj(task, { status: 'todo', due: '2026-12-20' }), // overdue
    obj(task, { status: 'in_progress', due: '2026-12-21' }), // due today: upcoming
    obj(task, { status: 'todo', due: '2027-01-30' }), // later
    obj(task, {}, '2026-12-20T09:00:00Z'),
    obj(doc, {}, '2026-12-21T09:00:00Z'),
  ];
  const s = summarize(objects, types, 'status', today);

  it('counts done, overdue and upcoming work', () => {
    expect(s.total).toBe(6);
    expect(s.done).toBe(1);
    expect(s.overdue.map((o) => o.properties.due)).toEqual(['2026-12-20']);
    expect(s.upcoming.map((o) => o.properties.due)).toEqual(['2026-12-21']);
  });

  it('breaks down by type and by status option, in option order', () => {
    expect(s.byType.map((c) => [c.item.key, c.count])).toEqual([
      ['task', 5],
      ['document', 1],
    ]);
    expect(s.byGroup.map((c) => [c.item?.value ?? null, c.count])).toEqual([
      ['todo', 2],
      ['in_progress', 1],
      ['review', 0],
      ['done', 1],
      // The document has no status at all: it is not one without.
      [null, 1],
    ]);
  });

  it('lists the latest changes first', () => {
    expect(s.recent[0]!.typeId).toBe(doc.id);
  });
});

describe('from the views of one alvéole to those of another', () => {
  const view = (id: string, renderer: ViewDef['renderer'], name = id, typeKeys?: string[]): ViewDef => ({ id, spaceId: 's', name, renderer, query: typeKeys ? { typeKeys } : {}, config: {}, position: 0 });
  const there = [view('t1', 'table', 'Tâches', ['task']), view('c1', 'canvas', 'Canvas'), view('c2', 'canvas', 'Plan'), view('t2', 'table', 'Tous les objets')];
  const to = (from: ViewDef | undefined, last?: string, views = there) => viewLike(views, from, last)?.id;

  it('a canvas leads to the canvas, whatever was open there', () => {
    expect(to(view('x', 'canvas', 'Canvas'), 't1')).toBe('c1');
    expect(to(view('x', 'canvas', 'Canvas global'))).toBe('c1');
    // Two that fit as well: the last one looked at.
    expect(to(view('x', 'canvas', 'Canvas global'), 'c2')).toBe('c2');
    expect(to(view('x', 'canvas', 'Plan'), 'c1')).toBe('c2');
  });

  it('the very same view stays, when it is there too', () => {
    expect(to(there[2], 'c1')).toBe('c2');
  });

  it('a table of tasks leads to the tasks, one of everything to everything', () => {
    expect(to(view('x', 'table', 'Toutes les tâches', ['task']), 't2')).toBe('t1');
    expect(to(view('x', 'table', 'Inventaire'), 't1')).toBe('t2');
  });

  it('with none drawn that way: the last one there, or the first, or nothing', () => {
    expect(to(view('x', 'gallery'), 't2')).toBe('t2');
    expect(to(view('x', 'gallery'), 'gone')).toBe('t1');
    expect(to(undefined, 'c2')).toBe('c2');
    expect(to(view('x', 'canvas'), undefined, [])).toBeUndefined();
  });
});
