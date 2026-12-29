/**
 * What one eats, and when (decision 0057). A meal is an object with a day, a
 * time of the day and how many one is; the recipe is the page of a notebook it
 * is linked to, never a copy. Pure.
 */
import { weekStart } from './calendar';
import { tagsOf } from './tags';
import type { AlvObject, Id, PropertyValues, Relation } from './types';
import { addDays, dateOf, daysBetween, dayOf, daysOf, parseWhen, spanOf } from './when';

export const MEAL_TYPE = 'type.meal';
/** From a meal to the page it is made from. */
export const RECIPE_LINK = 'relation.cooks';
export const MEAL_TIMES = [
  { key: 'noon', label: 'Midi' },
  { key: 'evening', label: 'Soir' },
] as const;
export type MealTime = (typeof MEAL_TIMES)[number]['key'];

export interface Slot {
  day: string;
  time: MealTime;
}
export const slotKey = ({ day, time }: Slot): string => `${day} ${time}`;
export function readSlot(key: string): Slot | null {
  const [day = '', time] = key.split(' ');
  return parseWhen(day)?.allDay && (time === 'noon' || time === 'evening') ? { day, time } : null;
}

/** Where a meal is on the menu. Made in a calendar, it may only say an hour; without one either, it is the evening's. */
export function slotOf({ properties }: Pick<AlvObject, 'properties'>): Slot | null {
  const when = parseWhen(properties.date);
  if (!when) return null;
  const said = properties.moment;
  const time: MealTime = said === 'noon' || said === 'evening' ? said : !when.allDay && spanOf(when).start.getHours() < 16 ? 'noon' : 'evening';
  return { day: daysOf(when).first, time };
}

export const isMeal = (o: Pick<AlvObject, 'typeId'>): boolean => o.typeId === MEAL_TYPE;

/** What puts a meal somewhere else: an hour one chose goes with it. */
export function atSlot(properties: PropertyValues, { day, time }: Slot): PropertyValues {
  const when = parseWhen(properties.date);
  return { date: when && !when.allDay ? movedHour(when.start, day, slotOf({ properties })?.time === time) : day, moment: time };
}
/** Same hour, another day; from noon to the evening, the hour says nothing any more. */
function movedHour(start: string, day: string, same: boolean): string {
  if (!same) return day;
  const [at, to] = [new Date(start), dateOf(day)];
  to.setHours(at.getHours(), at.getMinutes());
  return `${to.toISOString().slice(0, 16)}Z`;
}

const byCreation = (a: AlvObject, b: AlvObject) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

/** Seven days from a Monday, what there is at each meal. */
export function menuOf(objects: readonly AlvObject[], monday: string): Map<string, AlvObject[]> {
  const out = new Map<string, AlvObject[]>();
  const end = addDays(monday, 6);
  for (const o of objects) {
    const slot = isMeal(o) ? slotOf(o) : null;
    if (!slot || slot.day < monday || slot.day > end) continue;
    const key = slotKey(slot);
    out.set(key, [...(out.get(key) ?? []), o].sort(byCreation));
  }
  return out;
}

/** The page of each meal: the first one it was linked to. */
export function recipesOf(relations: readonly Relation[]): Map<Id, Id> {
  const out = new Map<Id, Id>();
  for (const r of [...relations].filter((l) => l.typeId === RECIPE_LINK).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))) if (!out.has(r.fromId)) out.set(r.fromId, r.toId);
  return out;
}

export const peopleOf = ({ properties: { people } }: Pick<AlvObject, 'properties'>): number | null => (typeof people === 'number' && people > 0 ? people : null);

/** How many one is, most often: as for the meal made last. */
export function usualPeople(meals: readonly AlvObject[]): number | null {
  let last: AlvObject | null = null;
  for (const m of meals) if (peopleOf(m) && (!last || byCreation(last, m) < 0)) last = m;
  return last && peopleOf(last);
}

// ---------------------------------------------------------------------------
// Another week

export interface PastWeek {
  monday: string;
  titles: string[];
}

/** The weeks that have meals, but for this one, the last first. */
export function weeksOf(meals: readonly AlvObject[], but: string): PastWeek[] {
  const weeks = new Map<string, AlvObject[]>();
  for (const m of meals) {
    const slot = slotOf(m);
    if (!slot) continue;
    const monday = weekStart(slot.day);
    if (monday !== but) weeks.set(monday, [...(weeks.get(monday) ?? []), m]);
  }
  const at = (m: AlvObject) => slotKey(slotOf(m)!).replace('noon', 'a');
  return [...weeks].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([monday, of]) => ({ monday, titles: of.sort((a, b) => (at(a) < at(b) ? -1 : 1)).map((m) => m.title) }));
}

export interface MealDraft {
  title: string;
  properties: PropertyValues;
  recipeId?: Id;
}

/** The meals of a week, to make again in another one: only where there is nothing yet. `titleOf`: one's own words, empty for a meal named by its recipe. */
export function copyWeek(meals: readonly AlvObject[], from: string, to: string, recipeOf: ReadonlyMap<Id, Id>, titleOf: (m: AlvObject) => string): MealDraft[] {
  const there = menuOf(meals, to);
  return [...menuOf(meals, from)].flatMap(([key, of]) => {
    const slot = readSlot(key)!;
    const at = { ...slot, day: addDays(to, daysBetween(from, slot.day)) };
    if (there.has(slotKey(at))) return [];
    return of.map((m): MealDraft => {
      const { repeat: _, reminders: _r, ...kept } = m.properties;
      const recipeId = recipeOf.get(m.id);
      return { title: titleOf(m), properties: { ...kept, ...atSlot(m.properties, at) }, ...(recipeId ? { recipeId } : {}) };
    });
  });
}

// ---------------------------------------------------------------------------
// An idea

/** The last day each recipe was made, or is to be. */
export function lastMade(meals: readonly AlvObject[], recipeOf: ReadonlyMap<Id, Id>): Map<Id, string> {
  const out = new Map<Id, string>();
  for (const m of meals) {
    const recipe = recipeOf.get(m.id);
    const day = recipe && slotOf(m)?.day;
    if (day && day > (out.get(recipe) ?? '')) out.set(recipe, day);
  }
  return out;
}

export interface Idea {
  page: AlvObject;
  /** null: never on the menu. */
  last: string | null;
}

/** Fewer days than this, one still remembers it. */
export const RECENT_DAYS = 21;

/**
 * Recipes to think of again, one after the other: those of the last weeks, and
 * those to come, are left out unless there is nothing else; the longer ago, the
 * sooner. Not always in the same order, or it would be the same idea each week.
 */
export function ideasOf(pages: readonly AlvObject[], last: ReadonlyMap<Id, string>, tags: readonly string[], today: string, random: () => number): Idea[] {
  const all = pages.filter((p) => tags.every((t) => tagsOf(p).includes(t))).map((page): Idea => ({ page, last: last.get(page.id) ?? null }));
  const ago = (i: Idea) => (i.last ? daysBetween(i.last, today) : Infinity);
  // What was eaten the other day, if there is nothing else; what is on the menu already, last of all.
  const tiers = [all.filter((i) => ago(i) >= RECENT_DAYS), all.filter((i) => ago(i) > 0), all];
  const weight = (i: Idea) => (i.last ? Math.min(365, Math.max(1, daysBetween(i.last, today))) : 120);
  return tiers
    .find((t) => t.length > 0 || t === all)!
    .map((idea) => ({ idea, at: Math.max(random(), 1e-9) ** (1 / weight(idea)) }))
    .sort((a, b) => b.at - a.at)
    .map((x) => x.idea);
}

/** « il y a 3 semaines », « jamais au menu ». */
export function sinceMade(last: string | null, today: string): string {
  if (!last) return 'jamais au menu';
  const days = daysBetween(last, today);
  // A day of the week says enough for the seven that come.
  if (days < 0) return days === -1 ? 'au menu demain' : `au menu ${new Intl.DateTimeFormat('fr-FR', days > -7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }).format(dateOf(last)).replace(/^(?=\d)/, 'le ')}`;
  if (days === 0) return 'aujourd’hui';
  if (days < 7) return days === 1 ? 'hier' : `il y a ${days} jours`;
  if (days < 60) return `il y a ${Math.floor(days / 7)} semaine${days >= 14 ? 's' : ''}`;
  return days < 365 ? `il y a ${Math.floor(days / 30.5)} mois` : `il y a plus d’un an`;
}

/**
 * Begins the `object_id` of the rows of `view_items` that hold what one did to
 * a shopping list (shopping.ts): they are about a view, not about an object.
 */
export const SHOP = 'courses:';
export const isShopRow = (row: { object_id?: unknown }): boolean => typeof row.object_id === 'string' && row.object_id.startsWith(SHOP);

export const mondayOf = (d: Date): string => weekStart(dayOf(d));
