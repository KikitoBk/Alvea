/**
 * A page of a notebook read as a recipe (decision 0057): what it asks for is
 * in its lists to tick, never in the numbered ones, which are the steps. Pure.
 */
import { readIngredients, servingsIn, type Ingredient } from './ingredients';
import { readSheetBlocks, type SheetElement } from './sheets';
import type { AlvObject, Id } from './types';

export interface Recipe {
  id: Id;
  title: string;
  /** As written, a line each. */
  lines: string[];
  /** On the page, or written beside it: a page that is a photo has no list. null: nowhere yet. */
  from: 'page' | 'beside' | null;
  ingredients: Ingredient[];
  /** For how many: as one corrected it, else as the page says. null: nobody knows. */
  serves: number | null;
  /** What the page says of it: « 4 à 6 personnes ». */
  said: { count: number; said: string } | null;
}

/** What one writes about a page from the menu: kept with it, not on it. */
export const SERVES = 'serves';
export const BESIDE = 'ingredients';

const known = new WeakMap<object, { title: string; properties: unknown; recipe: Recipe }>();

export function recipeOf(page: AlvObject): Recipe {
  const content = typeof page.content === 'object' && page.content ? page.content : null;
  const before = content && known.get(content);
  if (before && before.title === page.title && before.properties === page.properties) return before.recipe;
  const { elements } = readSheetBlocks(page.content);
  const listed = elements.filter((e) => e.kind === 'checklist' && e.marks !== 'number').flatMap((e) => (e.items ?? []).map((i) => i.text.trim()).filter(Boolean));
  const beside = typeof page.properties[BESIDE] === 'string' ? page.properties[BESIDE].split('\n').map((l) => l.trim()).filter(Boolean) : [];
  const lines = listed.length > 0 ? listed : beside;
  const said = servingsIn([...elements.flatMap((e) => (e.text ? e.text.split('\n') : [])), page.title]);
  const mine = page.properties[SERVES];
  const recipe: Recipe = {
    id: page.id,
    title: page.title,
    lines,
    from: listed.length > 0 ? 'page' : beside.length > 0 ? 'beside' : null,
    ingredients: lines.flatMap(readIngredients),
    serves: typeof mine === 'number' && mine > 0 ? mine : (said?.count ?? null),
    said,
  };
  if (content) known.set(content, { title: page.title, properties: page.properties, recipe });
  return recipe;
}

/** Whether a page looks like one: the others come after, when one looks for something to cook. */
export const seemsRecipe = (r: Recipe): boolean => r.ingredients.some((i) => i.amount) || r.serves !== null || r.from === 'beside';

/** A share of its pages that read like recipes makes a notebook a cookbook: its photos of a page are some too. */
const COOKBOOK = 1 / 3;

/**
 * What one cooks from, among all the pages one has: those that read like
 * recipes, those one already put on a menu, and the rest of the notebooks that
 * are mostly that. The others can be found all the same. Those of here first.
 */
export function cookbookOf(pages: readonly AlvObject[], notebookOf: (page: AlvObject) => Id, cooked: (id: Id) => boolean, isNear: (page: AlvObject) => boolean): { recipes: AlvObject[]; others: AlvObject[] } {
  const said = new Set(pages.filter((p) => cooked(p.id) || seemsRecipe(recipeOf(p))).map((p) => p.id));
  const count = new Map<Id, { all: number; said: number }>();
  for (const p of pages) {
    const of = count.get(notebookOf(p)) ?? { all: 0, said: 0 };
    count.set(notebookOf(p), { all: of.all + 1, said: of.said + (said.has(p.id) ? 1 : 0) });
  }
  const is = (p: AlvObject) => {
    const of = count.get(notebookOf(p))!;
    return said.has(p.id) || of.said / of.all >= COOKBOOK;
  };
  const sorted = [...pages].sort((a, b) => Number(isNear(b)) - Number(isNear(a)) || a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1));
  return { recipes: sorted.filter(is), others: sorted.filter((p) => !is(p)) };
}

/** The picture that shows best what a page is about: the largest. */
export function mainPicture(page: AlvObject): SheetElement | null {
  let most: SheetElement | null = null;
  for (const e of readSheetBlocks(page.content).elements) if (e.kind === 'picture' && e.hash && (!most || e.w * (e.h ?? 0) > most.w * (most.h ?? 0))) most = e;
  return most;
}
