/**
 * Google Agenda (decision 0046): what Google says of an event, and what it
 * becomes here, an event like any other. Google keeps the date, the place and
 * the rest of what it brought; what one adds (a page, tags, links) is one's
 * own, and stays. Pure: the calls are in apps/web/src/data/agenda.ts.
 */
import { isMeal } from './meals';
import { occurrenceNow, occurrences, readIcalTime, readRule, REPEAT_KEY, repeatOf, repeats } from './repeat';
import type { AlvObject, Id, ObjectType, PropertyDef, PropertyValue, PropertyValues } from './types';
import { addDays, dayOf, momentOf, parseWhen, spanOf, writeWhen } from './when';
import { parseWhere, PLACE_KEY, SPOT, SPOT_KEY, writeWhere, type Where } from './where';

// ---------------------------------------------------------------------------
// What Google answers

export interface GoogleTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}
export interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> };
  start?: GoogleTime;
  end?: GoogleTime;
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: GoogleTime;
  attendees?: Array<{ email?: string; displayName?: string; self?: boolean; resource?: boolean; responseStatus?: string }>;
  visibility?: string;
  eventType?: string;
}
/** All one reads of it, and no more. */
export const GOOGLE_EVENT_FIELDS =
  'nextPageToken,nextSyncToken,items(id,status,summary,description,location,htmlLink,hangoutLink,conferenceData/entryPoints(entryPointType,uri),start,end,recurrence,recurringEventId,originalStartTime,attendees(email,displayName,self,resource,responseStatus),visibility,eventType)';

export interface GoogleCalendar {
  id: string;
  summary?: string;
  summaryOverride?: string;
  primary?: boolean;
  accessRole?: string;
  deleted?: boolean;
  hidden?: boolean;
}
/** A calendar one can tick: not those that only tell when someone is busy. One's own first. */
export function agendasOf(items: readonly GoogleCalendar[]): Array<{ id: string; key: string; name: string; primary: boolean }> {
  const rank = (c: GoogleCalendar) => (c.primary ? 0 : c.accessRole === 'owner' ? 1 : 2);
  return items
    .filter((c) => c.id && !c.deleted && !c.hidden && c.accessRole !== 'freeBusyReader')
    .map((c) => ({ c, name: (c.summaryOverride ?? c.summary ?? '').trim() || 'Agenda' }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.name.localeCompare(b.name, 'fr'))
    .map(({ c, name }) => ({ id: c.id, key: agendaKey(c.id), name, primary: Boolean(c.primary) }));
}

// ---------------------------------------------------------------------------
// Ids: the same on every device, so that two of them do not bring it twice

/** An agenda's id is often an e-mail address: it does not go around with each event. */
export function agendaKey(calendarId: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const char of calendarId.toLowerCase()) {
    const c = char.codePointAt(0)!;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** What the ids of an agenda's events start with, in an alvéole. */
export const agendaPrefix = (spaceId: Id, key: string): string => `google:${spaceId}:${key}-`;
export const googleObjectId = (spaceId: Id, key: string, eventId: string): Id => `${agendaPrefix(spaceId, key)}${eventId}`;
export function parseGoogleObjectId(id: Id): { spaceId: Id; agenda: string } | null {
  const m = id.match(/^google:([^:]+):([0-9a-z]+)-./);
  return m ? { spaceId: m[1]!, agenda: m[2]! } : null;
}

// ---------------------------------------------------------------------------
// The event here

/** Google no longer has it, or its agenda is not followed any more. */
export const GONE_KEY = 'google_gone';
export const GOOGLE_LINK_KEY = 'google_link';
const SHOWN: readonly PropertyDef[] = [
  { key: 'date', label: 'Date', kind: 'date', source: 'google' },
  { key: 'place', label: 'Lieu', kind: 'text', source: 'google' },
  { key: 'people', label: 'Avec', kind: 'text', source: 'google' },
  { key: 'url', label: 'Lien', kind: 'url', source: 'google' },
  { key: 'details', label: 'Détails', kind: 'text', multiline: true, source: 'google' },
];
const BROUGHT_KEYS = new Set([...SHOWN.map((d) => d.key), REPEAT_KEY, GOOGLE_LINK_KEY, GONE_KEY]);

/** Google has the last word on it. One that Google let go of, and that someone kept, is theirs. */
export const isFromGoogle = (o: Pick<AlvObject, 'id' | 'properties'>): boolean => o.id.startsWith('google:') && !o.properties[GONE_KEY];

/** Whether someone added something to it: a page, tags, a reminder. Where its address is says nothing more than Google does. Links are for the caller. */
export const hasOwn = (o: Pick<AlvObject, 'properties' | 'content'>): boolean =>
  (Array.isArray(o.content) ? o.content.length > 0 : o.content != null) || Object.entries(o.properties).some(([k, v]) => !BROUGHT_KEYS.has(k) && k !== SPOT_KEY && v != null && v !== '' && !(Array.isArray(v) && v.length === 0));

/** What to write for something to be there. Nothing is changed of what comes from Google: its address stays, and one says where that is. */
export function placedAt(object: Pick<AlvObject, 'id' | 'properties'>, where: Where | null): PropertyValues {
  if (!isFromGoogle(object)) return { [PLACE_KEY]: where && writeWhere(where) };
  const said = parseWhere(object.properties[PLACE_KEY]);
  return { [SPOT_KEY]: where && writeWhere(said ? { name: said.name, at: where.at } : where) };
}

/** What comes in numbers from an agenda, and has nothing of one's own: it does not go among the rest. */
export const isAgendaOnly = (o: Pick<AlvObject, 'id' | 'properties' | 'content'>): boolean => isFromGoogle(o) && !hasOwn(o);
/** Nor do the meals of each week (decision 0057): both are looked for by their date, on the menu, in a calendar. */
export const isAside = (o: Pick<AlvObject, 'id' | 'typeId' | 'properties' | 'content'>): boolean => isAgendaOnly(o) || (isMeal(o) && !(Array.isArray(o.content) && o.content.length > 0));

const variants = new WeakMap<ObjectType, ObjectType>();
/** The type of an object that comes from Google: the same, with what Google brought to be read only. */
export function typeFromGoogle(type: ObjectType): ObjectType {
  let made = variants.get(type);
  // Where its address is on the map is said beside it (decision 0060): nothing is changed at Google.
  if (!made) variants.set(type, (made = { ...type, properties: [...SHOWN.flatMap((d) => (d.key === 'place' ? [d, SPOT] : [d])), ...type.properties.filter((d) => !BROUGHT_KEYS.has(d.key))] }));
  return made;
}

// ---------------------------------------------------------------------------
// Reading an event

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const LONG = 4000;
/** Google keeps descriptions as a page or as a text: here, a text. */
export function plainText(html: string): string {
  const text = html
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const said = inner.replace(/<[^>]*>/g, '').trim();
      return !said || said === href || href.startsWith('mailto:') ? said || href : `${said} ${href}`;
    })
    .replace(/<li\b[^>]*>/gi, '\n– ')
    .replace(/<(?:br|\/p|\/div|\/h\d|\/ul|\/ol|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec?: string, hex?: string, name?: string) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
      return name ? (ENTITIES[name.toLowerCase()] ?? all) : code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    })
    .replace(/[ \t\u00a0]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > LONG ? `${text.slice(0, LONG).trimEnd()}…` : text;
}

const https = (url: string | undefined) => (url && /^https?:\/\//.test(url) ? url : null);
/** The start of an event: a day, or a moment. */
function startOf(t: GoogleTime | undefined): string | null {
  if (t?.date) return parseWhen(t.date)?.start ?? null;
  const at = t?.dateTime ? Date.parse(t.dateTime) : NaN;
  return Number.isNaN(at) ? null : momentOf(new Date(at));
}
function whenOf(e: GoogleEvent): string | null {
  const start = startOf(e.start);
  if (!start) return null;
  const allDay = start.length === 10;
  const end = startOf(e.end);
  // Google's last day is the one after.
  return writeWhen({ allDay, start, end: !end || (end.length === 10) !== allDay ? null : allDay ? addDays(end, -1) : end });
}

/** "EXDATE;TZID=Europe/Paris:20261224T140000,…" */
function datesIn(line: string, zone: string | null): string[] {
  const m = line.match(/^[A-Z]+((?:;[^:]*)?):(.*)$/);
  if (!m) return [];
  const own = m[1]!.match(/TZID=([^;]+)/)?.[1] ?? zone;
  return m[2]!.split(',').flatMap((d) => readIcalTime(d.split('/')[0]!, own) ?? []);
}
const BEFORE = ['RRULE', 'TZID', 'FROM', 'RDATE', 'EXDATE', 'MOVED'];
/** Always written the same way: two devices do not correct each other. */
const inOrder = (lines: Iterable<string>) => [...new Set(lines)].sort((a, b) => BEFORE.indexOf(a.split(':')[0]!) - BEFORE.indexOf(b.split(':')[0]!) || (a < b ? -1 : a > b ? 1 : 0));

const missed = (e: GoogleEvent): boolean => e.status === 'cancelled' || Boolean(e.attendees?.some((a) => a.self && a.responseStatus === 'declined'));
/** Where one works that day: a setting of Google's, not an event. */
const NOT_EVENTS = new Set(['workingLocation']);

interface Read {
  title: string;
  properties: PropertyValues;
  /** Someone else's, kept to themselves: one only knows they are busy. */
  veiled: boolean;
}
/** null: not to be shown. */
export function readGoogleEvent(e: GoogleEvent): Read | null {
  const date = whenOf(e);
  if (!date || missed(e) || NOT_EVENTS.has(e.eventType ?? '')) return null;
  const veiled = !e.summary && (e.visibility === 'private' || e.visibility === 'confidential');
  const people = (e.attendees ?? []).filter((a) => !a.self && !a.resource && a.responseStatus !== 'declined').flatMap((a) => (a.displayName ?? a.email?.split('@')[0] ?? '').replace(/,/g, ' ').trim() || []);
  const zone = e.start?.timeZone ?? null;
  const allDay = parseWhen(date)!.allDay;
  const lines = (e.recurrence ?? []).flatMap((line) => {
    if (/^RRULE/i.test(line)) return [`RRULE:${line.replace(/^RRULE:/i, '')}`];
    return /^(EXDATE|RDATE)/i.test(line) ? datesIn(line, zone).map((d) => `${line.slice(0, line.search(/[;:]/)).toUpperCase()}:${allDay ? d.slice(0, 10) : d}`) : [];
  });
  return {
    veiled,
    title: e.summary?.trim() ?? (veiled ? 'Occupé' : ''),
    properties: {
      date,
      place: e.location?.trim() || null,
      people: people.length > 12 ? `${people.slice(0, 12).join(', ')} et ${people.length - 12} autres` : people.join(', ') || null,
      url: https(e.hangoutLink) ?? https(e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri),
      details: plainText(e.description ?? '') || null,
      [REPEAT_KEY]: lines.length > 0 ? inOrder([...lines, ...(allDay || !zone ? [] : [`TZID:${zone}`])]) : null,
      [GOOGLE_LINK_KEY]: https(e.htmlLink),
    },
  };
}

// ---------------------------------------------------------------------------
// What changes here

export interface KnownEvent {
  title: string;
  properties: PropertyValues;
  deletedAt: string | null;
}
export interface AgendaPlan {
  create: Array<{ id: Id; title: string; properties: PropertyValues }>;
  /** Only what changed; null takes a value away. `back`: out of the trash, where Google had it put. */
  update: Array<{ id: Id; title?: string; properties: PropertyValues; back?: boolean }>;
  /** Google has them no more. */
  remove: Id[];
}

/** How far back an agenda is read when it is first ticked. */
export const AGENDA_PAST = 92;

const same = (a: PropertyValue | undefined, b: PropertyValue | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * From what Google answered to what is to be written. `known`: what this
 * alvéole has of this agenda, the trash included. `since`: everything was
 * asked from that day on, so what is not in the answer is gone; null: only
 * what changed was.
 */
export function planAgenda({ spaceId, agenda, events, known, since }: { spaceId: Id; agenda: string; events: readonly GoogleEvent[]; known: ReadonlyMap<Id, KnownEvent>; since: string | null }): AgendaPlan {
  const plan: AgendaPlan = { create: [], update: [], remove: [] };
  const idOf = (eventId: string) => googleObjectId(spaceId, agenda, eventId);
  const read = new Map<Id, Read | null>();
  for (const e of events) if (!e.recurringEventId) read.set(idOf(e.id), readGoogleEvent(e));

  // One time of a series, changed or cancelled: a line of the series. When the series is not one's own, an event.
  const changed = new Map<Id, Map<string, string | null>>();
  for (const e of events) {
    if (!e.recurringEventId) continue;
    const series = idOf(e.recurringEventId);
    const key = startOf(e.originalStartTime);
    const seriesHere = read.get(series) ?? (read.has(series) ? null : known.get(series));
    if (!key || !seriesHere) {
      read.set(idOf(e.id), readGoogleEvent(e));
      continue;
    }
    // It was one by itself, until the series came.
    if (known.has(idOf(e.id))) plan.remove.push(idOf(e.id));
    const now = readGoogleEvent(e);
    const mine = changed.get(series) ?? new Map<string, string | null>();
    mine.set(key, now ? `MOVED:${key}>${String(now.properties.date)}>${now.title}` : `EXDATE:${key}`);
    changed.set(series, mine);
  }
  for (const [id, lines] of changed) {
    if (read.has(id)) continue;
    // Only that one time changed: the series is as it was.
    const k = known.get(id)!;
    const others = repeatOf(k.properties).filter((l) => !lines.has(keyIn(l) ?? ''));
    read.set(id, { title: k.title, veiled: false, properties: { ...k.properties, [REPEAT_KEY]: tidy(k.title, k.properties, [...others, ...[...lines.values()].flatMap((l) => l ?? [])]) } });
  }

  for (const [id, now] of read) {
    const k = known.get(id);
    if (!now) {
      if (k) plan.remove.push(id);
      continue;
    }
    const repeat = now.properties[REPEAT_KEY];
    if (Array.isArray(repeat)) {
      const before = k ? repeatOf(k.properties) : [];
      const fresh = changed.get(id);
      // What Google did not say again: the times changed before, unless all was asked, and then only those too old to be in it.
      const kept = before.filter((l) => /^(EXDATE|MOVED):/.test(l) && !fresh?.has(keyIn(l)!) && (since === null || keyIn(l)!.slice(0, 10) < since));
      // Known here from its beginning, or from an earlier day than this device asks for: it stays so.
      const seen = before.find((l) => l.startsWith('FROM:'))?.slice(5);
      const from = before.length > 0 ? (seen && since && since < seen ? since : seen) : since;
      const starts = String(now.properties.date).slice(0, 10);
      now.properties[REPEAT_KEY] = tidy(now.title, now.properties, [...repeat, ...kept, ...[...(fresh?.values() ?? [])].flatMap((l) => l ?? []), ...(from && from > starts ? [`FROM:${from}`] : [])]);
    }
    if (!k) {
      plan.create.push({ id, title: now.title, properties: Object.fromEntries(Object.entries(now.properties).filter(([, v]) => v !== null)) });
      continue;
    }
    const gone = Boolean(k.properties[GONE_KEY]);
    // Put in the trash by someone: it stays there.
    if ((k.deletedAt && !gone) || now.veiled) continue;
    const properties = Object.fromEntries(Object.entries({ ...now.properties, [GONE_KEY]: null }).filter(([key, v]) => !same(k.properties[key], v)));
    if (now.title !== k.title || Object.keys(properties).length > 0) plan.update.push({ id, ...(now.title === k.title ? {} : { title: now.title }), properties, ...(k.deletedAt ? { back: true } : {}) });
  }

  if (since !== null)
    for (const [id, k] of known) if (!read.has(id) && !k.properties[GONE_KEY] && endsAfter(k.properties, since)) plan.remove.push(id);
  return plan;
}

/** Which time of a series a line is about. */
const keyIn = (line: string): string | null => line.match(/^(?:EXDATE|MOVED):([^>]+)/)?.[1] ?? null;

/** Without what says nothing: a time that is where it was to be, one that the series does not have any more. */
function tidy(title: string, properties: PropertyValues, lines: readonly string[]): string[] {
  const bare = { date: properties.date ?? null, [REPEAT_KEY]: lines.filter((l) => !/^(EXDATE|MOVED|FROM):/.test(l)) };
  // One it cannot follow: all is kept as Google said it.
  if (lines.some((l) => l.startsWith('RRULE:') && !readRule(l))) return inOrder(lines);
  return inOrder(
    lines.flatMap((l) => {
      const key = keyIn(l);
      if (!key) return [l];
      const day = key.length === 10 ? key : dayOf(new Date(key));
      const usual = occurrences(bare, day, day).find((o) => o.key === key);
      if (!usual) return [];
      const m = l.match(/^MOVED:[^>]+>([^>]+)(?:>([\s\S]*))?$/);
      if (!m) return [l];
      const name = m[2] && m[2] !== title ? `>${m[2]}` : '';
      return m[1] === usual.value && !name ? [] : [`MOVED:${key}>${m[1]!}${name}`];
    }),
  );
}

/** Whether Google would still say it, asked from that day on. */
function endsAfter(properties: PropertyValues, day: string): boolean {
  const from = Date.parse(`${day}T00:00Z`) + 86_400_000;
  const value = repeats(properties) ? occurrenceNow(properties, new Date(from))?.value : properties.date;
  const when = parseWhen(value);
  return when !== null && spanOf(when).end.getTime() > from;
}
