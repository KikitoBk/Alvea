import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES, BASE_RELATION_TYPES, blockTexts, marksIn, matches, passageOf, personIn, saysWhole, search, searchWords, type AlvObject, type SearchCache, type SearchSource } from './index';

const text = (t: string, id = t) => ({ id, type: 'paragraph', content: [{ type: 'text', text: t, styles: {} }], children: [] });
const o = (title: string, type = 'task', more: Partial<AlvObject> = {}): AlvObject => ({ id: title, spaceId: 's', typeId: `type.${type}`, title, properties: {}, content: null, createdAt: '2026-01-01', updatedAt: '2026-01-01', deletedAt: null, ...more });
const inside = (fromId: string, toId: string) => ({ fromId, toId, typeId: 'relation.belongs_to' });
const list = [
  o('Jeu spatial', 'project'),
  o('Équilibrer les dégâts', 'task', { properties: { status: 'in_progress' } }),
  o('Game design', 'document', { content: [text('Les vaisseaux tirent des plasmas.'), { ...text('Bouclier'), children: [text('Le bouclier absorbe les dégâts énergétiques.', 'b2')] }] }),
  o('Carte', 'note', { properties: { body: 'Une partie de campagne' } }),
  o('Ancien', 'document', { content: [text('dégâts')], deletedAt: '2026-01-02' }),
  o('Famille', 'family_tree'),
];
const source = (objects: AlvObject[] = list): SearchSource => ({
  objects: new Map(objects.map((x) => [x.id, x])),
  relations: [inside('Équilibrer les dégâts', 'Jeu spatial'), inside('Game design', 'Jeu spatial')],
  relationTypes: new Map(BASE_RELATION_TYPES.map((t) => [t.id, t])),
  typeOf: (x) => BASE_OBJECT_TYPES.find((t) => t.id === x.typeId),
  spaceName: () => 'Key2Bee',
  people: new Map([['Famille', ['Jeanne Martin']]]),
});
const find = (q: string, s = source()) => search(s, q).map((h) => `${h.kind}: ${h.object.title}`);
const shown = (p: { text: string; marks: [number, number][] }) => p.marks.map(([a, b]) => p.text.slice(a, b));

describe('search', () => {
  it('keeps the telling words, singular, and quotes whole', () => {
    expect(searchWords('Ajouter des fichiers')).toEqual(['ajouter', 'fichier']);
    expect(searchWords('« les dégâts » vaisseau')).toEqual(['les degats', 'vaisseau']);
    expect(searchWords('le')).toEqual(['le']);
    expect(searchWords('  ')).toEqual([]);
  });
  it('finds by name first, then by what is written, then by the links', () => {
    expect(find('degats')).toEqual(['named: Équilibrer les dégâts', 'written: Game design', 'linked: Jeu spatial']);
    expect(find('spatial')).toEqual(['named: Jeu spatial', 'linked: Équilibrer les dégâts', 'linked: Game design']);
    // One word in it, the other in what holds it.
    expect(find('spatial plasma')).toEqual(['linked: Game design']);
    expect(find('spatial inexistant')).toEqual([]);
  });
  it('shows the passage, and where it is', () => {
    const [, hit] = search(source(), 'degat');
    expect(hit!.passage).toMatchObject({ text: 'Le bouclier absorbe les dégâts énergétiques.', block: 'b2' });
    expect(shown(hit!.passage!)).toEqual(['dégâts']);
    expect(search(source(), 'bouclier energetique')[0]!.passage!.block).toBe('b2');
    const linked = search(source(), 'jeu spatial').find((h) => h.object.title === 'Game design');
    expect(linked!.passage).toMatchObject({ label: 'appartient à', text: 'Jeu spatial' });
  });
  it('reads the properties, the choices and the people of a tree', () => {
    expect(find('campagne')).toEqual(['written: Carte']);
    expect(search(source(), 'en cours')[0]!.passage).toMatchObject({ label: 'Statut', text: 'En cours' });
    expect(search(source(), 'martin')[0]!.passage).toMatchObject({ label: 'Dans l’arbre', text: 'Jeanne Martin' });
  });
  it('a short word starts one in a text, but can be anywhere in a name', () => {
    expect(find('art')).toEqual(['named: Carte']);
    expect(find('arti')).toEqual([]);
  });
  it('the name of an alvéole does not bring all it holds; a type does', () => {
    expect(find('key2bee')).toEqual([]);
    expect(find('tâche key2bee')).toEqual(['named: Équilibrer les dégâts']);
  });
  it('reads again only what changed', () => {
    const cache: SearchCache = new Map();
    search(source(), 'x', { cache });
    const before = cache.get('Carte');
    search(source(list.map((x) => (x.title === 'Game design' ? { ...x, content: [text('mirage')], updatedAt: '2026-02-01' } : x))), 'mirage', { cache });
    expect(cache.get('Carte')).toBe(before);
    expect(cache.get('Game design')!.body).toBe('mirage');
  });
  it('marks stand on the original text, accents and ligatures included', () => {
    expect(shown({ text: 'Un cœur, des cœurs, ŒUVRE', marks: marksIn('Un cœur, des cœurs, ŒUVRE', ['coeur', 'oeuvre']) })).toEqual(['cœur', 'cœurs', 'ŒUVRE']);
    const e = 'e\u0301te\u0301 indien';
    expect(shown({ text: e, marks: marksIn(e, ['indien']) })).toEqual(['indien']);
  });
  it('a long text is cut around the words', () => {
    const p = passageOf(`${'mot '.repeat(100)}la cible est ici ${'fin '.repeat(100)}`, ['cible']);
    expect(p.text.length).toBeLessThan(156);
    expect(p.text.startsWith('…')).toBe(true);
    expect(p.text.endsWith('…')).toBe(true);
    expect(shown(p)).toEqual(['cible']);
    // Nothing breaks wherever the word is.
    for (let i = 0; i < 300; i += 7) {
      const t = `${'a'.repeat(i % 40)} `.repeat(1 + (i % 9)) + 'x'.repeat(i) + ' cible ' + 'y'.repeat(300 - i);
      expect(shown(passageOf(t, ['cible']))).toEqual(['cible']);
    }
  });
  it('blocks of a page, with tables and nested ones; people of a tree', () => {
    const table = { id: 't', type: 'table', content: { type: 'tableContent', rows: [{ cells: [[{ type: 'text', text: 'A' }], [{ type: 'text', text: 'B' }]] }] } };
    expect(blockTexts([table, text('')], () => undefined)).toEqual([{ id: 't', text: 'A B' }]);
    expect(personIn('{"kind":"person","given":"Jeanne","surname":"Martin","usedName":"Durand"}')).toBe('Jeanne Durand (Martin)');
    expect(personIn('{"kind":"note","text":"x"}')).toBeNull();
    expect(personIn('oups')).toBeNull();
  });
  it('actions answer to their words', () => {
    expect(matches('action réinitialiser données', 'reinit')).toBe(0.5);
    expect(matches('ajouter fichiers', 'ajouter des fichiers')).toBe(1);
    expect(matches('ajouter', 'retirer')).toBe(0);
    // A short word is not looked for inside another.
    expect(matches('nouveau document', 'eau')).toBe(0);
    expect(matches('déplacer ailleurs', 'ail')).toBe(0.5);
    expect(saysWhole('déplacer ailleurs', 'ail')).toBe(false);
    expect(saysWhole('Farine, ail et œufs', 'ail oeuf')).toBe(true);
    expect(saysWhole('Farine', '')).toBe(false);
  });
});
