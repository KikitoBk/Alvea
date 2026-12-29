import { describe, expect, it } from 'vitest';
import type { AlvObject } from './index';
import { cookbookOf, mainPicture, recipeOf, seemsRecipe } from './kitchen';
import { rankBetween, sheetContent, type SheetElement } from './sheets';

let n = 0;
const el = (e: Partial<SheetElement>): SheetElement => ({ id: `e${n++}`, kind: 'text', x: 10, y: 10, w: 100, z: rankBetween(null, null), ...e });
const page = (id: string, elements: SheetElement[], more: Partial<AlvObject> = {}): AlvObject => ({
  id,
  spaceId: 's1',
  typeId: 'type.sheet',
  title: id,
  properties: {},
  content: sheetContent({ paper: 'white', elements }),
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  deletedAt: null,
  ...more,
});
const list = (...texts: string[]) => el({ kind: 'checklist', marks: 'box', items: texts.map((text, i) => ({ id: `i${i}`, text, done: false, z: String(i) })) });
const steps = (...texts: string[]) => ({ ...list(...texts), marks: 'number' as const });
const photo = (hash: string, w = 148, h = 210) => el({ kind: 'picture', hash, w, h });

describe('a page as a recipe', () => {
  it('reads the lists to tick, never the numbered ones', () => {
    const r = recipeOf(page('Crêpes', [el({ text: 'Pour 4 personnes' }), list('250 g de farine', '4 œufs'), steps('Mélanger 2 minutes', 'Cuire')]));
    expect(r).toMatchObject({ from: 'page', serves: 4, said: { count: 4 }, lines: ['250 g de farine', '4 œufs'] });
    expect(r.ingredients.map((i) => i.name)).toEqual(['farine', 'œufs']);
  });

  it('goes by what one corrected, and by what one wrote beside a photo', () => {
    const scanned = page('Blanquette', [photo('a')], { properties: { ingredients: '1 kg de veau\n\n2 carottes ', serves: 6 } });
    expect(recipeOf(scanned)).toMatchObject({ from: 'beside', serves: 6, said: null, lines: ['1 kg de veau', '2 carottes'] });
    expect(recipeOf(page('Rien', [photo('a')]))).toMatchObject({ from: null, serves: null, ingredients: [] });
    // Once on the page, what was beside it says nothing more.
    expect(recipeOf(page('Deux', [list('sel')], { properties: { ingredients: 'poivre' } })).lines).toEqual(['sel']);
  });

  it('is read again when it changes', () => {
    const before = page('Tarte', [list('3 pommes')]);
    expect(recipeOf(before).serves).toBeNull();
    expect(recipeOf({ ...before, properties: { serves: 2 } }).serves).toBe(2);
  });
});

describe('what one cooks from', () => {
  const travel = [page('Lisbonne', [el({ text: 'Le tram 28' })], { spaceId: 'v' }), page('À emporter', [list('passeport', 'chargeur')], { spaceId: 'v' }), page('Porto', [photo('b')], { spaceId: 'v' })];
  const cakes = [page('Tarte', [list('3 pommes', '100 g de sucre')]), page('Sablés', [photo('c')]), page('Mamie', [photo('d')])];
  const all = [...travel, ...cakes];
  const book = (of: AlvObject[], cooked: string[] = []) => {
    const { recipes, others } = cookbookOf(of, (p) => p.spaceId, (id) => cooked.includes(id), (p) => p.spaceId === 's1');
    return [recipes.map((p) => p.title), others.map((p) => p.title)];
  };

  it('is the notebooks of recipes, photos too, and not a list of things to take', () => {
    expect(seemsRecipe(recipeOf(travel[1]!))).toBe(false);
    expect(book(all)).toEqual([['Mamie', 'Sablés', 'Tarte'], ['À emporter', 'Lisbonne', 'Porto']]);
  });

  it('is what one already cooked, wherever it is', () => {
    expect(book([...all, page('Un', [], { spaceId: 'v' }), page('Deux', [], { spaceId: 'v' })], ['Lisbonne'])[0]).toEqual(['Mamie', 'Sablés', 'Tarte', 'Lisbonne']);
  });

  it('shows the largest picture of a page', () => {
    expect(mainPicture(page('x', [photo('small', 20, 20), photo('large', 90, 60), el({ kind: 'picture', w: 148, h: 210 })]))?.hash).toBe('large');
    expect(mainPicture(page('x', []))).toBeNull();
  });
});
