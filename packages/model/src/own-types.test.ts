import { describe, expect, it } from 'vitest';
import {
  archiveProperty, BASE_OBJECT_TYPES, canChangeType, changeKind, COMMON_PROPERTIES, editProperty, extensionId, formatIcon, moveProperty, newProperty, parseIcon, PLACE, pluralOf, TAGS, typesIn, withOption, withProperty,
  type ObjectType, type PropertyDef,
} from './index';

const task = BASE_OBJECT_TYPES.find((t) => t.key === 'task')!;
const milestone = BASE_OBJECT_TYPES.find((t) => t.key === 'milestone')!;
const own = (id: string, spaceId: string, properties: PropertyDef[]): ObjectType => ({ id, key: id, name: id, pluralName: `${id}s`, icon: 'user', spaceId, properties, renderer: 'default' });
const extension = (spaceId: string, type: ObjectType, properties: PropertyDef[]): ObjectType => ({ ...own(extensionId(spaceId, type.id), spaceId, properties), extends: type.id });
const text = (key: string, label = key): PropertyDef => ({ key, label, kind: 'text' });

describe('types as an alvéole sees them', () => {
  const rows = [task, milestone, own('perso', 'a', [text('camp')]), extension('a', task, [text('lieu')]), extension('b', task, [text('budget')])];

  it('puts its own properties on built-in types, and nobody else’s', () => {
    const a = typesIn(rows, 'a');
    expect(a.map((t) => t.id)).toEqual(['type.task', 'type.milestone', 'perso']);
    expect(a[0]!.properties.map((d) => d.key)).toEqual(['status', 'priority', 'assignee', 'due', 'tags', 'lieu', 'place']);
    expect(a[0]!.properties.at(-2)!.owner).toBe(extensionId('a', 'type.task'));
    expect(a[0]!.properties[0]!.owner).toBeUndefined();
    const b = typesIn(rows, 'b');
    expect(b.map((t) => t.id)).toEqual(['type.task', 'type.milestone']);
    expect(b[0]!.properties.at(-2)!.key).toBe('budget');
    // A built-in type nobody touched stays as it is, with the tags and the place everything can have (decisions 0053, 0060).
    expect(a[1]).toEqual({ ...milestone, properties: [...milestone.properties, TAGS, PLACE] });
    const commit = BASE_OBJECT_TYPES.find((t) => t.key === 'commit')!;
    expect(typesIn([commit], 'a')[0]).toBe(commit);
  });

  it('shows everything on the Home, with every alvéole’s choices', () => {
    const choice = (value: string): PropertyDef => ({ key: 'priority', label: 'Priorité', kind: 'select', options: [{ value, label: value }] });
    const home = typesIn([milestone, extension('a', milestone, [choice('x')]), extension('b', milestone, [choice('y')])], null);
    expect(home).toHaveLength(1);
    expect(home[0]!.properties.filter((d) => d.key === 'priority')).toHaveLength(1);
    expect(home[0]!.properties.find((d) => d.key === 'priority')!.options!.map((o) => o.value)).toEqual(['x', 'y']);
  });

  it('lets a built-in property win over an added one, and sets removed ones apart', () => {
    const [t] = typesIn([task, extension('a', task, [{ ...text('status'), label: 'Autre' }, { ...text('vieux'), archived: true }])], 'a');
    expect(t!.properties.filter((d) => d.key === 'status')).toEqual([task.properties[0]]);
    expect(t!.properties.some((d) => d.key === 'vieux')).toBe(false);
    expect(t!.archived!.map((d) => d.key)).toEqual(['vieux']);
  });

  it('keeps the colour beside the icon', () => {
    expect(parseIcon(formatIcon('user', 'lagon'))).toEqual({ icon: 'user', color: 'lagon' });
    expect(parseIcon('bug')).toEqual({ icon: 'bug' });
    expect(parseIcon('bug/inconnue')).toEqual({ icon: 'bug' });
    expect(parseIcon(null)).toEqual({ icon: 'box' });
  });
});

describe('editing properties', () => {
  it('adds, renames, moves, removes and brings back, without ever changing a key', () => {
    const [status, , due] = COMMON_PROPERTIES;
    let defs = withProperty([], { ...status!, owner: 'x' });
    expect(defs[0]).not.toHaveProperty('owner');
    defs = withProperty(withProperty(defs, due!), newProperty('text', ' Lieu '));
    const lieu = defs[2]!;
    expect(lieu.label).toBe('Lieu');
    defs = editProperty(defs, lieu.key, { label: 'Endroit', key: 'autre' });
    expect(defs[2]).toEqual({ ...lieu, label: 'Endroit' });
    expect(moveProperty(defs, lieu.key, 'status').map((d) => d.key)).toEqual([lieu.key, 'status', 'due']);
    expect(moveProperty(defs, 'status', null).map((d) => d.key)).toEqual(['due', lieu.key, 'status']);
    const without = archiveProperty(defs, 'due');
    expect(without[1]).toMatchObject({ key: 'due', archived: true });
    // Back as it was, choices included.
    expect(withProperty(without, due!)).toEqual(defs);
  });

  it('gives each property its own key', () => {
    const keys = new Set(Array.from({ length: 500 }, () => newProperty('text', 'x').key));
    expect(keys.size).toBe(500);
  });

  it('makes choices that keep their value when renamed', () => {
    const a = withOption([], 'Allié');
    expect(a.option).toMatchObject({ value: 'allie', label: 'Allié' });
    const b = withOption(a.options, 'ALLIÉ');
    expect(b.options).toHaveLength(1);
    const c = withOption(a.options, 'Allie');
    expect(c.option.value).toBe('allie_2');
    expect(withOption([], '???').option.value).toBe('choix');
  });
});

describe('another kind of property', () => {
  const objects = (values: unknown[]) => values.map((v, i) => ({ id: String(i), properties: { p: v } as never }));

  it('makes choices out of texts, the most used first', () => {
    const change = changeKind({ ...text('p', 'Camp') }, 'select', objects(['Neutre', 'Allié', 'Allié', null]));
    expect(change.def).toMatchObject({ key: 'p', label: 'Camp', kind: 'select' });
    expect(change.def.options!.map((o) => o.label)).toEqual(['Allié', 'Neutre']);
    expect([...change.values.values()]).toEqual(['neutre', 'allie', 'allie']);
    expect(change.lost).toBe(0);
  });

  it('reads choices back as text', () => {
    const { options } = withOption(withOption([], 'Allié').options, 'Neutre');
    const back = changeKind({ key: 'p', label: 'Camp', kind: 'multiSelect', options }, 'text', objects([['allie', 'neutre'], []]));
    expect(back.values.get('0')).toBe('Allié, Neutre');
    expect(back.def).not.toHaveProperty('options');
  });

  it('says how many values do not fit', () => {
    const numbers = changeKind(text('p'), 'number', objects(['12', '3,5', '1 200', 'beaucoup']));
    expect([...numbers.values.values()]).toEqual([12, 3.5, 1200, null]);
    expect(numbers.lost).toBe(1);
    expect([...changeKind(text('p'), 'date', objects(['2026-12-22', '3/1/2027', 'demain'])).values.values()]).toEqual(['2026-12-22', '2027-01-03', null]);
    expect([...changeKind(text('p'), 'checkbox', objects(['Oui', 'non', 'bof'])).values.values()]).toEqual([true, false, null]);
    expect([...changeKind(text('p'), 'url', objects(['https://a.fr', 'javascript:alert(1)'])).values.values()]).toEqual(['https://a.fr', null]);
  });
});

it('guesses plurals', () => {
  expect(['Personnage', 'Carte de jeu', 'Niveau', 'Animal', 'Festival', 'PNJ', 'Boss', 'Point d’intérêt', 'Quête secondaire'].map(pluralOf)).toEqual(['Personnages', 'Cartes de jeu', 'Niveaux', 'Animaux', 'Festivals', 'PNJ', 'Boss', 'Points d’intérêt', 'Quêtes secondaires']);
});

it('only turns into something else what one describes oneself', () => {
  expect(canChangeType(task)).toBe(true);
  expect(canChangeType(own('perso', 'a', []))).toBe(true);
  for (const key of ['issue', 'commit', 'file', 'design', 'component', 'person', 'media_item']) expect(canChangeType(BASE_OBJECT_TYPES.find((t) => t.key === key)!)).toBe(false);
});
