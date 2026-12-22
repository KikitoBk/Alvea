/**
 * Dates of objects (decision 0029). One text says it all, so every property of
 * kind "date" can hold any of them:
 * - a day: "2026-12-22";
 * - a moment, in universal time: "2026-12-22T13:00Z";
 * - from one to the other: "2026-12-22/2026-12-24" (the last day included),
 *   "2026-12-22T13:00Z/2026-12-22T14:30Z".
 * A day has no time zone, a moment is the same for everyone. Pure.
 */
export interface When {
  allDay: boolean;
  start: string;
  end: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|\+00:00)$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** The day of a moment, where one is. */
export const dayOf = (d: Date): string => `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Midnight of a day, where one is. */
export function dateOf(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}
export function addDays(day: string, count: number): string {
  const d = dateOf(day);
  d.setDate(d.getDate() + count);
  return dayOf(d);
}
/** Days from one to another; daylight saving makes some shorter. */
export const daysBetween = (from: string, to: string): number => Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

export const momentOf = (d: Date): string => `${d.toISOString().slice(0, 16)}Z`;

function one(text: string): { allDay: boolean; value: string } | null {
  if (DAY.test(text)) return dayOf(dateOf(text)) === text ? { allDay: true, value: text } : null;
  const m = text.match(MOMENT);
  return m && !Number.isNaN(Date.parse(`${m[1]!}Z`)) ? { allDay: false, value: `${m[1]!}Z` } : null;
}

export function parseWhen(value: unknown): When | null {
  if (typeof value !== 'string') return null;
  const [a = '', b, ...rest] = value.split('/');
  const start = one(a);
  if (!start || rest.length > 0) return null;
  const end = b === undefined ? null : one(b);
  // An end that makes no sense is no end.
  const kept = end && end.allDay === start.allDay && end.value > start.value ? end.value : null;
  return { allDay: start.allDay, start: start.value, end: kept };
}

export const writeWhen = (w: When): string => (w.end && w.end > w.start ? `${w.start}/${w.end}` : w.start);

/** When it starts and ends, as moments; the end is past the last minute. A moment alone lasts nothing. */
export function spanOf(w: When): { start: Date; end: Date } {
  if (w.allDay) return { start: dateOf(w.start), end: dateOf(addDays(w.end ?? w.start, 1)) };
  const start = new Date(w.start);
  return { start, end: w.end ? new Date(w.end) : start };
}
/** First and last days it touches, where one is. */
export function daysOf(w: When): { first: string; last: string } {
  if (w.allDay) return { first: w.start, last: w.end ?? w.start };
  const { start, end } = spanOf(w);
  // Ending at midnight is ending the day before.
  return { first: dayOf(start), last: dayOf(end > start ? new Date(end.getTime() - 1) : end) };
}

/** The day something is due: its last one. */
export function lastDay(value: unknown): string | null {
  const w = parseWhen(value);
  return w && daysOf(w).last;
}

// ---------------------------------------------------------------------------
// Moving

/** The same thing on another day: its time and its length stay. */
export function moveToDay(value: string, day: string): string {
  const w = parseWhen(value);
  if (!w) return day;
  const { first } = daysOf(w);
  const by = daysBetween(first, day);
  if (w.allDay) return writeWhen({ ...w, start: addDays(w.start, by), end: w.end && addDays(w.end, by) });
  const shift = (moment: string) => {
    const d = new Date(moment);
    d.setDate(d.getDate() + by);
    return momentOf(d);
  };
  return writeWhen({ ...w, start: shift(w.start), end: w.end && shift(w.end) });
}

/** At a moment: what lasted days becomes an hour, the rest keeps its length. */
export function moveToMoment(value: string | null, start: Date): string {
  const w = value === null ? null : parseWhen(value);
  const length = w && !w.allDay && w.end ? spanOf(w).end.getTime() - spanOf(w).start.getTime() : w && !w.allDay ? 0 : 3_600_000;
  return writeWhen({ allDay: false, start: momentOf(start), end: length ? momentOf(new Date(start.getTime() + length)) : null });
}

// ---------------------------------------------------------------------------
// In words

const words = new Map<string, Intl.DateTimeFormat>();
function write(d: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let f = words.get(key);
  if (!f) words.set(key, (f = new Intl.DateTimeFormat('fr-FR', options)));
  return f.format(d);
}
export const formatTime = (d: Date): string => write(d, { hour: '2-digit', minute: '2-digit' });

/** "22 déc.", "22 déc. à 14:00", "22 déc., 14:00 – 15:30", "22 – 24 déc."; the year only when it is another one. */
export function formatWhen(value: unknown, now = new Date()): string {
  const w = parseWhen(value);
  if (!w) return typeof value === 'string' ? value : '';
  const { start, end } = spanOf(w);
  const day = (d: Date) => write(d, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  if (w.allDay) {
    if (!w.end) return day(start);
    const last = dateOf(w.end);
    const sameMonth = start.getMonth() === last.getMonth() && start.getFullYear() === last.getFullYear();
    return `${sameMonth ? start.getDate() : day(start)} – ${day(last)}`;
  }
  if (!w.end) return `${day(start)} à ${formatTime(start)}`;
  if (dayOf(start) === dayOf(end)) return `${day(start)}, ${formatTime(start)} – ${formatTime(end)}`;
  return `${day(start)} à ${formatTime(start)} – ${day(end)} à ${formatTime(end)}`;
}
