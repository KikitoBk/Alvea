/**
 * What to buy for the meals of a week (decision 0057). The list is worked out
 * each time from the recipes; what is stored is only what one did to it: taken,
 * at home already, added, put in another aisle. A row each, so that two people
 * in a shop never undo what the other does. Pure.
 */
import { AISLES, aisleOf, isAisle, type AisleKey } from './aisles';
import { added, isWater, readIngredients, scaled, type Amount, type Ingredient } from './ingredients';
import { SHOP } from './meals';
import type { Recipe } from './recipes';
import type { Id } from './types';

/** Of a line, for a week: `amount` is what there was to take then. */
interface Tick {
  name: string;
  food: string;
  unit: string | null;
  at: 'taken' | 'away';
  amount?: Amount | null;
}
/** What one added stays until it is taken, whatever the week. */
interface Addition {
  text: string;
  from: string;
  done?: string | null;
}

export interface Shop {
  ticks: Map<string, Tick>;
  additions: Map<string, Addition>;
  aisles: Map<string, AisleKey>;
}
export interface ShopWrite {
  id: string;
  /** null: nothing to keep. */
  value: unknown;
}

const tickId = (week: string, line: string) => `${SHOP}${week}/${line}`;
const additionId = (id: Id) => `${SHOP}+${id}`;
const aisleId = (food: string) => `${SHOP}@${food}`;

const amountIn = (v: unknown): Amount | null => {
  const a = v as Partial<Amount> | null | undefined;
  return typeof a?.low === 'number' && typeof a.high === 'number' ? { low: a.low, high: a.high } : null;
};

/** The rows of a view, for one week. What makes no sense is left out. */
export function readShop(rows: Iterable<readonly [string, unknown]>, week: string): Shop {
  const shop: Shop = { ticks: new Map(), additions: new Map(), aisles: new Map() };
  const mine = tickId(week, '');
  for (const [id, value] of rows) {
    if (!id.startsWith(SHOP) || !value || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    if (id.startsWith(`${SHOP}@`)) {
      if (isAisle(v.aisle)) shop.aisles.set(id.slice(SHOP.length + 1), v.aisle);
    } else if (id.startsWith(`${SHOP}+`)) {
      if (typeof v.text === 'string' && typeof v.from === 'string') shop.additions.set(id.slice(SHOP.length + 1), { text: v.text, from: v.from, done: typeof v.done === 'string' ? v.done : null });
    } else if (id.startsWith(mine) && typeof v.name === 'string' && typeof v.food === 'string' && (v.at === 'taken' || v.at === 'away')) {
      shop.ticks.set(id.slice(mine.length), { name: v.name, food: v.food, unit: typeof v.unit === 'string' ? v.unit : null, at: v.at, amount: amountIn(v.amount) });
    }
  }
  return shop;
}

/** A meal, and what one knows of what goes in it. */
export interface Dish {
  mealId: Id;
  title: string;
  day: string;
  people: number | null;
  /** 'none': only a name (« restes »). 'unseen': a page one has no access to, or that is gone. */
  recipe: Recipe | 'none' | 'unseen';
}

/** What asks for a line: a dish, or what one added. */
export interface Ask {
  dish?: Dish;
  addition?: Id;
  amount: Amount | null;
  note?: string;
}
export interface ShoppingLine {
  key: string;
  food: string;
  name: string;
  unit: string | null;
  amount: Amount | null;
  asks: Ask[];
  aisle: AisleKey;
  taken: boolean;
  /** Taken when there was less to take. */
  had?: Amount;
  /** Taken, and nothing asks for it any more. */
  gone?: boolean;
}
export interface ShoppingList {
  aisles: Array<{ key: AisleKey; name: string; lines: ShoppingLine[] }>;
  /** At home already. */
  away: ShoppingLine[];
  taken: number;
  total: number;
  /** Their ingredients are not written anywhere. */
  missing: Dish[];
  unseen: Dish[];
  /** For another number of people than one is, but nobody knows how many the page is for. */
  unscaled: Dish[];
}

/** Same thing, and a quantity that adds up: weighed with weighed, cloves with cloves. */
export const lineKey = (i: Pick<Ingredient, 'key' | 'amount' | 'unit'>): string => `${i.key}~${i.amount ? (i.unit ?? '') : '?'}`;

export const factorOf = (d: Dish): number => (typeof d.recipe === 'object' && d.recipe.serves && d.people ? d.people / d.recipe.serves : 1);

export function shoppingList(dishes: readonly Dish[], shop: Shop, week: string): ShoppingList {
  const lines = new Map<string, ShoppingLine & { most: number }>();
  const ask = (i: Ingredient, from: Omit<Ask, 'amount' | 'note'>, by = 1) => {
    const key = lineKey(i);
    const amount = i.amount && scaled(i.amount, by);
    const one: Ask = { ...from, amount, ...(i.note ? { note: i.note } : {}) };
    const line = lines.get(key);
    if (!line) {
      lines.set(key, { key, food: i.key, name: i.name, unit: i.unit, amount, asks: [one], aisle: shop.aisles.get(i.key) ?? aisleOf(i.key) ?? 'other', taken: false, most: amount?.high ?? 0 });
      return;
    }
    // Named as where there is most of it: « œufs », not « œuf ».
    if ((amount?.high ?? 0) > line.most) Object.assign(line, { name: i.name, most: amount!.high });
    line.amount = line.amount && amount ? added(line.amount, amount) : line.amount;
    line.asks.push(one);
  };
  for (const dish of dishes) if (typeof dish.recipe === 'object') for (const i of dish.recipe.ingredients) if (!isWater(i)) ask(i, { dish }, factorOf(dish));
  for (const [addition, a] of shop.additions) {
    if (a.from > week || (a.done && a.done !== week)) continue;
    const read = readIngredients(a.text);
    for (const i of read) ask(i, { addition });
  }
  const away: ShoppingLine[] = [];
  const shown: ShoppingLine[] = [];
  for (const { most: _, ...line } of lines.values()) {
    const tick = shop.ticks.get(line.key);
    if (tick?.at === 'away') away.push(line);
    else shown.push({ ...line, taken: Boolean(tick), ...(tick?.amount && line.amount && line.amount.high > tick.amount.high * 1.005 ? { had: tick.amount } : {}) });
  }
  for (const [key, t] of shop.ticks) if (t.at === 'taken' && !lines.has(key)) shown.push({ key, food: t.food, name: t.name, unit: t.unit, amount: t.amount ?? null, asks: [], aisle: shop.aisles.get(t.food) ?? aisleOf(t.food) ?? 'other', taken: true, gone: true });
  const byName = (a: ShoppingLine, b: ShoppingLine) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }) || a.key.localeCompare(b.key);
  const withRecipe = dishes.filter((d): d is Dish & { recipe: Recipe } => typeof d.recipe === 'object');
  return {
    aisles: AISLES.map(({ key, name }) => ({ key, name, lines: shown.filter((l) => l.aisle === key).sort(byName) })).filter((a) => a.lines.length > 0),
    away: away.sort(byName),
    taken: shown.filter((l) => l.taken).length,
    total: shown.length,
    missing: once(withRecipe.filter((d) => d.recipe.lines.length === 0)),
    unseen: once(dishes.filter((d) => d.recipe === 'unseen')),
    unscaled: once(withRecipe.filter((d) => d.people !== null && d.recipe.serves === null && d.recipe.ingredients.some((i) => i.amount))),
  };
}
/** The same page twice in the week is said once. */
const once = (dishes: Dish[]): Dish[] => {
  const seen = new Set<string>();
  return dishes.filter((d) => {
    const key = typeof d.recipe === 'object' ? d.recipe.id : d.title;
    return !seen.has(key) && seen.add(key);
  });
};

// ---------------------------------------------------------------------------
// What one does to it

/** Taken or not, at home already or not: for this week, whatever becomes of the menu. */
export function tickLine(line: ShoppingLine, at: 'taken' | 'away' | null, shop: Shop, week: string): ShopWrite[] {
  const tick: Tick | null = at && { name: line.name, food: line.food, unit: line.unit, at, amount: line.amount };
  return [
    { id: tickId(week, line.key), value: tick },
    ...additionsOf(line).flatMap((id) => {
      const a = shop.additions.get(id);
      return a ? [{ id: additionId(id), value: { text: a.text, from: a.from, ...(at ? { done: week } : {}) } }] : [];
    }),
  ];
}
export const additionsOf = (line: ShoppingLine): Id[] => [...new Set(line.asks.flatMap((a) => (a.addition ? [a.addition] : [])))];

export const addToShop = (id: Id, text: string, week: string): ShopWrite => ({ id: additionId(id), value: { text, from: week } satisfies Addition });
/** What one added oneself, taken off the list. */
export const dropFromShop = (line: ShoppingLine, week: string): ShopWrite[] => [{ id: tickId(week, line.key), value: null }, ...additionsOf(line).map((id) => ({ id: additionId(id), value: null }))];
/** From now on, in each list of this alvéole. */
export const moveToAisle = (food: string, aisle: AisleKey): ShopWrite => ({ id: aisleId(food), value: (aisleOf(food) ?? 'other') === aisle ? null : { aisle } });
