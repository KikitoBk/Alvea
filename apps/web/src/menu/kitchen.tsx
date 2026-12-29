import { KEPT_AT, SHEET_TYPE, dateOf, dayOf, isMeal, keptPlace, lastMade, recipesOf, sinceMade, thumbKey, thumbPath, type AlvObject, type Id, type Slot } from '@alvea/model';
import { cookbookOf, mainPicture, recipeOf, type Recipe } from '@alvea/model/kitchen';
import { Minus, Plus, UtensilsCrossed } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useBlob, useBlobUrl } from '../data/files';
import { useAllRelations } from '../data/hooks';
import { useHere } from '../data/places';

/** What the menu, the list and the choice of a meal share (decision 0057). Nothing here is stored: it is read from the pages and the meals. */

export interface Kitchen {
  /** Pages one cooks from, wherever they are; those of this alvéole first. */
  recipes: AlvObject[];
  /** The other pages of one's notebooks: found when one looks for them. */
  others: AlvObject[];
  /** Of every alvéole. */
  meals: AlvObject[];
  /** The page of each meal. It may be one that cannot be seen from here. */
  recipeOf: ReadonlyMap<Id, Id>;
  last: ReadonlyMap<Id, string>;
  page(id: Id): AlvObject | undefined;
  /** The page of a meal: 'none' when it has only a name, 'unseen' when it is not among those one can read. */
  cooks(meal: AlvObject): AlvObject | 'none' | 'unseen';
  /** Its own words, if it does not go by the name of its recipe. */
  ownTitle(meal: AlvObject): string;
}

export function useKitchen(spaceId: Id): Kitchen {
  const { places } = useHere();
  const relations = useAllRelations();
  return useMemo(() => {
    const all = [...places.objects.values()];
    const meals = all.filter(isMeal);
    const links = recipesOf(relations);
    const last = lastMade(meals, links);
    const { recipes, others } = cookbookOf(
      all.filter((o) => o.typeId === SHEET_TYPE),
      (p) => places.parents.get(p.id) ?? p.spaceId,
      (id) => last.has(id),
      (p) => p.spaceId === spaceId,
    );
    const page = (id: Id) => places.objects.get(id);
    const cooks: Kitchen['cooks'] = (meal) => {
      const id = links.get(meal.id);
      return id === undefined ? 'none' : (page(id) ?? 'unseen');
    };
    const ownTitle = (meal: AlvObject) => {
      const from = cooks(meal);
      return from !== 'none' && (meal.title === meal.properties.dish || (typeof from === 'object' && meal.title === from.title)) ? '' : meal.title;
    };
    return { recipes, others, meals, recipeOf: links, last, page, cooks, ownTitle };
  }, [places, relations, spaceId]);
}

export const readRecipe = (from: AlvObject | 'none' | 'unseen'): Recipe | 'none' | 'unseen' => (typeof from === 'object' ? recipeOf(from) : from);

/** Changing at midnight while the app stays open. */
export function useDay(): string {
  const [day, setDay] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const t = window.setInterval(() => setDay(dayOf(new Date())), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return day;
}

/** What a page looks like at a glance: its largest picture. Without one, nothing, or a fork and a knife. */
export function DishPicture({ page, className, bare = false }: { page: AlvObject; className: string; bare?: boolean }) {
  const picture = useMemo(() => mainPicture(page), [page]);
  const hash = picture?.hash ?? null;
  const place = hash ? keptPlace(page.properties[KEPT_AT], hash) : null;
  const url = useBlobUrl(useBlob(page.spaceId, hash && thumbKey(hash), { quiet: true, place: place && { ...place, path: thumbPath(hash!) } }).blob);
  if (!url && bare) return null;
  return (
    <span className={`dish-picture ${className}`} aria-hidden>
      {url ? <img src={url} alt="" draggable={false} decoding="async" style={{ objectPosition: `${(picture!.cx ?? 0.5) * 100}% ${(picture!.cy ?? 0.5) * 100}%` }} /> : <UtensilsCrossed size="38%" strokeWidth={1.6} />}
    </span>
  );
}

export const since = (kitchen: Pick<Kitchen, 'last'>, page: AlvObject, today: string) => sinceMade(kitchen.last.get(page.id) ?? null, today);

/** « Lundi 28 décembre, soir ». */
export const saySlot = ({ day, time }: Slot, options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => `${sayDay(day, options)}, ${time === 'noon' ? 'midi' : 'soir'}`;
export const sayDay = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', options).format(dateOf(day));
export const capital = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1);

/** For how many: one less, one more. null is not known yet: the first tap says `start`. */
export function People({ label, value, start = 4, onChange }: { label: string; value: number | null; start?: number; onChange(value: number): void }) {
  // Two quick taps are two: what is written comes back a moment later.
  const [asked, setAsked] = useState<number | null>(null);
  useEffect(() => {
    if (asked === null) return;
    if (asked === value) return setAsked(null);
    const t = window.setTimeout(() => setAsked(null), 2000);
    return () => window.clearTimeout(t);
  }, [asked, value]);
  const now = asked ?? value;
  const ask = (n: number) => {
    setAsked(n);
    onChange(n);
  };
  const button = 'grid size-10 place-items-center rounded-full text-ink-muted transition-colors enabled:hover:bg-ink/[0.08] enabled:hover:text-ink disabled:opacity-30';
  return (
    <span role="group" aria-label={label} className="inline-flex shrink-0 items-center rounded-full bg-well p-0.5">
      <button type="button" aria-label="Une personne de moins" disabled={now !== null && now <= 1} onClick={() => ask(now === null ? start : Math.max(1, Math.ceil(now) - 1))} className={button}>
        <Minus size={16} />
      </button>
      <output className="font-display min-w-7 text-center text-[19px] leading-none font-bold tabular-nums">{now ?? '?'}</output>
      <button type="button" aria-label="Une personne de plus" onClick={() => ask(now === null ? start : Math.floor(now) + 1)} className={button}>
        <Plus size={16} />
      </button>
    </span>
  );
}

export const personnes = (n: number) => `${n.toLocaleString('fr')} personne${n >= 2 ? 's' : ''}`;
