/**
 * Where things are in a shop (decision 0057): a short list of aisles, and the
 * words that say what goes in each. What it does not know is in the last one,
 * and what one moved oneself is remembered (shopping.ts). Pure.
 */

export const AISLES = [
  { key: 'produce', name: 'Fruits et légumes' },
  { key: 'meat', name: 'Viandes et poissons' },
  { key: 'dairy', name: 'Crèmerie et œufs' },
  { key: 'bakery', name: 'Boulangerie' },
  { key: 'savoury', name: 'Épicerie salée' },
  { key: 'sweet', name: 'Épicerie sucrée' },
  { key: 'spices', name: 'Épices et condiments' },
  { key: 'frozen', name: 'Surgelés' },
  { key: 'drinks', name: 'Boissons' },
  { key: 'home', name: 'Maison et hygiène' },
  { key: 'other', name: 'Autres' },
] as const;
export type AisleKey = (typeof AISLES)[number]['key'];
export const isAisle = (key: unknown): key is AisleKey => AISLES.some((a) => a.key === key);

const SMALL = new Set(['de', 'd', 'du', 'des', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'en', 'et']);
/** Read without its accents, a dough would be a pâté, and pasta both of them. */
const PATE = /^p[aâ]t[eé]s?$/;

/**
 * What two ways of writing the same thing share: « Pommes de terre », « pomme
 * de terre ». Never shown. Plurals go by their last letter only, which is
 * enough to be the same twice.
 */
export function foodKey(name: string): string {
  return name
    .normalize('NFC')
    .toLocaleLowerCase('fr')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .split(/[^\p{L}\p{N}%]+/u)
    .map((word) => {
      if (PATE.test(word)) return word === 'pates' ? 'pâtes' : word === 'pate' ? 'pâte' : word === 'pâtés' || word === 'patés' || word === 'paté' ? 'pâté' : word;
      const plain = word.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return SMALL.has(plain) ? '' : plain.length > 2 ? plain.replace(/[sx]$/, '') : plain;
    })
    .filter(Boolean)
    .join(' ');
}

const WORDS: Record<Exclude<AisleKey, 'other'>, string> = {
  produce: `abricot, ail, ananas, aneth, artichaut, asperge, aubergine, avocat, banane, basilic, betterave, blette, brocoli, carotte, cassis, céleri, cerfeuil, cerise, champignon, châtaigne, chou, chou-fleur, choux de bruxelles, ciboule, ciboulette,
    citron, citron vert, citrouille, clémentine, coing, concombre, coriandre, cornichon frais, courge, courgette, cresson, dattes fraîches, échalote, endive, épinard, estragon, fenouil, fève, figue, fraise, framboise, fruit, fruit de la passion, gingembre,
    girolle, grenade, groseille, haricot vert, herbes fraîches, jus de citron, zeste de citron, kaki, kiwi, laitue, légume, litchi, mâche, maïs en épi, mandarine, mangue, melon, menthe, mirabelle, mûre, myrtille, navet, nectarine, oignon, orange, oseille,
    panais, pamplemousse, pastèque, patate douce, pêche, persil, petits pois frais, piment frais, poire, poireau, pois gourmand, poivron, pomme, pomme de terre, potimarron, potiron, prune, radis, raisin, rhubarbe, romarin, roquette, rutabaga, salade,
    salsifis, sauge, shiitake, thym, tomate, topinambour, verveine, bouquet garni, pleurote, cèpe, morille, butternut, mesclun, batavia, scarole, citronnelle, pousse de bambou, germe de soja, pousse d'épinard, noix de coco, laurier`,
  meat: `agneau, andouille, andouillette, araignée, bacon, bar, bavette, boeuf, bœuf haché, boudin, cabillaud, caille, calamar, canard, charcuterie, chipolata, chorizo, colin, confit de canard, coquille saint-jacques, saint-jacques, côte de porc, crabe, crevette, dinde, dorade,
    encornet, entrecôte, escalope, faux-filet, foie, foie gras, gambas, gésier, gigot, hareng, huître, jambon, joue de boeuf, julienne, langoustine, lapin, lard, lardon, lieu, limande, lotte, magret, maquereau, merguez, merlu, merlan, moule, noix de veau, paleron, pancetta,
    pâté, pintade, poisson, porc, poulet, poulpe, prosciutto, rascasse, rillette, rosbif, rouget, rumsteck, sardine fraîche, saucisse, saucisson, saumon, saumon fumé, seiche, sole, steak, steak haché, surimi, tarama, thon frais, truite, turbot, veau, viande, viande hachée, volaille, chair à saucisse, mortadelle, coppa, speck, lieu noir, œuf de saumon, œuf de lompe`,
  dairy: `beurre, brie, brousse, burrata, camembert, cantal, chantilly, cheddar, chèvre, comté, crème, crème fraîche, crème liquide, crème entière, emmental, faisselle, feta, fromage, fromage blanc, fromage frais, gorgonzola, gouda, gruyère, halloumi, lait, lait entier, lait demi-écrémé, lait écrémé,
    lait ribot, margarine, mascarpone, mimolette, morbier, mozzarella, munster, œuf, jaune d'œuf, blanc d'œuf, parmesan, pecorino, petit-suisse, raclette, reblochon, ricotta, roquefort, saint-nectaire, skyr, tomme, yaourt, bleu, kiri, boursin, saint-môret, philadelphia, levure fraîche, levure de boulanger fraîche,
    pâte feuilletée, pâte brisée, pâte sablée, pâte à pizza, pâte à tarte, tofu, provolone, beaufort, fourme, crottin`,
  bakery: `baguette, brioche, pain, pain de mie, pain de campagne, pain complet, pain pita, pita, pain burger, pain à burger, bun, bagel, tortilla, wrap, croissant, ciabatta, focaccia, naan, blini, pain rassis, pain sec`,
  savoury: `amande de terre, anchois, artichaut en bocal, boulgour, bouillon, cube de bouillon, câpre, chapelure, chips, cacahuète, concentré de tomate, conserve, cornichon, coulis de tomate, couscous, crème de coco, croûton, épeautre, farine de blé noir, farine de sarrasin, farine de pois chiche, fécule, feuille de brick, brick, flageolet,
    fond de veau, fond de volaille, fumet de poisson, galette de riz, gnocchi, graine, graine de courge, graine de sésame, graine de tournesol, haricot blanc, haricot rouge, haricot sec, houmous, huile, huile d'olive, huile de tournesol, huile de colza, huile de sésame, lait de coco, lasagne, lentille, lentille corail, macaroni, maïs, maïzena, millet, nouille, nori,
    olive, orge, pâtes, penne, pesto, pignon, pois cassé, pois chiche, polenta, pulpe de tomate, purée de tomate, quinoa, ravioli, riz, sardine, sarrasin, sauce tomate, semoule, soupe, spaghetti, tagliatelle, tahin, tahini, tapenade, thon, thon en boîte, tomate concassée, tomate pelée, tomate séchée, tomates en conserve, tortellini, vermicelle, vinaigre, feuille de riz, galette, biscuit apéritif, passata,
    petits pois, piment d'espelette en bocal, cœur de palmier, cœur d'artichaut, fusilli, farfalle, coquillette, linguine, orecchiette, rigatoni, soja, protéine de soja, câpres, crozet, tempeh, bicarbonate alimentaire`,
  sweet: `amande, poudre d'amande, amandes effilées, arôme, extrait de vanille, bicarbonate, biscuit, biscuit à la cuillère, boudoir, bonbon, cacao, café, céréale, chocolat, chocolat noir, chocolat blanc, chocolat au lait, colorant, compote, confiture, coulis, crème de marrons, datte, farine, farine complète, farine de seigle, flocon d'avoine, avoine,
    fruit confit, fruit sec, fructose, gélatine, agar-agar, génoise, glucose, gousse de vanille, infusion, lait concentré, lait en poudre, levure, levure chimique, levure de boulanger, marron, mélasse, meringue, miel, muesli, nappage, noisette, noix, noix de cajou, noix de macadamia, noix de pécan, noix de coco râpée, coco râpée, nutella, pain d'épices, palet breton,
    pastille, pâte à tartiner, pâte d'amande, pépite de chocolat, petit-beurre, pistache, praline, pralin, pruneau, purée d'amande, beurre de cacahuète, raisin sec, sirop d'agave, sirop d'érable, spéculoos, sucre, sucre glace, sucre roux, sucre vanillé, sucre en poudre, cassonade, vergeoise, thé, tisane, vanille, violette en sucre, perle de sucre, vermicelle en sucre, vermicelle au chocolat, poudre à crème, sirop de glucose, fleur d'oranger, eau de fleur d'oranger, eau de rose, abricot sec, cranberry, figue sèche, granola, madeleine`,
  spices: `aromate, badiane, anis étoilé, cannelle, cardamome, cinq épices, cinq parfums, clou de girofle, girofle, cumin, curcuma, curry, épice, fenugrec, fleur de sel, garam masala, genièvre, baie de genièvre, gingembre en poudre, herbes de provence, ketchup, mayonnaise, moutarde, muscade, noix de muscade, nuoc-mâm, origan, paprika, pâte de curry, pâte miso, miso, piment, piment d'espelette, poivre,
    quatre-épices, ras el hanout, raifort, safran, sambal, sarriette, sauce, sauce soja, sauce nuoc-mâm, sauce pimentée, sauce worcestershire, sauce huître, sel, gros sel, sésame, sriracha, sumac, tabasco, tandoori, vinaigrette, wasabi, zaatar, marjolaine, graine de coriandre, coriandre en poudre, coriandre moulue, ail en poudre, oignon en poudre, pavot, harissa, chutney, vinaigre balsamique, massalé, colombo`,
  frozen: `surgelé, congelé, glace, sorbet, crème glacée, glaçon, frites`,
  drinks: `bière, bière blonde, bière brune, champagne, cidre, coca, eau gazeuse, eau minérale, eau pétillante, grand marnier, jus, jus d'orange, jus de pomme, jus d'ananas, jus de raisin, limonade, cognac, calvados, armagnac, kirsch, liqueur, marsala, martini, porto, rhum, sirop, sirop de grenadine, soda, tequila, tonic, vermouth, vin, vin blanc, vin rouge, vin jaune, vodka, whisky, xérès, gin, pastis, amaretto, saké, mirin, kombucha, prosecco, crémant, lait d'amande, lait d'avoine, lait de soja, lait de riz, boisson`,
  home: `adoucissant, allumette, ampoule, assouplissant, bougie, brosse à dents, coton, coton-tige, couche, crème solaire, déodorant, dentifrice, désodorisant, éponge, essuie-tout, sopalin, film alimentaire, film étirable, gel douche, gant de ménage, javel, eau de javel, lessive, lingette, liquide vaisselle, litière, croquette, pâtée, mouchoir, nettoyant, papier aluminium, papier alu, papier cuisson, papier sulfurisé, papier toilette, pastille lave-vaisselle, tablette lave-vaisselle, pile, produit vaisselle, rasoir, sac poubelle, sac congélation, savon, serviette, serviette en papier, shampoing, shampooing, vinaigre ménager, vinaigre blanc ménager, pansement, balai, cure-dent, pique en bois, sel régénérant, liquide de rinçage`,
};
const KNOWN = new Map<string, AisleKey>();
for (const [aisle, words] of Object.entries(WORDS)) for (const w of words.split(',')) KNOWN.set(foodKey(w), aisle as AisleKey);
const LONGEST = Math.max(...[...KNOWN.keys()].map((k) => k.split(' ').length));

/**
 * The aisle of a thing, by the longest words one knows in its name; of two as
 * long, the first says what it is: a tomato sauce is a sauce. null: unknown.
 */
export function aisleOf(key: string): AisleKey | null {
  const words = key.split(' ');
  if (words.some((w) => w === 'surgele' || w === 'surgelee' || w === 'congele' || w === 'congelee')) return 'frozen';
  for (let n = Math.min(LONGEST, words.length); n > 0; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const aisle = KNOWN.get(words.slice(i, i + n).join(' '));
      if (aisle) return aisle;
    }
  }
  return null;
}
