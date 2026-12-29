import { DndContext, DragOverlay, MouseSensor, pointerWithin, TouchSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { addDays, copyWeek, isMeal, menuOf, mondayOf, readSlot, usualPeople, weeksOf, dateOf, type AlvObject, type Id, type Slot, type Space, type ViewDef } from '@alvea/model';
import { recipeOf } from '@alvea/model/kitchen';
import { ChevronLeft, ChevronRight, CopyPlus, NotebookText, ShoppingBasket, Utensils } from 'lucide-react';
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLetGo } from '../components/Carry';
import { Menu } from '../components/Menu';
import { say } from '../data/acts';
import { useDb, type TypeIndex } from '../data/hooks';
import { addMeals } from '../data/repo';
import { release, take } from '../state/carry';
import { useMenu, type MenuFace } from '../state/menu';
import { useUi } from '../state/ui';
import { Courses } from './Courses';
import { sayDay, useDay, useKitchen } from './kitchen';
import { Shelf } from './Shelf';
import { MealFace, moveMeal, Week, type Laid } from './Week';
import './menu.css';

const Ingredients = lazy(() => import('./Ingredients'));

const FACES: Array<[MenuFace, string, typeof Utensils]> = [
  ['menu', 'Menu', Utensils],
  ['courses', 'Courses', ShoppingBasket],
];
const SHELF_KEY = 'alvea.menu.shelf';
/** Wide enough for a column a day, for noon and the evening side by side, for the recipes beside. */
const COLUMNS = 760;
const ROWS = 430;
const SHELF = { room: 700, width: 262 };
/** Held upright, a tablet has the room for them under the week. */
const LYING = { width: 560, height: 880 };

/** « 28 décembre – 3 janvier ». */
function sayWeek(monday: string, month: 'long' | 'short'): string {
  const sunday = addDays(monday, 6);
  const same = monday.slice(0, 7) === sunday.slice(0, 7);
  return `${same ? dateOf(monday).getDate() : sayDay(monday, { day: 'numeric', month })} – ${sayDay(sunday, { day: 'numeric', month })}`;
}

function useBox(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox((b) => (b.width === el.clientWidth && b.height === el.clientHeight ? b : { width: el.clientWidth, height: el.clientHeight }));
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref]);
  return box;
}

/**
 * What one eats this week, and what to buy for it (decision 0057). A meal is an
 * object with a date, and its recipe a page of a notebook: the view holds only
 * what one did to the list.
 */
export default function MenuView({ view, objects, types, spaces, spaceId: given }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaces: Map<string, Space>; spaceId: Id | null }) {
  const db = useDb();
  const today = useDay();
  const spaceId = view.spaceId ?? given ?? '';
  const placeId = view.config.place ?? null;
  const kitchen = useKitchen(spaceId);
  const meals = useMemo(() => objects.filter(isMeal), [objects]);
  const face = useMenu((s) => s.faces[view.id] ?? 'menu');
  const now = mondayOf(dateOf(today));
  const monday = useMenu((s) => s.weeks[view.id]) ?? now;
  const { setFace, setWeek } = useMenu.getState();
  const week = useMemo(() => menuOf(meals, monday), [meals, monday]);
  const past = useMemo(() => weeksOf(meals, monday).slice(0, 12), [meals, monday]);
  const [writing, setWriting] = useState<Id | null>(null);
  const [held, setHeld] = useState<{ meal?: AlvObject; page?: AlvObject } | null>(null);

  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useBox(box);
  const [shelf, setShelf] = useState(() => localStorage.getItem(SHELF_KEY) !== 'closed');
  const openShelf = (on: boolean) => {
    setShelf(on);
    localStorage.setItem(SHELF_KEY, on ? 'open' : 'closed');
  };
  const lying = width < SHELF.room && width >= LYING.width && height >= LYING.height;
  const canShelf = width >= SHELF.room || lying;
  const room = width - (canShelf && !lying && shelf ? SHELF.width : 0);
  const laid: Laid = room >= COLUMNS ? 'columns' : room >= ROWS ? 'rows' : 'stack';

  const type = types.byKey.get('meal');
  const put = (page: AlvObject, slot: Slot) => {
    if (!type) return;
    const people = usualPeople(meals) ?? recipeOf(page).serves;
    void addMeals(db, { spaceId, placeId, type }, [{ title: '', recipe: page, properties: { date: slot.day, moment: slot.time, ...(people ? { people } : {}) } }]);
  };
  const copy = (from: string) => {
    if (!type) return;
    const drafts = copyWeek(meals, from, monday, kitchen.recipeOf, kitchen.ownTitle);
    if (drafts.length === 0) return say('Il y a déjà quelque chose à chacun de ces repas.');
    const made = drafts.map(({ recipeId, title, properties }) => ({ title, properties, ...(recipeId ? { recipe: { id: recipeId, title: kitchen.page(recipeId)?.title ?? String(properties.dish ?? '') } } : {}) }));
    void addMeals(db, { spaceId, placeId, type }, made, `copie de la semaine du ${sayDay(from, { day: 'numeric', month: 'long' })}`).then(() => say(`${made.length} repas repris de la semaine du ${sayDay(from, { day: 'numeric', month: 'long' })}.`, 'undo'));
  };

  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }));
  const letGo = useLetGo();
  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    const what = active.data.current as { meal?: AlvObject; page?: AlvObject };
    setHeld(what);
    // A recipe goes on the menu, its page stays where it is.
    if (what.meal) take({ id: what.meal.id, name: what.meal.title || 'Repas' }, activatorEvent);
    else if (!(activatorEvent instanceof MouseEvent)) navigator.vibrate?.(12);
  };
  const onDragEnd = ({ over }: DragEndEvent) => {
    const what = held;
    setHeld(null);
    if (what?.meal && letGo()) return;
    const slot = over && readSlot(String(over.id));
    if (!slot || !what) return;
    if (what.meal) void moveMeal(db, what.meal, slot, types);
    else if (what.page) put(what.page, slot);
  };

  const written = writing ? kitchen.page(writing) : undefined;
  const narrow = laid === 'stack' && !canShelf;
  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => (setHeld(null), void release())}>
      <div ref={box} className="mx-auto flex h-full max-w-[1480px] flex-col" data-testid="menu-view" data-face={face} data-week={monday}>
        <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-2.5 pb-3">
          <h2 aria-live="polite" className="font-display mr-auto min-w-0 truncate text-[28px] leading-none font-bold tracking-[-0.02em] max-md:text-[22px]">
            {sayWeek(monday, narrow ? 'short' : 'long')}
          </h2>
          <div className="flex shrink-0 items-center rounded-xl bg-well p-0.5">
            <Step label="Semaine d’avant" onClick={() => setWeek(view.id, addDays(monday, -7))}>
              <ChevronLeft size={17} />
            </Step>
            <button type="button" aria-label="Cette semaine" disabled={monday === now} onClick={() => setWeek(view.id, now)} className="h-9 rounded-lg px-2.5 text-[13.5px] font-medium text-ink-muted transition-colors enabled:hover:bg-ink/[0.07] enabled:hover:text-ink disabled:opacity-60">
              {narrow ? 'Auj.' : 'Cette semaine'}
            </button>
            <Step label="Semaine d’après" onClick={() => setWeek(view.id, addDays(monday, 7))}>
              <ChevronRight size={17} />
            </Step>
          </div>
          <div className="flex items-center gap-2 max-md:w-full">
            <div role="radiogroup" aria-label="Montrer" className="flex rounded-xl bg-well p-0.5 max-md:flex-1">
              {FACES.map(([key, label, Icon]) => (
                <button key={key} type="button" role="radio" aria-checked={face === key} onClick={() => setFace(view.id, key)} className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-[14px] font-medium transition-colors max-md:flex-1 ${face === key ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>
            {past.length > 0 && face === 'menu' && (
              <Menu
                label="Reprendre une semaine"
                align="right"
                width={340}
                buttonClass="flex h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink"
                button={() => (
                  <>
                    <CopyPlus size={16} /> <span className="max-md:sr-only">Reprendre une semaine</span>
                  </>
                )}
              >
                {(close) => (
                  <>
                    <p className="px-2.5 pt-1 pb-1.5 text-[13px] text-ink-muted">Ses repas, là où il n’y a encore rien</p>
                    {past.map((w) => (
                      <button
                        key={w.monday}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          close();
                          copy(w.monday);
                        }}
                        className="block w-full rounded-xl px-2.5 py-2 text-left outline-none hover:bg-ink/[0.07] focus-visible:bg-ink/[0.1]"
                      >
                        <span className="block font-medium">{sayWeek(w.monday, 'long')}</span>
                        <span className="line-clamp-2 text-[13px] leading-snug text-ink-muted">{w.titles.map((t) => t || 'Sans titre').join(', ')}</span>
                      </button>
                    ))}
                  </>
                )}
              </Menu>
            )}
            {canShelf && face === 'menu' && (
              <button type="button" aria-pressed={shelf} onClick={() => openShelf(!shelf)} className={`flex h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] font-medium transition-colors ${shelf ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'}`}>
                <NotebookText size={16} /> Recettes
              </button>
            )}
          </div>
        </header>

        <div className={`flex min-h-0 flex-1 gap-4 ${lying ? 'flex-col' : ''}`}>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
            {width === 0 ? null : face === 'courses' ? (
              <Courses key={monday} view={view} meals={meals} monday={monday} kitchen={kitchen} types={types} spaces={spaces} onIngredients={(p) => setWriting(p.id)} />
            ) : (
              <Week laid={laid} monday={monday} today={today} meals={week} kitchen={kitchen} types={types} onAdd={(slot) => useUi.getState().setMealDialog({ spaceId, placeId, slot })} onIngredients={(p) => setWriting(p.id)} />
            )}
          </div>
          {face === 'menu' && canShelf && shelf && <Shelf lying={lying} kitchen={kitchen} today={today} spaceId={spaceId} onClose={() => openShelf(false)} />}
        </div>
      </div>
      {written && (
        <Suspense fallback={null}>
          <Ingredients page={written} types={types} onClose={() => setWriting(null)} />
        </Suspense>
      )}
      {createPortal(
        <DragOverlay className="in-hand" dropAnimation={null} zIndex={70}>
          {held && <MealFace meal={held.meal ?? { ...held.page!, properties: {} }} from={held.meal ? kitchen.cooks(held.meal) : held.page!} className="is-held" />}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

function Step({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid size-9 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
      {children}
    </button>
  );
}
