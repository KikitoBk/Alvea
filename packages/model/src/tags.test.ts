import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES } from './base-types';
import { typesIn } from './own-types';
import { cleanTag, isTags, offerTags, retag, TAGS, tagsIn, withTagsTyped } from './tags';
import type { ObjectType, PropertyDef } from './types';

const known = [{ tag: 'Jardin', count: 4 }, { tag: 'été', count: 2 }, { tag: 'grand jardin', count: 1 }];

describe('tags', () => {
  it('are read whatever one puts around', () => {
    expect(cleanTag('  #Jardin ,')).toBe('Jardin');
    expect(cleanTag('# à   faire')).toBe('à faire');
    expect(cleanTag(' , ')).toBe('');
  });

  it('typed, each once, as they already are around', () => {
    expect(withTagsTyped(['Jardin'], 'jardin, Ete; nouveau', known)).toEqual(['Jardin', 'été', 'nouveau']);
    expect(withTagsTyped([], '  ', known)).toEqual([]);
  });

  it('are offered by how they begin, and a new one only when there is none so', () => {
    expect(offerTags(known, [], 'jar')).toEqual({ tags: [known[0], known[2]], made: 'jar' });
    expect(offerTags(known, [], '#JARDIN').made).toBeNull();
    // One it has, that nothing else has, can be taken off there too.
    expect(offerTags(known, ['seul'], '').tags.map((t) => t.tag)).toEqual(['Jardin', 'été', 'grand jardin', 'seul']);
  });

  it('counts those there are, but not in the trash', () => {
    const o = (tags: string[], deletedAt: string | null = null) => ({ properties: { tags }, deletedAt });
    expect(tagsIn([o(['b', 'a']), o(['a']), o(['c'], '2026-01-01')])).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 1 }]);
  });

  it('change name, or go, where they were', () => {
    expect(retag(['a', 'b', 'c'], 'b', 'z')).toEqual(['a', 'z', 'c']);
    expect(retag(['a', 'b'], 'b', 'a')).toEqual(['a']);
    expect(retag(['a', 'b'], 'b', null)).toEqual(['a']);
  });

  it('are on every type, but where GitHub has its own', () => {
    const rows = [...BASE_OBJECT_TYPES];
    const types = new Map(typesIn(rows, 's1').map((t) => [t.key, t]));
    const tags = (key: string) => types.get(key)!.properties.filter((d) => d.key === 'tags');
    expect(tags('task')).toEqual([TAGS]);
    expect(tags('bug')).toHaveLength(1);
    expect(tags('document')[0]!.implied).toBeUndefined();
    expect(tags('issue')).toEqual([]);
    expect(tags('commit')).toEqual([]);
    for (const t of ['task', 'document', 'file']) expect(isTags(tags(t)[0]!)).toBe(true);
    // Taken away from a type of one's own: it does not come back by itself.
    const own = { id: 'x', key: 'x', name: 'X', pluralName: 'X', icon: 'box', spaceId: 's1', properties: [{ ...TAGS, archived: true } as PropertyDef] } as ObjectType;
    expect(typesIn([own], 's1')[0]!.properties.some((d) => d.key === 'tags')).toBe(false);
  });
});
