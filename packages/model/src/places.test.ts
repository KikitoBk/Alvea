import { describe, expect, it } from 'vitest';
import { canGoIn, contentOf, insideOf, looseIn, ownIn, placeRows, placesAround, readFileChoices, readPlaces, type AlvObject } from './index';

const o = (id: string, type = 'task', over: Partial<AlvObject> = {}): AlvObject => ({ id, spaceId: 's', typeId: `type.${type}`, title: id, properties: {}, content: null, createdAt: '1', updatedAt: '1', deletedAt: null, ...over });
const inside = (fromId: string, toId: string, createdAt = '1') => ({ fromId, toId, typeId: 'relation.belongs_to', createdAt });
const read = (list: AlvObject[], links: ReturnType<typeof inside>[]) => readPlaces(new Map(list.map((x) => [x.id, x])), links);
const names = (list: AlvObject[]) => list.map((x) => x.id);
const loud = () => false;

const list = [o('Jeu', 'project'), o('Films', 'project'), o('Jalon', 'milestone'), o('GDD', 'document'), o('Règles', 'document'), o('Notes', 'document'), o('Coder'), o('Ranger'), o('Dune', 'media_item'), o('Musique', 'project'), o('Ailleurs', 'project', { spaceId: 'autre' })];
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
  it('what is its own is not what an alvéole in it holds, but a repository holds nothing back', () => {
    const own = (places: ReturnType<typeof read>, at: string | null) => names(ownIn(places, 's', at)).sort();
    expect(own(read(list, links), null)).toEqual(['Films', 'Jeu', 'Notes', 'Ranger']);
    expect(own(read(list, links), 'Jeu')).toEqual(['Coder', 'GDD', 'Jalon', 'Musique', 'Règles']);
    expect(own(read([o('A', 'project'), o('B', 'project'), o('Dune', 'media_item')], [inside('B', 'A'), inside('Dune', 'B')]), 'A')).toEqual(['B']);
    // Also what is right here and in one of them.
    expect(own(read([o('A', 'project'), o('B', 'project'), o('Dune', 'media_item')], [inside('B', 'A'), inside('Dune', 'A'), inside('Dune', 'B')]), 'A')).toEqual(['B', 'Dune']);
    const code = [o('Dépôt', 'repository'), o('Un bug', 'issue')];
    expect(own(read(code, [inside('Un bug', 'Dépôt')]), null)).toEqual(['Dépôt', 'Un bug']);
    // Two that hold each other are not lost.
    expect(own(read([o('A', 'project'), o('B', 'project')], [inside('B', 'A'), inside('A', 'B')]), null)).toEqual(['A']);
  });
  it('what is in two lists is in both', () => {
    const places = read([o('A', 'project'), o('B', 'project'), o('Dune', 'media_item')], [inside('Dune', 'A'), inside('Dune', 'B')]);
    expect([names(contentOf(places, 's', 'A', loud).others), names(contentOf(places, 's', 'B', loud).others)]).toEqual([['Dune'], ['Dune']]);
  });
  it('a film right in a list stays there, even if a list inside has it too', () => {
    const places = read([o('A', 'project'), o('B', 'project'), o('Dune', 'media_item')], [inside('B', 'A'), inside('Dune', 'A'), inside('Dune', 'B')]);
    expect(names(contentOf(places, 's', 'A', loud).others)).toEqual(['Dune']);
  });
  it('nothing is lost: each object of an alvéole is reached from its top', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
      const objects = Array.from({ length: 12 }, (_, i) => o(`${i}`, ['task', 'project', 'project', 'document'][rnd(4)]!));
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

describe('changing place', () => {
  it('offers the places of an alvéole, but not what is moved nor what it holds', () => {
    const places = read([...list, o('Suite', 'project')], [...links, inside('Suite', 'Jeu')]);
    const rows = (moving: string) => placeRows(places, 's', moving).map((r) => `${'-'.repeat(r.depth)}${r.object.id}`);
    expect(rows('Films')).toEqual(['Jeu', '-Musique', '-Suite']);
    expect(rows('Musique')).toEqual(['Films', 'Jeu', '-Suite']);
    expect(rows('Jeu')).toEqual(['Films']);
    expect(canGoIn(places, 'Jeu', 'Suite')).toBe(false);
    expect(canGoIn(places, 'Films', 'GDD')).toBe(false);
  });
  it('a whole alvéole is held by what is in nothing else, circles included', () => {
    expect(looseIn(read(list, links), 's').sort()).toEqual(['Films', 'Jeu', 'Notes', 'Ranger']);
    const circle = read([o('A', 'project'), o('B', 'project'), o('C')], [inside('A', 'B'), inside('B', 'A')]);
    expect(looseIn(circle, 's')).toEqual(['C', 'A']);
    expect(looseIn(read([o('depot', 'repository'), o('github:s:k/a#1', 'issue'), o('person:s:u', 'person')], []), 's')).toEqual(['depot']);
  });
});

describe('where files go', () => {
  const repo = (id: string, properties: AlvObject['properties'] = {}, over: Partial<AlvObject> = {}) => o(id, 'repository', { properties: { repo: `kiki/${id}`, ...properties }, ...over });
  const place = (id: string, files_in?: string) => o(id, 'project', { properties: files_in ? { files_in } : {} });
  const links = [inside('Desserts', 'Cuisine'), inside('Tarte', 'Desserts'), inside('Soupe', 'Cuisine'), inside('Étape', 'Soupe'), inside('Photo', 'Voyages')];
  const all = (cuisine?: string, desserts?: string) => [repo('base', { stores_files: true }), repo('recettes'), repo('gateaux'), place('Cuisine', cuisine), place('Desserts', desserts), place('Voyages'), o('Tarte'), o('Soupe', 'document'), o('Étape'), o('Photo'), o('Seule')];
  const where = (list: AlvObject[], more = links) => {
    const choice = readFileChoices(read(list, more));
    return (id: string | null) => {
      const { repository, at } = choice('s', id);
      return [repository?.id ?? null, at];
    };
  };

  it('one choice is that of all that is in it', () => {
    const at = where(all());
    for (const id of [null, 'Cuisine', 'Tarte', 'Étape', 'Photo', 'Seule']) expect(at(id)).toEqual(['base', null]);
  });
  it('an alvéole in it that has its own keeps to it, and so does what is in that one', () => {
    const at = where(all('Kiki/Recettes'));
    for (const id of ['Cuisine', 'Desserts', 'Tarte', 'Soupe', 'Étape']) expect(at(id)).toEqual(['recettes', 'Cuisine']);
    for (const id of [null, 'Voyages', 'Photo', 'Seule']) expect(at(id)).toEqual(['base', null]);
    const deeper = where(all('kiki/recettes', 'kiki/gateaux'));
    expect(deeper('Tarte')).toEqual(['gateaux', 'Desserts']);
    expect(deeper('Soupe')).toEqual(['recettes', 'Cuisine']);
  });
  it('the account can be chosen too, and a choice made here alone leaves the rest there', () => {
    expect(where(all('alvea'))('Tarte')).toEqual([null, 'Cuisine']);
    const alone = where(all('kiki/recettes').map((x) => (x.id === 'base' ? repo('base') : x)));
    expect(alone('Soupe')).toEqual(['recettes', 'Cuisine']);
    expect(alone('Photo')).toEqual([null, null]);
  });
  it('a repository that is gone, or of another alvéole, does not count', () => {
    const without = (over: Partial<AlvObject> | null) => where(all('kiki/recettes').flatMap((x) => (x.id !== 'recettes' ? [x] : over ? [{ ...x, ...over }] : [])));
    expect(without(null)('Tarte')).toEqual(['base', null]);
    expect(without({ deletedAt: '2' })('Tarte')).toEqual(['base', null]);
    expect(without({ spaceId: 'autre' })('Tarte')).toEqual(['base', null]);
  });
  it('what is in two of them goes where it was put first', () => {
    expect(where(all('kiki/recettes'), [...links, inside('Photo', 'Cuisine', '2')])('Photo')).toEqual(['base', null]);
    expect(where(all('kiki/recettes'), [...links, inside('Photo', 'Cuisine', '0')])('Photo')).toEqual(['recettes', 'Cuisine']);
  });
});
