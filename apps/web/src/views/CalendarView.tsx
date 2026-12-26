import { DndContext, DragOverlay, MouseSensor, pointerWithin, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import {
  addDays,
  addMonths,
  canMove,
  calendarItems,
  dateFields,
  dateOf,
  dayOf,
  daysBetween,
  daysFrom,
  fitReminders,
  formatTime,
  formatWhen,
  isFromGoogle,
  layoutDay,
  layoutRow,
  mainDateKey,
  momentOf,
  monthWeeks,
  moveToDay,
  moveToMoment,
  parseWhen,
  remindersOf,
  weekStart,
  withReminders,
  type AlvObject,
  type CalendarItem,
  type ObjectType,
  type PropertyValues,
  type Space,
  type ViewDef,
} from '@alvea/model';
import { Bell, CalendarPlus, CalendarSync, CalendarX2, ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Menu, MenuItem, Popover } from '../components/Menu';
import { TypeIcon, typeColor } from '../components/ui';
import { saveCalendar } from '../components/WhenField';
import { useDb, type TypeIndex } from '../data/hooks';
import { patchObject } from '../data/repo';
import { useNarrow } from '../components/narrow';
import { useLetGo } from '../components/Carry';
import { release, take } from '../state/carry';
import { useUi } from '../state/ui';
import { startsByName } from './useCreate';
import { defaultTypeFor, useViewObjects } from './viewModel';

type Mode = 'month' | 'week' | 'agenda';
const MODES: Array<[Mode, string]> = [
  ['month', 'Mois'],
  ['week', 'Semaine'],
  ['agenda', 'Liste'],
];

/** How each view is looked at, on this device: a phone and a screen do not suit the same one. */
const MODE_KEY = 'alvea.calendar';
function savedMode(viewId: string): Mode {
  try {
    const m = (JSON.parse(localStorage.getItem(MODE_KEY) ?? '{}') as Record<string, Mode>)[viewId];
    if (MODES.some(([k]) => k === m)) return m!;
  } catch {
    // The month, then.
  }
  return 'month';
}
function saveMode(viewId: string, mode: Mode) {
  try {
    localStorage.setItem(MODE_KEY, JSON.stringify({ ...(JSON.parse(localStorage.getItem(MODE_KEY) ?? '{}') as object), [viewId]: mode }));
  } catch {
    // Only for now.
  }
}

const say = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', options).format(dateOf(day));
/** Under a button, also when the keyboard pressed it. */
const at = (e: React.MouseEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { clientX: r.left, clientY: r.bottom };
};
const fullDay = (day: string) => say(day, { weekday: 'long', day: 'numeric', month: 'long' });

/** Today, changing at midnight while the app stays open. */
function useToday(): { today: string; minutes: number } {
  const read = () => {
    const d = new Date();
    return { today: dayOf(d), minutes: d.getHours() * 60 + d.getMinutes() };
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const t = window.setInterval(() => setNow(read()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

type Dragged = { kind: 'item'; item: CalendarItem; grabbed: string } | { kind: 'object'; object: AlvObject };

/**
 * Everything that has a date, on the day it has it (decision 0029). Moving a
 * thing changes its date; the view itself holds nothing.
 */
export function CalendarView({ view, objects, types, onCreate }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaces: Map<string, Space>; showSpace: boolean; onCreate: (properties?: PropertyValues, typeKey?: string, title?: string) => void }) {
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const { today, minutes } = useToday();
  const narrow = useNarrow();
  const [mode, setMode] = useState<Mode>(() => savedMode(view.id));
  const [anchor, setAnchor] = useState(today);
  const [tray, setTray] = useState(false);
  const [dragged, setDragged] = useState<Dragged | null>(null);

  const undated = useMemo(() => {
    const dated = new Set(calendarItems(rows, types.of).map((i) => i.object.id));
    return rows.filter((o) => !dated.has(o.id) && dateFields(types.of(o)).some((d) => !d.source));
  }, [rows, types]);

  const choose = (m: Mode) => {
    setMode(m);
    saveMode(view.id, m);
  };
  const width = narrow ? 3 : 7;
  const firstShown = mode === 'week' ? (narrow ? anchor : weekStart(anchor)) : anchor;
  // What happens again is there each time it does, among the days one looks at.
  const [from, to] = useMemo(() => {
    if (mode === 'week') return [firstShown, addDays(firstShown, width - 1)];
    const weeks = monthWeeks(anchor);
    return [weeks[0]![0]!, weeks.at(-1)!.at(-1)!];
  }, [mode, anchor, firstShown, width]);
  const items = useMemo(() => calendarItems(rows, types.of, view.config.dates, { first: from, last: to }), [rows, types, view.config.dates, from, to]);
  // What came from Google is there already.
  const own = useMemo(() => rows.filter((o) => !isFromGoogle(o)), [rows]);
  const exported = () => calendarItems(own, types.of, view.config.dates, { first: addDays(today, -30), last: addDays(today, 365) });
  const go = (by: number) => setAnchor(mode === 'week' ? addDays(anchor, by * width) : addMonths(narrow && mode === 'month' ? anchor : `${anchor.slice(0, 7)}-01`, by));

  // What one makes from here: what the view is about, else an event.
  const typed = (view.query.typeKeys?.length ?? 0) > 0;
  const made = typed ? defaultTypeFor(view, types) : types.byKey.get('event');
  /** The day one clicked, and where: what one makes there starts by its name (decision 0053). */
  const [naming, setNaming] = useState<{ value: string; x: number; y: number } | null>(null);
  const write = (value: string, title?: string, kind = typed ? undefined : 'event') => onCreate({ [mainDateKey(kind ? types.byKey.get(kind) : made)]: value }, kind, title);
  const create: Add = (value, e) => (typed && !startsByName(view, types) ? write(value) : setNaming({ value, x: e.clientX, y: e.clientY }));

  const move = (object: AlvObject, key: string, value: string) => {
    const before = parseWhen(object.properties[key]);
    const after = parseWhen(value);
    const properties: PropertyValues = { [key]: value };
    const own = remindersOf(object.properties).filter((r) => r.field === key);
    if (own.length > 0 && before && after && before.allDay !== after.allDay) properties.reminders = withReminders(object.properties, key, fitReminders(own.map((r) => r.minutes), after.allDay));
    void patchObject(db, object.id, { properties }, types.of(object));
  };
  const letGo = useLetGo();
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const what = dragged;
    setDragged(null);
    if (letGo() || !what || !over) return;
    const [zone, day] = String(over.id).split(' ') as [string, string];
    const object = what.kind === 'item' ? what.item.object : what.object;
    const key = what.kind === 'item' ? what.item.def.key : mainDateKey(types.of(object));
    const value = what.kind === 'item' ? what.item.value : null;
    if (zone === 'hours') {
      const box = document.querySelector(`[data-hours="${day}"]`)?.getBoundingClientRect();
      const top = active.rect.current.translated?.top;
      if (!box || top === undefined) return;
      const quarter = Math.max(0, Math.min(95, Math.round((top - box.top) / (HOUR / 4))));
      const start = dateOf(day);
      start.setMinutes(quarter * 15);
      return move(object, key, moveToMoment(value, start));
    }
    if (what.kind === 'object') return move(object, key, day);
    const to = addDays(what.item.first, daysBetween(what.grabbed, day));
    // On the row of whole days, a time is dropped.
    const next = zone === 'whole' && !what.item.allDay ? day : moveToDay(what.item.value, to);
    if (next !== what.item.value) move(object, key, next);
  };
  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    const data = active.data.current as { item?: CalendarItem; object?: AlvObject; days?: string[]; node?: () => HTMLElement | null };
    const moving = data.object ?? data.item!.object;
    if (canMove(moving)) take({ id: moving.id, name: moving.title }, activatorEvent);
    if (data.object) return setDragged({ kind: 'object', object: data.object });
    // A long bar is held by one of its days: that one lands where it is dropped.
    const box = data.node?.()?.getBoundingClientRect();
    const x = activatorEvent instanceof MouseEvent ? activatorEvent.clientX : (activatorEvent as TouchEvent).touches[0]?.clientX;
    const days = data.days ?? [data.item!.first];
    const at = box && x !== undefined ? Math.floor(((x - box.left) / box.width) * days.length) : 0;
    setDragged({ kind: 'item', item: data.item!, grabbed: days[Math.max(0, Math.min(days.length - 1, at))]! });
  };
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }));

  const last = addDays(firstShown, width - 1);
  const title =
    mode !== 'week'
      ? say(anchor, { month: 'long', year: 'numeric' })
      : `${firstShown.slice(0, 7) === last.slice(0, 7) ? dateOf(firstShown).getDate() : say(firstShown, { day: 'numeric', month: narrow ? 'short' : 'long' })} – ${say(last, { day: 'numeric', month: narrow ? 'short' : 'long', year: narrow ? undefined : 'numeric' })}`;

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => (setDragged(null), void release())}>
      <div className="mx-auto flex h-full max-w-[1480px] flex-col" data-testid="calendar-view" data-mode={mode}>
        <header className="flex flex-wrap items-center gap-x-2 gap-y-2 pb-3">
          <h2 className="font-display mr-auto min-w-0 truncate text-[28px] leading-none font-bold tracking-[-0.02em] first-letter:uppercase max-md:text-[21px]" aria-live="polite">
            {title}
          </h2>
          {undated.length > 0 && !narrow && (
            <button type="button" aria-expanded={tray} onClick={() => setTray(!tray)} className={`flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13.5px] transition-colors ${tray ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'}`}>
              <CalendarX2 size={15} /> Sans date <span className="tabular-nums opacity-70">{undated.length}</span>
            </button>
          )}
          <Menu
            label="Autres agendas"
            align="right"
            width={290}
            buttonClass="grid size-9 place-items-center rounded-xl text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink max-md:order-3 max-md:ml-auto"
            button={() => <CalendarPlus size={16} />}
          >
            {(close) => {
              const run = (action: () => void) => () => {
                close();
                action();
              };
              return (
                <>
                  <MenuItem icon={<CalendarSync size={16} />} onClick={run(() => useUi.getState().setAccountsOpen(true))}>
                    Montrer Google Agenda ici
                  </MenuItem>
                  {exported().length > 0 && (
                    <MenuItem icon={<Download size={16} />} hint=".ics" onClick={run(() => void saveCalendar(exported(), view.name))}>
                      Exporter ces dates
                    </MenuItem>
                  )}
                </>
              );
            }}
          </Menu>
          <div className="flex shrink-0 items-center rounded-xl bg-well p-0.5 max-md:order-1">
            <Step label="Avant" onClick={() => go(-1)}>
              <ChevronLeft size={17} />
            </Step>
            <button type="button" onClick={() => setAnchor(today)} className="h-8 rounded-lg px-2.5 text-[13.5px] font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
              Aujourd’hui
            </button>
            <Step label="Après" onClick={() => go(1)}>
              <ChevronRight size={17} />
            </Step>
          </div>
          <div role="radiogroup" aria-label="Montrer" className="flex rounded-xl bg-well p-0.5 max-md:order-2">
            {MODES.map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => choose(m)} className={`h-8 rounded-lg px-2.5 text-[13.5px] font-medium transition-colors ${mode === m ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
                {label}
              </button>
            ))}
          </div>
        </header>

        <div className="flex min-h-0 flex-1 gap-3">
          {tray && !narrow && undated.length > 0 && <Undated objects={undated} types={types} />}
          <div className="min-w-0 flex-1">
            {mode === 'agenda' ? (
              <Agenda items={items} month={anchor.slice(0, 7)} today={today} onCreate={create} />
            ) : mode === 'week' ? (
              <Hours key={width} items={items} days={daysFrom(firstShown, width)} today={today} minutes={minutes} onCreate={create} />
            ) : narrow ? (
              <SmallMonth items={items} anchor={anchor} today={today} onPick={setAnchor} onCreate={create} />
            ) : (
              <Month items={items} anchor={anchor} today={today} onCreate={create} />
            )}
          </div>
        </div>
      </div>
      {naming && (
        <NameIt
          key={naming.value}
          {...naming}
          kinds={typed ? [] : ['event', 'task'].flatMap((k) => types.byKey.get(k) ?? [])}
          onAdd={(title, kind) => {
            setNaming(null);
            write(naming.value, title, kind);
          }}
          onClose={() => setNaming(null)}
        />
      )}
      {createPortal(
        <DragOverlay className="in-hand" dropAnimation={null} zIndex={70}>
          {dragged && (
            <span className="calendar-chip is-floating flex h-[26px] w-48 items-center gap-1.5 truncate rounded-lg px-2 text-[13px] font-medium" style={{ '--chip': typeColor(types.of(dragged.kind === 'item' ? dragged.item.object : dragged.object)) } as React.CSSProperties}>
              {(dragged.kind === 'item' ? dragged.item.object : dragged.object).title || 'Sans titre'}
            </span>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

/** Adds at a day, or an hour; the event says where one pointed. */
type Add = (value: string, at: { clientX: number; clientY: number }) => void;

/** A name, where one clicked. */
function NameIt({ value, x, y, kinds, onAdd, onClose }: { value: string; x: number; y: number; kinds: ObjectType[]; onAdd(title: string, kind?: string): void; onClose(): void }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState(kinds[0]?.key);
  const box = useRef<HTMLFormElement>(null);
  const latest = useRef({ title, kind, onAdd, onClose });
  latest.current = { title, kind, onAdd, onClose };
  useEffect(() => {
    // What one wrote is kept, as in any line one leaves.
    const onDown = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      const now = latest.current;
      if (now.title.trim()) now.onAdd(now.title.trim(), now.kind);
      else now.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      latest.current.onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  const when = parseWhen(value)!;
  const width = Math.min(304, window.innerWidth - 24);
  const up = y > window.innerHeight * 0.62;
  return createPortal(
    <form
      ref={box}
      role="dialog"
      aria-label="Ajouter au calendrier"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onAdd(title.trim(), kind);
      }}
      className="glass-strong animate-pop fixed z-40 rounded-[22px] p-3"
      style={{ width, left: Math.max(12, Math.min(x - 24, window.innerWidth - width - 12)), ...(up ? { bottom: window.innerHeight - y + 10 } : { top: y + 10 }) }}
    >
      <p className="mb-2 px-1 text-[13px] text-ink-muted first-letter:uppercase">{when.allDay ? fullDay(value) : formatWhen(value)}</p>
      <div className="flex gap-1.5">
        <input autoFocus aria-label="Nom" placeholder="Un nom, puis Entrée" value={title} onChange={(e) => setTitle(e.target.value)} className="h-10 min-w-0 flex-1 rounded-xl bg-field px-3 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber" />
        <button type="submit" aria-label="Ajouter" disabled={!title.trim()} className="btn-amber grid size-10 shrink-0 place-items-center rounded-xl disabled:opacity-50">
          <Plus size={17} />
        </button>
      </div>
      {kinds.length > 1 && (
        <div role="radiogroup" aria-label="Sorte" className="mt-2 flex gap-1.5">
          {kinds.map((t) => (
            <button key={t.key} type="button" role="radio" aria-checked={kind === t.key} onClick={() => setKind(t.key)} className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] ring-1 ring-inset transition-colors ${kind === t.key ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}>
              <TypeIcon name={t.icon} size={13} /> {t.name}
            </button>
          ))}
        </div>
      )}
    </form>,
    document.body,
  );
}

function Step({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// One thing

const caption = (i: CalendarItem) => (i.def.key === 'release' && typeof i.object.properties.release_label === 'string' ? i.object.properties.release_label : i.def.key !== 'date' && !['due'].includes(i.def.key) ? i.def.label : '');
const name = (i: CalendarItem) => i.title || i.object.title || i.type?.name || 'Sans titre';

/** A thing on the grid: filled when it takes the day, a line with its hour otherwise. */
function Chip({ item, days, before = false, after = false, tall = false, className = '', style }: { item: CalendarItem; days: string[]; before?: boolean; after?: boolean; tall?: boolean; className?: string; style?: React.CSSProperties }) {
  const select = useUi((s) => s.select);
  const openPage = useUi((s) => s.openPage);
  const selected = useUi((s) => s.selectedId === item.object.id);
  const node = useRef<HTMLButtonElement | null>(null);
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: `${item.id} ${days[0]!}`, data: { item, days, node: () => node.current }, disabled: !item.movable });
  const solid = item.allDay || item.first !== item.last || tall;
  const hour = !item.allDay && !before ? formatTime(item.start) : null;
  const note = caption(item);
  const reminded = remindersOf(item.object.properties).some((r) => r.field === item.def.key);
  return (
    <button
      ref={(el) => {
        node.current = el;
        setNodeRef(el);
      }}
      // A release cannot be moved, but it opens like the rest: not « disabled ».
      {...(item.movable ? { ...listeners, ...attributes } : {})}
      type="button"
      data-testid="calendar-item"
      data-object={item.object.id}
      title={[name(item), note, hour].filter(Boolean).join(', ')}
      onClick={(e) => {
        e.stopPropagation();
        select(item.object.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        openPage(item.object.id);
      }}
      className={`calendar-chip ${solid ? 'is-solid' : ''} ${selected ? 'is-selected' : ''} ${item.done ? 'is-done' : ''} ${before ? 'rounded-l-none' : ''} ${after ? 'rounded-r-none' : ''} flex min-w-0 gap-1.5 overflow-hidden rounded-lg text-left ${tall ? 'flex-col items-start px-2 py-1' : 'items-center px-1.5'} ${isDragging ? 'opacity-30' : ''} ${className}`}
      style={{ ...style, '--chip': typeColor(item.type) } as React.CSSProperties}
    >
      {tall ? (
        <>
          <span className="line-clamp-3 text-[13px] leading-tight font-medium [overflow-wrap:anywhere]">{name(item)}</span>
          <span className="flex items-center gap-1 text-[12px] opacity-80">
            {hour}
            {reminded && <Bell size={10} />}
          </span>
        </>
      ) : (
        <>
          {!solid && <span className="size-2 shrink-0 rounded-full" style={{ background: 'var(--chip)' }} aria-hidden />}
          {solid && !before && item.type && <TypeIcon name={item.type.icon} size={12} className="shrink-0" />}
          {hour && <span className="shrink-0 text-[12px] tabular-nums opacity-75">{hour}</span>}
          <span className="truncate text-[13px] font-medium">{name(item)}</span>
          {note && <span className="truncate text-[12px] opacity-75">{note}</span>}
          {reminded && <Bell size={10} className="ml-auto shrink-0 opacity-70" aria-label="avec rappel" />}
        </>
      )}
    </button>
  );
}

function Undated({ objects, types }: { objects: AlvObject[]; types: TypeIndex }) {
  return (
    <aside aria-label="Sans date" className="flex w-[232px] shrink-0 flex-col rounded-[22px] bg-well p-2.5">
      <p className="px-1.5 pb-2 text-[13px] text-ink-muted">Glisse-les sur un jour.</p>
      <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {objects.slice(0, 200).map((o) => (
          <Loose key={o.id} object={o} types={types} />
        ))}
      </ul>
    </aside>
  );
}
function Loose({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const select = useUi((s) => s.select);
  const type = types.of(object);
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: `loose ${object.id}`, data: { object } });
  return (
    <li>
      <button ref={setNodeRef} {...listeners} {...attributes} type="button" data-testid="undated" data-object={object.id} onClick={() => select(object.id)} className={`flex w-full cursor-grab items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink/[0.07] ${isDragging ? 'opacity-30' : ''}`}>
        <span className="shrink-0" style={{ color: typeColor(type) }}>
          <TypeIcon name={type?.icon ?? 'box'} />
        </span>
        <span className="truncate text-[13.5px]">{object.title || 'Sans titre'}</span>
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// The month

const LINE = 25;
const HEAD = 32;

function DayNumber({ day, today, first = false }: { day: string; today: string; first?: boolean }) {
  const n = dateOf(day).getDate();
  return (
    <span className={`inline-grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13px] font-semibold tabular-nums ${day === today ? 'btn-amber' : ''}`}>
      {n}
      {first && n === 1 && day !== today && <span className="sr-only"> {say(day, { month: 'long' })}</span>}
    </span>
  );
}

function Month({ items, anchor, today, onCreate }: { items: CalendarItem[]; anchor: string; today: string; onCreate: Add }) {
  const weeks = useMemo(() => monthWeeks(anchor), [anchor]);
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setHeight(el.clientHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const lines = Math.max(1, Math.floor((height / weeks.length - HEAD - 4) / LINE));
  return (
    <div className="flex h-full flex-col">
      <div className="grid grid-cols-7 pb-1.5 text-[12.5px] text-ink-faint" aria-hidden>
        {weeks[0]!.map((d) => (
          <span key={d} className="px-2.5 first-letter:uppercase">
            {say(d, { weekday: 'long' })}
          </span>
        ))}
      </div>
      <div ref={box} className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-[22px] bg-well ring-1 ring-ink/10 ring-inset">
        {weeks.map((days) => (
          <WeekRow key={days[0]} days={days} items={items} month={anchor.slice(0, 7)} today={today} lines={lines} onCreate={onCreate} />
        ))}
      </div>
    </div>
  );
}

function WeekRow({ days, items, month, today, lines, onCreate }: { days: string[]; items: CalendarItem[]; month: string; today: string; lines: number; onCreate: Add }) {
  const bars = useMemo(() => layoutRow(items, days), [items, days]);
  return (
    <div className="relative grid min-h-0 flex-1 grid-cols-7 border-t border-line first:border-t-0">
      {days.map((day, i) => {
        const here = bars.filter((b) => b.from <= i && i < b.from + b.span);
        const deepest = Math.max(-1, ...here.map((b) => b.lane));
        // One line is kept to say how many more there are.
        const hidden = deepest >= lines ? here.filter((b) => b.lane >= lines - 1) : [];
        return (
          <DayCell key={day} day={day} faded={!day.startsWith(month)} today={today} onCreate={onCreate}>
            {hidden.length > 0 && (
              <div className="absolute inset-x-1 z-[2]" style={{ top: HEAD + (lines - 1) * LINE }}>
                <Popover
                  label={fullDay(day)}
                  buttonLabel={`${hidden.length} de plus, ${fullDay(day)}`}
                  width={300}
                  buttonClass="h-[22px] w-full truncate rounded-lg px-1.5 text-left text-[12.5px] font-medium text-ink-muted hover:bg-ink/[0.08] hover:text-ink"
                  button={`+ ${hidden.length}`}
                >
                  {() => (
                    <div className="flex flex-col gap-1 p-3">
                      <p className="px-1 pb-1 font-semibold first-letter:uppercase">{fullDay(day)}</p>
                      {here.map((b) => (
                        <Chip key={b.item.id} item={b.item} days={[day]} className="h-7 w-full shrink-0" />
                      ))}
                    </div>
                  )}
                </Popover>
              </div>
            )}
          </DayCell>
        );
      })}
      {bars
        .filter((b) => {
          if (b.lane < lines - 1) return true;
          if (b.lane >= lines) return false;
          // The last line, unless one of its days needs it for the count.
          return !bars.some((o) => o.lane >= lines && o.from < b.from + b.span && b.from < o.from + o.span);
        })
        .map((b) => (
          <Chip
            key={b.item.id}
            item={b.item}
            days={days.slice(b.from, b.from + b.span)}
            before={b.before}
            after={b.after}
            className="absolute z-[1] h-[22px]"
            style={{ top: HEAD + b.lane * LINE, left: `calc(${(b.from / 7) * 100}% + ${b.before ? 0 : 4}px)`, width: `calc(${(b.span / 7) * 100}% - ${(b.before ? 0 : 4) + (b.after ? 0 : 4)}px)` }}
          />
        ))}
    </div>
  );
}

function DayCell({ day, faded, today, onCreate, children }: { day: string; faded: boolean; today: string; onCreate: Add; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day ${day}` });
  return (
    <div
      ref={setNodeRef}
      data-testid="calendar-day"
      data-day={day}
      onClick={(e) => e.target === e.currentTarget && onCreate(day, e)}
      className={`group/day relative min-w-0 border-l border-line p-1 first:border-l-0 ${isOver ? 'is-drop' : ''} ${faded ? 'text-ink-faint' : ''}`}
    >
      <div className="flex items-center justify-between">
        <DayNumber day={day} today={today} first />
        <button type="button" aria-label={`Ajouter le ${fullDay(day)}`} title="Ajouter" onClick={(e) => onCreate(day, at(e))} className="grid size-6 place-items-center rounded-lg text-ink-muted opacity-0 transition-opacity group-hover/day:opacity-100 hover:bg-ink/[0.09] hover:text-ink focus-visible:opacity-100">
          <Plus size={15} />
        </button>
      </div>
      {children}
    </div>
  );
}

/** On a phone: where there is something, and the chosen day below. */
function SmallMonth({ items, anchor, today, onPick, onCreate }: { items: CalendarItem[]; anchor: string; today: string; onPick(day: string): void; onCreate: Add }) {
  const weeks = useMemo(() => monthWeeks(anchor), [anchor]);
  const on = (day: string) => items.filter((i) => i.first <= day && i.last >= day);
  const chosen = on(anchor);
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="grid grid-cols-7 text-center text-[12px] text-ink-faint" aria-hidden>
        {weeks[0]!.map((d) => (
          <span key={d}>{say(d, { weekday: 'narrow' })}</span>
        ))}
      </div>
      <div className="grid shrink-0 grid-cols-7">
        {weeks.flat().map((day) => {
          const here = on(day);
          return (
            <button
              key={day}
              type="button"
              data-testid="calendar-day"
              data-day={day}
              aria-label={`${fullDay(day)}${here.length > 0 ? `, ${here.length} élément${here.length > 1 ? 's' : ''}` : ''}`}
              aria-pressed={day === anchor}
              onClick={() => onPick(day)}
              className={`flex h-[52px] flex-col items-center gap-1 rounded-2xl pt-1.5 ${day === anchor ? 'bg-ink/[0.1] ring-1 ring-ink/20 ring-inset' : ''} ${day.slice(0, 7) === anchor.slice(0, 7) ? '' : 'text-ink-faint'}`}
            >
              <DayNumber day={day} today={today} />
              <span className="flex h-1.5 gap-[3px]" aria-hidden>
                {here.slice(0, 4).map((i) => (
                  <span key={i.id} className="size-1.5 rounded-full" style={{ background: typeColor(i.type) }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <section aria-label={fullDay(anchor)} className="mt-3 border-t border-line pt-3">
        <DayHeading day={anchor} today={today} onCreate={onCreate} />
        <Lines items={chosen} day={anchor} />
        {chosen.length === 0 && <p className="px-2 py-2 text-ink-faint">Rien ce jour-là.</p>}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The list

function DayHeading({ day, today, onCreate }: { day: string; today: string; onCreate: Add }) {
  return (
    <div className="flex items-center gap-2 px-2">
      <h3 className={`font-display text-[18px] font-bold first-letter:uppercase ${day === today ? 'text-amber-strong' : ''}`}>{day === today ? `Aujourd’hui, ${say(day, { day: 'numeric', month: 'long' })}` : fullDay(day)}</h3>
      <button type="button" aria-label={`Ajouter le ${fullDay(day)}`} onClick={(e) => onCreate(day, at(e))} className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-ink/[0.07] hover:text-ink">
        <Plus size={16} />
      </button>
    </div>
  );
}

function Lines({ items, day }: { items: CalendarItem[]; day: string }) {
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  return (
    <ul>
      {items.map((i) => (
        <li key={i.id}>
          <button type="button" data-testid="calendar-item" onClick={() => select(i.object.id)} className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors ${selectedId === i.object.id ? 'ui-active' : 'hover:bg-ink/[0.06]'}`}>
            <span className="w-[92px] shrink-0 text-[13px] text-ink-muted tabular-nums">
              {i.allDay ? (i.first === i.last ? 'Journée' : i.first === day ? 'Commence' : i.last === day ? 'Finit' : 'Continue') : i.first === day ? `${formatTime(i.start)}${i.end > i.start && i.last === day ? ` – ${formatTime(i.end)}` : ''}` : 'Continue'}
            </span>
            <span className="shrink-0" style={{ color: typeColor(i.type) }}>
              <TypeIcon name={i.type?.icon ?? 'box'} size={16} />
            </span>
            <span className={`min-w-0 flex-1 truncate font-medium ${i.done ? 'text-ink-faint line-through' : ''}`}>{name(i)}</span>
            {caption(i) && <span className="shrink-0 truncate text-[13px] text-ink-muted">{caption(i)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Agenda({ items, month, today, onCreate }: { items: CalendarItem[]; month: string; today: string; onCreate: Add }) {
  const count = daysBetween(`${month}-01`, addMonths(`${month}-01`, 1));
  const days = useMemo(
    () =>
      daysFrom(`${month}-01`, count)
        .map((day) => ({ day, here: items.filter((i) => i.first <= day && i.last >= day && (i.first === day || day === `${month}-01` || i.last === day)) }))
        .filter((d) => d.here.length > 0),
    [items, month, count],
  );
  const now = useRef<HTMLLIElement>(null);
  const next = days.find((d) => d.day >= today)?.day;
  useEffect(() => {
    now.current?.scrollIntoView({ block: 'start' });
  }, [month]);
  if (days.length === 0)
    return (
      <div className="grid h-[60%] place-items-center text-center">
        <div>
          <p className="font-display text-[24px] font-bold">Rien ce mois-ci</p>
          <button type="button" onClick={(e) => onCreate(today.startsWith(month) ? today : `${month}-01`, at(e))} className="btn-amber mt-4 inline-flex h-10 items-center gap-2 rounded-2xl px-4 font-semibold">
            <Plus size={16} /> Ajouter
          </button>
        </div>
      </div>
    );
  return (
    <ol className="mx-auto flex h-full max-w-[820px] flex-col gap-4 overflow-y-auto pb-10">
      {days.map(({ day, here }) => (
        <li key={day} ref={day === next ? now : undefined} data-day={day} className={day < today ? 'opacity-65' : ''}>
          <DayHeading day={day} today={today} onCreate={onCreate} />
          <Lines items={here} day={day} />
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// The week, hour by hour

const HOUR = 48;

function Hours({ items, days, today, minutes, onCreate }: { items: CalendarItem[]; days: string[]; today: string; minutes: number; onCreate: Add }) {
  const whole = useMemo(() => layoutRow(items.filter((i) => i.allDay || i.first !== i.last), days), [items, days]);
  const lanes = Math.max(0, ...whole.map((b) => b.lane + 1));
  const scroller = useRef<HTMLDivElement>(null);
  // Opens on the working day, not on the middle of the night.
  useLayoutEffect(() => {
    scroller.current!.scrollTop = 7.5 * HOUR;
  }, []);
  const columns = { gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` };
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[22px] bg-well ring-1 ring-ink/10 ring-inset">
      <div className="grid shrink-0 border-b border-line [scrollbar-gutter:stable]" style={{ ...columns, paddingRight: 'var(--calendar-gutter, 0px)' }}>
        <span />
        {days.map((day) => (
          <WholeDay key={day} day={day} today={today} height={lanes * LINE + 6} onCreate={onCreate} />
        ))}
        <div className="relative col-start-2 -mt-[1px]" style={{ gridColumnEnd: `span ${days.length}` }}>
          {whole.map((b) => (
            <Chip
              key={b.item.id}
              item={b.item}
              days={days.slice(b.from, b.from + b.span)}
              before={b.before}
              after={b.after}
              className="absolute z-[1] h-[22px]"
              style={{ bottom: 5 + (lanes - 1 - b.lane) * LINE, left: `calc(${(b.from / days.length) * 100}% + ${b.before ? 0 : 3}px)`, width: `calc(${(b.span / days.length) * 100}% - ${(b.before ? 0 : 3) + (b.after ? 0 : 3)}px)` }}
            />
          ))}
        </div>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
        <div className="relative grid" style={{ ...columns, height: 24 * HOUR }}>
          <div className="relative" aria-hidden>
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} className="absolute right-2 -translate-y-1/2 text-[11.5px] text-ink-faint tabular-nums" style={{ top: (i + 1) * HOUR }}>
                {i + 1} h
              </span>
            ))}
          </div>
          {days.map((day) => (
            <HourColumn key={day} day={day} items={items} now={day === today ? minutes : null} onCreate={onCreate} />
          ))}
        </div>
      </div>
    </div>
  );
}

function WholeDay({ day, today, height, onCreate }: { day: string; today: string; height: number; onCreate: Add }) {
  const { setNodeRef, isOver } = useDroppable({ id: `whole ${day}` });
  return (
    <div ref={setNodeRef} title="Clique pour ajouter" onClick={(e) => onCreate(day, e)} className={`min-w-0 border-l border-line ${isOver ? 'is-drop' : ''}`}>
      <p className="flex items-center gap-1 px-2 pt-2 pb-1 text-[13px] text-ink-muted">
        <span className="first-letter:uppercase">{say(day, { weekday: 'short' })}</span> <DayNumber day={day} today={today} />
      </p>
      <div style={{ height: Math.max(12, height) }} />
    </div>
  );
}

function HourColumn({ day, items, now, onCreate }: { day: string; items: CalendarItem[]; now: number | null; onCreate: Add }) {
  const { setNodeRef, isOver } = useDroppable({ id: `hours ${day}` });
  const blocks = useMemo(() => layoutDay(items.filter((i) => i.first === i.last), day), [items, day]);
  /** Where one points, to the half hour, for an hour. */
  const add = (e: React.MouseEvent<HTMLElement>) => {
    const top = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const start = dateOf(day);
    start.setMinutes(Math.min(47, Math.floor(top / (HOUR / 2))) * 30);
    onCreate(`${momentOf(start)}/${momentOf(new Date(start.getTime() + 3_600_000))}`, e);
  };
  return (
    <div
      ref={setNodeRef}
      data-hours={day}
      data-testid="calendar-hours"
      aria-label={fullDay(day)}
      onClick={add}
      className={`calendar-hours relative min-w-0 border-l border-line ${isOver ? 'is-drop' : ''}`}
      style={{ backgroundSize: `100% ${HOUR}px` }}
    >
      {blocks.map((b) => (
        <Chip key={b.item.id} item={b.item} days={[day]} tall={b.height >= 45} className="absolute z-[1]" style={{ top: (b.top / 60) * HOUR + 1, height: (b.height / 60) * HOUR - 2, left: `calc(${(b.column / b.columns) * 100}% + 2px)`, width: `calc(${100 / b.columns}% - 4px)` }} />
      ))}
      {now !== null && (
        <span className="pointer-events-none absolute inset-x-0 z-[2] h-0.5 bg-danger" style={{ top: (now / 60) * HOUR }} aria-hidden>
          <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-danger" />
        </span>
      )}
    </div>
  );
}
