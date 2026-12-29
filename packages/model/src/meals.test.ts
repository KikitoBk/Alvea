import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES } from './base-types';
import { atSlot, copyWeek, ideasOf, lastMade, menuOf, MEAL_TYPE, mondayOf, recipesOf, RECIPE_LINK, SHOP, sinceMade, slotOf, usualPeople, weeksOf } from './meals';
import { holdsIn, tabsFor } from './tabs';
import type { AlvObject, PropertyValues, Relation } from './types';
import { kindsIn, viewsHere } from './ways';
import { makeBackup, planRestore } from './backup';

let n = 0;
const meal = (properties: PropertyValues, title = '', id = `m${n++}`): AlvObject => ({ id, spaceId: 's', typeId: MEAL_TYPE, title, properties, content: null, createdAt: `2026-12-01T00:00:${String(n).padStart(2, '0')}Z`, updatedAt: '', deletedAt: null });
const page = (id: string, tags: string[] = []): AlvObject => ({ ...meal({ tags }, id, id), typeId: 'type.sheet' });
const cooks = (from: string, to: string, at = '1'): Relation => ({ id: `${from}-${to}`, fromId: from, toId: to, typeId: RECIPE_LINK, createdAt: at });

describe('a week', () => {
  it('has seven days, noon and evening, and several dishes at one', () => {
    const soup = meal({ date: '2026-12-28', moment: 'noon' }, 'Soupe');
    const tart = meal({ date: '2026-12-28', moment: 'noon' }, 'Tarte');
    const rest = meal({ date: '2027-01-03', moment: 'evening' }, 'Restes');
    const menu = menuOf([tart, soup, rest, meal({ date: '2027-01-04', moment: 'noon' }), meal({}), meal({ date: 'demain' }), { ...soup, typeId: 'type.event' }], '2026-12-28');
    expect([...menu].map(([k, of]) => `${k}: ${of.map((m) => m.title).join(', ')}`)).toEqual(['2026-12-28 noon: Soupe, Tarte', '2027-01-03 evening: Restes']);
    expect(mondayOf(new Date(2027, 0, 3, 23))).toBe('2026-12-28');
  });
  it('knows when a meal made in a calendar is', () => {
    const at = (h: number) => new Date(2026, 11, 28, h).toISOString().slice(0, 16) + 'Z';
    expect(slotOf(meal({ date: at(12) }))).toEqual({ day: '2026-12-28', time: 'noon' });
    expect(slotOf(meal({ date: `${at(19)}/${at(21)}` }))).toEqual({ day: '2026-12-28', time: 'evening' });
    expect(slotOf(meal({ date: '2026-12-28' }))?.time).toBe('evening');
    expect(slotOf(meal({ date: at(19), moment: 'noon' }))?.time).toBe('noon');
    // Taken to another day, it keeps its hour; to another time of the day, it has none any more.
    expect(atSlot({ date: at(19) }, { day: '2026-12-30', time: 'evening' })).toEqual({ date: new Date(2026, 11, 30, 19).toISOString().slice(0, 16) + 'Z', moment: 'evening' });
    expect(atSlot({ date: at(19) }, { day: '2026-12-30', time: 'noon' })).toEqual({ date: '2026-12-30', moment: 'noon' });
    expect(atSlot({}, { day: '2026-12-30', time: 'noon' })).toEqual({ date: '2026-12-30', moment: 'noon' });
  });
  it('is made again in another one, where there is nothing yet', () => {
    const a = meal({ date: '2026-12-21', moment: 'evening', people: 3, reminders: ['date@0'] }, 'Tarte', 'a');
    const b = meal({ date: '2026-12-22', moment: 'noon' }, 'Restes', 'b');
    const c = meal({ date: '2026-12-29', moment: 'noon' }, 'Resto', 'c');
    const recipes = recipesOf([cooks('a', 'tarte')]);
    expect(copyWeek([a, b, c], '2026-12-21', '2026-12-28', recipes, (m) => (recipes.has(m.id) ? '' : m.title))).toEqual([{ title: '', properties: { date: '2026-12-28', moment: 'evening', people: 3 }, recipeId: 'tarte' }]);
    expect(weeksOf([a, b, c], '2026-12-28')).toEqual([{ monday: '2026-12-21', titles: ['Tarte', 'Restes'] }]);
    expect(usualPeople([a, b, c])).toBe(3);
    expect(usualPeople([])).toBeNull();
  });
});

describe('an idea', () => {
  const pages = [page('tarte', ['été']), page('soupe', ['hiver']), page('gratin', ['hiver', 'four']), page('crêpes')];
  const meals = [meal({ date: '2026-12-20' }, '', 'x'), meal({ date: '2026-09-01' }, '', 'y'), meal({ date: '2027-01-02' }, '', 'z')];
  const last = lastMade(meals, recipesOf([cooks('x', 'soupe'), cooks('y', 'gratin'), cooks('z', 'gratin'), cooks('x', 'tarte', '2')]));
  const ids = (tags: string[], from = last) => ideasOf(pages, from, tags, '2026-12-28', () => 0.5).map((i) => i.page.id);
  it('leaves out what one just had and what is to come', () => {
    expect(last).toEqual(new Map([['soupe', '2026-12-20'], ['gratin', '2027-01-02']]));
    expect(ids([])).toEqual(['tarte', 'crêpes']);
    expect(ids(['hiver'], new Map([['soupe', '2026-12-20'], ['gratin', '2026-09-01']]))).toEqual(['gratin']);
    // Nothing else: what one had the other day, before what is on the menu already.
    expect(ids(['hiver'])).toEqual(['soupe']);
    expect(ids(['hiver'], new Map([['soupe', '2026-12-28'], ['gratin', '2027-01-02']]))).toHaveLength(2);
    expect(ids(['poisson'])).toEqual([]);
  });
  it('says since when', () => {
    expect([null, '2026-12-28', '2026-12-27', '2026-12-24', '2026-12-14', '2026-12-20', '2026-08-01', '2024-01-01', '2026-12-29', '2027-01-01', '2027-01-09'].map((d) => sinceMade(d, '2026-12-28'))).toEqual(['jamais au menu', 'aujourd’hui', 'hier', 'il y a 4 jours', 'il y a 2 semaines', 'il y a 1 semaine', 'il y a 4 mois', 'il y a plus d’un an', 'au menu demain', 'au menu vendredi', 'au menu le 9 janvier']);
  });
});

describe('where the menu is', () => {
  const typeOf = (o: AlvObject) => BASE_OBJECT_TYPES.find((t) => t.id === o.typeId);
  const views = viewsHere([], { spaceId: 's', placeId: null }, 'me');
  const tabs = (objects: AlvObject[]) => {
    const { shown, more } = tabsFor(views, holdsIn(objects, kindsIn(objects, typeOf), typeOf, { today: '2026-12-28' }));
    return [shown, more].map((l) => l.map((v) => v.name));
  };
  const written = (text: string): AlvObject => ({ ...page('p'), content: [{ id: 'paper', type: 'sheet:paper' }, { id: 'a', type: 'sheet:checklist', props: { marks: 'box' }, children: [{ id: 'i', type: 'sheet:item', content: [{ type: 'text', text, styles: {} }] }] }] });
  it('has its tab where there are meals, and is one click away where there are recipes', () => {
    expect(tabs([meal({ date: '2026-12-28' })])[0]).toContain('Menu');
    expect(tabs([written('200 g de farine')])[1]).toContain('Menu');
    expect(tabs([written('Passeport')])[1]).not.toContain('Menu');
    expect(viewsHere([], { spaceId: null, placeId: null }, 'me').some((v) => v.renderer === 'menu')).toBe(false);
  });
});

describe('a backup', () => {
  it('brings back what one did to a list, without an object for it', () => {
    const view = { id: 's:menu', space_id: 's', owner_id: null, name: 'Menu', renderer: 'menu', query: '{}', config: '{"way":true}', position: 0 };
    const row = { id: `s:menu.${SHOP}2026-12-28/farine~g`, view_id: 's:menu', space_id: 's', owner_id: null, object_id: `${SHOP}2026-12-28/farine~g`, layout: '{"at":"taken"}' };
    const space = { id: 's', kind: 'personal', name: 'Cuisine', icon: 'C', parent_id: null, created_by: 'me', created_at: '', updated_at: '' };
    const backup = makeBackup({ spaces: [space], views: [view], view_items: [row], objects: [] }, new Set(['s']), 'me', '2026-12-28T00:00:00Z');
    expect(backup.tables.view_items).toHaveLength(1);
    const plan = planRestore(backup, { spaces: [space], views: [view], view_items: [], objects: [] }, { spaces: new Set(['s']), back: true, me: 'me', copies: false, newId: () => 'new' });
    expect(plan.insert.view_items?.map((i) => i.id)).toEqual([row.id]);
  });
});
