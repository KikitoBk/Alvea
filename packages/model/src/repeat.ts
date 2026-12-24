/**
 * What happens again and again (decision 0046): one object, shown on each of
 * its dates. `date` holds the first one, `repeat` the rest, a text each:
 * - "RRULE:FREQ=WEEKLY;BYDAY=MO", as every calendar writes it (RFC 5545);
 * - "TZID:Europe/Paris", the clock it follows: nine o'clock stays nine o'clock
 *   when the time changes;
 * - "RDATE:<start>", one more; "EXDATE:<start>", one that is skipped;
 * - "FROM:<day>", the first day it is known from: nothing is said of before;
 * - "MOVED:<start>><when>><title>", one that is at another time, or goes by
 *   another name. A start is a day or a moment, as in when.ts.
 * Pure.
 */
import type { AlvObject, PropertyValue, PropertyValues } from './types';
import { addDays, dateOf, formatWhen, momentOf, parseWhen, spanOf, writeWhen, type When } from './when';

export const REPEAT_KEY = 'repeat';

export interface Occurrence {
  /** When it was to start: what names it among the others. */
  key: string;
  value: string;
  title?: string;
}

// ---------------------------------------------------------------------------
// Days as numbers: a calendar without hours or time zones

const MS = 86_400_000;
const numberOf = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / MS);
/** Monday is 0. */
const civil = (n: number) => {
  const d = new Date(n * MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: (d.getUTCDay() + 6) % 7 };
};
const toNumber = (day: string) => Math.round(Date.parse(`${day}T00:00Z`) / MS);
const toDay = (n: number) => new Date(n * MS).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Rules

const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export interface Rule {
  freq: (typeof FREQUENCIES)[number];
  interval: number;
  count: number | null;
  /** A day, or a moment. */
  until: string | null;
  byDay: Array<{ w: number; n: number }>;
  byMonthDay: number[];
  byYearDay: number[];
  byMonth: number[];
  bySetPos: number[];
  weekStart: number;
}

/** "20261231", "20261231T225959Z", "20261224T140000": a day, or a moment by the clock of `zone`. */
export function readIcalTime(text: string, zone: string | null): string | null {
  const m = text.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z)?)?$/);
  if (!m) return null;
  const day = `${m[1]!}-${m[2]!}-${m[3]!}`;
  if (m[4] === undefined) return day;
  if (m[6]) return `${day}T${m[4]}:${m[5]!}Z`;
  return momentOf(new Date(instantOf(toNumber(day), Number(m[4]) * 60 + Number(m[5]), zone)));
}

/** null: something this does not know how to follow (every hour, a week by its number). */
export function readRule(text: string): Rule | null {
  const parts = new Map(
    text
      .replace(/^RRULE:/i, '')
      .split(';')
      .filter(Boolean)
      .map((p) => {
        const [k = '', v = ''] = p.split('=');
        return [k.toUpperCase(), v.toUpperCase()] as const;
      }),
  );
  const freq = FREQUENCIES.find((f) => f === parts.get('FREQ'));
  if (!freq || ['BYWEEKNO', 'BYHOUR', 'BYMINUTE', 'BYSECOND'].some((k) => parts.has(k))) return null;
  const numbers = (key: string) => (parts.get(key) ?? '').split(',').filter(Boolean).map(Number);
  const byDay = (parts.get('BYDAY') ?? '')
    .split(',')
    .filter(Boolean)
    .map((d) => {
      const m = d.match(/^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/);
      return m ? { w: WEEKDAYS.indexOf(m[2]!), n: Number(m[1] ?? 0) } : null;
    });
  const lists = { byMonthDay: numbers('BYMONTHDAY'), byYearDay: numbers('BYYEARDAY'), byMonth: numbers('BYMONTH'), bySetPos: numbers('BYSETPOS') };
  if (byDay.includes(null) || Object.values(lists).some((l) => l.some((n) => !Number.isInteger(n)))) return null;
  const until = parts.get('UNTIL');
  const count = Number(parts.get('COUNT'));
  return {
    freq,
    interval: Math.max(1, Math.floor(Number(parts.get('INTERVAL') ?? 1)) || 1),
    count: Number.isInteger(count) && count > 0 ? count : null,
    until: until ? readIcalTime(until, null) : null,
    byDay: byDay as Rule['byDay'],
    ...lists,
    weekStart: Math.max(0, WEEKDAYS.indexOf(parts.get('WKST') ?? 'MO')),
  };
}

/** The days of a rule from `first` to `last`, both included, that began on `start`. Counted from the start when it stops after a number of times. */
function daysOfRule(rule: Rule, start: number, first: number, last: number): number[] {
  const { freq, interval } = rule;
  const s = civil(start);
  let { byDay, byMonth, byMonthDay } = rule;
  // What it does not say, its first day does.
  if (byDay.length === 0 && byMonthDay.length === 0 && rule.byYearDay.length === 0) {
    if (freq === 'YEARLY') {
      if (byMonth.length === 0) byMonth = [s.m];
      byMonthDay = [s.d];
    } else if (freq === 'MONTHLY') byMonthDay = [s.d];
    else if (freq === 'WEEKLY') byDay = [{ w: s.w, n: 0 }];
  }
  const inYear = freq === 'YEARLY' && byMonth.length === 0;
  const fits = (n: number): boolean => {
    const c = civil(n);
    if (byMonth.length > 0 && !byMonth.includes(c.m)) return false;
    const length = civil(numberOf(c.y, c.m + 1, 0)).d;
    if (byMonthDay.length > 0 && !byMonthDay.includes(c.d) && !byMonthDay.includes(c.d - length - 1)) return false;
    if (rule.byYearDay.length > 0) {
      const at = n - numberOf(c.y, 1, 1) + 1;
      if (!rule.byYearDay.includes(at) && !rule.byYearDay.includes(at - (numberOf(c.y + 1, 1, 1) - numberOf(c.y, 1, 1)) - 1)) return false;
    }
    if (byDay.length === 0) return true;
    const from = inYear ? n - numberOf(c.y, 1, 1) : c.d - 1;
    const left = inYear ? numberOf(c.y, 12, 31) - n : length - c.d;
    return byDay.some((d) => d.w === c.w && (d.n === 0 || freq === 'DAILY' || freq === 'WEEKLY' || (d.n > 0 ? Math.floor(from / 7) + 1 === d.n : Math.floor(left / 7) + 1 === -d.n)));
  };

  const week = start - ((s.w - rule.weekStart + 7) % 7);
  /** First and last days of the period, the i-th from the start. */
  const period = (i: number): [number, number] => {
    const by = i * interval;
    if (freq === 'DAILY') return [start + by, start + by];
    if (freq === 'WEEKLY') return [week + by * 7, week + by * 7 + 6];
    if (freq === 'MONTHLY') return [numberOf(s.y, s.m + by, 1), numberOf(s.y, s.m + by + 1, 0)];
    return [numberOf(s.y + by, 1, 1), numberOf(s.y + by, 12, 31)];
  };
  const longest = interval * { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[freq];

  const out: number[] = [];
  let left = rule.count ?? Infinity;
  // Straight to where one looks, when nothing has to be counted.
  for (let i = rule.count === null ? Math.max(0, Math.floor((first - start) / longest) - 1) : 0; left > 0; i++) {
    const [a, b] = period(i);
    if (a > last) break;
    if (rule.count === null && b < first) continue;
    let days: number[] = [];
    for (let n = a; n <= b; n++) if (fits(n)) days.push(n);
    if (rule.bySetPos.length > 0) days = days.filter((_, at) => rule.bySetPos.includes(at + 1) || rule.bySetPos.includes(at - days.length));
    for (const n of days) {
      if (n < start) continue;
      if (left-- <= 0) break;
      if (n >= first && n <= last) out.push(n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The clock of a place

const clocks = new Map<string, Intl.DateTimeFormat | null>();
function clockOf(zone: string): Intl.DateTimeFormat | null {
  let clock = clocks.get(zone);
  if (clock === undefined) {
    try {
      clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    } catch {
      clock = null;
    }
    clocks.set(zone, clock);
  }
  return clock;
}
function readOffset(zone: string, at: number): number {
  const clock = clockOf(zone);
  if (!clock) return 0;
  const p = Object.fromEntries(clock.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at / 1000) * 1000;
}
const offsets = new Map<string, number>();
/** How far a clock is from universal time. It changes twice a year at most: read once a day. */
function offsetAt(zone: string, at: number): number {
  const day = Math.floor(at / MS);
  const midnight = (n: number) => {
    const key = `${zone} ${n}`;
    let known = offsets.get(key);
    if (known === undefined) offsets.set(key, (known = readOffset(zone, n * MS)));
    return known;
  };
  const a = midnight(day);
  return a === midnight(day + 1) ? a : readOffset(zone, at);
}

/** The moment it is that time there. An hour that does not exist is read by the clock from before; of one that comes twice, the first. */
function instantOf(day: number, minutes: number, zone: string | null): number {
  const at = day * MS + minutes * 60_000;
  if (!zone) return at;
  const before = offsetAt(zone, at - MS);
  if (offsetAt(zone, at - before) === before) return at - before;
  const after = offsetAt(zone, at + MS);
  return offsetAt(zone, at - after) === after ? at - after : at - before;
}

// ---------------------------------------------------------------------------
// A series

interface Series {
  base: When;
  /** Days for whole days, milliseconds else. */
  length: number;
  rules: Rule[];
  zone: string | null;
  extra: string[];
  from: string | null;
  skipped: Set<string>;
  moved: Map<string, { value: string; title?: string }>;
}

export const repeatOf = (properties: PropertyValues): readonly string[] => {
  const kept = properties[REPEAT_KEY];
  return Array.isArray(kept) ? kept : [];
};

const known = new WeakMap<object, Series | null>();
function seriesOf(properties: PropertyValues): Series | null {
  const lines = repeatOf(properties);
  if (lines.length === 0) return null;
  let series = known.get(properties);
  if (series === undefined) known.set(properties, (series = readSeries(properties.date, lines)));
  return series;
}
function readSeries(date: PropertyValue | undefined, lines: readonly string[]): Series | null {
  const base = parseWhen(date);
  if (!base) return null;
  const span = spanOf(base);
  const s: Series = { base, length: base.allDay ? (base.end ? toNumber(base.end) - toNumber(base.start) : 0) : span.end.getTime() - span.start.getTime(), rules: [], zone: null, extra: [], from: null, skipped: new Set(), moved: new Map() };
  for (const line of lines) {
    const at = line.indexOf(':');
    const rest = line.slice(at + 1);
    const kind = line.slice(0, at);
    if (kind === 'RRULE') {
      const rule = readRule(rest);
      if (rule) s.rules.push(rule);
    } else if (kind === 'TZID') s.zone = clockOf(rest) ? rest : null;
    else if (kind === 'RDATE') s.extra.push(rest);
    else if (kind === 'FROM') s.from = rest;
    else if (kind === 'EXDATE') s.skipped.add(rest);
    else if (kind === 'MOVED') {
      const m = rest.match(/^([^>]+)>([^>]+)(?:>([\s\S]*))?$/);
      if (m && parseWhen(m[2])) s.moved.set(m[1]!, { value: m[2]!, ...(m[3] ? { title: m[3] } : {}) });
    }
  }
  return s.rules.length > 0 || s.extra.length > 0 ? s : null;
}

const valueAt = (s: Series, key: string): string =>
  s.base.allDay ? writeWhen({ allDay: true, start: key, end: s.length ? toDay(toNumber(key) + s.length) : null }) : writeWhen({ allDay: false, start: key, end: s.length ? momentOf(new Date(Date.parse(key) + s.length)) : null });

/** The day a moment begins on, and its minutes, by the clock it follows. */
function wallOf(s: Series): { day: number; minutes: number } {
  const at = Date.parse(s.base.start);
  const wall = at + (s.zone ? offsetAt(s.zone, at) : 0);
  const day = Math.floor(wall / MS);
  return { day, minutes: Math.round((wall - day * MS) / 60_000) };
}
const firstDay = (s: Series) => toDay(wallOf(s).day);

/** Its starts between two days by its own clock, one day more on each side for a moment. */
function startsIn(s: Series, first: number, last: number): string[] {
  const keys = new Set<string>();
  if (s.base.allDay) {
    const start = toNumber(s.base.start);
    for (const rule of s.rules) for (const n of daysOfRule(rule, start, first, rule.until ? Math.min(last, toNumber(rule.until.slice(0, 10))) : last)) keys.add(toDay(n));
  } else {
    const { day: start, minutes } = wallOf(s);
    for (const rule of s.rules)
      for (const n of daysOfRule(rule, start, first - 1, last + 1)) {
        const key = momentOf(new Date(instantOf(n, minutes, s.zone)));
        if (rule.until && (rule.until.length === 10 ? toDay(n) > rule.until : key > rule.until)) break;
        keys.add(key);
      }
  }
  // It began, whatever the rule says of that day.
  if (s.rules.length === 0) keys.add(s.base.start);
  for (const key of s.extra) keys.add(key);
  return [...keys];
}

/** Each time it happens between two days, both included. */
export function occurrences(properties: PropertyValues, first: string, last: string): Occurrence[] {
  const s = seriesOf(properties);
  if (!s) return [];
  if (s.from && s.from > first) first = s.from;
  if (first > last) return [];
  const from = dateOf(first).getTime();
  const to = dateOf(addDays(last, 1)).getTime();
  const touches = (value: string) => {
    const w = parseWhen(value)!;
    if (w.allDay) return w.start <= last && (w.end ?? w.start) >= first;
    const { start, end } = spanOf(w);
    return start.getTime() < to && (end.getTime() > from || start.getTime() >= from);
  };
  const long = s.base.allDay ? s.length : Math.ceil(s.length / MS);
  const out: Occurrence[] = [];
  for (const key of startsIn(s, toNumber(first) - long, toNumber(last))) {
    if (s.skipped.has(key) || s.moved.has(key)) continue;
    const value = valueAt(s, key);
    if (touches(value)) out.push({ key, value });
  }
  for (const [key, to] of s.moved) {
    if (!touches(to.value) || s.skipped.has(key)) continue;
    // Left from before the whole series changed: there is no such time any more.
    const day = toNumber(key.slice(0, 10));
    if (startsIn(s, day, day).includes(key)) out.push({ key, ...to });
  }
  return out.sort((a, b) => a.value.localeCompare(b.value));
}

export const repeats = (properties: PropertyValues): boolean => seriesOf(properties) !== null;

const FAR = 12 * 366;
const next = new WeakMap<object, { until: number; from: number; found: Occurrence | null }>();
/** The one that is on or comes next; the last one when it is over. */
export function occurrenceNow(properties: PropertyValues, now: Date = new Date()): Occurrence | null {
  const s = seriesOf(properties);
  if (!s) return null;
  const t = now.getTime();
  const kept = next.get(properties);
  if (kept && t >= kept.from && t < kept.until) return kept.found;
  const today = toDay(Math.floor((t - now.getTimezoneOffset() * 60_000) / MS));
  const endOf = (o: Occurrence) => {
    const { start, end } = spanOf(parseWhen(o.value)!);
    return Math.max(end.getTime(), start.getTime() + 1);
  };
  for (const days of [31, 366, FAR]) {
    const found = occurrences(properties, today, addDays(today, days)).find((o) => endOf(o) > t);
    if (found) {
      next.set(properties, { from: t, until: endOf(found), found });
      return found;
    }
  }
  // Over: its last time. A rule that stops does so within a lifetime.
  const found = occurrences(properties, spanOf(s.base).start.getTime() < t ? toDay(toNumber(s.base.start.slice(0, 10)) - 1) : today, today).at(-1) ?? null;
  next.set(properties, { from: t, until: t + 3_600_000, found });
  return found;
}

/** A date as it is to be read today: of what happens again, the next time. */
export function shownValue(object: Pick<AlvObject, 'properties'>, key: string, now?: Date): PropertyValue | undefined {
  const value = object.properties[key];
  return key === 'date' && object.properties[REPEAT_KEY] ? (occurrenceNow(object.properties, now)?.value ?? value) : value;
}

// ---------------------------------------------------------------------------
// In words

const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const and = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} et ${words.at(-1)!}`);
const rank = (n: number) => (n === -1 ? 'dernier' : n < 0 ? `${-n}e avant la fin,` : n === 1 ? '1er' : `${n}e`);

/** "Chaque lundi", "Tous les 2 mois, le 1er mardi, jusqu’au 30 juin". */
export function sayRepeat(properties: PropertyValues): string {
  const lines = repeatOf(properties);
  const date = parseWhen(properties.date);
  if (lines.length === 0 || !date) return '';
  const rules = lines.filter((l) => l.startsWith('RRULE:')).map(readRule);
  const rule = rules[0];
  if (!rule || rules.length > 1) return 'Se répète';
  const { freq, interval: n } = rule;
  const names = [...new Set(rule.byDay.map((d) => d.w))].sort((a, b) => a - b);
  const days = names.map((w) => DAYS[w]!);
  let text: string;
  if (freq === 'DAILY') text = n === 1 ? 'Chaque jour' : `Tous les ${n} jours`;
  else if (freq === 'WEEKLY') {
    if (n > 1) text = `Toutes les ${n} semaines${days.length > 0 ? `, ${and(days.map((d) => `le ${d}`))}` : ''}`;
    else if (days.length === 7) text = 'Chaque jour';
    else if (names.join() === '0,1,2,3,4') text = 'Du lundi au vendredi';
    else text = days.length > 0 ? `Chaque ${and(days)}` : 'Chaque semaine';
  } else {
    text = freq === 'MONTHLY' ? (n === 1 ? 'Chaque mois' : `Tous les ${n} mois`) : n === 1 ? 'Chaque année' : `Tous les ${n} ans`;
    // The day it is there: late in the evening, it is another one elsewhere.
    const day = date.allDay ? date.start : firstDay(seriesOf(properties)!);
    const one = rule.byDay.length === 1 ? rule.byDay[0]! : null;
    const nth = one && (one.n || (rule.bySetPos.length === 1 ? rule.bySetPos[0]! : 0));
    if (one && nth && freq === 'MONTHLY') text += `, le ${rank(nth)} ${DAYS[one.w]!}`;
    else if (rule.byDay.length === 0 && freq === 'MONTHLY') text += `, le ${and((rule.byMonthDay.length > 0 ? rule.byMonthDay : [Number(day.slice(8))]).map((d) => (d === -1 ? 'dernier jour' : d === 1 ? '1er' : String(d))))}`;
    else if (rule.byDay.length === 0 && rule.byMonthDay.length < 2 && rule.byMonth.length < 2) text += `, le ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00Z`))}`;
  }
  if (rule.count) text += `, ${rule.count} fois`;
  else if (rule.until) text += `, jusqu’au ${formatWhen(rule.until.slice(0, 10))}`;
  return text;
}
