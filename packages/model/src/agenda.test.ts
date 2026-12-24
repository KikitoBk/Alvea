import { beforeAll, describe, expect, it } from 'vitest';
import {
  agendaKey, agendasOf, BASE_OBJECT_TYPES, calendarItems, GONE_KEY, googleObjectId, hasOwn, idThere, isAgendaOnly, isFromGoogle, kindsIn, movesWith, occurrences, parseGoogleObjectId, plainText, planAgenda, readGoogleEvent, runQuery, seeThrough, typeFromGoogle, typesIn, viewsHere,
  type AgendaPlan, type AlvObject, type GoogleEvent, type KnownEvent, type ObjectType, type PropertyValues, type Relation,
} from './index';

beforeAll(() => {
  process.env.TZ = 'Europe/Paris';
});

const agenda = agendaKey('moi@exemple.fr');
const id = (eventId: string) => googleObjectId('s', agenda, eventId);
const at = (from: string, to: string, more: Partial<GoogleEvent> = {}): GoogleEvent => ({ id: 'a', summary: 'Dentiste', start: { dateTime: from, timeZone: 'Europe/Paris' }, end: { dateTime: to, timeZone: 'Europe/Paris' }, ...more });
const dentist = at('2026-12-22T14:00:00+01:00', '2026-12-22T14:30:00+01:00');
const weekly = at('2026-12-07T09:00:00+01:00', '2026-12-07T09:15:00+01:00', { id: 'w', summary: 'Point', recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'] });
const time = (day: string, more: Partial<GoogleEvent>): GoogleEvent => ({ id: `w_${day}`, recurringEventId: 'w', originalStartTime: { dateTime: `${day}T09:00:00+01:00` }, ...more });

/** What a plan leaves behind it, to bring the next one on top. */
function apply(known: ReadonlyMap<string, KnownEvent>, plan: AgendaPlan): Map<string, KnownEvent> {
  const next = new Map(known);
  for (const c of plan.create) next.set(c.id, { title: c.title, properties: c.properties, deletedAt: null });
  for (const u of plan.update) {
    const k = next.get(u.id)!;
    next.set(u.id, { title: u.title ?? k.title, properties: Object.fromEntries(Object.entries({ ...k.properties, ...u.properties }).filter(([, v]) => v !== null)), deletedAt: u.back ? null : k.deletedAt });
  }
  for (const r of plan.remove) next.delete(r);
  return next;
}
const plan = (events: GoogleEvent[], known: ReadonlyMap<string, KnownEvent> = new Map(), since: string | null = null) => planAgenda({ spaceId: 's', agenda, events, known, since });
const nothing = { create: [], update: [], remove: [] };

describe('an event of Google Agenda', () => {
  it('becomes an event here, whole days with their real last day', () => {
    expect(readGoogleEvent(dentist)).toMatchObject({ title: 'Dentiste', properties: { date: '2026-12-22T13:00Z/2026-12-22T13:30Z', place: null, repeat: null } });
    expect(readGoogleEvent({ id: 'b', summary: 'Ski', start: { date: '2027-02-06' }, end: { date: '2027-02-14' } })!.properties.date).toBe('2027-02-06/2027-02-13');
    expect(readGoogleEvent({ id: 'b', start: { date: '2027-02-06' }, end: { date: '2027-02-07' } })).toMatchObject({ title: '', properties: { date: '2027-02-06' } });
    const met = readGoogleEvent({
      ...dentist,
      location: ' 3 rue des Lilas ',
      hangoutLink: 'https://meet.google.com/abc',
      htmlLink: 'https://www.google.com/calendar/event?eid=x',
      description: '<p>Venir &agrave; jeun&nbsp;!</p><ul><li>carte&amp;ordonnance</li></ul><a href="https://exemple.fr/plan">le plan</a><script>alert(1)</script>',
      attendees: [{ email: 'moi@exemple.fr', self: true }, { displayName: 'Léa Roy' }, { email: 'jean.dupont@exemple.fr' }, { email: 'salle@exemple.fr', resource: true }, { displayName: 'Absent', responseStatus: 'declined' }],
    })!;
    expect(met.properties).toMatchObject({ place: '3 rue des Lilas', url: 'https://meet.google.com/abc', people: 'Léa Roy, jean.dupont', google_link: 'https://www.google.com/calendar/event?eid=x' });
    expect(met.properties.details).toBe('Venir &agrave; jeun !\n\n– carte&ordonnance\nle plan https://exemple.fr/planalert(1)');
    expect(plainText('une < deux &#233;t&#xe9;')).toBe('une < deux été');
  });

  it('is not one when it is cancelled, declined, or only says where one works', () => {
    expect(readGoogleEvent({ ...dentist, status: 'cancelled' })).toBeNull();
    expect(readGoogleEvent({ ...dentist, attendees: [{ self: true, responseStatus: 'declined' }] })).toBeNull();
    expect(readGoogleEvent({ ...dentist, eventType: 'workingLocation' })).toBeNull();
    expect(readGoogleEvent({ id: 'x', status: 'cancelled' })).toBeNull();
    // A link that is no web page is no link.
    expect(readGoogleEvent({ ...dentist, htmlLink: 'javascript:alert(1)', hangoutLink: 'data:text/html,x' })!.properties).toMatchObject({ url: null, google_link: null });
  });

  it('has the same id on every device, without the address of its agenda', () => {
    expect(id('abc')).toBe(id('abc'));
    expect(id('abc')).not.toContain('exemple');
    expect(agendaKey('moi@exemple.fr')).not.toBe(agendaKey('toi@exemple.fr'));
    expect(parseGoogleObjectId(id('abc_2026-R'))).toEqual({ spaceId: 's', agenda });
    expect(parseGoogleObjectId('github:s:a/b#1')).toBeNull();
    expect(idThere(id('abc'), 't')).toBe(googleObjectId('t', agenda, 'abc'));
  });

  it('comes from the agendas one can read, one’s own first', () => {
    const list = agendasOf([
      { id: 'f', summary: 'Jours fériés', accessRole: 'reader' },
      { id: 'z', summary: 'Sport', accessRole: 'owner' },
      { id: 'moi@exemple.fr', summary: 'moi@exemple.fr', summaryOverride: 'Perso', primary: true, accessRole: 'owner' },
      { id: 'c', summary: 'Collègue', accessRole: 'freeBusyReader' },
      { id: 'd', summary: 'Ancien', accessRole: 'owner', deleted: true },
    ]);
    expect(list.map((a) => a.name)).toEqual(['Perso', 'Sport', 'Jours fériés']);
  });
});

describe('bringing an agenda up to date', () => {
  const first = apply(new Map(), plan([dentist, weekly], undefined, '2026-09-24'));

  it('brings each event once, and writes nothing when nothing changed', () => {
    expect([...first.keys()]).toEqual([id('a'), id('w')]);
    expect(first.get(id('w'))!.properties.repeat).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO', 'TZID:Europe/Paris']);
    expect(plan([dentist, weekly], first)).toEqual(nothing);
    expect(plan([weekly, dentist], first, '2026-09-24')).toEqual(nothing);
    // Another device, ticked later.
    expect(plan([weekly, dentist], first, '2026-12-01')).toEqual(nothing);
  });

  it('writes only what changed', () => {
    expect(plan([{ ...dentist, summary: 'Dentiste (contrôle)', location: 'Lyon' }], first)).toEqual({ ...nothing, update: [{ id: id('a'), title: 'Dentiste (contrôle)', properties: { place: 'Lyon' } }] });
  });

  it('keeps one event for a series, whatever becomes of one of its times', () => {
    const moved = apply(first, plan([time('2026-12-14', { status: 'cancelled' }), time('2026-12-21', { summary: 'Point', start: { dateTime: '2026-12-22T10:00:00+01:00' }, end: { dateTime: '2026-12-22T10:15:00+01:00' } })], first));
    expect(moved.size).toBe(2);
    const { properties } = moved.get(id('w'))!;
    expect(properties.repeat).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO', 'TZID:Europe/Paris', 'EXDATE:2026-12-14T08:00Z', 'MOVED:2026-12-21T08:00Z>2026-12-22T09:00Z/2026-12-22T09:15Z']);
    const days = (p: PropertyValues) => occurrences(p, '2026-12-01', '2026-12-31').map((o) => o.value.slice(5, 16));
    expect(days(properties)).toEqual(['12-07T08:00Z', '12-22T09:00Z', '12-28T08:00Z'].map((d) => d.slice(0, 11)));
    // The series is renamed: those two stay as they are. One is put back: it is as the others.
    const renamed = apply(moved, plan([{ ...weekly, summary: 'Point d’équipe' }], moved));
    expect(renamed.get(id('w'))).toMatchObject({ title: 'Point d’équipe', properties: { repeat: properties.repeat } });
    const back = apply(renamed, plan([time('2026-12-14', { summary: 'Point d’équipe', start: { dateTime: '2026-12-14T09:00:00+01:00' }, end: { dateTime: '2026-12-14T09:15:00+01:00' } })], renamed));
    expect(back.get(id('w'))!.properties.repeat).toHaveLength(3);
    // The whole series goes to Tuesday: what was said of Mondays means nothing now.
    const tuesday = { ...weekly, start: { dateTime: '2026-12-08T09:00:00+01:00', timeZone: 'Europe/Paris' }, end: { dateTime: '2026-12-08T09:15:00+01:00' }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU'] };
    expect(apply(moved, plan([tuesday], moved)).get(id('w'))!.properties.repeat).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=TU', 'TZID:Europe/Paris']);
    // All is asked again, from a day after the first change: it is not lost.
    expect(plan([dentist, weekly, time('2026-12-21', { summary: 'Point', start: { dateTime: '2026-12-22T10:00:00+01:00' }, end: { dateTime: '2026-12-22T10:15:00+01:00' } })], moved, '2026-12-16')).toEqual(nothing);
  });

  it('reads the times Google skips in the series itself, and one from long ago only from where one looked', () => {
    const old = plan([{ ...weekly, start: { dateTime: '2019-01-07T09:00:00+01:00', timeZone: 'Europe/Paris' }, end: { dateTime: '2019-01-07T09:15:00+01:00' }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO', 'EXDATE;TZID=Europe/Paris:20261214T090000,20261221T090000'] }], new Map(), '2026-12-01').create[0]!;
    expect(old.properties.repeat).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO', 'TZID:Europe/Paris', 'FROM:2026-12-01', 'EXDATE:2026-12-14T08:00Z', 'EXDATE:2026-12-21T08:00Z']);
    expect(occurrences(old.properties, '2026-11-01', '2026-12-31').map((o) => o.key)).toEqual(['2026-12-07T08:00Z', '2026-12-28T08:00Z']);
  });

  it('shows by itself the one time of a series one is asked to', () => {
    const alone = time('2026-12-21', { summary: 'Point', start: { dateTime: '2026-12-21T09:00:00+01:00' }, end: { dateTime: '2026-12-21T09:15:00+01:00' } });
    const one = apply(new Map(), plan([alone]));
    expect([...one.keys()]).toEqual([id('w_2026-12-21')]);
    // Then to all of it: that one is among them.
    const all = apply(one, plan([alone, weekly], one));
    expect([...all.keys()]).toEqual([id('w')]);
    // Declined, but for one.
    expect(plan([{ ...weekly, attendees: [{ self: true, responseStatus: 'declined' }] }, alone]).create.map((c) => c.id)).toEqual([id('w_2026-12-21')]);
  });

  it('takes away what Google no longer has, and only that', () => {
    expect(plan([{ id: 'a', status: 'cancelled' }], first)).toEqual({ ...nothing, remove: [id('a')] });
    expect(plan([{ id: 'inconnu', status: 'cancelled' }], first)).toEqual(nothing);
    // Asked for everything since a day: what is older was not to be in the answer.
    expect(plan([], first, '2026-12-01').remove).toEqual([id('a'), id('w')]);
    expect(plan([], first, '2027-01-10').remove).toEqual([id('w')]);
    // Asked for what changed: silence says nothing.
    expect(plan([], first)).toEqual(nothing);
  });

  it('leaves in the trash what someone put there, and takes out what Google had put there', () => {
    const trashed = (properties: PropertyValues) => new Map([[id('a'), { title: 'Dentiste', properties: { ...first.get(id('a'))!.properties, ...properties }, deletedAt: '2026-12-20' }]]);
    expect(plan([dentist], trashed({}))).toEqual(nothing);
    expect(plan([dentist], trashed({ erased: true }))).toEqual(nothing);
    expect(plan([dentist], trashed({ [GONE_KEY]: true, tags: ['santé'] }))).toEqual({ ...nothing, update: [{ id: id('a'), properties: { [GONE_KEY]: null }, back: true }] });
    // Taken out by someone since: it is theirs, Google not having it does not matter any more.
    expect(plan([], new Map([[id('a'), { title: 'Dentiste', properties: { date: '2027-01-01', [GONE_KEY]: true }, deletedAt: null }]]), '2026-12-01')).toEqual(nothing);
  });

  it('does not hide what one device can read behind what another cannot', () => {
    const veiled: GoogleEvent = { ...dentist, summary: undefined, visibility: 'private' };
    expect(plan([veiled]).create[0]!.title).toBe('Occupé');
    expect(plan([veiled], first)).toEqual(nothing);
  });
});

describe('among the rest', () => {
  const types = typesIn(BASE_OBJECT_TYPES, null);
  const obj = (oid: string, key: string, properties: PropertyValues = {}, content: unknown = null): AlvObject => ({ id: oid, spaceId: 's', typeId: `type.${key}`, title: oid, properties, content, createdAt: oid, updatedAt: oid, deletedAt: null });
  const typeOf = (o: AlvObject): ObjectType | undefined => {
    const type = types.find((t) => t.id === o.typeId);
    return type && isFromGoogle(o) ? typeFromGoogle(type) : type;
  };
  const byId = new Map(types.map((t) => [t.id, t]));
  const google = [1, 2, 3].map((n) => obj(id(`e${n}`), 'event', { date: `2026-12-2${n}` }));
  const tagged = obj(id('mine'), 'event', { date: '2026-12-24', tags: ['famille'] });
  const mine = [obj('t', 'task'), obj('e', 'event', { date: '2026-12-26' })];
  const objects = [...google, tagged, ...mine];

  it('is Google’s to change, but for what one adds', () => {
    const type = typeOf(google[0]!)!;
    expect(type.properties.filter((d) => d.source === 'google').map((d) => d.key)).toEqual(['date', 'place', 'people', 'url', 'details']);
    expect(type.properties.find((d) => d.key === 'tags')!.source).toBeUndefined();
    expect(typeOf(google[1]!)).toBe(type);
    expect(calendarItems([google[0]!, mine[1]!], typeOf).map((i) => i.movable)).toEqual([false, true]);
    expect([google[0]!, tagged, mine[1]!].map(isAgendaOnly)).toEqual([true, false, false]);
    expect(hasOwn({ properties: { date: '2026-12-24' }, content: [{ type: 'paragraph' }] })).toBe(true);
    const kept = { ...google[0]!, properties: { ...google[0]!.properties, [GONE_KEY]: true } };
    expect(isFromGoogle(kept)).toBe(false);
  });

  it('is in the calendar, and in the other views when one asks for it', () => {
    const ids = (list: AlvObject[]) => list.map((o) => o.id).sort();
    const kinds = kindsIn(objects, typeOf);
    expect(kinds.map((k) => [k.key, k.count, k.quiet ?? false])).toEqual([['event', 5, false], ['task', 1, false]]);
    const way = (renderer: string) => viewsHere([], { spaceId: 's', placeId: null }, 'me').find((v) => v.renderer === renderer)!;
    const seen = (renderer: string, chosen: string | null, all = objects) => ids(runQuery(all, seeThrough(way(renderer), kindsIn(all, typeOf), chosen).view.query, byId, undefined, renderer === 'calendar'));
    for (const renderer of ['list', 'table', 'graph', 'canvas', 'dashboard']) {
      expect(seen(renderer, null), renderer).toEqual(ids([tagged, ...mine]));
      expect(seen(renderer, 'event'), renderer).toEqual(ids([...google, tagged, mine[1]!]));
    }
    expect(seen('calendar', null)).toEqual(ids(objects));
    // An alvéole for that alone shows it at once.
    expect(seen('list', null, google)).toEqual(ids(google));
    // Beside tasks, it does not change how they are shown.
    const beside = seeThrough(way('table'), kindsIn([...google, mine[0]!], typeOf), null);
    expect(beside.view.query.typeKeys).toEqual(['task']);
    expect(beside.kinds.map((k) => k.key)).toEqual(['task', 'event']);
  });

  it('goes with the alvéole it is in, never alone', () => {
    const place = obj('p', 'project');
    const all = new Map([place, ...google].map((o) => [o.id, o]));
    const relations = google.map((o) => ({ fromId: o.id, toId: 'p', typeId: 'relation.belongs_to' })) as Relation[];
    expect(movesWith('p', all, relations)).toHaveLength(4);
    expect(movesWith(google[0]!.id, all, relations)).toEqual([]);
  });
});
