import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES } from './base-types';
import { typesIn } from './own-types';
import { startsAs, statusChoices, tickOf, todayItems } from './today';
import type { AlvObject, PropertyValues } from './types';

const types = new Map(typesIn(BASE_OBJECT_TYPES, 's').map((t) => [t.key, t]));
const typeOf = (o: AlvObject) => types.get(o.typeId.replace('type.', ''));
const o = (id: string, type: string, properties: PropertyValues): AlvObject => ({ id, spaceId: 's', typeId: `type.${type}`, title: id, properties, content: null, createdAt: '', updatedAt: '', deletedAt: null });
const now = new Date(2026, 11, 26, 15, 0);
const ids = (...objects: AlvObject[]) => todayItems(objects, typeOf, now).map((i) => `${i.object.id}${i.late ? ' (en retard)' : ''}`);

describe('today', () => {
  it('has the day’s things, then what is late, and nothing that is done or over', () => {
    expect(
      ids(
        o('vieux', 'task', { due: '2026-12-01', status: 'todo' }),
        o('hier', 'task', { due: '2026-12-25', status: 'in_progress' }),
        o('demain', 'task', { due: '2026-12-27' }),
        o('fait', 'task', { due: '2026-12-25', status: 'done' }),
        o('aujourd’hui', 'task', { due: '2026-12-26' }),
        o('ce matin', 'event', { date: `${new Date(2026, 11, 26, 9).toISOString()}/${new Date(2026, 11, 26, 10).toISOString()}` }),
        o('ce soir', 'event', { date: `${new Date(2026, 11, 26, 20).toISOString()}/${new Date(2026, 11, 26, 21).toISOString()}` }),
        o('voyage', 'event', { date: '2026-12-24/2026-12-28' }),
        o('passé', 'event', { date: '2026-12-20' }),
      ),
    ).toEqual(['voyage', 'aujourd’hui', 'ce soir', 'hier (en retard)', 'vieux (en retard)']);
  });

  it('has what happens again, each day it does', () => {
    expect(ids(o('sport', 'event', { date: '2026-12-12', repeat: ['RRULE:FREQ=WEEKLY'] }), o('piano', 'event', { date: '2026-12-11', repeat: ['RRULE:FREQ=WEEKLY'] }))).toEqual(['sport']);
  });
});

it('ticks what one has to do, not a film, a decision or an issue', () => {
  expect(tickOf(types.get('task'))).toEqual({ done: 'done', back: 'todo' });
  for (const key of ['media_item', 'document', 'issue', 'project', 'event', 'sheet']) expect(tickOf(types.get(key))).toBeNull();
  expect(statusChoices(types.get('task')).map((c) => c.value)).toEqual(['todo', 'in_progress', 'review', 'done']);
  expect(statusChoices(types.get('issue'))).toEqual([]);
});

it('starts what one has to do as to do, and says nothing of the rest', () => {
  expect(startsAs(types.get('task'))).toEqual({ status: 'todo' });
  for (const key of ['document', 'event', 'media_item']) expect(startsAs(types.get(key))).toEqual({});
  expect(startsAs(undefined)).toEqual({});
});
