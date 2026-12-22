import { beforeAll, describe, expect, it } from 'vitest';
import {
  addMonths, aniListReleases, askAgainAfter, BASE_OBJECT_TYPES, calendarItems, coercePropertyValue, convertObject, dateFields, DAY_REMINDERS, dayOf, daysFrom, fitReminders, formatWhen, layoutDay, layoutRow, lastDay, mainDateKey, mangaBakaChapters, matchesFilter, monthWeeks,
  moveToDay, moveToMoment, parseWhen, pushPlan, reminderLabel, reminderNotices, reminderTime, releaseNotices, releasePatch, remindersOf, steamRelease, TIMED_REMINDERS, tmdbReleases, toIcs, tvMazeReleases, typesIn, wikidataRelease, withReminders, writeWhen,
  type AlvObject, type Found, type PropertyValues,
} from './index';

// France, where the clocks change: 29 March and 25 October 2026.
beforeAll(() => {
  process.env.TZ = 'Europe/Paris';
});

const types = typesIn(BASE_OBJECT_TYPES, null);
const type = (key: string) => types.find((t) => t.key === key)!;
const obj = (key: string, properties: PropertyValues, more: Partial<AlvObject> = {}): AlvObject => ({ id: `${key}1`, spaceId: 's', typeId: `type.${key}`, title: 'Chose', properties, content: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null, ...more });
const typeOf = (o: AlvObject) => types.find((t) => t.id === o.typeId);
const items = (...all: AlvObject[]) => calendarItems(all, typeOf);
const now = new Date('2026-12-22T12:00:00Z');

describe('dates', () => {
  it('reads days, moments and lengths, and nothing else', () => {
    expect(parseWhen('2026-12-22')).toEqual({ allDay: true, start: '2026-12-22', end: null });
    expect(parseWhen('2026-12-22T13:00Z/2026-12-22T14:30Z')).toEqual({ allDay: false, start: '2026-12-22T13:00Z', end: '2026-12-22T14:30Z' });
    // GitHub's own way of writing them.
    expect(parseWhen('2026-12-22T13:00:12.345Z')?.start).toBe('2026-12-22T13:00Z');
    // An end that makes no sense is no end.
    expect(parseWhen('2026-12-22/2026-12-20')?.end).toBeNull();
    expect(parseWhen('2026-12-22/2026-12-22T10:00Z')?.end).toBeNull();
    for (const bad of ['2026-02-30', 'demain', '', null, 12, '2026-12-22T25:00Z', 'a/b/c', '2026-12-22T13:00']) expect(parseWhen(bad)).toBeNull();
    const def = { key: 'd', label: 'D', kind: 'date' as const };
    expect(coercePropertyValue(def, '2026-12-22/2026-12-24')).toBe('2026-12-22/2026-12-24');
    expect(coercePropertyValue(def, '22/12/2026')).toBeNull();
  });

  it('moves them, keeping the hour across a change of clocks', () => {
    expect(moveToDay('2026-12-22/2026-12-24', '2026-12-30')).toBe('2026-12-30/2027-01-01');
    // 14:00 in Paris is 12:00 UTC in summer, 13:00 in winter.
    expect(moveToDay('2026-10-24T12:00Z/2026-10-24T13:00Z', '2026-10-26')).toBe('2026-10-26T13:00Z/2026-10-26T14:00Z');
    expect(moveToMoment('2026-12-22T13:00Z/2026-12-22T14:30Z', new Date('2026-12-23T08:00Z'))).toBe('2026-12-23T08:00Z/2026-12-23T09:30Z');
    expect(moveToMoment('2026-12-22', new Date('2026-12-23T08:00Z'))).toBe('2026-12-23T08:00Z/2026-12-23T09:00Z');
  });

  it('writes them as one says them', () => {
    const plain = (v: unknown) => formatWhen(v, now).replace(/[\u00a0\u202f]/g, ' ');
    expect(plain('2026-12-22')).toBe('22 déc.');
    expect(plain('2027-01-03')).toBe('3 janv. 2027');
    expect(plain('2026-12-22/2026-12-24')).toBe('22 – 24 déc.');
    expect(plain('2026-12-22T13:00Z')).toBe('22 déc. à 14:00');
    expect(plain('2026-12-22T13:00Z/2026-12-22T14:30Z')).toBe('22 déc., 14:00 – 15:30');
    expect(formatWhen('n’importe quoi')).toBe('n’importe quoi');
  });

  it('is due on its last day, and filtered by the day', () => {
    expect(lastDay('2026-12-22/2026-12-24')).toBe('2026-12-24');
    // Until midnight is not the next day.
    expect(lastDay('2026-12-22T20:00Z/2026-12-22T23:00Z')).toBe('2026-12-22');
    const o = obj('task', { due: '2026-12-22T23:30Z' }); // the 23rd in Paris
    expect(matchesFilter(o, { field: 'due', op: 'eq', value: '2026-12-23' })).toBe(true);
    expect(matchesFilter(o, { field: 'due', op: 'lt', value: '2026-12-23' })).toBe(false);
    const trip = obj('event', { date: '2026-12-20/2026-12-26' });
    expect(matchesFilter(trip, { field: 'date', op: 'eq', value: '2026-12-22' })).toBe(true);
    expect(matchesFilter(trip, { field: 'date', op: 'neq', value: '2026-12-22' })).toBe(false);
  });

  it('gives everything a date, and tasks only theirs', () => {
    for (const key of ['document', 'note', 'design', 'bug', 'file', 'media_item', 'issue']) expect(type(key).properties.filter((d) => d.key === 'date')).toHaveLength(1);
    expect(type('task').properties.some((d) => d.key === 'date')).toBe(false);
    expect(type('commit').properties.filter((d) => d.key === 'date')).toHaveLength(1);
    expect(mainDateKey(type('task'))).toBe('due');
    expect(mainDateKey(type('document'))).toBe('date');
    expect(dateFields(type('media_item')).map((d) => d.key)).toEqual(['release', 'date']);
    // Changing what it is keeps the day and the reminders.
    expect(convertObject(obj('note', { date: '2026-12-22', reminders: ['date@900'] }), type('task'), true).properties).toEqual({ due: '2026-12-22', reminders: ['due@900'] });
    expect(convertObject(obj('task', { due: '2026-12-22' }), type('event')).properties).toEqual({ date: '2026-12-22' });
  });
});

describe('the grid', () => {
  it('shows months whole, from Monday', () => {
    const weeks = monthWeeks('2026-12-15');
    expect(weeks[0]![0]).toBe('2026-11-30');
    expect(weeks.at(-1)!.at(-1)).toBe('2027-01-03');
    expect(monthWeeks('2027-02-10')).toHaveLength(4); // starts on a Monday, 28 days
    expect(monthWeeks('2026-03-10').flat()).toEqual(daysFrom('2026-02-23', 42));
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-12-31', -1)).toBe('2026-11-30');
  });

  it('puts each thing on the first line where it fits', () => {
    const at = (id: string, date: string) => obj('event', { date }, { id, title: id });
    const week = daysFrom('2026-12-21', 7);
    const bars = layoutRow(items(at('long', '2026-12-19/2026-12-23'), at('a', '2026-12-22'), at('b', '2026-12-24T09:00Z'), at('out', '2026-12-28'), at('end', '2026-12-26/2027-01-02')), week);
    expect(bars.map((b) => [b.item.object.id, b.lane, b.from, b.span, b.before, b.after])).toEqual([
      ['long', 0, 0, 3, true, false],
      ['a', 1, 1, 1, false, false],
      ['b', 0, 3, 1, false, false],
      ['end', 0, 5, 2, false, true],
    ]);
    // Nothing ever covers anything else.
    const many = items(...Array.from({ length: 60 }, (_, i) => at(`x${i}`, `${daysFrom('2026-12-15', 20)[(i * 7) % 20]}/${daysFrom('2026-12-15', 30)[(i * 7) % 20 + (i % 9)]}`)));
    const placed = layoutRow(many, week);
    for (const a of placed) for (const b of placed) if (a !== b && a.lane === b.lane) expect(a.from + a.span <= b.from || b.from + b.span <= a.from).toBe(true);
  });

  it('shares the width between what happens at the same time', () => {
    const at = (id: string, from: string, to: string) => obj('event', { date: `2026-12-22T${from}Z/2026-12-22T${to}Z` }, { id });
    const blocks = layoutDay(items(at('a', '08:00', '10:00'), at('b', '09:00', '11:00'), at('c', '10:00', '12:00'), at('d', '13:00', '13:05')), '2026-12-22');
    expect(blocks.map((b) => [b.item.object.id, b.top, b.height, b.column, b.columns])).toEqual([
      ['a', 540, 120, 0, 2],
      ['b', 600, 120, 1, 2],
      ['c', 660, 120, 0, 2],
      ['d', 840, 30, 0, 1],
    ]);
    // One that goes past midnight is on both days.
    const night = items(at('n', '22:00', '23:59'));
    expect(night[0]).toMatchObject({ first: '2026-12-22', last: '2026-12-23' });
    expect(layoutDay(night, '2026-12-23')[0]).toMatchObject({ top: 0, height: 59 });
  });
});

describe('reminders', () => {
  it('rings before the start, or before the end of what is due', () => {
    expect(reminderTime('2026-12-22T13:00Z/2026-12-22T15:00Z', { field: 'date', minutes: 30 })?.toISOString()).toBe('2026-12-22T12:30:00.000Z');
    expect(reminderTime('2026-12-22T13:00Z/2026-12-22T15:00Z', { field: 'due', minutes: 30 })?.toISOString()).toBe('2026-12-22T14:30:00.000Z');
    // A whole day: at nine, by the clock, even the day it changes.
    for (const day of ['2026-12-22', '2026-10-25', '2026-03-29']) {
      const at = reminderTime(day, { field: 'date', minutes: DAY_REMINDERS[0]! })!;
      expect([dayOf(at), at.getHours(), at.getMinutes()]).toEqual([day, 9, 0]);
    }
    expect(reminderTime('2026-12-20/2026-12-24', { field: 'due', minutes: 900 })?.getDate()).toBe(23);
  });

  it('says what it does', () => {
    expect(TIMED_REMINDERS.map((m) => reminderLabel(m, false))).toEqual(['À l’heure dite', '5 min avant', '10 min avant', '15 min avant', '30 min avant', '1 h avant', '2 h avant', 'La veille à la même heure', '2 jours avant', 'Une semaine avant']);
    expect(DAY_REMINDERS.map((m) => reminderLabel(m, true))).toEqual(['Le jour même à 9 h', 'La veille à 18 h', 'La veille à 9 h', '2 jours avant à 9 h', '3 jours avant à 9 h', 'Une semaine avant à 9 h']);
    expect(reminderLabel(90, false)).toBe('1 h 30 avant');
  });

  it('keeps those of each date apart, and fits them to a day or an hour', () => {
    const properties = { reminders: ['due@60', 'date@10', 'n’importe quoi'] };
    expect(remindersOf(properties)).toEqual([{ field: 'due', minutes: 60 }, { field: 'date', minutes: 10 }]);
    expect(withReminders(properties, 'date', [30, 5, 30])).toEqual(['due@60', 'date@5', 'date@30']);
    expect(withReminders({ reminders: ['date@5'] }, 'date', [])).toBeNull();
    expect(fitReminders([10, 60, 1440], true)).toEqual([-540, 900]);
    expect(fitReminders([-540, 900], false)).toEqual([60, 1440]);
  });

  it('leaves alone what is done, deleted, or has no date', () => {
    const task = (p: PropertyValues, more = {}) => reminderNotices(obj('task', { reminders: ['due@60'], due: '2026-12-22T13:00Z', ...p }, more), type('task'));
    expect(task({})).toMatchObject([{ id: 'reminder:task1:due:2026-12-22T12:00:00.000Z', title: 'Chose', kind: 'reminder' }]);
    expect(task({ status: 'done' })).toEqual([]);
    expect(task({ due: null })).toEqual([]);
    expect(task({}, { deletedAt: 'x' })).toEqual([]);
  });
});

describe('releases', () => {
  const media = (kind: string, p: PropertyValues = {}) => obj('media_item', { media_kind: kind, ref: 'x:1', ...p });
  const found = (f: Partial<Found>): Found => ({ next: null, over: false, ...f });

  it('reads each catalogue', () => {
    expect(aniListReleases({ status: 'RELEASING', nextAiringEpisode: { airingAt: Date.parse('2026-12-24T15:00Z') / 1000, episode: 5 } })).toEqual({ next: { at: '2026-12-24T15:00Z', label: 'Épisode 5' }, over: false });
    expect(aniListReleases({ status: 'NOT_YET_RELEASED', startDate: { year: 2027, month: 4, day: 3 } }).next).toEqual({ at: '2027-04-03', label: 'Première diffusion' });
    expect(aniListReleases({ status: 'NOT_YET_RELEASED', startDate: { year: 2027, month: 4 } }).next).toBeNull();
    expect(aniListReleases({ status: 'FINISHED' }).over).toBe(true);
    const show = tvMazeReleases({ status: 'Running', _embedded: { nextepisode: { season: 2, number: 3, airtime: '', airdate: '2026-12-25', airstamp: '2026-12-25T00:00:00+00:00' }, previousepisode: { season: 2, number: 2, airtime: '21:00', airdate: '2026-12-18', airstamp: '2026-12-19T02:00:00+00:00' } } });
    expect(show).toEqual({ next: { at: '2026-12-25', label: 'Saison 2, épisode 3' }, last: { at: '2026-12-19T02:00Z', label: 'Saison 2, épisode 2' }, over: false });
    const date = (time: string, precision: number, place?: string, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: { time, precision } } }, ...(place ? { qualifiers: { P291: [{ datavalue: { value: { id: place } } }] } } : {}) });
    const film = { claims: { P577: [date('+2027-05-07T00:00:00Z', 11, 'Q30'), date('+2027-05-05T00:00:00Z', 11, 'Q142'), date('+2027-00-00T00:00:00Z', 9)] } };
    expect(wikidataRelease(film, 'movie').next).toEqual({ at: '2027-05-05', label: 'Sortie du film' });
    expect(wikidataRelease({ claims: { P577: [date('+2027-00-00T00:00:00Z', 9)] } }, 'game').next).toBeNull();
    for (const text of ['12 Mar, 2027', 'Mar 12, 2027']) expect(steamRelease({ release_date: { coming_soon: true, date: text } }).next?.at).toBe('2027-03-12');
    expect(steamRelease({ release_date: { coming_soon: true, date: 'Q1 2027' } }).next).toBeNull();
    expect(tmdbReleases({ release_date: '2027-05-01', release_dates: { results: [{ iso_3166_1: 'FR', release_dates: [{ type: 3, release_date: '2027-05-05T00:00:00.000Z' }, { type: 5, release_date: '2027-01-01T00:00:00.000Z' }] }] } }, 'movie').next?.at).toBe('2027-05-05');
    expect(tmdbReleases({ status: 'Returning Series', next_episode_to_air: { air_date: '2027-01-02', season_number: 3, episode_number: 4 } }, 'series').next).toEqual({ at: '2027-01-02', label: 'Saison 3, épisode 4' });
    expect(mangaBakaChapters({ total_chapters: '1202', status: 'releasing' })).toEqual({ next: null, chapters: 1202, over: false });
    expect(mangaBakaChapters({ total_chapters: null }).chapters).toBeUndefined();
  });

  it('turns the next one into the latest out, episodes missed included', () => {
    const p = media('anime', releasePatch({}, found({ next: { at: '2026-12-23T15:00Z', label: 'Épisode 5' } }), now)!).properties;
    expect(p).toMatchObject({ release: '2026-12-23T15:00Z', release_label: 'Épisode 5' });
    expect(releasePatch(p, found({ next: { at: '2026-12-23T15:00Z', label: 'Épisode 5' } }), now)).toBeNull();
    expect(releasePatch(p, found({ next: { at: '2026-12-30T15:00Z', label: 'Épisode 6' } }), new Date('2026-12-24T12:00Z'))).toEqual({ release: '2026-12-30T15:00Z', release_label: 'Épisode 6', released: '2026-12-23T15:00Z', released_label: 'Épisode 5' });
    expect(releasePatch(p, found({ next: { at: '2027-01-13T15:00Z', label: 'Épisode 8' } }), new Date('2027-01-08T12:00Z'))).toMatchObject({ released: '2027-01-06T15:00Z', released_label: 'Épisodes 6 à 7' });
    // Over: what came out last stays on the calendar.
    expect(releasePatch(p, found({ over: true }), new Date('2026-12-24T12:00Z'))).toBeNull();
    // Put back to an unknown day: no longer announced, and not said to be out.
    expect(releasePatch(p, found({}), now)).toEqual({ release: null, release_label: null });
    // A catalogue that does not know it says nothing against one that does.
    expect(releasePatch(p, found({ unknown: true }), now)).toBeNull();
    expect(releasePatch(p, found({ unknown: true }), new Date('2026-12-24T12:00Z'))).toBeNull();
  });

  it('notices new chapters, never the first time nor backwards', () => {
    const first = releasePatch({}, found({ chapters: 120 }), now)!;
    expect(first).toEqual({ chapters_out: 120 });
    expect(releasePatch(first, found({ chapters: 121 }), now)).toEqual({ chapters_out: 121, released: '2026-12-22T12:00Z', released_label: 'Chapitre 121' });
    expect(releasePatch(first, found({ chapters: 123 }), now)).toMatchObject({ released_label: 'Chapitres 121 à 123' });
    expect(releasePatch(first, found({ chapters: 118 }), now)).toBeNull();
  });

  it('tells what comes out since it joined the list, unless asked not to', () => {
    const p = { release: '2026-12-30T15:00Z', release_label: 'Épisode 6', released: '2026-12-23T15:00Z', released_label: 'Épisode 5' };
    expect(releaseNotices(media('anime', p)).map((n) => [n.id, n.body, n.at.toISOString()])).toEqual([
      ['release:media_item1:Épisode 5:', 'Épisode 5 est sorti', '2026-12-23T15:00:00.000Z'],
      ['release:media_item1:Épisode 6:', 'Épisode 6 est sorti', '2026-12-30T15:00:00.000Z'],
    ]);
    expect(releaseNotices({ ...media('anime', p), createdAt: '2026-12-24T00:00:00.000Z' })).toHaveLength(1);
    expect(releaseNotices(media('anime', { ...p, release_mute: true }))).toEqual([]);
    expect(releaseNotices(media('anime', { ...p, status: 'dropped' }))).toEqual([]);
    const film = releaseNotices(media('movie', { release: '2027-05-05', release_label: 'Sortie du film' }))[0]!;
    expect([film.body, film.at.getHours()]).toEqual(['Sortie du film aujourd’hui', 9]);
  });

  it('asks more often about what moves', () => {
    const hours = (ms: number) => ms / 3_600_000;
    expect(hours(askAgainAfter('anime', found({}), now))).toBe(6);
    expect(hours(askAgainAfter('movie', found({ next: { at: '2020-01-01', label: '' } }), now))).toBe(60 * 24);
    expect(hours(askAgainAfter('series', found({ over: true }), now))).toBe(30 * 24);
  });
});

it('writes a calendar a phone can read, reminders included', () => {
  const meeting = obj('event', { date: '2026-12-22T13:00Z/2026-12-22T14:00Z', reminders: ['date@15'], place: 'Bureau, 2e étage' }, { id: 'm', title: 'Réunion ; budget' });
  const trip = obj('event', { date: '2026-12-24/2026-12-26' }, { id: 't', title: 'Un très long titre avec des accents é à ù qui dépasse largement les soixante-quinze octets permis' });
  const ics = toIcs(items(meeting, trip), now);
  const lines = ics.split('\r\n');
  expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  const flat = ics.replace(/\r\n /g, '');
  expect(flat).toContain('DTSTART:20261222T130000Z\r\nDTEND:20261222T140000Z\r\nSUMMARY:Réunion \\; budget\r\nLOCATION:Bureau\\, 2e étage');
  expect(flat).toContain('TRIGGER;VALUE=DATE-TIME:20261222T124500Z');
  expect(flat).toContain('DTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261227');
  expect(flat).toContain('permis\r\n');
  expect(writeWhen(parseWhen('2026-12-24/2026-12-26')!)).toBe('2026-12-24/2026-12-26');
});

it('reads a film’s day as Wikidata really writes it', () => {
  const time = { time: '+2027-06-30T00:00:00Z', timezone: 0, before: 0, after: 0, precision: 11, calendarmodel: 'http://www.wikidata.org/entity/Q1985727' };
  const entity = { id: 'Q30750216', claims: { P577: [{ mainsnak: { snaktype: 'value', property: 'P577', datavalue: { value: time, type: 'time' }, datatype: 'time' }, type: 'statement', rank: 'normal' }] } };
  expect(wikidataRelease(entity, 'movie').next?.at).toBe('2027-06-30');
});

it('plans for the server what will ring, alvéole by alvéole', () => {
  const now = new Date('2026-12-22T12:00Z');
  const n = (id: string, objectId: string, at: string) => ({ id, objectId, kind: 'reminder' as const, title: id, body: '', at: new Date(at) });
  const plan = pushPlan(
    [n('tard', 'o1', '2026-12-24T12:00Z'), n('tôt', 'o1', '2026-12-23T12:00Z'), n('passé', 'o1', '2026-12-22T11:59Z'), n('trop loin', 'o1', '2027-06-01T12:00Z'), n('ailleurs', 'o2', '2026-12-23T12:00Z'), n('perdu', 'o3', '2026-12-23T12:00Z')],
    new Map([['o1', 's1'], ['o2', 's2'], ['o3', 'quittée']]),
    ['s1', 's2', 'vide'],
    now,
  );
  expect(Object.fromEntries(Object.entries(plan).map(([k, v]) => [k, v.map((x) => x.id)]))).toEqual({ s1: ['tôt', 'tard'], s2: ['ailleurs'], vide: [] });
  expect(plan.s2![0]).toMatchObject({ object_id: 'o2', at: '2026-12-23T12:00:00.000Z' });
});
