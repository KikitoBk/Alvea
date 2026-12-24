/**
 * Reminders (decision 0030): how long before a date one wants to know. They
 * are kept on the object, in the hidden `reminders` property, one text each:
 * the date's key and how many minutes before, "due@60". Pure.
 */
import { isDone } from './calendar';
import { occurrences, repeats } from './repeat';
import type { AlvObject, Id, ObjectType, PropertyValue } from './types';
import { addDays, dateOf, dayOf, daysOf, formatWhen, parseWhen, spanOf } from './when';

export interface Reminder {
  field: string;
  /** Before the moment; for a whole day, before its midnight (−540: at 9 that day). */
  minutes: number;
}

export const REMINDERS_KEY = 'reminders';

export function remindersOf(properties: Record<string, PropertyValue | undefined>): Reminder[] {
  const kept = properties[REMINDERS_KEY];
  if (!Array.isArray(kept)) return [];
  return kept.flatMap((text) => {
    const m = String(text).match(/^(\w[\w.-]*)@(-?\d{1,6})$/);
    return m ? [{ field: m[1]!, minutes: Number(m[2]) }] : [];
  });
}

/** All the reminders of an object, with those of one date replaced. Null: none left. */
export function withReminders(properties: Record<string, PropertyValue | undefined>, field: string, minutes: readonly number[]): string[] | null {
  const others = remindersOf(properties).filter((r) => r.field !== field);
  const own = [...new Set(minutes)].sort((a, b) => a - b).map((m) => ({ field, minutes: m }));
  const all = [...others, ...own].map((r) => `${r.field}@${r.minutes}`);
  return all.length > 0 ? all : null;
}

const HOUR = 60;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** At nine in the morning, `days` before. */
const morning = (days: number) => days * DAY - 9 * HOUR;

/** What the list offers. */
export const TIMED_REMINDERS = [0, 5, 10, 15, 30, HOUR, 2 * HOUR, DAY, 2 * DAY, WEEK];
export const DAY_REMINDERS = [morning(0), morning(1) - 9 * HOUR, morning(1), morning(2), morning(3), morning(7)];

export function reminderLabel(minutes: number, allDay: boolean): string {
  if (allDay) {
    // From midnight back: which day, at what time.
    const days = Math.max(0, Math.ceil(minutes / DAY));
    const at = days * DAY - minutes;
    const time = `${Math.floor(at / HOUR)} h${at % HOUR ? ` ${String(at % HOUR).padStart(2, '0')}` : ''}`;
    return `${days === 0 ? 'Le jour même' : days === 1 ? 'La veille' : days === 7 ? 'Une semaine avant' : `${days} jours avant`} à ${time}`;
  }
  if (minutes <= 0) return 'À l’heure dite';
  if (minutes % WEEK === 0) return minutes === WEEK ? 'Une semaine avant' : `${minutes / WEEK} semaines avant`;
  if (minutes % DAY === 0) return minutes === DAY ? 'La veille à la même heure' : `${minutes / DAY} jours avant`;
  if (minutes % HOUR === 0) return `${minutes / HOUR} h avant`;
  return minutes > HOUR ? `${Math.floor(minutes / HOUR)} h ${String(minutes % HOUR).padStart(2, '0')} avant` : `${minutes} min avant`;
}

/** The same reminders when a date gains or loses its time: each becomes the closest that makes sense. */
export function fitReminders(minutes: readonly number[], allDay: boolean): number[] {
  const offers = allDay ? DAY_REMINDERS : TIMED_REMINDERS;
  return [...new Set(minutes.map((m) => (offers.includes(m) ? m : allDay ? (m < DAY ? morning(0) : morning(Math.round(m / DAY))) : m <= 0 ? HOUR : Math.max(DAY, Math.ceil(m / DAY) * DAY))))];
}

/** When a reminder rings: before the end of what is due, before the start of the rest. */
export function reminderTime(value: unknown, r: Reminder): Date | null {
  const w = parseWhen(value);
  if (!w) return null;
  const from = w.allDay ? dateOf(r.field === 'due' ? daysOf(w).last : w.start) : r.field === 'due' ? spanOf(w).end : spanOf(w).start;
  const at = new Date(from);
  // By the clock, not by hours gone by: nine o'clock stays nine o'clock when the time changes.
  at.setMinutes(at.getMinutes() - r.minutes);
  return at;
}

/** Something to tell someone. The same id on every device, and once each. */
export interface Notice {
  id: string;
  objectId: Id;
  kind: 'reminder' | 'release';
  title: string;
  body: string;
  at: Date;
}

/** What happens again rings each time: a reminder can be a week ahead, and the last days are still told. */
const AROUND = { before: 8, after: 68 };

export function reminderNotices(object: AlvObject, type: ObjectType | undefined, now: Date = new Date()): Notice[] {
  if (object.deletedAt || isDone(object, type)) return [];
  const today = dayOf(now);
  return remindersOf(object.properties).flatMap((r) => {
    const def = type?.properties.find((d) => d.key === r.field);
    if (!def) return [];
    const times: { value: unknown; title?: string }[] = r.field === 'date' && repeats(object.properties) ? occurrences(object.properties, addDays(today, -AROUND.before), addDays(today, AROUND.after)) : [{ value: object.properties[r.field] }];
    const label = def.key === 'date' ? '' : `${def.label} : `;
    return times.flatMap(({ value, title }) => {
      const at = reminderTime(value, r);
      return at ? [{ id: `reminder:${object.id}:${r.field}:${at.toISOString()}`, objectId: object.id, kind: 'reminder' as const, title: title || object.title || type?.name || 'Rappel', body: `${label}${formatWhen(value)}`, at }] : [];
    });
  });
}

/** One line of the agenda left to the server (decision 0032): it keeps time, and reads nothing else. */
export interface PushItem {
  id: string;
  object_id: Id;
  kind: Notice['kind'];
  title: string;
  body: string;
  at: string;
}
const HORIZON = 60 * 24 * 3_600_000;
const MOST = 200;

/** What will ring in each alvéole, the soonest first. An alvéole with nothing is there too: its old plan goes. */
export function pushPlan(notices: readonly Notice[], spaceOf: ReadonlyMap<Id, Id>, spaces: readonly Id[], now: Date): Record<Id, PushItem[]> {
  const out: Record<Id, PushItem[]> = Object.fromEntries(spaces.map((id) => [id, []]));
  const coming = notices.filter((n) => n.at > now && n.at.getTime() < now.getTime() + HORIZON).sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const n of coming) {
    const list = out[spaceOf.get(n.objectId) ?? ''];
    if (list && list.length < MOST) list.push({ id: n.id, object_id: n.objectId, kind: n.kind, title: n.title, body: n.body, at: n.at.toISOString() });
  }
  return out;
}
