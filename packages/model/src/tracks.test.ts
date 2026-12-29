import { beforeAll, describe, expect, it } from 'vitest';
import {
  BASE_OBJECT_TYPES, fixedBecause, foldTrack, gripAt, HERE, hideTrack, joinTracks, momentsOf, moveTrack, onlyTrack, readPlaces, redate, redated, shareLines, stepOf, TOGETHER, trackPlaces, tracksOf, typesIn,
  type AlvObject, type PropertyValues, type Relation, type TrackSettings,
} from './index';

beforeAll(() => {
  process.env.TZ = 'Europe/Paris';
});

const types = typesIn(BASE_OBJECT_TYPES, null);
const typeOf = (o: AlvObject) => types.find((t) => t.id === o.typeId);
const obj = (id: string, key = 'task', properties: PropertyValues = {}, more: Partial<AlvObject> = {}): AlvObject => ({ id, spaceId: 's', typeId: `type.${key}`, title: id, properties, content: null, createdAt: '2026-03-04T10:07:00.000Z', updatedAt: '2026-03-04T10:07:00.000Z', deletedAt: null, ...more });
const link = (fromId: string, toId: string): Relation => ({ id: `${fromId}>${toId}`, fromId, toId, typeId: 'relation.belongs_to', createdAt: '2026-01-01T00:00:00Z' }) as Relation;

describe('the tracks', () => {
  const all = [obj('voyages', 'project'), obj('japon', 'project'), obj('kyoto', 'project'), obj('islande', 'project'), obj('valise'), obj('temple'), obj('billet'), obj('carte')];
  const places = readPlaces(new Map(all.map((o) => [o.id, o])), [link('japon', 'voyages'), link('islande', 'voyages'), link('kyoto', 'japon'), link('valise', 'voyages'), link('temple', 'kyoto'), link('billet', 'japon'), link('billet', 'islande'), link('carte', 'valise')]);
  const things = ['valise', 'temple', 'billet', 'carte'].map((id) => places.objects.get(id)!);
  const inVoyages = trackPlaces(places, [], 's', 'voyages');
  const shown = (settings?: TrackSettings) => Object.fromEntries(tracksOf(things, inVoyages, settings).map((t) => [t.key, t.own.map((i) => things[i]!.id)]));

  it('are one for what is right there, and one for each alvéole in it, with all it holds', () => {
    expect(Object.entries(shown())).toEqual([
      [HERE, ['valise', 'carte']],
      ['islande', ['billet']],
      ['japon', ['temple']],
    ]);
  });

  it('are the alvéoles themselves from the Home', () => {
    const [a, b] = [obj('a'), obj('b', 'task', {}, { spaceId: 't' })];
    expect(tracksOf([a, b, a], trackPlaces(places, ['t', 'empty', 's'], null, null)).map((t) => [t.key, t.own])).toEqual([
      ['t', [1]],
      ['s', [0, 2]],
    ]);
  });

  it('show a thing that is in two of them on the first one that is seen', () => {
    expect(shown({ order: ['japon', 'islande'] })).toEqual({ japon: ['temple', 'billet'], [HERE]: ['valise', 'carte'] });
    const hidden = tracksOf(things, inVoyages, { hidden: ['islande'] });
    expect(hidden.map((t) => [t.key, t.hidden, t.own.length])).toEqual([
      [HERE, false, 2],
      ['japon', false, 2],
    ]);
    // Nowhere else to be seen: it is counted where it is hidden.
    expect(tracksOf(things, inVoyages, { hidden: ['islande', 'japon'] }).find((t) => t.key === 'islande')).toMatchObject({ hidden: true, own: [2] });
  });

  it('leave an alvéole that has only its own dates among the things around it', () => {
    const [japon, islande, temple] = ['japon', 'islande', 'temple'].map((id) => places.objects.get(id)!) as [AlvObject, AlvObject, AlvObject];
    const of = (settings?: TrackSettings) => tracksOf([islande, japon, temple], inVoyages, settings).map((t) => [t.key, t.own]);
    expect(of()).toEqual([
      [HERE, [0]],
      ['japon', [1, 2]],
    ]);
    expect(of({ hidden: ['islande'] })).toEqual([
      ['islande', [0]],
      ['japon', [1, 2]],
    ]);
  });

  it('can be one for everything', () => {
    expect(shown({ together: true, hidden: ['japon'] })).toEqual({ [TOGETHER]: ['valise', 'temple', 'billet', 'carte'] });
    expect(tracksOf([], inVoyages, { together: true })).toEqual([]);
  });

  it('keep only what was changed', () => {
    const tracks = tracksOf(things, inVoyages);
    expect(foldTrack(undefined, 'japon', true)).toEqual({ folded: ['japon'] });
    expect(foldTrack({ folded: ['japon'] }, 'japon', false)).toBeUndefined();
    expect(hideTrack({ folded: ['japon'] }, HERE, true)).toEqual({ folded: ['japon'], hidden: [HERE] });
    expect(joinTracks({ hidden: [HERE] }, true)).toEqual({ hidden: [HERE], together: true });
    expect(joinTracks({ together: true }, false)).toBeUndefined();
    expect(onlyTrack(undefined, tracks, 'japon')).toEqual({ hidden: [HERE, 'islande'] });
    expect(onlyTrack({ hidden: [HERE, 'islande'], folded: ['japon'] }, tracks, null)).toEqual({ folded: ['japon'] });
    expect(moveTrack(undefined, tracks, 'japon', 0)).toEqual({ order: ['japon', HERE, 'islande'] });
    expect(moveTrack({ order: ['japon', 'laponie', HERE] }, tracks, HERE, 9)).toEqual({ order: ['islande', 'japon', HERE, 'laponie'] });
  });
});

describe('sharing the lines', () => {
  it('gives each what it needs, and the most to those that hold the most', () => {
    expect(shareLines([2, 40, 400], 13, 2)).toEqual([2, 4, 7]);
    expect(shareLines([1, 1], 13, 2)).toEqual([1, 1]);
    expect(shareLines([300], 13, 2)).toEqual([13]);
    // Too many: one goes up and down.
    expect(shareLines([9, 9, 9, 9], 5, 2)).toEqual([2, 2, 2, 2]);
    expect(shareLines([], 5, 2)).toEqual([]);
  });
});

describe('moving in time', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  const moment = (o: AlvObject) => momentsOf([o], typeOf, now)[0]!;
  const to = (o: AlvObject, by: number, scale: number) => {
    const { key, value, when } = redate(moment(o), by, scale, now);
    return [key, value, when];
  };

  it('goes by what one sees at that scale', () => {
    expect([15_000, 100_000, 400_000, 2_000_000, 11_000_000, 20_000_000, 4e8, 1e10].map((s) => gripAt(s, true))).toEqual(['quarter', 'quarter', 'hour', 'day', 'day', 'month', 'year', 'year']);
    expect(gripAt(15_000, false)).toBe('day');
  });

  it('keeps how long it lasts, its time, and its day of the month', () => {
    const event = obj('e', 'event', { date: '2026-12-22T13:10Z/2026-12-22T14:40Z' });
    expect(to(event, 34 * MINUTE, 20_000)).toEqual(['date', '2026-12-22T13:45Z/2026-12-22T15:15Z', 'mar. 22 déc., 14:45 – 16:15']);
    expect(to(event, 100 * MINUTE, 400_000)).toEqual(['date', '2026-12-22T15:10Z/2026-12-22T16:40Z', 'mar. 22 déc., 16:10 – 17:40']);
    expect(to(event, 3 * DAY + 5 * HOUR, 2_000_000)).toEqual(['date', '2026-12-25T13:10Z/2026-12-25T14:40Z', 'ven. 25 déc., 14:10 – 15:40']);
    // In summer it is at the same hour, on the clock.
    expect(to(event, 183 * DAY, 20_000_000)[1]).toBe('2027-06-22T12:10Z/2027-06-22T13:40Z');
    const trip = obj('v', 'event', { date: '2026-01-31/2026-02-04' });
    expect(to(trip, -2.6 * DAY, 2_000_000)).toEqual(['date', '2026-01-28/2026-02-01', 'mer. 28 janv. – 1 févr.']);
    expect(to(trip, 29 * DAY, 20_000_000)[1]).toBe('2026-02-28/2026-03-04');
    expect(to(trip, 5.2 * 365 * DAY, 1e10)[1]).toBe('2031-01-31/2031-02-04');
    // Not moved, it says the same.
    expect(to(trip, 0, 15_000)[1]).toBe('2026-01-31/2026-02-04');
  });

  it('writes the date that counts, and gives one to what had none', () => {
    expect(to(obj('t', 'task', { due: '2026-12-24' }), DAY, 1_000_000)).toEqual(['due', '2026-12-25', 'ven. 25 déc.']);
    expect(to(obj('d', 'document'), 2 * DAY, 2_000_000)).toEqual(['date', '2026-03-06', 'ven. 6 mars']);
    expect(to(obj('d', 'document'), 2 * HOUR, 20_000)).toEqual(['date', '2026-03-04T12:00Z', 'mer. 4 mars à 13:00']);
    expect(to(obj('t', 'task'), DAY, 2_000_000)[0]).toBe('due');
  });

  it('leaves where it is what others say', () => {
    const why = (o: AlvObject) => fixedBecause(moment(o));
    expect(why(obj('t', 'task', { due: '2026-12-24' }))).toBeNull();
    expect(why(obj('d', 'document'))).toBeNull();
    expect(why(obj('github:s:moi/depot#4', 'issue', { state: 'open' }))).toBe('Vient de GitHub');
    expect(why(obj('google:s:c:e', 'event', { date: '2026-12-24' }))).toBe('Vient de Google Agenda');
    expect(why(obj('f', 'media_item', { release: '2010-07-21' }))).toBe('C’est sa date de sortie');
    // The evening one watched it is one's own.
    expect(why(obj('f', 'media_item', { release: '2010-07-21', date: '2026-05-01' }))).toBeNull();
    expect(why(obj('r', 'event', { date: '2026-01-05', repeat: ['RRULE:FREQ=WEEKLY'] }))).toMatch(/^Se répète/);
  });

  it('fits the reminders when a time comes or goes', () => {
    expect(redated({ due: '2026-12-24', reminders: ['due@900'] }, 'due', '2026-12-25')).toEqual({ due: '2026-12-25' });
    expect(redated({ due: '2026-12-24T10:00Z', reminders: ['due@30', 'date@0'] }, 'due', '2026-12-25')).toEqual({ due: '2026-12-25', reminders: ['date@0', 'due@-540'] });
  });

  it('goes one step at a time with the keyboard', () => {
    const trip = moment(obj('v', 'event', { date: '2026-01-31/2026-02-04' }));
    for (const scale of [15_000, 2_000_000, 20_000_000, 1e10]) {
      expect(redate(trip, stepOf(trip, scale), scale, now).start).toBeGreaterThan(trip.start);
      expect(redate(trip, -stepOf(trip, scale), scale, now).start).toBeLessThan(trip.start);
    }
  });
});
