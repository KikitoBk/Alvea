import { describe, expect, it } from 'vitest';
import { formatAmount } from './ingredients';
import { SHOP } from './meals';
import { recipeOf, seemsRecipe } from './recipes';
import { SHEET_TEMPLATES, sheetFrom } from './sheet-templates';
import { sheetContent } from './sheets';
import { addToShop, dropFromShop, moveToAisle, readShop, shoppingList, tickLine, type Dish, type Shop, type ShopWrite } from './shopping';
import type { AlvObject, PropertyValues } from './types';

let n = 0;
const id = () => `i${n++}`;
/** A page made from the recipe template, with these ingredients. */
function page(title: string, items: string[], { people = '4 personnes', properties = {} as PropertyValues } = {}): AlvObject {
  const sheet = sheetFrom(SHEET_TEMPLATES.find((t) => t.key === 'recipe')!, id);
  for (const e of sheet.elements) {
    if (e.text === '4 personnes') e.text = people;
    if (e.marks === 'box') e.items = items.map((text) => ({ id: id(), text, done: false, z: 'V' }));
    if (e.marks === 'number') e.items = [{ id: id(), text: 'Verser 200 g de sucre', done: false, z: 'V' }];
  }
  return { id: title, spaceId: 's', typeId: 'type.sheet', title, properties, content: sheetContent(sheet), createdAt: '', updatedAt: '', deletedAt: null };
}
const dish = (recipe: Dish['recipe'], people: number | null = null, day = '2026-12-28'): Dish => ({ mealId: id(), title: typeof recipe === 'object' ? recipe.title : 'Restes', day, people, recipe });
const W = '2026-12-28';
const rows = new Map<string, unknown>();
const write = (writes: ShopWrite[]) => writes.forEach((w) => (w.value === null ? rows.delete(w.id) : rows.set(w.id, JSON.parse(JSON.stringify(w.value)))));
const shop = (week = W): Shop => readShop(rows, week);
const say = (list: ReturnType<typeof shoppingList>) => list.aisles.map((a) => `${a.name}: ${a.lines.map((l) => `${l.taken ? '✓' : ''}${l.name}${l.amount ? ` ${formatAmount(l.amount, l.unit).replace(/\s/g, ' ')}` : ''}`).join(', ')}`);

describe('a page read as a recipe', () => {
  it('has its ingredients in the lists to tick, not in the steps', () => {
    const r = recipeOf(page('Crêpes', ['250 g de farine', '4 œufs', '', '1/2 l de lait', 'sel']));
    expect([r.lines, r.from, r.serves, r.said?.said]).toEqual([['250 g de farine', '4 œufs', '1/2 l de lait', 'sel'], 'page', 4, '4 personnes']);
    expect(r.ingredients.map((i) => i.name)).toEqual(['farine', 'œufs', 'lait', 'sel']);
    expect(seemsRecipe(r)).toBe(true);
  });
  it('is corrected without touching the page, and written beside a photo', () => {
    expect(recipeOf(page('A', ['sel'], { properties: { serves: 6 } })).serves).toBe(6);
    expect(recipeOf(page('B', [], { people: 'Facile' })).serves).toBeNull();
    const photo = recipeOf(page('C', [], { people: 'Facile', properties: { ingredients: '3 œufs\n\n 100 g de sucre ' } }));
    expect([photo.from, photo.lines]).toEqual(['beside', ['3 œufs', '100 g de sucre']]);
    // What is on the page is what counts.
    expect(recipeOf(page('D', ['sel'], { properties: { ingredients: 'poivre' } })).lines).toEqual(['sel']);
    expect(recipeOf(page('E', [], { people: 'Facile' })).from).toBeNull();
    expect(seemsRecipe(recipeOf(page('F', ['Passeport', 'Billets'], { people: 'Jour 1' })))).toBe(false);
  });
});

describe('a shopping list', () => {
  const crepes = recipeOf(page('Crêpes', ['250 g de farine', '4 œufs', '1/2 l de lait', 'sel', '10 cl d’eau']));
  const quiche = recipeOf(page('Quiche', ['200 g de farine', '1 œuf', '20 cl de crème', '200 g de lardons', '1 pincée de sel']));

  it('adds up what is sure to be the same, and says where it comes from', () => {
    const list = shoppingList([dish(crepes), dish(quiche), dish('none')], shop(), W);
    expect(say(list)).toEqual(['Viandes et poissons: lardons 200 g', 'Crèmerie et œufs: crème 20 cl, lait 50 cl, œufs 5', 'Épicerie sucrée: farine 450 g', 'Épices et condiments: sel, sel 1 pincée']);
    const flour = list.aisles.find((a) => a.key === 'sweet')!.lines[0]!;
    expect(flour.asks.map((a) => `${a.dish!.title} ${a.amount!.high}`)).toEqual(['Crêpes 250', 'Quiche 200']);
    expect([list.taken, list.total, list.missing, list.unseen, list.unscaled]).toEqual([0, 7, [], [], []]);
  });

  it('is for as many as one is, only when one knows for how many the page is', () => {
    const lost = recipeOf(page('Mystère', ['100 g de riz'], { people: 'Facile' }));
    const list = shoppingList([dish(crepes, 6), dish(lost, 6), dish(lost, 2)], shop(), W);
    expect(say(list)).toEqual(['Crèmerie et œufs: lait 75 cl, œufs 6', 'Épicerie salée: riz 200 g', 'Épicerie sucrée: farine 375 g', 'Épices et condiments: sel']);
    expect(list.unscaled.map((d) => d.title)).toEqual(['Mystère']);
  });

  it('says what it does not know', () => {
    const scanned = recipeOf(page('Scannée', [], { people: '' }));
    const list = shoppingList([dish(scanned), dish(scanned), dish('unseen'), dish('none')], shop(), W);
    expect([list.missing.length, list.unseen.length, list.total]).toEqual([1, 1, 0]);
  });

  it('keeps what is taken when the menu changes, and says when more is needed', () => {
    rows.clear();
    const line = (food: string, list: ReturnType<typeof shoppingList>) => list.aisles.flatMap((a) => a.lines).find((l) => l.food === food);
    const before = shoppingList([dish(crepes)], shop(), W);
    write(tickLine(line('farine', before)!, 'taken', shop(), W));
    write(tickLine(line('lait', before)!, 'taken', shop(), W));
    write(tickLine(line('oeuf', before)!, 'away', shop(), W));
    const same = shoppingList([dish(crepes)], shop(), W);
    expect([same.taken, same.total, same.away.map((l) => l.name)]).toEqual([2, 3, ['œufs']]);
    // Another dish, that takes more flour and no milk.
    const after = shoppingList([dish(quiche), dish(quiche)], shop(), W);
    expect(say(after)).toEqual(['Viandes et poissons: lardons 400 g', 'Crèmerie et œufs: crème 40 cl, ✓lait 50 cl', 'Épicerie sucrée: ✓farine 400 g', 'Épices et condiments: sel 2 pincées']);
    expect(line('farine', after)!.had).toEqual({ low: 250, high: 250 });
    expect(line('lait', after)!.gone).toBe(true);
    // The next week starts anew, and so does one that is put back.
    expect(shoppingList([dish(crepes)], shop('2027-01-04'), '2027-01-04').taken).toBe(0);
    write(tickLine(line('farine', after)!, null, shop(), W));
    write(tickLine(same.away[0]!, null, shop(), W));
    expect(shoppingList([dish(crepes)], shop(), W)).toMatchObject({ taken: 1, away: [] });
  });

  it('has what one adds, until it is taken', () => {
    rows.clear();
    write([addToShop('a', 'éponges', W), addToShop('b', '1 l de lait', W)]);
    const next = '2027-01-04';
    const list = shoppingList([dish(crepes)], shop(next), next);
    expect(say(list)).toContain('Maison et hygiène: éponges');
    expect(say(list)).toContain('Crèmerie et œufs: lait 1,5 l, œufs 4');
    const milk = list.aisles.flatMap((a) => a.lines).find((l) => l.food === 'lait')!;
    write(tickLine(milk, 'taken', shop(next), next));
    expect(shoppingList([], shop(next), next).aisles.flatMap((a) => a.lines).map((l) => [l.name, l.taken])).toEqual([['lait', true], ['éponges', false]]);
    // Taken that week: neither before, nor after.
    expect(say(shoppingList([], shop('2027-01-11'), '2027-01-11'))).toEqual(['Maison et hygiène: éponges']);
    expect(say(shoppingList([], shop('2026-12-21'), '2026-12-21'))).toEqual([]);
    // Not taken after all.
    write(tickLine(milk, null, shop(next), next));
    expect(say(shoppingList([], shop('2027-01-11'), '2027-01-11'))).toHaveLength(2);
    write(dropFromShop(shoppingList([], shop(), W).aisles.at(-1)!.lines[0]!, W));
    expect([...rows.keys()]).toEqual([`${SHOP}+b`]);
  });

  it('remembers where one put a thing', () => {
    rows.clear();
    write([moveToAisle('farine', 'bakery')]);
    expect(say(shoppingList([dish(crepes)], shop('2027-06-07'), '2027-06-07'))).toContain('Boulangerie: farine 250 g');
    write([moveToAisle('farine', 'sweet')]);
    expect(rows.size).toBe(0);
  });

  it('takes nothing from a row that makes no sense', () => {
    const broken: Array<[string, unknown]> = [[`${SHOP}+x`, { text: 3 }], [`${SHOP}@farine`, { aisle: 'moon' }], [`${SHOP}${W}/a~g`, { at: 'taken' }], [`${SHOP}${W}/b~`, null], ['x', {}], [`${SHOP}${W}/c~g`, 'taken']];
    const s = readShop(broken, W);
    expect([s.ticks.size, s.additions.size, s.aisles.size]).toEqual([0, 0, 0]);
  });
});

