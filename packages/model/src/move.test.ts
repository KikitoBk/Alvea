import { describe, expect, it } from 'vitest';
import { canMove, idThere, movesWith, typeThere, type ObjectType } from './index';

const o = (id: string, over = {}) => [id, { id, typeId: 'type.media_item', spaceId: 'films', deletedAt: null, ...over }] as const;
const holds = (toId: string, ...from: string[]) => from.map((fromId) => ({ fromId, toId, typeId: 'relation.belongs_to' }));

describe('moving to another alvéole', () => {
  const objects = new Map([o('jeux'), o('a'), o('b'), o('c'), o('photo'), o('autre'), o('ailleurs', { spaceId: 'x' }), o('jete', { deletedAt: '1' }), o('github:films:k/a#1', { typeId: 'type.issue' })]);
  it('takes along what it holds, however deep, and nothing else', () => {
    const relations = [...holds('jeux', 'a', 'b', 'ailleurs', 'jete', 'github:films:k/a#1'), ...holds('a', 'photo'), { fromId: 'c', toId: 'jeux', typeId: 'relation.linked_to' }];
    expect(movesWith('jeux', objects, relations).sort()).toEqual(['a', 'b', 'jeux', 'photo']);
  });
  it('leaves what something that stays holds too, with what is in it', () => {
    const relations = [...holds('jeux', 'a', 'b'), ...holds('autre', 'a'), ...holds('a', 'photo')];
    expect(movesWith('jeux', objects, relations).sort()).toEqual(['b', 'jeux']);
    // Asked for itself, it goes.
    expect(movesWith('a', objects, relations).sort()).toEqual(['a', 'photo']);
  });
  it('takes a repository with all that GitHub says of it, and nothing of another one', () => {
    const repo = o('depot', { typeId: 'type.repository', properties: { repo: 'K/A' } });
    const all = new Map([repo, ...['github:films:k/a#1', 'github:films:k/a@abc', 'github:films:k/ab#1', 'github:x:k/a#1', 'tache', 'projet'].map((id) => o(id))]);
    const relations = [...holds('depot', 'github:films:k/a#1', 'tache'), ...holds('projet', 'github:films:k/a#1')];
    expect(movesWith('depot', all, relations).sort()).toEqual(['depot', 'github:films:k/a#1', 'github:films:k/a@abc', 'tache']);
    // In a project that goes, it goes too.
    expect(movesWith('projet', all, holds('projet', 'depot')).sort()).toEqual(['depot', 'github:films:k/a#1', 'github:films:k/a@abc', 'projet']);
    expect(idThere('github:films:k/a#1', 'jeux')).toBe('github:jeux:k/a#1');
    expect(idThere('depot', 'jeux')).toBe('depot');
  });
  it('is not lost in a circle', () => {
    expect(movesWith('a', objects, [...holds('a', 'b'), ...holds('b', 'a')]).sort()).toEqual(['a', 'b']);
  });
  it('leaves what GitHub would make again', () => {
    expect(movesWith('github:films:k/a#1', objects, [])).toEqual([]);
    expect(canMove({ id: 'github:films:k/a#1' })).toBe(false);
  });
});

describe('the type there', () => {
  const type = (over: Partial<ObjectType>): ObjectType => ({ id: 't', key: 't', name: 'Perso', pluralName: 'Persos', icon: 'box', spaceId: null, properties: [], renderer: 'default', ...over });
  const race = { key: 'race', label: 'Race', kind: 'text' as const };
  it('is the built-in one, with what was added to it here and is used', () => {
    const here = type({ id: 'type.task', properties: [race, { key: 'x', label: 'X', kind: 'text' }] });
    expect(typeThere(here, [{ properties: { race: 'elfe' } }], [type({ id: 'type.task' })])).toEqual({ typeId: 'type.task', missing: [race] });
  });
  it('is one’s own of the same name, or has to be made', () => {
    const here = type({ id: 'own.a', spaceId: 'films', properties: [race] });
    expect(typeThere(here, [{ properties: {} }], [type({ id: 'own.b', spaceId: 'x', name: ' perso' })])).toEqual({ typeId: 'own.b', missing: [] });
    expect(typeThere(here, [], [type({ id: 'type.task' })])).toEqual({ typeId: null, missing: [] });
  });
});
