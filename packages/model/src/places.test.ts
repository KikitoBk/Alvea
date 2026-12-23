import { describe, expect, it } from 'vitest';
import { contentOf, insideOf, placesAround, readPlaces, type AlvObject } from './index';

const o = (id: string, type = 'task', over: Partial<AlvObject> = {}): AlvObject => ({ id, spaceId: 's', typeId: `type.${type}`, title: id, properties: {}, content: null, createdAt: '1', updatedAt: '1', deletedAt: null, ...over });
const inside = (fromId: string, toId: string, createdAt = '1') => ({ fromId, toId, typeId: 'relation.belongs_to', createdAt });
const read = (list: AlvObject[], links: ReturnType<typeof inside>[]) => readPlaces(new Map(list.map((x) => [x.id, x])), links);
const names = (list: AlvObject[]) => list.map((x) => x.id);
const loud = () => false;

const list = [o('Jeu', 'project'), o('Films', 'collection'), o('Jalon', 'milestone'), o('GDD', 'document'), o('Règles', 'document'), o('Notes', 'document'), o('Coder'), o('Ranger'), o('Dune', 'media_item'), o('Musique', 'collection'), o('Ailleurs', 'project', { spaceId: 'autre' })];
const links = [inside('Jalon', 'Jeu'), inside('Coder', 'Jalon'), inside('GDD', 'Jeu'), inside('Règles', 'GDD'), inside('Dune', 'Films'), inside('Musique', 'Jeu')];

describe('places', () => {
  it('an alvéole shows its projects and lists, and only what is in none of them', () => {
    const c = contentOf(read(list, links), 's', null, loud);
    expect(names(c.places)).toEqual(['Films', 'Jeu']);
    expect(names(c.pages)).toEqual(['Notes']);
    expect(names(c.others)).toEqual(['Ranger']);
  });
  it('a project shows what is in it, at any depth, its lists being places too', () => {
    const places = read(list, links);
    expect(insideOf(places, 'Jeu')).toEqual(new Set(['Jalon', 'GDD', 'Musique', 'Coder', 'Règles']));
    const c = contentOf(places, 's', 'Jeu', loud);
    expect(names(c.places)).toEqual(['Musique']);
    expect(names(c.pages).sort()).toEqual(['GDD', 'Règles']);
    expect(names(c.others).sort()).toEqual(['Coder', 'Jalon']);
    expect(placesAround(places, 'Règles')).toEqual(['Jeu']);
  });
  it('what is in two lists is in both', () => {
    const places = read([o('A', 'collection'), o('B', 'collection'), o('Dune', 'media_item')], [inside('Dune', 'A'), inside('Dune', 'B')]);
    expect([names(contentOf(places, 's', 'A', loud).others), names(contentOf(places, 's', 'B', loud).others)]).toEqual([['Dune'], ['Dune']]);
  });
  it('a film right in a list stays there, even if a list inside has it too', () => {
    const places = read([o('A', 'collection'), o('B', 'collection'), o('Dune', 'media_item')], [inside('B', 'A'), inside('Dune', 'A'), inside('Dune', 'B')]);
    expect(names(contentOf(places, 's', 'A', loud).others)).toEqual(['Dune']);
  });
  it('nothing is lost: each object of an alvéole is reached from its top', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
      const objects = Array.from({ length: 12 }, (_, i) => o(`${i}`, ['task', 'project', 'collection', 'document'][rnd(4)]!));
      const places = read(objects, Array.from({ length: 14 }, () => inside(`${rnd(12)}`, `${rnd(12)}`, `${rnd(9)}`)));
      const seen = new Set<string>();
      const visit = (id: string | null) => {
        const c = contentOf(places, 's', id, loud);
        for (const x of [...c.pages, ...c.others]) seen.add(x.id);
        for (const p of c.places)
          if (!seen.has(p.id)) {
            seen.add(p.id);
            visit(p.id);
          }
      };
      visit(null);
      expect(seen.size).toBe(12);
    }
  });
});
