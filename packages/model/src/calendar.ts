/**
 * What a calendar shows, and where (decision 0029). Nothing is copied: an
 * object is on it as often as it has dates. Pure.
 */
import { occurrenceNow, occurrences, repeats } from './repeat';
import type { AlvObject, ObjectType, PropertyDef } from './types';
import { addDays, dateOf, dayOf, daysBetween, daysOf, parseWhen, spanOf } from './when';

export interface CalendarItem {
  /** Object and property, and which time of what happens again: an object can be there twice. */
  id: string;
  object: AlvObject;
  /** The name of that one time, when it is not the object's. */
  title?: string;
  type: ObjectType | undefined;
  def: PropertyDef;
  value: string;
  allDay: boolean;
  start: Date;
  end: Date;
  /** The days it touches. */
  first: string;
  last: string;
  /** Written here, once, so it can be moved; a release date comes from a catalogue. */
  movable: boolean;
  done: boolean;
}

/** The dates of a type a calendar can show. Those GitHub keeps are its own affair. */
export const dateFields = (type: ObjectType | undefined): PropertyDef[] => (type?.properties ?? []).filter((d) => d.kind === 'date' && !d.hidden && (!d.source || d.source === 'catalog' || d.source === 'google'));

/** The date one sets first on an object: when it is due, or when it is. */
export const mainDateKey = (type: ObjectType | undefined): string => {
  const fields = dateFields(type).filter((d) => !d.source);
  return (fields.find((d) => d.key === 'due') ?? fields.find((d) => !d.implied) ?? fields[0])?.key ?? 'date';
};

export function isDone(object: AlvObject, type: ObjectType | undefined): boolean {
  const def = type?.properties.find((d) => d.key === 'status');
  return def?.options?.find((o) => o.value === object.properties.status)?.tone === 'success';
}

/** `range`: the days that are looked at, for what happens again; without it, its next time only. */
export function calendarItems(objects: readonly AlvObject[], typeOf: (o: AlvObject) => ObjectType | undefined, fields?: readonly string[], range?: { first: string; last: string }): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const object of objects) {
    const type = typeOf(object);
    for (const def of dateFields(type)) {
      if (fields && !fields.includes(def.key)) continue;
      const add = (value: unknown, more: { key?: string; title?: string } = {}) => {
        const when = parseWhen(value);
        if (!when) return;
        const { key, title } = more;
        items.push({ id: `${object.id}/${def.key}${key ? `@${key}` : ''}`, object, ...(title ? { title } : {}), type, def, value: value as string, allDay: when.allDay, ...spanOf(when), ...daysOf(when), movable: !def.source && !key, done: isDone(object, type) });
      };
      if (def.key !== 'date' || !repeats(object.properties)) add(object.properties[def.key]);
      else for (const one of range ? occurrences(object.properties, range.first, range.last) : [occurrenceNow(object.properties)]) if (one) add(one.value, one);
    }
  }
  return items.sort(byTime);
}

/** Days first, longest first; then by time, then by name. */
function byTime(a: CalendarItem, b: CalendarItem): number {
  return (
    a.first.localeCompare(b.first) ||
    daysBetween(b.first, b.last) - daysBetween(a.first, a.last) ||
    Number(b.allDay) - Number(a.allDay) ||
    a.start.getTime() - b.start.getTime() ||
    (a.title ?? a.object.title).localeCompare(b.title ?? b.object.title, 'fr')
  );
}

/** Monday of the week of a day. */
export const weekStart = (day: string): string => addDays(day, -((dateOf(day).getDay() + 6) % 7));
export const daysFrom = (day: string, count: number): string[] => Array.from({ length: count }, (_, i) => addDays(day, i));

/** The weeks that show a month whole, from Monday to Sunday. */
export function monthWeeks(day: string): string[][] {
  const d = dateOf(day);
  const first = dayOf(new Date(d.getFullYear(), d.getMonth(), 1));
  const last = dayOf(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  const start = weekStart(first);
  const weeks = Math.floor(daysBetween(start, last) / 7) + 1;
  return Array.from({ length: weeks }, (_, w) => daysFrom(addDays(start, w * 7), 7));
}

export function addMonths(day: string, count: number): string {
  const d = dateOf(day);
  const target = new Date(d.getFullYear(), d.getMonth() + count, 1);
  const length = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), length));
  return dayOf(target);
}

export interface Bar {
  item: CalendarItem;
  /** Line, from the top. */
  lane: number;
  /** First column and how many. */
  from: number;
  span: number;
  /** It started before, or goes on after. */
  before: boolean;
  after: boolean;
}

/** Items on a row of days, each on the first line where it fits. */
export function layoutRow(items: readonly CalendarItem[], days: readonly string[]): Bar[] {
  const first = days[0]!;
  const last = days.at(-1)!;
  const lanes: number[] = [];
  return items
    .filter((i) => i.first <= last && i.last >= first)
    .sort((a, b) => {
      // What comes from the row before keeps to the top.
      const starts = (x: CalendarItem) => (x.first < first ? first : x.first);
      return starts(a).localeCompare(starts(b)) || daysBetween(starts(b), b.last) - daysBetween(starts(a), a.last) || byTime(a, b);
    })
    .map((item) => {
      const from = Math.max(0, daysBetween(first, item.first));
      const to = Math.min(days.length - 1, daysBetween(first, item.last));
      let lane = lanes.findIndex((end) => end < from);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = to;
      return { item, lane, from, span: to - from + 1, before: item.first < first, after: item.last > last };
    });
}

export interface Block {
  item: CalendarItem;
  /** Minutes from midnight. */
  top: number;
  height: number;
  /** Side by side with what happens at the same time. */
  column: number;
  columns: number;
}

/** What has a time, on one day; short things keep a height one can read. */
export function layoutDay(items: readonly CalendarItem[], day: string, least = 30): Block[] {
  const from = dateOf(day).getTime();
  const to = dateOf(addDays(day, 1)).getTime();
  const minutes = (t: number) => (t - from) / 60_000;
  const blocks = items
    .filter((i) => !i.allDay && i.first <= day && i.last >= day)
    .map((item) => {
      const top = Math.max(0, minutes(item.start.getTime()));
      const bottom = minutes(Math.min(to, item.end.getTime()));
      return { item, top: Math.min(top, 1440 - least), height: Math.max(least, bottom - top), column: 0, columns: 1 };
    })
    .sort((a, b) => a.top - b.top || b.height - a.height);

  // Each group of things that touch shares its width.
  let group: Block[] = [];
  let end = -1;
  const close = () => {
    const columns = Math.max(0, ...group.map((b) => b.column + 1));
    for (const b of group) b.columns = columns;
    group = [];
  };
  for (const b of blocks) {
    if (b.top >= end) close();
    const taken = new Set(group.filter((o) => o.top + o.height > b.top).map((o) => o.column));
    while (taken.has(b.column)) b.column++;
    group.push(b);
    end = Math.max(group.length === 1 ? -1 : end, b.top + b.height);
  }
  close();
  return blocks;
}
