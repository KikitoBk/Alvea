/**
 * Moving a thing in time on the Frise (decision 0056): how far one step of the
 * hand goes at a scale, the date it comes to, and what does not move. Pure.
 */
import { isFromGoogle } from './agenda';
import { addMonths, mainDateKey } from './calendar';
import { fitReminders, remindersOf, REMINDERS_KEY, withReminders } from './reminders';
import type { Moment } from './timeline';
import type { PropertyValue, PropertyValues } from './types';
import { addDays, dayOf, daysOf, formatWhen, momentOf, moveToDay, moveToMoment, parseWhen, spanOf } from './when';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The dates something gave, or will have, once its reminders are fitted to it: what to write. */
export function redated(properties: Record<string, PropertyValue | undefined>, key: string, value: string): PropertyValues {
  const before = parseWhen(properties[key]);
  const after = parseWhen(value);
  const own = remindersOf(properties).filter((r) => r.field === key);
  if (own.length === 0 || !before || !after || before.allDay === after.allDay) return { [key]: value };
  return { [key]: value, [REMINDERS_KEY]: withReminders(properties, key, fitReminders(own.map((r) => r.minutes), after.allDay)) };
}

/** Why it stays where it is; null when it can be moved. */
export function fixedBecause(m: Moment): string | null {
  const { object } = m;
  if (isFromGoogle(object)) return 'Vient de Google Agenda';
  if (object.id.startsWith('github:')) return 'Vient de GitHub';
  if (m.said === 'life') return 'Vient de l’arbre';
  if (m.said === 'out') return 'C’est sa date de sortie';
  if (m.every !== undefined || m.one !== undefined) return 'Se répète : ouvre-le pour changer ses dates';
  return null;
}

/** What one moves by, from the least to the most one can tell apart on the screen. */
type Grip = 'quarter' | 'hour' | 'day' | 'month' | 'year';
/** Pixels a step takes at least. */
const APART = 7;
export function gripAt(scale: number, timed: boolean): Grip {
  if (timed && (15 * MINUTE) / scale >= APART) return 'quarter';
  if (timed && HOUR / scale >= APART) return 'hour';
  if (DAY / scale >= APART) return 'day';
  return (30 * DAY) / scale >= APART ? 'month' : 'year';
}

export interface Redate {
  /** The property that says it, and what it says then. */
  key: string;
  value: string;
  start: number;
  end: number;
  /** In words, with the day of the week. */
  when: string;
}

/**
 * Where it comes to, `by` milliseconds from where it is. One moves what one
 * sees: hours when there are hours, months from afar, and the rest stays: its
 * length, its time, its day of the month.
 */
export function redate(m: Moment, by: number, scale: number, now = new Date()): Redate {
  const key = m.key ?? mainDateKey(m.type);
  const own = m.said === 'own' ? parseWhen(m.object.properties[key]) : null;
  // What was only added has no date yet: it takes the day one gives it, or the hour.
  const value = own ? (m.object.properties[key] as string) : dayOf(new Date(m.start));
  const grip = gripAt(scale, !own || !own.allDay);
  const to = m.start + by;
  let next: string;
  if (grip === 'quarter' || grip === 'hour') {
    const step = grip === 'hour' ? HOUR : 15 * MINUTE;
    // From afar the minutes one does not see stay; near, one puts it on a quarter.
    const start = new Date(own && grip === 'hour' ? m.start + Math.round(by / step) * step : Math.round(to / step) * step);
    next = own ? moveToMoment(value, start) : momentOf(start);
  } else {
    const { first } = daysOf(parseWhen(value)!);
    const months = Math.round(by / (30.436875 * DAY));
    const day = grip === 'day' ? addDays(first, Math.round(by / DAY)) : addMonths(first, grip === 'month' ? months : Math.round(months / 12) * 12);
    next = moveToDay(value, day);
  }
  const span = spanOf(parseWhen(next)!);
  const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(span.start);
  return { key, value: next, start: span.start.getTime(), end: span.end.getTime(), when: `${weekday} ${formatWhen(next, now)}` };
}
/** One step to the right or to the left, for the keyboard. */
export function stepOf(m: Moment, scale: number): number {
  const grip = gripAt(scale, m.said === 'made' || Boolean(m.timed));
  return { quarter: 15 * MINUTE, hour: HOUR, day: DAY, month: 30.436875 * DAY, year: 365.2425 * DAY }[grip];
}
