import { describe, expect, it } from 'vitest';
import { AISLES, aisleOf, foodKey } from './aisles';
import { bought, formatAmount, isWater, readIngredients, scaled, servingsIn, type Ingredient } from './ingredients';

/** « farine: 200 g (mou) », to read the tables below at a glance. */
const say = (i: Ingredient) => `${i.name}${i.amount ? `: ${formatAmount(i.amount, i.unit).replace(/[\u202f\u00a0]/g, ' ')}` : ''}${i.note ? ` (${i.note})` : ''}`;
const read = (line: string) => readIngredients(line).map(say).join(' | ');

describe('a line of a recipe', () => {
  it.each([
    ['200 g de farine', 'farine: 200 g'],
    ['200g farine', 'farine: 200 g'],
    ['200 grammes de farine', 'farine: 200 g'],
    ['1 kg de pommes de terre', 'pommes de terre: 1 kg'],
    ['1,5 kg de moules', 'moules: 1,5 kg'],
    ['1 kg 500 de moules', 'moules: 1,5 kg'],
    ['1 000 g de tomates', 'tomates: 1 kg'],
    ['une livre de beurre', 'beurre: 500 g'],
    ['une demi-livre de beurre', 'beurre: 250 g'],
    ['20 cl de crème liquide', 'crème liquide: 20 cl'],
    ['20cl de crème liquide', 'crème liquide: 20 cl'],
    ['1/2 l de lait', 'lait: 50 cl'],
    ['½ litre de lait entier', 'lait entier: 50 cl'],
    ['1 litre et demi de lait', 'lait: 1,5 l'],
    ['5 ml de vanille liquide', 'vanille liquide: 5 ml'],
    ['100 g d’amandes', 'amandes: 100 g'],
    ["100 g d'amandes", 'amandes: 100 g'],
  ])('weighed or poured: %s', (line, out) => expect(read(line)).toBe(out));

  it.each([
    ['2 œufs', 'œufs: 2'],
    ['deux oeufs', 'oeufs: 2'],
    ['1/2 citron', 'citron: ½'],
    ['½ citron', 'citron: ½'],
    ['un demi citron', 'citron: ½'],
    ['la moitié d’un citron', 'citron: ½'],
    ['un quart de chou', 'chou: ¼'],
    ['1 1/2 oignon', 'oignon: 1 ½'],
    ['1½ oignon', 'oignon: 1 ½'],
    ['une douzaine d’huîtres', 'huîtres: 12'],
    ['2 à 3 carottes', 'carottes: 2 à 3'],
    ['2-3 carottes', 'carottes: 2 à 3'],
    ['2 ou 3 carottes', 'carottes: 2 à 3'],
    ['environ 200 g de riz', 'riz: 200 g'],
    ['200 à 250 g de riz', 'riz: 200 à 250 g'],
    ['200 g à 250 g de riz', 'riz: 200 à 250 g'],
    ['2 x 125 g de mozzarella', 'mozzarella: 250 g'],
    ['1 noix de coco', 'noix de coco: 1'],
    ['1 bouquet garni', 'bouquet garni: 1'],
    ['4 blancs', 'blancs: 4'],
    ['1 pomme', 'pomme: 1'],
    ['1 lapin', 'lapin: 1'],
    ['3 citrons verts', 'citrons verts: 3'],
    ['1 gâteau de semoule', 'gâteau de semoule: 1'],
  ])('counted: %s', (line, out) => expect(read(line)).toBe(out));

  it.each([
    ['1 c. à soupe d’huile', 'huile: 1 c. à soupe'],
    ['1 c. à soupe d’huile d’olive', 'huile d\'olive: 1 c. à soupe'],
    ['2 cuillères à soupe de sucre', 'sucre: 2 c. à soupe'],
    ['2 cuillerées à soupe de sucre', 'sucre: 2 c. à soupe'],
    ['2 cuil. à soupe de sucre', 'sucre: 2 c. à soupe'],
    ['2 càs de sucre', 'sucre: 2 c. à soupe'],
    ['2 CàS de sucre', 'sucre: 2 c. à soupe'],
    ['2 c.à.s de sucre', 'sucre: 2 c. à soupe'],
    ['2 c. à s. de sucre', 'sucre: 2 c. à soupe'],
    ['2 cs de sucre', 'sucre: 2 c. à soupe'],
    ['1/2 càc de sel', 'sel: ½ c. à café'],
    ['1 cuillère à café de sel fin', 'sel fin: 1 c. à café'],
    ['1 cc de cannelle', 'cannelle: 1 c. à café'],
    ['1 cuillère à soupe bombée de farine', 'farine: 1 c. à soupe'],
    ['3 gousses d’ail', 'ail: 3 gousses'],
    ['1 gousse d’ail', 'ail: 1 gousse'],
    ['1 pincée de sel', 'sel: 1 pincée'],
    ['une poignée de noisettes', 'noisettes: 1 poignée'],
    ['1 sachet de levure chimique', 'levure chimique: 1 sachet'],
    ['1/2 sachet de levure', 'levure: ½ sachet'],
    ['2 sachets levure', 'levure: 2 sachets'],
    ['une noix de beurre', 'beurre: 1 noix'],
    ['un filet d’huile d’olive', "huile d'olive: 1 filet"],
    ['2 branches de thym', 'thym: 2 branches'],
    ['4 tranches de jambon', 'jambon: 4 tranches'],
    ['2 blancs d’œufs', 'œufs: 2 blancs'],
    ['1 botte de radis', 'radis: 1 botte'],
    ['1 boite de pois chiches', 'pois chiches: 1 boîte'],
    ['2 boîtes de 400 g de tomates pelées', 'tomates pelées: 2 boîtes de 400 g'],
    ['1 boîte de tomates pelées (400 g)', 'tomates pelées: 1 boîte (400 g)'],
    ['1 boîte de tomates pelées, 400 g', 'tomates pelées: 1 boîte (400 g)'],
  ])('with a spoon, by the clove, by the tin: %s', (line, out) => expect(read(line)).toBe(out));

  it.each([
    ['sel', 'sel'],
    ['Sel.', 'Sel'],
    ['- sel', 'sel'],
    ['du sel', 'sel'],
    ['de l’huile d’olive', "huile d'olive"],
    ['un peu de persil', 'persil (un peu)'],
    ['quelques feuilles de basilic', 'feuilles de basilic (quelques)'],
    ['beurre pour le moule', 'beurre (pour le moule)'],
    ['persil, ciselé', 'persil (ciselé)'],
    ['persil ciselé', 'persil (ciselé)'],
    ['sel, poivre', 'sel | poivre'],
    ['Sel et poivre', 'Sel | poivre'],
    ['sel, poivre et muscade', 'sel | poivre | muscade'],
    ['Herbes de Provence', 'Herbes de Provence'],
    ['trucs et machins', 'trucs et machins'],
  ])('without a quantity, none is made up: %s', (line, out) => expect(read(line)).toBe(out));

  it.each([
    ['Farine : 200 g', 'Farine: 200 g'],
    ['Farine 200 g', 'Farine: 200 g'],
    ['Farine T55 200 g', 'Farine T55: 200 g'],
    ['Œufs : 3', 'Œufs: 3'],
    ['Œufs x3', 'Œufs: 3'],
    ['Huile : 2 c. à soupe', 'Huile: 2 c. à soupe'],
    ['Farine T55', 'Farine T55'],
    ['2 carottes et 1 oignon', 'carottes: 2 | oignon: 1'],
    ['2 carottes, 1 oignon', 'carottes: 2 | oignon: 1'],
    ['100 g de beurre + 20 g pour le moule', 'beurre: 100 g | beurre: 20 g (pour le moule)'],
    ['100 g de beurre + 1 noix pour le moule', 'beurre: 100 g | beurre: 1 noix (pour le moule)'],
    ['Pour la sauce : 2 tomates', 'tomates: 2'],
    ['Pour la pâte :', ''],
    ['Garniture :', ''],
    ['Pour la garniture', ''],
    ['', ''],
    ['   ', ''],
  ])('said another way: %s', (line, out) => expect(read(line)).toBe(out));

  it.each([
    ['2 gros oignons émincés', 'oignons: 2 (gros, émincés)'],
    ['1 petite courgette', 'courgette: 1 (petite)'],
    ['200 g de petits pois', 'petits pois: 200 g'],
    ['2 petits-suisses', 'petits-suisses: 2'],
    ['1 c. à café de gros sel', 'gros sel: 1 c. à café'],
    ['125 g de beurre mou', 'beurre: 125 g (mou)'],
    ['125 g de beurre (mou)', 'beurre: 125 g (mou)'],
    ['20 g de beurre fondu pour le moule', 'beurre: 20 g (fondu, pour le moule)'],
    ['2 avocats bien mûrs', 'avocats: 2 (bien mûrs)'],
    ['1 oignon coupé en dés', 'oignon: 1 (coupé en dés)'],
    ['le jus de 2 citrons', 'citrons: 2 (jus)'],
    ['le jus d’un citron', 'citron: 1 (jus)'],
    ['zeste d’1 orange', 'orange: 1 (zeste)'],
    ['le jus d’un demi citron', 'citron: ½ (jus)'],
    ['jus de citron', 'jus de citron'],
    ['100 g de gruyère râpé', 'gruyère râpé: 100 g'],
  ])('what one buys, and how one uses it: %s', (line, out) => expect(read(line)).toBe(out));

  it('is the same thing, however it is written', () => {
    const key = (line: string) => readIngredients(line)[0]!.key;
    const same = (...lines: string[]) => expect(new Set(lines.map(key)).size).toBe(1);
    same('2 œufs', '1 oeuf', 'Œufs : 3', 'OEUFS');
    same('1 oignon', '2 gros oignons', 'oignons émincés');
    same('huile d’olive', "1 c. à soupe d'huile d'olive", 'Huile d’Olive');
    same('crème fraîche', 'Creme fraiche', 'crèmes fraîches');
    same('pommes de terre', '1 pomme de terre');
    same('2 choux', '1 chou');
    // These are not the same, and are never added up.
    const all = ['pâte', 'pâtes', 'pâté', 'sel', 'gros sel', 'beurre', 'beurre salé', 'pomme', 'pomme de terre', 'lait', 'lait de coco', 'farine', 'farine complète', 'poivre', 'poivron', 'poire', 'poireau'];
    expect(new Set(all.map(key)).size).toBe(all.length);
  });

  it('never breaks, and never loses a word it does not understand', () => {
    for (const line of ['???', '12', '1/0 citron', '3 (trois)', '½', 'x 2', ':', '+', '20 g', '2 x', 'de', "d'", '1 c. à soupe', '2 gousses', ', sel', '1 kg', '((', '100 %', 'chocolat 70 %', '🥕 2 carottes', '1 l’eau']) expect(() => readIngredients(line)).not.toThrow();
    expect(read('2 gousses')).toBe('gousses: 2');
    expect(read('chocolat noir 70 %')).toBe('chocolat noir 70 %');
    expect(read('12')).toBe('12');
    expect(isWater(readIngredients('10 cl d’eau tiède')[0]!)).toBe(true);
    expect(isWater(readIngredients('1 l d’eau gazeuse')[0]!)).toBe(false);
  });
});

describe('quantities said again', () => {
  const plain = (n: number, unit: string | null, to = n) => formatAmount({ low: n, high: to }, unit).replace(/[\u202f\u00a0]/g, ' ');
  it('reads as one would say it', () => {
    expect([plain(1250, 'g'), plain(333.333, 'g'), plain(2.5, 'g'), plain(1500, 'ml'), plain(250, 'ml'), plain(5, 'ml')]).toEqual(['1,25 kg', '333 g', '2,5 g', '1,5 l', '25 cl', '5 ml']);
    expect([plain(0.5, null), plain(4.5, null), plain(1 / 3, null), plain(2.9999, null), plain(1.2, null), plain(0.1, null)]).toEqual(['½', '4 ½', '⅓', '3', '1,2', '0,1']);
    expect([plain(1.5, 'gousse'), plain(2, 'gousse'), plain(3, 'bocal'), plain(2, 'c. à soupe'), plain(2, 'boîte de 400 g'), plain(800, 'g', 1200)]).toEqual(['1 ½ gousse', '2 gousses', '3 bocaux', '2 c. à soupe', '2 boîtes de 400 g', '0,8 à 1,2 kg']);
  });
  it('is what one takes off the shelf', () => {
    const buy = (n: number, unit: string | null, to = n) => formatAmount(bought({ low: n, high: to }, unit), unit).replace(/[\u202f\u00a0]/g, ' ');
    expect([buy(8 / 3, null), buy(0.5, null), buy(3, null), buy(3.0001, null), buy(1.2, 'gousse'), buy(2 / 3, 'boîte de 400 g'), buy(1.5, null, 2.5)]).toEqual(['3', '1', '3', '3', '2 gousses', '1 boîte de 400 g', '2 à 3']);
    expect([buy(566.7, 'ml'), buy(66.67, 'g'), buy(1237.4, 'g'), buy(2.5, 'g'), buy(5, 'ml')]).toEqual(['57 cl', '67 g', '1,24 kg', '2,5 g', '5 ml']);
    // One has the jar: what a spoon measures is as it is.
    expect([buy(0.5, 'c. à soupe'), buy(0.5, 'pincée'), buy(1.5, 'filet'), buy(1.5, 'filet de pêche')]).toEqual(['½ c. à soupe', '½ pincée', '1 ½ filet', '2 filets de pêche']);
  });
  it('goes from four to six', () => {
    expect(formatAmount(scaled({ low: 200, high: 200 }, 6 / 4), 'g').replace(/\s/g, ' ')).toBe('300 g');
  });
});

describe('for how many', () => {
  it.each([
    [['4 personnes'], 4],
    [['Préparation 20 min', 'Cuisson 35 min', '6 personnes'], 6],
    [['Pour 4 personnes'], 4],
    [['pour six personnes'], 6],
    [['4 à 6 personnes'], 4],
    [['8 parts'], 8],
    [['12 pers.'], 12],
    [['Pour 4'], 4],
    [['20 min'], null],
    [['Tarte pour 2 amis'], null],
    [['100 g par personne'], null],
    [[], null],
  ] as Array<[string[], number | null]>)('%j', (texts, n) => expect(servingsIn(texts)?.count ?? null).toBe(n));
  it('keeps what the page says', () => expect(servingsIn(['Pour 4 à 6 personnes'])?.said).toBe('4 à 6 personnes'));
});

describe('aisles', () => {
  it('knows where the usual things are', () => {
    const at = (name: string) => aisleOf(foodKey(name));
    const expected: Record<string, string> = {
      Oignons: 'produce', 'tomates cerises': 'produce', 'tomates pelées': 'savoury', 'sauce tomate': 'savoury', 'pommes de terre': 'produce', 'jus de citron': 'produce', "jus d'orange": 'drinks', orange: 'produce',
      'lardons fumés': 'meat', 'blanc de poulet': 'meat', 'crème fraîche épaisse': 'dairy', 'crème de marrons': 'sweet', œufs: 'dairy', 'lait de coco': 'savoury', lait: 'dairy', 'pâte feuilletée': 'dairy', pâtes: 'savoury', pâté: 'meat',
      'farine de blé': 'sweet', 'farine de sarrasin': 'savoury', 'sucre roux': 'sweet', 'beurre demi-sel': 'dairy', 'noix de muscade': 'spices', noix: 'sweet', 'petits pois surgelés': 'frozen', 'petits pois': 'savoury', 'vin blanc sec': 'drinks',
      'pain de mie': 'bakery', éponges: 'home', 'papier cuisson': 'home', 'liquide vaisselle': 'home', "huile d'olive": 'savoury', 'gros sel': 'spices', poivre: 'spices', poivron: 'produce', thé: 'sweet',
    };
    expect(Object.fromEntries(Object.keys(expected).map((k) => [k, at(k)]))).toEqual(expected);
    expect(at('bidule')).toBeNull();
    expect(AISLES.at(-1)!.key).toBe('other');
  });
});
