/**
 * The people of a family tree on the Frise (decision 0056): a band for each,
 * from birth to death. What a tree says of its dates is often "about 1850", or
 * nothing: here an edge that is not sure is spread over the time it may stand
 * for, and one that nobody knows fades away, with no date made up. They are
 * read, never written. Pure. The dates are those of Hestia
 * (modules/hestia/packages/model/src/when.ts).
 */
import type { Moment } from './timeline';
import type { AlvObject, Id, ObjectType } from './types';
import { personIn } from './trees';
import { addDays, dateOf } from './when';

const YEAR = 365.2425 * 86_400_000;
/** "About", "before", "after": over so many years. */
const ABOUT = 5;
/** Over how long a life whose other end nobody knows fades away. */
const FADING = 60;
/** Not said to be dead, and born less than this ago: alive, for all one knows. As in Hestia. */
const OLDEST = 110;

/** What a tree says of someone, as it is written there. */
export interface Life {
  id: Id;
  tree: Id;
  name: string;
  birth: string;
  death: string;
  dead: boolean;
  sex: string;
}

/** Someone in a tree; null for what is not a person. */
export function lifeIn(tree: Id, id: Id, text: string | null): Life | null {
  const name = personIn(text);
  if (name === null) return null;
  const p = JSON.parse(text!) as Record<string, unknown>;
  const read = (v: unknown) => {
    const { date, place } = (v ?? {}) as { date?: unknown; place?: unknown };
    return { date: typeof date === 'string' ? date.trim() : '', place: typeof place === 'string' ? place : '' };
  };
  const [birth, death] = [read(p.birth), read(p.death)];
  return { id, tree, name, birth: birth.date, death: death.date, dead: p.dead === true || death.date !== '' || death.place !== '', sex: typeof p.sex === 'string' ? p.sex : '' };
}

interface Edge {
  /** It was then, somewhere in there. */
  from: number;
  to: number;
  /** In words, short: "1892", "vers 1890". */
  say: string;
}
const DATE = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/;

/** The first moment of a date of Hestia, and the last. */
function whole(date: string): [number, number] | null {
  const m = DATE.exec(date);
  if (!m) return null;
  const [, y, month, day] = m as unknown as [string, string, string | undefined, string | undefined];
  const from = `${y}-${month ?? '01'}-${day ?? '01'}`;
  const next = day ? addDays(from, 1) : month ? (month === '12' ? `${String(Number(y) + 1).padStart(4, '0')}-01-01` : `${y}-${String(Number(month) + 1).padStart(2, '0')}-01`) : `${String(Number(y) + 1).padStart(4, '0')}-01-01`;
  const [a, b] = [dateOf(from).getTime(), dateOf(next).getTime()];
  return Number.isNaN(a) || Number.isNaN(b) ? null : [a, b];
}

/** What a date of Hestia may stand for; null when it says nothing. */
export function edgeOf(when: string): Edge | null {
  if (!when) return null;
  if (when.startsWith('"')) {
    const year = /\b(\d{4})\b/.exec(when)?.[1];
    const span = year ? whole(year) : null;
    return span && { from: span[0], to: span[1], say: when.slice(1) };
  }
  const sign = /^[~<>]/.exec(when)?.[0];
  const [a, b] = when.replace(/^[~<>]/, '').split('/') as [string, string?];
  const first = whole(a);
  const last = b ? whole(b) : first;
  if (!first || !last) return null;
  const year = a.slice(0, 4);
  if (sign === '~') return { from: first[0] - ABOUT * YEAR, to: last[1] + ABOUT * YEAR, say: `vers ${year}` };
  if (sign === '<') return { from: first[0] - 2 * ABOUT * YEAR, to: first[0], say: `avant ${year}` };
  if (sign === '>') return { from: last[1], to: last[1] + 2 * ABOUT * YEAR, say: `après ${year}` };
  if (b) return { from: first[0], to: last[1], say: `entre ${year} et ${b.slice(0, 4)}` };
  return { from: first[0], to: last[1], say: year };
}
/** An exact day is one: its edge is sharp. */
const spread = (e: Edge) => (e.to - e.from > 1.1 * 86_400_000 ? e.to - e.from : 0);

/**
 * A band for each of those the tree says something of the dates of. Whoever is
 * alive goes on to today; of whom one does not know the death, the band fades
 * from the birth on, and the other way round.
 */
export function livesOf(lives: readonly Life[], object: AlvObject, type: ObjectType | undefined, now = new Date()): Moment[] {
  return lives.flatMap((life): Moment[] => {
    const birth = edgeOf(life.birth);
    const death = edgeOf(life.death);
    const base = { id: `${object.id}.${life.id}`, object, type, title: life.name, said: 'life' as const };
    if (birth && death) {
      // Written the wrong way round, or both only "about" the same year: still a band.
      const [start, end] = [Math.min(birth.from, death.from), Math.max(birth.to, death.to)];
      const half = (end - start) / 2;
      return [{ ...base, start, end, when: `${birth.say} – ${death.say}`, fades: [Math.min(spread(birth), half), Math.min(spread(death), half)] }];
    }
    if (birth) {
      if (birth.from > now.getTime()) return [];
      const alive = !life.dead && now.getTime() - birth.from < OLDEST * YEAR;
      if (alive) return [{ ...base, start: birth.from, end: Math.max(now.getTime(), birth.to), when: `${life.sex === 'f' ? 'née' : life.sex === 'm' ? 'né' : 'naissance'} ${/^\d/.test(birth.say) ? 'en ' : ''}${birth.say}`, fades: [Math.min(spread(birth), (now.getTime() - birth.from) / 2), 0] }];
      return [{ ...base, start: birth.from, end: birth.to + FADING * YEAR, when: `${birth.say} – ?`, fades: [spread(birth), FADING * YEAR] }];
    }
    if (death) return [{ ...base, start: death.from - FADING * YEAR, end: death.to, when: `? – ${death.say}`, fades: [FADING * YEAR, spread(death)] }];
    return [];
  });
}

/** With the people of each tree, in place of the day the tree was made. */
export function withLives(moments: readonly Moment[], lives: ReadonlyMap<Id, readonly Life[]>, now = new Date()): Moment[] {
  const told = new Set<Id>();
  return moments.flatMap((m) => {
    const its = lives.get(m.object.id);
    if (!its || told.has(m.object.id)) return [m];
    told.add(m.object.id);
    const bands = livesOf(its, m.object, m.type, now);
    return m.said === 'made' && bands.length > 0 ? bands : [m, ...bands];
  });
}
