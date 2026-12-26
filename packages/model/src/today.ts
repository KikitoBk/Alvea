/**
 * What waits for one today, and what is done with a click (decision 0052).
 * Pure: read from the objects, never stored.
 */
import { calendarItems, isDone, type CalendarItem } from './calendar';
import type { AlvObject, ObjectType, PropertyValues, SelectOption } from './types';
import { dayOf } from './when';

const statusOf = (type: ObjectType | undefined) => type?.properties.find((d) => d.key === 'status' && d.kind === 'select' && !d.source);

/** The stages one can set oneself. GitHub's follow from what is done there. */
export const statusChoices = (type: ObjectType | undefined): readonly SelectOption[] => statusOf(type)?.options ?? [];

/** For what one has to do: the stage a tick gives, and the one it goes back to. A film or a decision is not ticked. */
export function tickOf(type: ObjectType | undefined): { done: string; back: string } | null {
  if (!type || type.key === 'project' || !type.properties.some((d) => d.key === 'due' && !d.source)) return null;
  const options = statusOf(type)?.options ?? [];
  const done = options.find((o) => o.tone === 'success');
  const back = options[0];
  return done && back && done !== back ? { done: done.value, back: back.value } : null;
}

/** What one has to do is still to do as one writes it, wherever that is. */
export function startsAs(type: ObjectType | undefined): PropertyValues {
  const tick = tickOf(type);
  return tick ? { status: tick.back } : {};
}

export interface TodayItem extends CalendarItem {
  late: boolean;
}

/** The day's, in its order, then what is late, the last first. What is done or over is not there. */
export function todayItems(objects: readonly AlvObject[], typeOf: (o: AlvObject) => ObjectType | undefined, now: Date): TodayItem[] {
  const today = dayOf(now);
  const items = calendarItems(objects, typeOf, undefined, { first: today, last: today }).filter((i) => !i.done && !isDone(i.object, typeOf(i.object)));
  const day = items.filter((i) => i.first <= today && i.last >= today && (i.allDay || i.end >= now || i.end.getTime() === i.start.getTime()));
  const late = items.filter((i) => i.def.key === 'due' && !i.def.source && i.last < today).sort((a, b) => (a.last < b.last ? 1 : -1));
  return [...day.map((i) => ({ ...i, late: false })), ...late.map((i) => ({ ...i, late: true }))];
}
