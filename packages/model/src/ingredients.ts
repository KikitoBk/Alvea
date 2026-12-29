/**
 * What a line of a recipe asks for (decision 0057): « 200 g de farine »,
 * « 1/2 citron », « sel ». A quantity is what is written, never guessed: what
 * is not understood is a name, whole. Pure.
 */
import { aisleOf, foodKey } from './aisles';

/** « 2 à 3 »: both are kept. In grams, in millilitres, or as many as there are. */
export interface Amount {
  low: number;
  high: number;
}

export interface Ingredient {
  /** What one looks for: « farine », « tomates pelées ». */
  name: string;
  /** What two lines about the same thing share. */
  key: string;
  amount: Amount | null;
  /** 'g', 'ml', a word (« gousse »), or none: things one counts. */
  unit: string | null;
  /** The rest of the line: « mou », « pour le moule », « gros ». */
  note?: string;
}

// ---------------------------------------------------------------------------
// Numbers

const GLYPHS: Record<string, number> = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅕': 1 / 5 };
const SPELLED: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20 };
const END = '(?![\\p{L}\\p{N}])';
const SPELLED_RE = new RegExp(`^(${Object.keys(SPELLED).join('|')})${END}`, 'iu');

type Read<T> = { value: T; rest: string } | null;

function takeNumber(s: string): Read<number> {
  // What follows keeps the space before it: « 1er » and « 70% » are not quantities.
  let m = /^(?:(?:un|une)\s+)?demi(?:e|es)?-/iu.exec(s);
  if (m) return { value: 0.5, rest: ` ${s.slice(m[0].length)}` };
  m = /^(?:(?:un|une)\s+)?demi(?:e|es)?(?=\s+\p{L})/iu.exec(s) ?? /^(?:la\s+)?moitié(?:\s+d'une?(?=\s)|(?=\s+(?:de|du)\s|\s+d'))/iu.exec(s);
  if (m) return { value: 0.5, rest: s.slice(m[0].length) };
  m = /^(?:un|1)\s+quart(?:\s+d'une?(?=\s)|(?=\s+(?:de|du)\s|\s+d'))/iu.exec(s);
  if (m) return { value: 0.25, rest: s.slice(m[0].length) };
  m = /^une?\s+(dizaine|douzaine|quinzaine|vingtaine)(?=\s+d['e])/iu.exec(s);
  if (m) return { value: { dizaine: 10, douzaine: 12, quinzaine: 15, vingtaine: 20 }[m[1]!.toLowerCase()]!, rest: s.slice(m[0].length) };
  m = /^(?:(\d+)\s+)?(\d+)\s*[/⁄]\s*(\d+)(?!\d)/.exec(s);
  if (m && Number(m[3]) > 0) return { value: Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]), rest: s.slice(m[0].length) };
  m = /^(\d+)?\s*([½¼¾⅓⅔⅛⅕])/.exec(s);
  if (m) return { value: Number(m[1] ?? 0) + GLYPHS[m[2]!]!, rest: s.slice(m[0].length) };
  m = /^\d{1,3}(?: \d{3})+(?!\d)/.exec(s);
  if (m) return { value: Number(m[0].replace(/ /g, '')), rest: s.slice(m[0].length) };
  m = /^\d+(?:[.,]\d+)?/.exec(s);
  if (m) return { value: Number(m[0].replace(',', '.')), rest: s.slice(m[0].length) };
  m = SPELLED_RE.exec(s);
  if (m) return { value: SPELLED[m[1]!.toLowerCase()]!, rest: s.slice(m[0].length) };
  return null;
}

// ---------------------------------------------------------------------------
// Units

/** Of what is weighed and poured: they add up. */
const METRIC: Array<[RegExp, 'g' | 'ml', number]> = [
  [/^(?:kilos?|kilogrammes?|kgs?)/i, 'g', 1000],
  [/^(?:milligrammes?|mg)/i, 'g', 0.001],
  [/^(?:grammes?|grs?|g)/i, 'g', 1],
  [/^livres?/i, 'g', 500],
  [/^(?:litres?|l)/i, 'ml', 1000],
  [/^(?:décilitres?|decilitres?|dl)/i, 'ml', 100],
  [/^(?:centilitres?|cl)/i, 'ml', 10],
  [/^(?:millilitres?|ml)/i, 'ml', 1],
];
const SPOON = "(?:c\\.?|cuill?\\.?|cuill?[èe]r(?:e|ée)s?)\\s*[àa]?\\.?\\s*";
/** Spoons are not all the same size: one of each stays one of each. */
const SPOONS: Array<[RegExp, string]> = [
  [new RegExp(`^${SPOON}s(?:oupes?)?${END}\\.?`, 'iu'), 'c. à soupe'],
  [new RegExp(`^${SPOON}c(?:af[ée]s?)?${END}\\.?`, 'iu'), 'c. à café'],
  [new RegExp(`^${SPOON}(?:th[ée]|dessert)${END}\\.?`, 'iu'), 'c. à café'],
  [new RegExp(`^cuill?[èe]r(?:e|ée)s?${END}`, 'iu'), 'cuillère'],
];
/** One, several. What it holds can follow without « de ». */
const HOLDERS: ReadonlyArray<readonly [string, string]> = [
  ['sachet', 'sachets'], ['paquet', 'paquets'], ['boîte', 'boîtes'], ['pot', 'pots'], ['bocal', 'bocaux'], ['bouteille', 'bouteilles'], ['canette', 'canettes'], ['brique', 'briques'], ['briquette', 'briquettes'], ['barquette', 'barquettes'],
  ['botte', 'bottes'], ['tasse', 'tasses'], ['verre', 'verres'], ['bol', 'bols'], ['mug', 'mugs'], ['louche', 'louches'], ['gousse', 'gousses'], ['pincée', 'pincées'], ['poignée', 'poignées'], ['plaquette', 'plaquettes'], ['tablette', 'tablettes'], ['rouleau', 'rouleaux'], ['tube', 'tubes'], ['filet de pêche', 'filets de pêche'],
];
/** These are things too: « 2 blancs », « 1 carré ». Only « de » makes them a unit. */
const PIECES: ReadonlyArray<readonly [string, string]> = [
  ['tête', 'têtes'], ['branche', 'branches'], ['brin', 'brins'], ['bouquet', 'bouquets'], ['feuille', 'feuilles'], ['tranche', 'tranches'], ['cube', 'cubes'], ['carré', 'carrés'], ['boule', 'boules'], ['bâton', 'bâtons'], ['tige', 'tiges'], ['trait', 'traits'], ['goutte', 'gouttes'], ['filet', 'filets'],
  ['morceau', 'morceaux'], ['part', 'parts'], ['rondelle', 'rondelles'], ['quartier', 'quartiers'], ['copeau', 'copeaux'], ['escalope', 'escalopes'], ['pavé', 'pavés'], ['cuisse', 'cuisses'], ['blanc', 'blancs'], ['jaune', 'jaunes'], ['darne', 'darnes'], ['côte', 'côtes'], ['grain', 'grains'], ['dose', 'doses'], ['pointe', 'pointes'],
  ['motte', 'mottes'], ['portion', 'portions'], ['barre', 'barres'], ['plaque', 'plaques'], ['étoile', 'étoiles'], ['lamelle', 'lamelles'], ['dé', 'dés'], ['pièce', 'pièces'], ['zeste', 'zestes'], ['épi', 'épis'], ['pied', 'pieds'], ['pain', 'pains'],
];
const MANY = new Map<string, string>([...HOLDERS, ...PIECES, ['cuillère', 'cuillères'], ['noix', 'noix'], ['noisette', 'noisettes']]);
const MANY_KEYS = new Map([...MANY.keys()].map((u) => [foodKey(u), u]));
const bare = (w: string) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Written with or without its accents, one or several, and what it is called here. */
const WORD_UNITS = [...HOLDERS.map(([a, b]) => [a, b, false] as const), ...PIECES.map(([a, b]) => [a, b, true] as const)].flatMap(([one, many, of]) => [
  { word: bare(many), one, of },
  { word: bare(one), one, of },
]).sort((a, b) => b.word.length - a.word.length);
const OF = /^\s+(?=(?:de|du|des)\s|d')/i;

interface Unit {
  unit: string;
  factor: number;
}

function takeUnit(s: string): Read<Unit> {
  for (const [re, unit, factor] of METRIC) {
    const m = re.exec(s);
    if (m && !/^[\p{L}\p{N}']/u.test(s.slice(m[0].length))) return { value: { unit, factor }, rest: s.slice(m[0].length).replace(/^\./, '') };
  }
  for (const [re, unit] of SPOONS) {
    const m = re.exec(s);
    // « 1 c. à soupe bombée », « rase »: as it is, on one's spoon.
    if (m) return { value: { unit, factor: 1 }, rest: s.slice(m[0].length).replace(/^\s*(?:bien\s+)?(?:rases?|bombées?|pleines?)(?=\s|$)/iu, '') };
  }
  // A knob of butter, but a coconut.
  const knob = /^(noix|noisettes?)\s+(?=de\s+(?:beurre|margarine|saindoux|crème|graisse|gingembre)\b)/iu.exec(s);
  if (knob) return { value: { unit: knob[1]!.toLowerCase() === 'noix' ? 'noix' : 'noisette', factor: 1 }, rest: s.slice(knob[0].length - 1) };
  const word = /^[\p{L}]+(?: de pêche)?/u.exec(s)?.[0] ?? '';
  for (const u of WORD_UNITS) {
    if (bare(word) !== u.word) continue;
    const rest = s.slice(word.length);
    if (u.of ? !OF.test(rest) : !/^\s+\S/.test(rest)) return null;
    return { value: { unit: u.one, factor: 1 }, rest };
  }
  return null;
}

interface Quantity {
  amount: Amount;
  unit: string | null;
}

const RANGE = /^\s*(?:à|a|-|–|ou)\s*(?=[\d½¼¾⅓⅔]|un\b|une\b|deux\b|trois\b|quatre\b|cinq\b|six\b)/iu;
const round = (n: number) => Math.round(n * 1000) / 1000;

function takeQuantity(s: string): Read<Quantity> {
  const about = /^(?:environ|env\.|~|≈|à peu près)\s*/iu.exec(s)?.[0].length ?? 0;
  const first = takeNumber(s.slice(about));
  if (!first) return null;
  let low = first.value;
  let high = low;
  let rest = first.rest;
  const times = /^\s*[x×]\s*(?=\d)/i.exec(rest);
  if (times) {
    // « 2 x 125 g »: as much in all.
    const each = takeQuantity(rest.slice(times[0].length));
    return each?.value.unit ? { value: { ...each.value, amount: { low: low * each.value.amount.low, high: low * each.value.amount.high } }, rest: each.rest } : null;
  }
  const upTo = (from: string): boolean => {
    const m = RANGE.exec(from);
    const second = m && takeNumber(from.slice(m[0].length));
    if (!second || second.value <= low) return false;
    high = second.value;
    rest = second.rest;
    return true;
  };
  upTo(rest);
  let unit = takeUnit(rest.trimStart());
  if (!unit) return { value: { amount: { low, high }, unit: null }, rest };
  rest = unit.rest;
  // « 200 g à 250 g ».
  if (low === high && unit.value.factor > 0 && upTo(rest)) {
    const again = takeUnit(rest.trimStart());
    if (again && again.value.unit === unit.value.unit) {
      high = (high * again.value.factor) / unit.value.factor;
      rest = again.rest;
    } else if (/^\s*\d/.test(unit.rest)) return { value: { amount: { low: round(low * unit.value.factor), high: round(low * unit.value.factor) }, unit: unit.value.unit }, rest: unit.rest };
  }
  let more = 0;
  const half = /^\s*et\s+demie?(?=\s|$)/iu.exec(rest);
  if (half) {
    more = 0.5;
    rest = rest.slice(half[0].length);
  }
  // « 1 kg 500 », « 1 l 20 » is not said: grams only.
  const grams = unit.value.factor === 1000 && unit.value.unit === 'g' ? /^\s*(\d{3})(?:\s*g)?(?![\p{L}\p{N}])/iu.exec(rest) : null;
  if (grams) {
    more = Number(grams[1]) / 1000;
    rest = rest.slice(grams[0].length);
  }
  const { factor } = unit.value;
  let name = unit.value.unit;
  // « 1 boîte de 400 g de tomates »: a tin of 400 g is not any tin.
  if (HOLDERS.some(([one]) => one === name)) {
    const size = /^\s+(?:de\s+|d')?(?=\d)/iu.exec(rest);
    const each = size && takeQuantity(rest.slice(size[0].length));
    if (each?.value.unit === 'g' || each?.value.unit === 'ml') {
      name = `${name} de ${formatAmount(each.value.amount, each.value.unit)}`;
      rest = each.rest;
    }
  }
  unit = null;
  return { value: { amount: { low: round((low + more) * factor), high: round((high + more) * factor) }, unit: name }, rest };
}

// ---------------------------------------------------------------------------
// Names

const START = /^(?:de\s+la\s+|de\s+l'|des\s+|du\s+|de\s+|d'|les\s+|la\s+|le\s+|l')/iu;
/** How big one is does not make it something else, but for these. */
const SIZE = /^(?:(?:très|bien|assez)\s+)?(?:gros(?:se)?s?|petite?s?|beaux?|belles?|moyen(?:ne)?s?|grande?s?|bon(?:ne)?s?|jolie?s?|énormes?)\s+(?!pois\b|suisses?\b|beurres?\b|sels?\b|salés?\b|épeautre\b|lait\b|marnier\b|fours?\b|légumes?\b)/iu;
/** How it is when one uses it, not what one buys. */
const STATE =
  /\s+(?:(?:bien|très|finement|grossièrement|légèrement|tout\s+juste|fraîchement)\s+)*(?:fondue?s?|mous?|molles?|ramollie?s?|pommade|froide?s?|tièdes?|chaude?s?|bouillante?s?|tempérée?s?|émincée?s?|ciselée?s?|épluchée?s?|lavée?s?|équeutée?s?|mûre?s?|battue?s?|tamisée?s?|écrasée?s?|pressée?s?|à\s+température(?:\s+ambiante)?|coupée?s?(?:\s+.*)?|taillée?s?(?:\s+.*)?|détaillée?s?(?:\s+.*)?|facultati(?:f|ve)s?|au\s+goût|selon\s+(?:le\s+)?goût|environ)$/iu;
const WHY = /(?:^|\s+)(?:pour\s+(?:la|le|les|l'|un|une|servir|décorer|dorer|graisser|beurrer|saupoudrer|fariner|finir|accompagner|cuire|étaler)|si\s+(?:besoin|nécessaire|possible|vous|tu)|à\s+volonté|par\s+personne).*$/iu;

interface Named {
  name: string;
  note?: string;
}

function readName(raw: string): Named {
  const notes: string[] = [];
  let s = raw.replace(/\s*\(([^()]*)\)?\s*/g, (_, inside: string) => (inside.trim() && notes.push(inside.trim()), ' ')).trim();
  s = s.replace(START, '');
  const comma = s.search(/\s*[,;]\s/);
  if (comma > 0) {
    notes.push(s.slice(comma).replace(/^\s*[,;]\s*/, ''));
    s = s.slice(0, comma);
  }
  const why = WHY.exec(s);
  if (why) {
    notes.unshift(why[0].trim());
    s = s.slice(0, why.index);
  }
  for (let m = STATE.exec(s); m; m = STATE.exec(s)) {
    notes.unshift(m[0].trim());
    s = s.slice(0, m.index);
  }
  const size = SIZE.exec(s);
  if (size) {
    notes.unshift(size[0].trim());
    s = s.slice(size[0].length);
  }
  s = s.replace(/^[\s:–-]+|[\s:;,.–-]+$/g, '').trim();
  return { name: s, ...(notes.length > 0 ? { note: notes.join(', ') } : {}) };
}

const made = ({ name, note }: Named, q: Quantity | null): Ingredient => ({ name, key: foodKey(name), amount: q?.amount ?? null, unit: q?.unit ?? null, ...(note ? { note } : {}) });

/** « le jus de 2 citrons », « zeste d'une orange »: what one buys is the fruit. */
const FROM_FRUIT = /^(?:le\s+|les\s+)?((?:jus|zestes?)(?:\s+et\s+(?:le\s+)?(?:jus|zestes?))?)\s+(?:de\s+|d')(?=\d|[½¼¾]|une?\s|deux\s|trois\s|quatre\s|la\s+moitié)/iu;

/** One thing, or a quantity alone: « 20 g pour le moule », after another one. */
function readOne(text: string): Ingredient | { name: ''; amount: Amount; unit: string | null; note?: string } | null {
  const s = text.trim();
  if (!s) return null;
  const fruit = FROM_FRUIT.exec(s);
  if (fruit) {
    const of = readOne(s.slice(fruit[0].length));
    if (of && of.name && of.amount && !of.unit) return { ...of, note: [fruit[1]!.toLowerCase(), of.note].filter(Boolean).join(', ') } as Ingredient;
  }
  const vague = /^(?:un\s+peu|quelques|assez|beaucoup)\s+/iu.exec(s);
  if (vague) {
    const named = readName(s.slice(vague[0].length));
    return named.name ? made({ ...named, note: [vague[0].trim().toLowerCase(), named.note].filter(Boolean).join(', ') }, null) : null;
  }
  const q = takeQuantity(s);
  if (q && !/^[\p{L}%°]/u.test(q.rest)) {
    const named = readName(q.rest);
    if (named.name) return made(named, q.value);
    return { name: '', ...q.value, ...(named.note ? { note: named.note } : {}) };
  }
  // « Farine : 200 g », « Farine T55 200 g », « Œufs x3 ».
  const times = /^(\D+?)\s*\(?\s*[x×]\s*(\d+)\s*\)?$/iu.exec(s);
  if (times) return made(readName(times[1]!), { amount: { low: Number(times[2]), high: Number(times[2]) }, unit: null });
  for (const m of s.matchAll(/(\s*[:–-]\s*|\s+)(?=[\d½¼¾⅓⅔]|une?\s)/giu)) {
    if (m.index === 0) continue;
    const after = takeQuantity(s.slice(m.index + m[0].length));
    if (!after || readName(after.rest).name || !(after.value.unit || m[0].includes(':'))) continue;
    const named = readName(s.slice(0, m.index));
    const note = [named.note, readName(after.rest).note].filter(Boolean).join(', ');
    if (named.name) return made({ name: named.name, ...(note ? { note } : {}) }, after.value);
  }
  const named = readName(s);
  return named.name ? made(named, null) : null;
}

const tidy = (line: string) =>
  line
    .normalize('NFC')
    .replace(/[\u00a0\u2009\u202f\s]+/g, ' ')
    .replace(/[’ʼ´`]/g, "'")
    .replace(/^[\s\-–—•*·▢☐□✓]+/, '')
    .trim();

/** « Pour la pâte : », « Garniture : »: over what follows it. */
const HEADING = /^(?:[^:\d]+:|pour\s+(?:la|le|les|l'|servir|décorer|finir|dorer)[^\d:]*)$/iu;

/** A line of a recipe, or what one typed: most often one thing, several when it clearly says so. */
export function readIngredients(line: string): Ingredient[] {
  let s = tidy(line);
  if (!s || HEADING.test(s)) return [];
  // « Pour la sauce : 2 tomates ».
  const over = /^([^:\d]{2,40}?)\s*:\s*(.+)$/u.exec(s);
  if (over) {
    const rest = readOne(over[2]!);
    if (/^pour\s/iu.test(over[1]!) || (rest?.name && rest.amount)) s = over[2]!;
  }
  const out: Ingredient[] = [];
  const parts = s.split(/\s*\+\s*|\s+et\s+(?=\d|[½¼¾]|une?\s|deux\s|trois\s|quatre\s)(?!demie?)|\s*[,;]\s+(?=\d+(?:[.,/]\d+)?\s*\p{L})/iu);
  const plus = [...s.matchAll(/\s*\+\s*|\s+et\s+(?=\d|[½¼¾]|une?\s|deux\s|trois\s|quatre\s)(?!demie?)|\s*[,;]\s+(?=\d+(?:[.,/]\d+)?\s*\p{L})/giu)].map((m) => m[0].includes('+'));
  parts.forEach((part, i) => {
    const one = readOne(part);
    if (!one) return;
    const before = out.at(-1);
    // « 100 g de beurre + 1 noix pour le moule »: of butter.
    const unit = one.name && !one.unit && before && plus[i - 1] ? (MANY_KEYS.get(foodKey(one.name)) ?? null) : null;
    if (unit) out.push({ ...before!, amount: one.amount, unit, ...(one.note ? { note: one.note } : {}) });
    else if (one.name) out.push(one as Ingredient);
    else if (before && plus[i - 1]) out.push({ ...before, amount: one.amount, unit: one.unit, ...(one.note ? { note: one.note } : {}) });
    // « 1 boîte de tomates, 400 g » says how big it is, not that there is more.
    else if (before) before.note = [before.note, part.trim()].filter(Boolean).join(', ');
    else out.push(made({ name: part.trim() }, null));
  });
  // « Sel, poivre et muscade »: only when each of them is something one knows.
  if (out.length === 1 && !out[0]!.amount) {
    const each = s.split(/\s*,\s*|\s+et\s+/iu).map((p) => readName(p));
    if (each.length > 1 && each.every((e) => e.name && aisleOf(foodKey(e.name)) && foodKey(e.name).split(' ').length < 4)) return each.map((e) => made(e, null));
  }
  return out;
}

/** It comes from the tap. */
export const isWater = ({ key }: Pick<Ingredient, 'key'>): boolean => key === 'eau' || key === 'eau robinet';

// ---------------------------------------------------------------------------
// Said again

const PARTS: Array<[number, string]> = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];
const said = (n: number, digits: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(n);

/** « 1 ½ », « 4 », « 1,2 ». */
function count(n: number): string {
  const whole = Math.floor(n + 0.02);
  const part = PARTS.find(([p]) => Math.abs(n - whole - p) < 0.02);
  if (part) return whole > 0 ? `${whole}\u202f${part[1]}` : part[1];
  return Math.abs(n - Math.round(n)) < 0.02 && n >= 0.5 ? said(Math.round(n), 0) : said(n, n < 1 ? 2 : 1);
}

/** « 1,25 kg », « 20 cl », « 2 à 3 gousses », « ½ ». */
export function formatAmount({ low, high }: Amount, unit: string | null): string {
  const both = (say: (n: number) => string) => (say(low) === say(high) ? say(high) : `${say(low)} à ${say(high)}`);
  const digits = (n: number) => (n < 10 ? 1 : 0);
  if (unit === 'g') return high >= 1000 ? `${both((n) => said(n / 1000, 2))} kg` : `${both((n) => said(n, digits(n)))} g`;
  if (unit === 'ml') {
    if (high >= 1000) return `${both((n) => said(n / 1000, 2))} l`;
    return high >= 10 ? `${both((n) => said(n / 10, 1))} cl` : `${both((n) => said(n, 1))} ml`;
  }
  if (!unit) return both(count);
  // « 2 boîtes de 400 g ».
  const [, one = unit, size = ''] = /^(\p{L}+)( de \d.*)$/u.exec(unit) ?? [];
  return `${both(count)} ${high >= 2 ? (MANY.get(one) ?? one) : one}${size}`;
}

/**
 * What one takes off the shelf for it: no shop sells two thirds of a leek nor
 * 56,7 cl of cream. What a spoon measures stays as it is: one has the jar.
 */
export function bought({ low, high }: Amount, unit: string | null): Amount {
  if (unit && /^(?:c\. à|cuillère|pincée|verre|tasse|goutte|trait|filet(?! de)|poignée|noix|noisette|louche|bol|mug)/.test(unit)) return { low, high };
  // A third of three is not a hair more than one.
  const whole = (n: number, step: number) => Math.ceil(n / step - 0.02) * step;
  const up = (n: number) => (unit === 'g' ? (n < 10 ? n : whole(n, 1)) : unit === 'ml' ? (n < 10 ? n : whole(n, 10)) : whole(n, 1));
  return { low: up(low), high: up(high) };
}

export const scaled = (a: Amount, by: number): Amount => ({ low: a.low * by, high: a.high * by });
export const added = (a: Amount, b: Amount): Amount => ({ low: a.low + b.low, high: a.high + b.high });

// ---------------------------------------------------------------------------
// For how many

const HEADS = '(?:personnes?|pers\\b\\.?|parts?|portions?|convives?|couverts?|assiettes?|gourmands?|mangeurs?)';
const FOR_HOW_MANY = new RegExp(`(?<![\\p{L}\\p{N}/,.])(\\d{1,3}|${Object.keys(SPELLED).join('|')})(?:\\s*(?:à|a|-|–|ou|/)\\s*(\\d{1,3}|${Object.keys(SPELLED).join('|')}))?\\s*(?:petites?\\s+|grandes?\\s+|belles?\\s+)?${HEADS}`, 'iu');
const howMany = (s: string) => SPELLED[s.toLowerCase()] ?? Number(s);

/** « 4 personnes », « pour 4 à 6 personnes »: as it is written, and the first number. */
export function servingsIn(texts: readonly string[]): { count: number; said: string } | null {
  for (const text of texts) {
    const m = FOR_HOW_MANY.exec(text) ?? /^\s*pour\s+(\d{1,3})(?:\s*(?:à|-|–|ou)\s*\d{1,3})?\s*$/iu.exec(text);
    const n = m ? howMany(m[1]!) : 0;
    if (m && n > 0 && !/par\s*$/i.test(text.slice(0, m.index))) return { count: n, said: m[0].trim() };
  }
  return null;
}
