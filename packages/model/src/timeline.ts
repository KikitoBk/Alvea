/**
 * The Frise (decision 0056): all that has a date on one line of time, from the
 * century to the hour. What each thing says of when it is, where it stands, what
 * is told as a number for want of room, and the marks of the calendar. Nothing
 * is stored. Pure: the app says how wide a title is, and draws.
 *
 * Time is in milliseconds, `scale` is how many of them a pixel holds.
 */
import { isDone, dateFields, mainDateKey } from './calendar';
import { fileKind } from './files';
import { coverOf } from './media';
import { isPlace } from './places';
import { occurrences, repeats, sayRepeat } from './repeat';
import type { AlvObject, ObjectType } from './types';
import { addDays, dateOf, dayOf, formatWhen, parseWhen, spanOf, writeWhen } from './when';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YEAR = 365.2425 * DAY;

// ---------------------------------------------------------------------------
// When things are

/** Where its date comes from: written here, said by a catalogue, only the day it was made, or someone's life, said by a family tree (`lives.ts`). */
export type Said = 'own' | 'out' | 'made' | 'life';

export interface Moment {
  /** Its object, and which time of what happens again. */
  id: string;
  object: AlvObject;
  type: ObjectType | undefined;
  /** The name of that one time, when it is not the object's. */
  title?: string;
  said: Said;
  /** The property that says it, when one gave it. */
  key?: string;
  start: number;
  /** The same as `start` when it lasts nothing. */
  end: number;
  /** In words. */
  when: string;
  /** Somewhere in there, or without an end: nothing says exactly. */
  soft?: boolean;
  /** Over how long each end of it comes and goes, when it is not sure: in milliseconds. */
  fades?: readonly [number, number];
  /** It has a time of the day. */
  timed?: boolean;
  done?: boolean;
  /** All the times of what happens again, as one: seen from where they would touch. */
  every?: number;
  /** One of these times: seen from nearer than that. */
  one?: number;
}

/** So many times of what happens again are told one by one, the nearest to today. */
const TIMES_TOLD = 400;
/** What never stops is followed this far. */
const AHEAD = 2 * YEAR;

/** What is not a thing one has, but something that was done: it is told by how much there is of it (`closingPulses`, `changePulses`). */
const isPast = (o: AlvObject, type: ObjectType | undefined): boolean => (type?.key === 'issue' || type?.key === 'pull_request') && o.properties.state !== 'open' && o.properties.state !== 'draft';

/** The date one gave it: the one that counts for its type, else any other. */
function ownDate(o: AlvObject, type: ObjectType | undefined): { key: string; value: string } | null {
  const main = mainDateKey(type);
  for (const key of new Set([main, ...dateFields(type).filter((d) => !d.source || d.source === 'google').map((d) => d.key), 'date'])) {
    const value = o.properties[key];
    if (typeof value === 'string' && parseWhen(value)) return { key, value };
  }
  return null;
}
const yearStart = (year: number) => dateOf(`${String(year).padStart(4, '0')}-01-01`).getTime();

/** When each thing is: its date, else the day it came out, else the day it was made. */
export function momentsOf(objects: readonly AlvObject[], typeOf: (o: AlvObject) => ObjectType | undefined, now = new Date()): Moment[] {
  const out: Moment[] = [];
  for (const object of objects) {
    const type = typeOf(object);
    const base = { id: object.id, object, type };
    const say = (value: string, said: Said, more: Partial<Moment> = {}): Moment => {
      const when = parseWhen(value)!;
      const { start, end } = spanOf(when);
      return { ...base, said, start: start.getTime(), end: end.getTime(), when: formatWhen(value, now), ...(when.allDay ? {} : { timed: true }), ...(isDone(object, type) ? { done: true } : {}), ...more };
    };
    const own = ownDate(object, type);
    if (own?.key === 'date' && repeats(object.properties)) out.push(...timesOf(object, say, now));
    else if (own) out.push(say(own.value, 'own', { key: own.key }));
    else if (isPast(object, type) || isPlace(object)) continue;
    else {
      const { release, released, year } = object.properties;
      if (typeof release === 'string' && parseWhen(release)) out.push(say(release, 'out'));
      // Of a book, only the year is known: it is somewhere in there.
      else if (typeof year === 'number' && Number.isInteger(year) && year >= 100 && year <= 2999) out.push({ ...base, said: 'out', start: yearStart(year), end: yearStart(year + 1), when: String(year), soft: true });
      else if (typeof released === 'string' && parseWhen(released)) out.push(say(released, 'out'));
      else {
        const at = Date.parse(object.createdAt);
        if (!Number.isNaN(at)) out.push({ ...base, said: 'made', start: at, end: at, when: `Ajouté le ${formatWhen(dayOf(new Date(at)), now)}`, timed: true });
      }
    }
  }
  return out;
}

function timesOf(object: AlvObject, say: (value: string, said: Said, more?: Partial<Moment>) => Moment, now: Date): Moment[] {
  const first = object.properties.date as string;
  const base = say(first, 'own');
  const until = Math.max(now.getTime(), base.start) + AHEAD;
  const all = occurrences(object.properties, dayOf(new Date(base.start)), dayOf(new Date(until)));
  if (all.length < 2) return [say(all[0]?.value ?? first, 'own')];
  const moments = all.map((o) => say(o.value, 'own', { id: `${object.id}@${o.key}`, ...(o.title ? { title: o.title } : {}) }));
  const goesOn = occurrences(object.properties, addDays(dayOf(new Date(until)), 1), addDays(dayOf(new Date(until)), 400)).length > 0;
  const start = moments[0]!.start;
  const end = goesOn ? until : moments.at(-1)!.end;
  const apart = (moments.at(-1)!.start - start) / (moments.length - 1);
  // Those of long ago, and of much later, are only in the whole.
  const near = moments.length <= TIMES_TOLD ? moments : [...moments].sort((a, b) => Math.abs(a.start - now.getTime()) - Math.abs(b.start - now.getTime())).slice(0, TIMES_TOLD);
  return [{ ...base, start, end, when: sayRepeat(object.properties) || base.when, every: apart, ...(goesOn ? { soft: true } : {}) }, ...near.map((m) => ({ ...m, one: apart }))];
}

/** Something was done then, so many times: told by how much there is of it, not one by one. */
export interface Pulse {
  at: number;
  count: number;
}
const inOrder = (pulses: Pulse[]) => pulses.sort((a, b) => a.at - b.at);
export const commitPulses = (commits: readonly AlvObject[]): Pulse[] =>
  inOrder(
    commits.flatMap((c) => {
      const when = parseWhen(c.properties.date);
      return when ? { at: spanOf(when).start.getTime(), count: 1 } : [];
    }),
  );
/** The issues that were settled, when they were. */
export const closingPulses = (objects: readonly AlvObject[]): Pulse[] =>
  inOrder(
    objects.flatMap(({ properties: { state, closed_at } }) => {
      const at = state === 'closed' && typeof closed_at === 'string' ? Date.parse(closed_at) : NaN;
      return Number.isNaN(at) ? [] : [{ at, count: 1 }];
    }),
  );
/** Each change in the history of these. `hour`: "2026-12-22T09", in universal time. */
export function changePulses(objects: readonly AlvObject[], history: ReadonlyArray<{ objectId: string; hour: string; count: number }>): Pulse[] {
  const shown = new Set(objects.map((o) => o.id));
  return inOrder(history.filter((h) => shown.has(h.objectId)).map((h) => ({ at: Date.parse(`${h.hour}:30:00Z`), count: h.count })).filter((p) => !Number.isNaN(p.at)));
}

/** A picture says more than a name. */
export const hasPicture = (o: AlvObject): boolean => coverOf(o) !== null || (typeof o.properties.hash === 'string' && fileKind(o.title, typeof o.properties.mime === 'string' ? o.properties.mime : '') === 'image');

// ---------------------------------------------------------------------------
// Scales

/** A quarter of an hour in 60 pixels. */
export const NEAREST = 15_000;
/** Some six centuries on a tablet. */
export const FARTHEST = 1.6e10;
/** Things are placed anew each time one is this much nearer: between two of these steps they only spread out. */
const STEP = Math.SQRT2;
export const STEPS = Math.ceil(Math.log(FARTHEST / NEAREST) / Math.log(STEP));
export const scaleAt = (step: number): number => NEAREST * STEP ** step;
/** The step that holds for a scale: never one where things would be closer than they were placed. */
export const stepFor = (scale: number): number => Math.max(0, Math.min(STEPS, Math.ceil(Math.log(scale / NEAREST) / Math.log(STEP) - 1e-6)));
/** The years one can go to. */
export const FIRST = -58_980_000_000_000; // the year 101
export const LAST = 32_503_680_000_000; // the year 3000

export interface Sight {
  /** The moment at the middle. */
  at: number;
  scale: number;
}
export const within = ({ at, scale }: Sight): Sight => ({ at: Math.max(FIRST, Math.min(LAST, at)), scale: Math.max(NEAREST, Math.min(FARTHEST, scale)) });
/** Nearer or farther, what is `x` pixels from the middle staying there. */
export const closer = (s: Sight, by: number, x: number): Sight => {
  const scale = Math.max(NEAREST, Math.min(FARTHEST, s.scale / by));
  return within({ at: s.at + x * (s.scale - scale), scale });
};
/** To see from one moment to another in so many pixels. */
export const seeing = (from: number, to: number, width: number): Sight => within({ at: (from + to) / 2, scale: Math.max(to - from, 1) / Math.max(width, 1) });

/**
 * From one sight to another as a camera would go: it draws back when it is far,
 * passes over, and comes down (van Wijk and Nuij, 2003). `width`: of the screen.
 */
export function flight(from: Sight, to: Sight, width: number): { length: number; at(t: number): Sight } {
  const RHO = 1.42;
  const [w0, w1] = [from.scale * width, to.scale * width];
  const d = to.at - from.at;
  const far = Math.abs(d);
  if (far < 1e-6 * w0) {
    const length = Math.abs(Math.log(w1 / w0)) / RHO;
    return { length, at: (t) => (t >= 1 ? to : { at: from.at + d * t, scale: from.scale * (w1 / w0) ** t }) };
  }
  const b = (w: number, sign: number) => (w1 * w1 - w0 * w0 + sign * RHO ** 4 * far * far) / (2 * w * RHO * RHO * far);
  const r = (x: number) => Math.log(Math.sqrt(x * x + 1) - x);
  const r0 = r(b(w0, 1));
  const r1 = r(b(w1, -1));
  const length = (r1 - r0) / RHO;
  return {
    length: Math.abs(length),
    at(t) {
      if (t <= 0) return from;
      if (t >= 1) return to;
      const s = t * length;
      const u = (w0 / (RHO * RHO * far)) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0));
      return { at: from.at + u * d, scale: (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0) / width };
    },
  };
}

/** Where it opens: around today, wide enough for the dates one gave nearby, never so wide that they are a heap. */
export function opening(moments: readonly Moment[], now: number, width: number): Sight {
  const own = moments.filter((m) => m.said === 'own' && !m.every);
  const some = own.length >= 3 ? own : moments.filter((m) => !m.every && m.said !== 'life');
  // Nothing but people: all of them.
  if (some.length === 0 && moments.length > 0 && moments.every((m) => m.said === 'life')) {
    const [from, to] = [Math.min(...moments.map((m) => m.start)), Math.max(...moments.map((m) => m.end))];
    return seeing(from - (to - from) * 0.12, to + (to - from) * 0.08, width);
  }
  const gaps = some.map((m) => (m.start <= now && m.end >= now ? 0 : Math.min(Math.abs(m.start - now), Math.abs(m.end - now)))).sort((a, b) => a - b);
  const half = Math.max(12 * DAY, Math.min(200 * DAY, (gaps[Math.min(gaps.length, 16) - 1] ?? 0) * 1.12));
  // What is coming counts a little more than what is over.
  return seeing(now - half * 0.9, now + half * 1.1, width);
}

// ---------------------------------------------------------------------------
// Where things stand

export interface Thing {
  start: number;
  end: number;
  /** Which goes first when there is not room for all: 0, then 1… */
  rank: number;
  /** Pixels its name takes, on one line. */
  width: number;
  /** When there is room around it: wider, on so many lines. */
  large?: { width: number; rows: number };
  /** Never above the first half of the lines. */
  low?: boolean;
  /** The steps it is there for, both included; all of them without. */
  from?: number;
  to?: number;
  /** From farther than this step it is only counted: a dentist says nothing of a century. */
  named?: number;
}

/** After the name of a thing, before the next one on its line. */
export const GAP = 6;

/** Of a title, on the screen: beyond this it is cut. */
const NAME = 188;
/** What happens again is told one by one from where its times are this far from each other. */
const APART = 140;
/** Around a name, on one line and in a card. */
const AROUND = 19;
const IN_CARD = 26;
export const LINES = { band: 1, card: 2, picture: 3 };
/** How wide a picture is, on its three lines: a cover stands, a photograph lies. On one line, a photograph is small, but no name. */
export const PICTURE = { cover: 62, photo: 128, small: 44 };

/** Dates one gave first, those that last before the others; then what came out, and what goes on again and again; then what was only added. */
const rankOf = (m: Moment): number => (m.said === 'life' ? 0 : m.said === 'own' ? (m.every ? 3 : m.end - m.start > DAY * 1.1 ? 0 : 1) : m.said === 'out' ? 2 : 4);
/** The largest scale at which it goes by its name: what lasts, from where one sees it last; what has an hour, when a day has some width. */
function namedFrom(m: Moment): number {
  const lasts = m.end - m.start;
  if (m.every) return lasts / 90;
  if (m.said === 'out') return YEAR / 1.5;
  return Math.max(lasts / 5, DAY / (m.said === 'made' ? 20 : m.timed ? 10 : 1.7));
}
const stepIn = (scale: number) => Math.max(0, Math.min(STEPS, Math.floor(Math.log(scale / NEAREST) / Math.log(STEP) + 1e-6)));

/** What to place, from moments. `measure`: how wide a text is, small or as the title of a card; `first`: the one just moved, which has its place before any other. */
export function thingsOf(moments: readonly Moment[], measure: (text: string, as: 'line' | 'title' | 'more') => number, first?: string): Thing[] {
  return moments.map((m) => {
    const title = m.title ?? (m.object.title || 'Sans titre');
    const apart = m.every ?? m.one;
    // Where one time of it takes over from the whole.
    const step = apart === undefined ? 0 : Math.max(0, Math.min(STEPS + 1, Math.floor(Math.log(apart / APART / NEAREST) / Math.log(STEP)) + 1));
    const name = Math.min(NAME, measure(title, 'line'));
    const cover = coverOf(m.object) !== null;
    const photo = !cover && hasPicture(m.object);
    const width = photo ? PICTURE.small : (m.one ? Math.min(name, APART - GAP - AROUND) : name) + AROUND;
    const text = Math.min(NAME, Math.max(measure(title, 'title'), measure(m.when, 'more')));
    const large = cover
      ? { width: PICTURE.cover + Math.min(150, text) + IN_CARD, rows: LINES.picture }
      : photo
        ? { width: PICTURE.photo, rows: LINES.picture }
        : m.said === 'made'
          ? undefined
          : m.every
            ? undefined
            : // What lasts is a band: its dates follow its name.
              m.end - m.start > DAY * 1.1
              ? { width: name + 10 + measure(m.when, 'more') + AROUND, rows: LINES.band }
              : { width: Math.max(96, text + IN_CARD), rows: LINES.card };
    return {
      start: m.start,
      end: m.end,
      rank: m.id === first ? -1 : rankOf(m),
      width,
      ...(m.id === first ? {} : { named: stepIn(namedFrom(m)) }),
      ...(large ? { large } : {}),
      // What was only added never fills the sky.
      ...(m.said === 'made' ? { low: true } : {}),
      ...(m.every ? { from: step } : m.one ? { to: step - 1 } : {}),
    };
  });
}

export interface Crowd {
  /** The part of the calendar they are in. */
  from: number;
  to: number;
  /** The first and the last of them. */
  first: number;
  last: number;
  middle: number;
  things: number[];
}

export interface Standing {
  /** Things on lines, the first of the line nearest to the ground, each sorted by time. */
  rows: ReadonlyArray<readonly number[]>;
  /** Of a thing: its line, or -1. */
  row(thing: number, step: number): number;
  isLarge(thing: number, step: number): boolean;
  /** Those of a step between two moments. */
  seen(step: number, from: number, to: number): number[];
  /** What has no room at a step, by day, month or year. */
  groups(step: number): readonly Crowd[];
}

/** The lines it takes for all of these to have their place, seen from there. */
export function linesFor(things: readonly Thing[], scale: number): number {
  const free: number[] = [];
  for (const t of [...things].sort((a, b) => a.start - b.start)) {
    const line = free.findIndex((until) => until <= t.start);
    free[line < 0 ? free.length : line] = Math.max(t.end, t.start + (t.width + GAP) * scale);
  }
  return free.length;
}
/** The lines all of these could fill, no more than `most`. */
export function linesWanted(things: readonly Thing[], most: number): number {
  let lines = 0;
  for (const t of things) if ((lines += t.large?.rows ?? 1) >= most) return most;
  return lines;
}

/**
 * Gives each thing its line, for every scale at once. From afar to near: what
 * has a place keeps it, and others come where there is room for them. So
 * nothing jumps while one goes nearer, nothing covers anything, and where one
 * looks changes nothing.
 */
export function stand(things: readonly Thing[], count: number): Standing {
  const n = things.length;
  const half = Math.min(count, Math.max(4, Math.round(count / 2)));
  const rows: number[][] = Array.from({ length: count }, () => []);
  const line = new Int16Array(n).fill(-1);
  const since = new Int16Array(n).fill(-1);
  const largeSince = new Int16Array(n).fill(-1);
  /** Until one is this near, there is no use looking again. */
  const wait = new Float64Array(n).fill(Infinity);
  const waitLarge = new Float64Array(n).fill(Infinity);
  const start = Float64Array.from(things, (t) => t.start);
  const end = Float64Array.from(things, (t) => t.end);
  const width = Float64Array.from(things, (t) => t.width);
  const finest = Int16Array.from(things, (t) => t.from ?? 0);
  const coarsest = Int16Array.from(things, (t) => t.to ?? STEPS);
  const named = Int16Array.from(things, (t) => Math.min(t.to ?? STEPS, t.named ?? STEPS));

  /** The first of a line that starts there or later. */
  const place = (row: readonly number[], s: number) => {
    let lo = 0;
    let hi = row.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (start[row[mid]!]! < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  /** The largest scale at which one stands clear of the next. */
  const clear = (a: number, w: number, b: number) => (end[a]! > start[b]! ? 0 : (start[b]! - start[a]!) / (w + GAP));
  /** The largest scale at which a thing so wide has room on a line. */
  const room = (row: readonly number[], i: number, w: number, step: number) => {
    const at = place(row, start[i]!);
    let most = Infinity;
    for (let j = at - 1; j >= 0; j--) {
      const o = row[j]!;
      if (o === i || finest[o]! > step) continue;
      most = clear(o, width[o]!, i);
      break;
    }
    for (let j = at; j < row.length; j++) {
      const o = row[j]!;
      if (o === i || finest[o]! > step) continue;
      return Math.min(most, start[o] === start[i] ? 0 : clear(i, w, o));
    }
    return most;
  };
  const put = (row: number[], i: number) => row.splice(place(row, start[i]!), 0, i);

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => things[a]!.rank - things[b]!.rank || start[a]! - start[b]! || end[b]! - end[a]! || a - b);
  let left = order;
  const placed: number[] = [];
  for (let step = STEPS; step >= 0 && (left.length > 0 || placed.length > 0); step--) {
    const scale = scaleAt(step);
    // Told as one until then: its line is free again.
    if (placed.some((i) => finest[i]! === step + 1)) wait.fill(Infinity), waitLarge.fill(Infinity);
    const still: number[] = [];
    for (const i of left) {
      if (finest[i]! > step) continue;
      if (named[i]! < step || wait[i]! < scale) {
        still.push(i);
        continue;
      }
      const most = things[i]!.low ? half : count;
      let best = 0;
      let on = -1;
      for (let r = 0; r < most && on < 0; r++) {
        const fits = room(rows[r]!, i, width[i]!, step);
        if (fits >= scale) on = r;
        else if (fits > best) best = fits;
      }
      if (on < 0) {
        wait[i] = best;
        still.push(i);
        continue;
      }
      put(rows[on]!, i);
      line[i] = on;
      since[i] = step;
      placed.push(i);
    }
    left = still;
    // What still waits for room comes first: nobody takes more than a line beside it.
    const waiting = Float64Array.from(left.filter((i) => named[i]! >= step), (i) => start[i]!).sort();
    for (const i of placed) {
      const { large } = things[i]!;
      if (!large || largeSince[i]! >= 0 || waitLarge[i]! < scale || finest[i]! > step) continue;
      const r = line[i]!;
      if (r + large.rows > count) {
        waitLarge[i] = 0;
        continue;
      }
      const to = Math.max(end[i]!, start[i]! + large.width * scale);
      let lo = 0;
      let hi = waiting.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (waiting[mid]! < start[i]! - 40 * scale) lo = mid + 1;
        else hi = mid;
      }
      if (lo < waiting.length && waiting[lo]! <= to) continue;
      let fits = Infinity;
      for (let k = 0; k < large.rows; k++) fits = Math.min(fits, room(rows[r + k]!, i, large.width, step));
      if (fits < scale) {
        waitLarge[i] = fits;
        continue;
      }
      for (let k = 1; k < large.rows; k++) put(rows[r + k]!, i);
      width[i] = large.width;
      largeSince[i] = step;
    }
  }

  const alive = (i: number, step: number) => since[i]! >= step && finest[i]! <= step;
  const isLarge = (i: number, step: number) => largeSince[i]! >= step;
  const reach = (i: number, step: number) => Math.max(end[i]!, start[i]! + (isLarge(i, step) ? things[i]!.large!.width : things[i]!.width) * scaleAt(step));
  const kept = new Map<number, Crowd[]>();
  return {
    rows,
    row: (i, step) => (alive(i, step) ? line[i]! : -1),
    isLarge,
    seen(step, from, to) {
      const out: number[] = [];
      rows.forEach((row, r) => {
        const at = place(row, from);
        // The one before may reach here; those before it end before it starts.
        for (let j = at - 1; j >= 0; j--) {
          const i = row[j]!;
          if (!alive(i, step) || (line[i] !== r && !isLarge(i, step))) continue;
          if (line[i] === r && reach(i, step) >= from) out.push(i);
          break;
        }
        for (let j = at; j < row.length && start[row[j]!]! <= to; j++) {
          const i = row[j]!;
          if (line[i] === r && alive(i, step)) out.push(i);
        }
      });
      return out;
    },
    groups(step) {
      let groups = kept.get(step);
      if (!groups) {
        const without: number[] = [];
        for (let i = 0; i < n; i++) if (finest[i]! <= step && coarsest[i]! >= step && !alive(i, step)) without.push(i);
        kept.set(step, (groups = gather(without.sort((a, b) => start[a]! - start[b]!), start, step)));
      }
      return groups;
    },
  };
}

/** A count takes this much on the line of time. */
const COUNT = 46;
function gather(sorted: readonly number[], start: Float64Array, step: number): Crowd[] {
  const cell = cellFor(scaleAt(step) * COUNT);
  const out: Crowd[] = [];
  for (const i of sorted) {
    const at = start[i]!;
    const last = out.at(-1);
    if (last && at < last.to) last.things.push(i);
    else {
      const from = cell.start(at);
      out.push({ from, to: cell.next(from), first: at, last: at, middle: at, things: [i] });
    }
  }
  for (const g of out) {
    g.last = start[g.things.at(-1)!]!;
    g.middle = start[g.things[g.things.length >> 1]!]!;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The calendar

export interface Unit {
  key: 'century' | 'decade' | 'year' | 'quarter' | 'month' | 'week' | 'day' | 'quarterDay' | 'hour';
  /** About how long. */
  length: number;
  start(at: number): number;
  next(start: number): number;
}
const day = (y: number, m: number, d: number, h = 0) => {
  const at = new Date(2000, m, d, h);
  // A year of two figures would be read as one of the last century.
  at.setFullYear(y, m, d);
  return at.getTime();
};
const years = (key: Unit['key'], by: number): Unit => ({
  key,
  length: by * YEAR,
  start: (at) => day(Math.floor(new Date(at).getFullYear() / by) * by, 0, 1),
  next: (s) => day(new Date(s).getFullYear() + by, 0, 1),
});
const months = (key: Unit['key'], by: number): Unit => ({
  key,
  length: (by * YEAR) / 12,
  start: (at) => {
    const d = new Date(at);
    return day(d.getFullYear(), Math.floor(d.getMonth() / by) * by, 1);
  },
  next: (s) => {
    const d = new Date(s);
    return new Date(d.getFullYear(), d.getMonth() + by, 1).getTime();
  },
});
const days = (key: Unit['key'], by: number): Unit => ({
  key,
  length: by * DAY,
  start: (at) => {
    const d = new Date(at);
    return day(d.getFullYear(), d.getMonth(), d.getDate() - (by === 7 ? (d.getDay() + 6) % 7 : 0));
  },
  next: (s) => {
    const d = new Date(s);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + by).getTime();
  },
});
const hours = (key: Unit['key'], by: number): Unit => ({
  key,
  length: by * HOUR,
  start: (at) => {
    const d = new Date(at);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(d.getHours() / by) * by).getTime();
  },
  next: (s) => {
    const d = new Date(s);
    const to = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + by).getTime();
    // The night the clocks go back has an hour twice.
    return to > s ? to : s + by * HOUR;
  },
});
export const UNITS = {
  century: years('century', 100),
  decade: years('decade', 10),
  year: years('year', 1),
  quarter: months('quarter', 3),
  month: months('month', 1),
  week: days('week', 7),
  day: days('day', 1),
  quarterDay: hours('quarterDay', 6),
  hour: hours('hour', 1),
} satisfies Record<Unit['key'], Unit>;
const FROM_SMALL = Object.values(UNITS).reverse();
/** The smallest part of the calendar that lasts at least that. */
const cellFor = (length: number): Unit => FROM_SMALL.find((u) => u.length >= length) ?? UNITS.century;

const formats = new Map<string, Intl.DateTimeFormat>();
function write(at: number, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat('fr-FR', options)));
  return f.format(at);
}
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const roman = (n: number) => (n > 10 ? `${'X'.repeat(Math.floor(n / 10))}${ROMAN[n % 10]!}` : ROMAN[n]!);

/** What a part of the calendar is called where there is this much room; '' when nothing fits. `alone`: with nothing around to say the rest. */
export function nameOf(unit: Unit, at: number, room: number, alone = false): string {
  const d = new Date(at);
  const y = d.getFullYear();
  switch (unit.key) {
    case 'century':
      return alone ? `${roman(Math.floor(y / 100) + 1)}e siècle` : room >= 34 ? String(y) : '';
    case 'decade':
      return alone ? `Années ${y}` : room >= 38 ? String(y) : '';
    case 'year':
      return alone || room >= 38 ? String(y) : '';
    case 'quarter':
      return room >= 50 ? write(at, { month: 'short' }) : '';
    case 'month':
      return alone || room >= 82 ? write(at, { month: 'long' }) : room >= 42 ? write(at, { month: 'short' }) : '';
    case 'week':
      return room >= 56 ? write(at, { day: 'numeric', month: 'short' }) : '';
    case 'day':
      return alone ? write(at, { weekday: 'long', day: 'numeric' }) : room >= 74 ? write(at, { weekday: 'short', day: 'numeric' }) : room >= 24 ? String(d.getDate()) : '';
    case 'quarterDay':
    case 'hour':
      // Midnight goes by the name of its day.
      return d.getHours() === 0 || room < 40 ? '' : `${d.getHours()} h`;
    default:
      return '';
  }
}

/** What one is looking at, in words: "samedi 12 décembre 2026", "décembre 2026", "2026", "1926 – 2026". */
export function sayPeriod({ at, scale }: Sight, width: number): string {
  const span = scale * width;
  if (span < 4 * DAY) return write(at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (span < 100 * DAY) return write(at, { month: 'long', year: 'numeric' });
  if (span < 3 * YEAR) return String(new Date(at).getFullYear());
  return `${new Date(at - span / 2).getFullYear()} – ${new Date(at + span / 2).getFullYear()}`;
}

/** What one goes to at once: how much of time is on the screen. */
export const LEVELS = [
  { key: 'century', label: 'Siècle', span: 110 * YEAR },
  { key: 'year', label: 'Année', span: 1.08 * YEAR },
  { key: 'month', label: 'Mois', span: 33 * DAY },
  { key: 'day', label: 'Jour', span: 26 * HOUR },
] as const;
/** To one of them, from where one is: around now while it is in sight, a day from its first hour. `width`: what is free of the screen. */
export function atLevel(key: (typeof LEVELS)[number]['key'], from: Sight, now: number, width: number): Sight {
  const { span } = LEVELS.find((l) => l.key === key)!;
  const here = Math.abs(from.at - now) < (from.scale * width) / 2;
  const at = here ? now : from.at;
  // Of a century one sees above all what was.
  return within({ at: key === 'day' ? UNITS.day.start(at) + span / 2 - HOUR / 2 : key === 'century' && here ? at - span * 0.24 : at, scale: span / width });
}
/** The one a sight is nearest to. */
export const levelOf = ({ scale }: Sight, width: number): (typeof LEVELS)[number]['key'] => {
  const far = (span: number) => Math.abs(Math.log((scale * width) / span));
  return LEVELS.reduce((a, b) => (far(b.span) < far(a.span) ? b : a)).key;
};

const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
/** "1850", "XIXe siècle", "années 90", "mars 1998", "14 juillet 1789", "12/03/2024", "mars": from when to when; null when it is no date. */
export function readPeriod(text: string, now = new Date()): { from: number; to: number } | null {
  const plain = text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  const t = plain.replace(/^(en|le|au|vers|depuis) /, '');
  const of = (unit: Unit, y: number, m = 0, d = 1) => {
    if (y < 101 || y > 2999) return null;
    const from = day(y, m, d);
    // The 31st of June is no day.
    return new Date(from).getDate() === d ? { from, to: unit.next(from) } : null;
  };
  const year = (y: string) => (y.length > 2 ? Number(y) : Number(y) + (Number(y) > (now.getFullYear() % 100) + 10 ? 1900 : 2000));
  let m: RegExpMatchArray | null;
  if (/^aujourd.?hui$/.test(plain)) return of(UNITS.day, now.getFullYear(), now.getMonth(), now.getDate());
  if ((m = t.match(/^(\d{1,2}|[ivx]+) ?(?:e|er|eme)? ?siecle$/))) {
    const n = /\d/.test(m[1]!) ? Number(m[1]) : Array.from({ length: 30 }, (_, i) => i + 1).find((i) => roman(i).toLowerCase() === m![1]);
    return n ? of(UNITS.century, (n - 1) * 100) : null;
  }
  if ((m = t.match(/^annees? (\d{2}|\d{4})$/))) return of(UNITS.decade, Math.floor((m[1]!.length === 2 ? 1900 + Number(m[1]) : Number(m[1])) / 10) * 10);
  if ((m = t.match(/^\d{3,4}$/))) return of(UNITS.year, Number(t));
  if ((m = t.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/))) return Number(m[2]) < 1 || Number(m[2]) > 12 ? null : m[3] ? of(UNITS.day, Number(m[1]), Number(m[2]) - 1, Number(m[3])) : of(UNITS.month, Number(m[1]), Number(m[2]) - 1);
  if ((m = t.match(/^(?:(\d{1,2})[/.-])?(\d{1,2})[/.-](\d{4}|\d{2})$/))) return Number(m[2]) < 1 || Number(m[2]) > 12 ? null : m[1] ? of(UNITS.day, year(m[3]!), Number(m[2]) - 1, Number(m[1])) : of(UNITS.month, year(m[3]!), Number(m[2]) - 1);
  if ((m = t.match(/^(?:(?:lun|mar|mer|jeu|ven|sam|dim)[a-z]*\.? )?(?:(\d{1,2})(?:er)? )?([a-z]{3,9})\.?(?: (\d{2,4}))?$/))) {
    const index = MONTHS.findIndex((name) => name.startsWith(m![2]!));
    if (index < 0) return null;
    const y = m[3] ? year(m[3]) : now.getFullYear();
    return m[1] ? of(UNITS.day, y, index, Number(m[1])) : of(UNITS.month, y, index);
  }
  return null;
}

// ---------------------------------------------------------------------------
// How much of it there is

export interface Relief {
  /** From 0 to 1, how high it stands at a moment, seen at a scale. */
  at(moment: number, scale: number): number;
  count(from: number, to: number): number;
}

/** Pixels a slice of time takes: from this to twice this. */
const SLICE = 9;
/**
 * How much was done, as hills. The slices of time do not depend on where one
 * looks, and those of one scale turn into those of the next: they neither
 * tremble when one goes along, nor jump when one goes nearer.
 */
export function reliefOf(pulses: readonly Pulse[]): Relief {
  const at = Float64Array.from(pulses, (p) => p.at);
  const sums = new Float64Array(pulses.length + 1);
  pulses.forEach((p, i) => (sums[i + 1] = sums[i]! + p.count));
  const before = (t: number) => {
    let lo = 0;
    let hi = at.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (at[mid]! < t) lo = mid + 1;
      else hi = mid;
    }
    return sums[lo]!;
  };
  const count = (from: number, to: number) => before(to) - before(from);
  const highest = new Map<number, number>();
  const most = (slice: number) => {
    let top = highest.get(slice);
    if (top === undefined) {
      top = 1;
      for (let i = 0; i < at.length; ) {
        const n = Math.floor(at[i]! / slice);
        const next = (n + 1) * slice;
        const sum = count(n * slice, next);
        if (sum > top) top = sum;
        while (i < at.length && at[i]! < next) i++;
      }
      highest.set(slice, top);
    }
    return top;
  };
  /** Of a slice, high even when little was done: one commit is seen beside a hundred. */
  const height = (n: number, slice: number) => {
    const c = count(n * slice, (n + 1) * slice);
    return c === 0 ? 0 : 0.12 + 0.88 * Math.sqrt(c / most(slice));
  };
  const along = (t: number, slice: number) => {
    const x = t / slice - 0.5;
    const n = Math.floor(x);
    const f = x - n;
    const a = height(n, slice);
    const b = height(n + 1, slice);
    return a + (b - a) * (f * f * (3 - 2 * f));
  };
  return {
    count,
    at(t, scale) {
      if (at.length === 0) return 0;
      const wanted = Math.log2((scale * SLICE) / 60_000);
      const level = Math.floor(wanted);
      const f = wanted - level;
      const fine = 60_000 * 2 ** level;
      return along(t, fine) * (1 - f) + along(t, fine * 2) * f;
    },
  };
}

/** The part of the calendar a place on the hills stands for, and what it is called: "14 h", "samedi 12 décembre", "décembre 2026". */
export function sliceAt(at: number, scale: number, now = new Date()): { from: number; to: number; name: string } {
  const unit = cellFor(scale * 18);
  const from = unit.start(at);
  const to = unit.next(from);
  const d = new Date(from);
  const name =
    unit.key === 'hour' || unit.key === 'quarterDay'
      ? `${write(from, { weekday: 'long', day: 'numeric', month: 'long' })}, ${d.getHours()} h – ${new Date(to).getHours() || 24} h`
      : unit.key === 'day' || unit.key === 'week'
        ? `${unit.key === 'week' ? 'semaine du ' : ''}${write(from, { ...(unit.key === 'day' ? { weekday: 'long' } : {}), day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })}`
        : unit.key === 'month'
          ? write(from, { month: 'long', year: 'numeric' })
          : unit.key === 'quarter'
            ? `${write(from, { month: 'long' })} à ${write(to - DAY, { month: 'long', year: 'numeric' })}`
            : unit.key === 'year'
              ? String(d.getFullYear())
              : nameOf(unit, from, 0, true).toLowerCase();
  return { from, to, name };
}

/** Kept for what is made from here. */
export const dayAt = (at: number): string => writeWhen({ allDay: true, start: dayOf(new Date(at)), end: null });
