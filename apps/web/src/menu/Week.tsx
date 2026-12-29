import { useDraggable, useDroppable } from '@dnd-kit/core';
import { MEAL_TIMES, atSlot, daysFrom, peopleOf, slotKey, slotOf, type AlvObject, type MealTime, type Slot } from '@alvea/model';
import { factorOf, SERVES } from '@alvea/model/kitchen';
import { BookOpen, ListPlus, Plus, Replace, Trash, Users } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { MenuItem, Popover } from '../components/Menu';
import { useDb, type TypeIndex } from '../data/hooks';
import { deleteObject, patchObject } from '../data/repo';
import { say } from '../data/acts';
import { useUi } from '../state/ui';
import { capital, DishPicture, People, personnes, readRecipe, sayDay, saySlot, type Kitchen } from './kitchen';
import { Times } from './MealDialog';

/** How a week is laid: a column a day, a line a day, or a day under the other. */
export type Laid = 'columns' | 'rows' | 'stack';

export interface WeekProps {
  monday: string;
  today: string;
  laid: Laid;
  meals: ReadonlyMap<string, AlvObject[]>;
  kitchen: Kitchen;
  types: TypeIndex;
  onAdd(slot: Slot): void;
  /** To write what a recipe asks for, when its page does not say. */
  onIngredients(page: AlvObject): void;
}

export function Week({ laid, ...props }: WeekProps) {
  const { monday, today } = props;
  // One day under the other: the week opens on the one that matters.
  const now = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // It answers with a promise in newer browsers: nothing for React to call when leaving.
    now.current?.scrollIntoView({ block: 'start' });
  }, [monday, laid]);
  const days = daysFrom(monday, 7);
  const slots = (day: string) => MEAL_TIMES.map(({ key }) => <SlotBox key={key} slot={{ day, time: key }} laid={laid} {...props} />);
  if (laid === 'columns')
    return (
      <div className="menu-week" data-laid={laid} data-testid="menu-week">
        <span aria-hidden />
        {days.map((day) => (
          <DayName key={day} day={day} today={day === today} />
        ))}
        {MEAL_TIMES.map(({ key, label }) => [
          <h3 key={key} className="menu-time self-start pt-3 text-[13px] font-medium text-ink-faint">
            {label}
          </h3>,
          ...days.map((day) => <SlotBox key={`${day} ${key}`} slot={{ day, time: key }} laid={laid} {...props} />),
        ])}
      </div>
    );
  return (
    <div className="menu-week" data-laid={laid} data-testid="menu-week">
      {days.map((day) => (
        <section key={day} ref={day === today ? now : undefined} aria-label={capital(sayDay(day, { weekday: 'long', day: 'numeric' }))} className="menu-day">
          <DayName day={day} today={day === today} />
          {slots(day)}
        </section>
      ))}
    </div>
  );
}

function DayName({ day, today }: { day: string; today: boolean }) {
  return (
    <h3 className="menu-day-name" data-today={today || undefined}>
      <span className="first-letter:uppercase">{sayDay(day, { weekday: 'long' })}</span>
      <span className="font-display menu-day-number">{Number(day.slice(8))}</span>
    </h3>
  );
}

const TIME: Record<MealTime, string> = { noon: 'Midi', evening: 'Soir' };

function SlotBox({ slot, laid, meals, ...props }: { slot: Slot; laid: Laid } & Omit<WeekProps, 'laid'>) {
  const key = slotKey(slot);
  const { setNodeRef, isOver } = useDroppable({ id: key });
  const here = meals.get(key) ?? [];
  const past = slot.day < props.today;
  return (
    <div ref={setNodeRef} role="group" aria-label={capital(saySlot(slot))} data-testid="slot" data-slot={key} data-over={isOver || undefined} data-past={past || undefined} className="menu-slot">
      {laid !== 'columns' && <span className="menu-slot-time">{TIME[slot.time]}</span>}
      <div className="menu-slot-meals">
        {here.map((meal) => (
          <Meal key={meal.id} meal={meal} slot={slot} {...props} meals={meals} />
        ))}
      </div>
      <button type="button" onClick={() => props.onAdd(slot)} aria-label={`Ajouter un repas : ${saySlot(slot)}`} data-empty={here.length === 0 || undefined} className="menu-add">
        <Plus size={here.length === 0 ? 18 : 15} />
      </button>
    </div>
  );
}

/** What is written on a meal, on the menu and in the hand. */
export function MealFace({ meal, from, className = '' }: { meal: AlvObject; from: AlvObject | 'none' | 'unseen'; className?: string }) {
  const people = peopleOf(meal);
  return (
    <span className={`menu-meal ${typeof from === 'object' ? '' : 'is-plain'} ${className}`}>
      {typeof from === 'object' && <DishPicture page={from} bare className="menu-meal-picture" />}
      <span className="menu-meal-words">
        <span className="line-clamp-3 leading-snug font-medium [overflow-wrap:anywhere]">{meal.title || 'Sans titre'}</span>
        {people !== null && (
          <span className="flex items-center gap-1 text-[12px] text-ink-muted tabular-nums">
            <Users size={12} /> {people}
          </span>
        )}
      </span>
    </span>
  );
}

function Meal({ meal, slot, ...props }: { meal: AlvObject; slot: Slot } & Omit<WeekProps, 'laid'>) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: meal.id, data: { meal } });
  const from = props.kitchen.cooks(meal);
  // The keyboard opens it, and moves it from there.
  const { role: _role, tabIndex: _tab, ...said } = attributes;
  return (
    <div ref={setNodeRef} {...said} {...listeners} data-object={meal.id} data-testid="meal" className={`touch-manipulation select-none [-webkit-touch-callout:none] ${isDragging ? 'opacity-30' : ''}`}>
      <Popover label={meal.title || 'Repas'} buttonLabel={`${meal.title || 'Sans titre'}, ${saySlot(slot)}`} buttonClass="block w-full rounded-[14px] text-left" width={330} button={<MealFace meal={meal} from={from} />}>
        {(close) => <MealPanel meal={meal} slot={slot} from={from} close={close} {...props} />}
      </Popover>
    </div>
  );
}

function MealPanel({ meal, slot, from, close, types, monday, onIngredients }: { meal: AlvObject; slot: Slot; from: AlvObject | 'none' | 'unseen'; close(): void } & Omit<WeekProps, 'laid'>) {
  const db = useDb();
  const type = types.of(meal);
  const recipe = readRecipe(from);
  const page = typeof from === 'object' ? from : null;
  const people = peopleOf(meal);
  const by = factorOf({ mealId: meal.id, title: meal.title, day: slot.day, people, recipe });
  const run = (action: () => void) => () => {
    close();
    action();
  };
  const move = (to: Slot) => {
    close();
    void moveMeal(db, meal, to, types);
  };
  const days = daysFrom(monday, 14);
  return (
    <div data-testid="meal-panel">
      {page && <DishPicture page={page} bare className="h-32 w-full rounded-t-[22px]" />}
      <div className="p-4 pb-2">
        <p className="font-display text-[21px] leading-tight font-bold [overflow-wrap:anywhere]">{meal.title || 'Sans titre'}</p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span>Nous sommes</span>
          <People label="Nombre de personnes" value={people} start={typeof recipe === 'object' ? (recipe.serves ?? 4) : 4} onChange={(n) => void patchObject(db, meal.id, { properties: { people: n } }, type)} />
        </div>
        {typeof recipe === 'object' && page && (
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <span className="min-w-0">
              La recette est pour
              {recipe.said && recipe.serves !== recipe.said.count && <span className="block text-[12.5px] text-ink-faint">la page dit « {recipe.said.said} »</span>}
            </span>
            <People label="Pour combien est la recette" value={recipe.serves} onChange={(n) => void patchObject(db, page.id, { properties: { [SERVES]: n === recipe.said?.count ? null : n } }, types.of(page))} />
          </div>
        )}
        {typeof recipe === 'object' && (
          <p className="mt-2 text-[13px] leading-snug text-ink-muted">
            {recipe.lines.length === 0
              ? 'Ses ingrédients ne sont écrits nulle part.'
              : recipe.serves === null
                ? 'La page ne dit pas pour combien elle est : ses quantités iront telles quelles dans les courses.'
                : people !== null && by !== 1
                  ? `Dans les courses, ses quantités sont pour ${personnes(people)}.`
                  : null}
          </p>
        )}
        {from === 'unseen' && <p className="mt-2 text-[13px] leading-snug text-ink-muted">Sa recette est une page que tu ne peux pas lire ici : elle est dans une alvéole où tu n’es pas, ou à la corbeille.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-1 pb-3">
        <select aria-label="Jour" value={slot.day} onChange={(e) => move({ ...slot, day: e.target.value })} className="h-10 min-w-0 flex-1 rounded-xl bg-field px-3 ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber">
          {days.map((day) => (
            <option key={day} value={day}>
              {capital(sayDay(day, { weekday: 'long', day: 'numeric', month: 'short' }))}
            </option>
          ))}
        </select>
        <Times time={slot.time} onChange={(time) => move({ ...slot, time })} />
      </div>
      <div className="border-t border-line p-2">
        {page && (
          <MenuItem icon={<BookOpen size={16} />} onClick={run(() => useUi.getState().openPage(page.id, page.spaceId))}>
            Ouvrir la recette
          </MenuItem>
        )}
        {page && typeof recipe === 'object' && recipe.from !== 'page' && (
          <MenuItem icon={<ListPlus size={16} />} onClick={run(() => onIngredients(page))}>
            {recipe.from ? 'Changer ses ingrédients' : 'Écrire ses ingrédients'}
          </MenuItem>
        )}
        <MenuItem icon={<Replace size={16} />} onClick={run(() => useUi.getState().setMealDialog({ spaceId: meal.spaceId, slot, change: meal.id }))}>
          Manger autre chose
        </MenuItem>
        <MenuItem icon={<Trash size={16} />} onClick={run(() => void deleteObject(db, meal.id).then(() => say(`« ${meal.title || 'Sans titre'} » n’est plus au menu.`, 'undo')))}>
          Retirer du menu
        </MenuItem>
      </div>
    </div>
  );
}

export async function moveMeal(db: Parameters<typeof patchObject>[0], meal: AlvObject, to: Slot, types: TypeIndex): Promise<void> {
  const at = slotOf(meal);
  if (at && slotKey(at) === slotKey(to)) return;
  await patchObject(db, meal.id, { properties: atSlot(meal.properties, to) }, types.of(meal));
  say(`« ${meal.title || 'Sans titre'} » : ${saySlot(to, { weekday: 'long' })}.`, 'undo');
}

