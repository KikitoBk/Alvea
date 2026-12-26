import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES } from './base-types';
import { FORMS, chosenForm, chosenForms, formOf, formOpens, guessForm, withForm } from './forms';
import { typesIn } from './own-types';
import { CELLS, holdsIn, tabsFor } from './tabs';
import type { AlvObject, PropertyValues, ViewDef } from './types';
import { isPlainWay, kindsIn, plainWay, seeThrough, viewsHere } from './ways';

const types = new Map(typesIn(BASE_OBJECT_TYPES, 's').map((t) => [t.id, t]));
const typeOf = (x: AlvObject) => types.get(x.typeId);
let n = 0;
const o = (type: string, properties: PropertyValues = {}, title = 'x'): AlvObject => ({ id: `o${n++}`, spaceId: 's', typeId: `type.${type}`, title, properties, content: null, createdAt: '', updatedAt: '', deletedAt: null });
const holds = (...objects: AlvObject[]) => holdsIn(objects, kindsIn(objects, typeOf), typeOf, { today: '2026-12-26' });
const said = (form: string, placeId: string | null = null): ViewDef => ({ id: `${placeId ?? 's'}:list`, spaceId: 's', name: 'Liste', renderer: 'list', query: {}, config: { way: true, form, ...(placeId ? { place: placeId } : {}) }, position: -1 });
const S = { spaceId: 's', placeId: null };

describe('what an alvéole is for', () => {
  it('follows from what is in it when nobody said', () => {
    expect(guessForm(holds(o('sheet'), o('sheet'))).name).toBe('Carnet');
    expect(guessForm(holds(o('task'))).name).toBe('Tâches');
    expect(guessForm(holds(o('media_item', { media_kind: 'manga' }))).name).toBe('Jeux, films, livres');
    expect(guessForm(holds(o('document'))).name).toBe('Documents');
    expect(guessForm(holds(o('event', { date: '2026-12-30' }))).name).toBe('Agenda');
    expect(guessForm(holds(o('note'))).name).toBe('Tableau blanc');
    expect(guessForm(holds(o('file', { mime: 'image/png' }, 'a.png'))).name).toBe('Fichiers');
    // One goes through it: it is not one of its things.
    expect(guessForm(holds(o('sheet'), o('project'))).key).toBe('free');
    expect(guessForm(holds()).key).toBe('free');
  });

  it('is kept with a view, and is not one of its settings', () => {
    const stored = [said('notebook'), said('tasks', 'p'), said('unheard of', 'q')];
    expect(chosenForm(viewsHere(stored, S, 'me'))?.key).toBe('notebook');
    expect(chosenForm(viewsHere(stored, { spaceId: 's', placeId: 'p' }, 'me'))?.key).toBe('tasks');
    expect(chosenForm(viewsHere(stored, { spaceId: 's', placeId: 'r' }, 'me'))).toBeUndefined();
    expect([...chosenForms(stored)].map(([id, f]) => [id, f.key])).toEqual([['s', 'notebook'], ['p', 'tasks']]);
    const list = viewsHere(stored, S, 'me').find((v) => v.renderer === 'list')!;
    expect(isPlainWay(list)).toBe(true);
    expect(plainWay(list).config.form).toBe('notebook');
  });

  it('says how it opens, even with nothing in it, and gives it its tab', () => {
    const at = holds();
    for (const form of FORMS.filter((f) => f.way)) {
      const views = viewsHere([said(form.key)], S, 'me');
      const id = formOpens(form, views, at);
      expect(views.find((v) => v.id === id)?.renderer).toBe(form.way);
      expect(tabsFor(views, at, undefined, null, form).shown.map((v) => v.renderer).sort()).toEqual([form.way, 'list'].sort());
    }
    const views = viewsHere([], S, 'me');
    // Nothing in it, for anything: one is asked what to begin with. Then all there is, as one.
    expect(formOpens(formOf('free'), views, at)).toBeUndefined();
    expect(formOpens(formOf('free'), views, holds(o('task')))).toBe(CELLS);
    expect(tabsFor(views, holds(o('task')), undefined, null, formOf('free')).cells).toBe(true);
    expect(formOpens(undefined, views, holds(o('task')))).toBeUndefined();
  });

  it('shows its columns before there is anything in them', () => {
    const task = [...types.values()].find((t) => t.key === 'task')!;
    const there = withForm([], formOf('tasks'), () => task);
    const kanban = viewsHere([], S, 'me').find((v) => v.renderer === 'kanban')!;
    expect(seeThrough(kanban, there, null).view).toMatchObject({ query: { typeKeys: ['task'] }, config: { groupBy: 'status' } });
    const some = kindsIn([o('task')], typeOf);
    expect(withForm(some, formOf('tasks'), () => task)).toEqual(some);
    expect(withForm(some, undefined, () => task)).toEqual(some);
  });
});
