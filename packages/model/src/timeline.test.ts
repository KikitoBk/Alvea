import { beforeAll, describe, expect, it } from 'vitest';
import {
  atLevel, BASE_OBJECT_TYPES, LINES, PICTURE, changePulses, closer, closingPulses, commitPulses, flight, GAP, levelOf, LEVELS, momentsOf, nameOf, opening, readPeriod, reliefOf, sayPeriod, scaleAt, seeing, sliceAt, stand, stepFor, STEPS, thingsOf, typesIn, UNITS,
  type AlvObject, type PropertyValues, type Thing,
} from './index';

// France, where the clocks change: 29 March and 25 October 2026.
beforeAll(() => {
  process.env.TZ = 'Europe/Paris';
});

const types = typesIn(BASE_OBJECT_TYPES, null);
const typeOf = (o: AlvObject) => types.find((t) => t.id === o.typeId);
let count = 0;
const obj = (key: string, properties: PropertyValues = {}, more: Partial<AlvObject> = {}): AlvObject => ({ id: `${key}${count++}`, spaceId: 's', typeId: `type.${key}`, title: 'Chose', properties, content: null, createdAt: '2026-03-04T10:00:00.000Z', updatedAt: '2026-03-04T10:00:00.000Z', deletedAt: null, ...more });
const now = new Date('2026-12-22T12:00:00Z');
const at = (text: string) => new Date(text).getTime();
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const DAY = 86_400_000;

/** The same numbers each time. */
function random(seed: number) {
  let s = seed;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x297a2d39) | 0) >>> 0) / 4294967296;
}

describe('when a thing is', () => {
  const one = (o: AlvObject) => momentsOf([o], typeOf, now)[0];

  it('is its date, else the day it came out, else the day it was made', () => {
    expect(one(obj('task', { due: '2026-12-24' }))).toMatchObject({ said: 'own', start: day(2026, 12, 24), end: day(2026, 12, 25), when: '24 déc.' });
    expect(one(obj('event', { date: '2026-12-22T13:00Z/2026-12-22T14:30Z' }))).toMatchObject({ said: 'own', start: at('2026-12-22T13:00Z'), end: at('2026-12-22T14:30Z'), timed: true });
    // A film with a date of one's own: the evening it was seen.
    expect(one(obj('media_item', { date: '2026-05-01', release: '2010-07-21', year: 2010 }))).toMatchObject({ said: 'own', start: day(2026, 5, 1) });
    expect(one(obj('media_item', { release: '2010-07-21', year: 2010 }))).toMatchObject({ said: 'out', start: day(2010, 7, 21) });
    expect(one(obj('media_item', { released: '2026-11-02', year: 1997 }))).toMatchObject({ said: 'out', start: day(1997, 1, 1), end: day(1998, 1, 1), when: '1997', soft: true });
    expect(one(obj('document'))).toMatchObject({ said: 'made', start: at('2026-03-04T10:00Z'), end: at('2026-03-04T10:00Z'), when: 'Ajouté le 4 mars' });
  });

  it('is of an alvéole only when it has a date, and of an issue only while it is open', () => {
    expect(one(obj('project'))).toBeUndefined();
    expect(one(obj('project', { due: '2027-01-10' }))).toMatchObject({ said: 'own' });
    expect(one(obj('issue', { state: 'closed' }))).toBeUndefined();
    expect(one(obj('issue', { state: 'closed', date: '2026-12-01' }))).toMatchObject({ said: 'own' });
    expect(one(obj('issue', { state: 'open' }))).toMatchObject({ said: 'made' });
  });

  it('is each time of what happens again, and the whole seen from afar', () => {
    const moments = momentsOf([obj('event', { date: '2026-01-05', repeat: ['RRULE:FREQ=WEEKLY;UNTIL=20260629'] })], typeOf, now);
    expect(moments).toHaveLength(27);
    expect(moments[0]).toMatchObject({ start: day(2026, 1, 5), end: day(2026, 6, 30), when: 'Chaque semaine, jusqu’au 29 juin' });
    expect(moments[0]!.every! / DAY).toBeCloseTo(7, 1);
    // Without an end, it is not said to stop.
    const daily = momentsOf([obj('event', { date: '2020-01-05T08:00Z', repeat: ['RRULE:FREQ=DAILY'] })], typeOf, now);
    expect(daily[0]).toMatchObject({ soft: true });
    expect(daily.length).toBe(401);
    // Seen from where they would touch, the whole; nearer, each of them.
    const things = thingsOf(moments, () => 60, 10);
    expect(things[0]!.from).toBe(things[1]!.to! + 1);
    expect((7 * DAY) / scaleAt(things[1]!.to!)).toBeGreaterThanOrEqual(72);
    const s = stand(things, 10);
    expect(s.seen(things[0]!.from!, day(2026, 1, 1), day(2027, 1, 1))).toEqual([0]);
    expect(s.seen(things[1]!.to!, day(2026, 1, 1), day(2027, 1, 1))).toHaveLength(26);
  });

  it('counts the commits and the changes, not one by one', () => {
    const a = obj('document');
    expect(changePulses([a], [{ objectId: a.id, hour: '2026-12-19T09', count: 4 }, { objectId: 'elsewhere', hour: '2026-12-19T09', count: 9 }])).toEqual([{ at: at('2026-12-19T09:30Z'), count: 4 }]);
    // A closed issue counts the day it was closed; one opened again, no more.
    expect(closingPulses([obj('issue', { state: 'closed', closed_at: '2026-12-20T10:00:00Z' }), obj('issue', { state: 'open', closed_at: '2026-12-19T10:00:00Z' }), obj('issue', { state: 'closed' })])).toEqual([{ at: at('2026-12-20T10:00Z'), count: 1 }]);
    expect(commitPulses([obj('commit', { date: '2026-12-20T10:00Z' }), obj('commit', { date: '2026-12-18T10:00Z' }), obj('commit')]).map((p) => p.at)).toEqual([at('2026-12-18T10:00Z'), at('2026-12-20T10:00Z')]);
  });
});

describe('where things stand', () => {
  const some = (n: number, seed: number): Thing[] => {
    const r = random(seed);
    return Array.from({ length: n }, () => {
      const start = Math.round(day(2024, 1, 1) + r() ** 2 * 900 * DAY * (r() < 0.1 ? 40 : 1));
      const long = r() < 0.15 ? r() * 60 * DAY : r() < 0.4 ? r() * DAY : 0;
      return { start, end: start + Math.round(long), rank: Math.floor(r() * 4), width: 30 + Math.round(r() * 180), ...(r() < 0.5 ? { large: { width: 100 + Math.round(r() * 130), rows: r() < 0.5 ? 2 : 3 } } : {}), ...(r() < 0.2 ? { below: 3 } : {}) };
    });
  };
  const all = (s: ReturnType<typeof stand>, step: number) => s.seen(step, -Infinity, Infinity);

  it('never covers anything, whatever the scale', () => {
    for (const seed of [1, 2, 3]) {
      const things = some(300, seed);
      const s = stand(things, 9);
      for (let step = 0; step <= STEPS; step++) {
        const scale = scaleAt(step);
        const lines: Array<Array<[number, number]>> = Array.from({ length: 9 }, () => []);
        for (const i of all(s, step)) {
          const t = things[i]!;
          const large = s.isLarge(i, step) ? t.large! : null;
          const row = s.row(i, step);
          expect(row).toBeLessThan(t.below ?? 9);
          for (let k = 0; k < (large?.rows ?? 1); k++) lines[row + k]!.push([t.start, Math.max(t.end, t.start + ((large?.width ?? t.width) + GAP) * scale)]);
        }
        for (const line of lines) {
          line.sort((a, b) => a[0] - b[0]);
          for (let j = 1; j < line.length; j++) expect(line[j]![0]).toBeGreaterThanOrEqual(line[j - 1]![1] - 1e-3 * scale);
        }
      }
    }
  });

  it('keeps each in its place as one goes nearer, and loses none', () => {
    const things = some(400, 7);
    const s = stand(things, 8);
    for (let step = STEPS; step >= 0; step--) {
      const told = s.groups(step).flatMap((g) => g.things);
      expect([...told, ...all(s, step)].sort((a, b) => a - b)).toEqual(things.map((_, i) => i));
      if (step < STEPS)
        for (const i of all(s, step + 1)) {
          expect(s.row(i, step)).toBe(s.row(i, step + 1));
          if (s.isLarge(i, step + 1)) expect(s.isLarge(i, step)).toBe(true);
        }
    }
    // From near, there is room for all, but where more last at once than there are lines.
    const brief = things.map((t) => ({ ...t, end: t.start }));
    expect(stand(brief, 8).groups(0)).toEqual([]);
  });

  it('gives those between two moments, the long ones that began before too', () => {
    const things = some(500, 11);
    const s = stand(things, 12);
    for (const step of [0, 12, 20, 26]) {
      const scale = scaleAt(step);
      const [from, to] = [day(2024, 6, 1), day(2024, 6, 1) + scale * 900];
      const reach = (i: number) => Math.max(things[i]!.end, things[i]!.start + (s.isLarge(i, step) ? things[i]!.large!.width : things[i]!.width) * scale);
      expect(new Set(s.seen(step, from, to))).toEqual(new Set(all(s, step).filter((i) => things[i]!.start <= to && reach(i) >= from)));
    }
  });

  it('puts first what counts most, and says how many are left, by day, month or year', () => {
    const thing = (start: number, rank: number): Thing => ({ start, end: start, rank, width: 80 });
    // Ten the same day, one that counts; two lines.
    const things = [...Array.from({ length: 10 }, (_, i) => thing(day(2026, 5, 10) + i * 1000, 2)), thing(day(2026, 5, 10) + 5000, 0), thing(day(2026, 9, 1), 2)];
    const s = stand(things, 2);
    const step = stepFor(DAY / 10);
    expect(s.row(10, step)).toBe(0);
    expect(s.row(11, step)).toBe(0);
    expect(s.groups(step)).toHaveLength(1);
    expect(s.groups(step)[0]).toMatchObject({ from: day(2026, 5, 4), to: day(2026, 5, 11) });
    expect(s.groups(step)[0]!.things).toHaveLength(9);
  });

  it('calls by its name only what says something of so long a time', () => {
    const [dentist, trip, film, page] = thingsOf(momentsOf([obj('event', { date: '2026-12-22T13:00Z' }), obj('event', { date: '2026-06-08/2026-06-20' }), obj('media_item', { year: 1968 }), obj('document')], typeOf, now), (text) => text.length * 7, 12);
    // On a tablet, eleven hundred pixels free.
    const [century, year, month, day] = LEVELS.map((l) => stepFor(l.span / 1100));
    const named = (t: Thing | undefined, step: number | undefined) => step! <= t!.named!;
    expect([century, year, month, day].map((step) => [dentist, trip, film, page].map((t) => named(t, step)))).toEqual([
      [false, false, true, false],
      [false, true, true, false],
      [true, true, true, true],
      [true, true, true, true],
    ]);
  });

  it('shows a photograph, small or large, never as the name of a file', () => {
    const file = obj('file', { hash: 'x', mime: 'image/jpeg' }, { title: 'IMG_20261215_102233.jpg' });
    const [thing] = thingsOf(momentsOf([file], typeOf, now), (text) => text.length * 7, 12);
    expect(thing).toMatchObject({ width: PICTURE.small, large: { width: PICTURE.photo, rows: LINES.picture } });
  });

  it('places five thousand things without making one wait', () => {
    const things = some(5000, 5);
    const t = performance.now();
    const s = stand(things, 17);
    s.seen(20, day(2024, 1, 1), day(2025, 1, 1));
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('going along', () => {
  it('goes nearer around what is under the fingers', () => {
    const s = seeing(day(2026, 1, 1), day(2026, 12, 31), 1000);
    const next = closer(s, 4, 120);
    expect(next.scale).toBeCloseTo(s.scale / 4);
    expect(next.at + 120 * next.scale).toBeCloseTo(s.at + 120 * s.scale, -1);
    // Neither beyond the quarter of an hour, nor beyond the centuries.
    expect(closer(s, 1e9, 0).scale).toBe(15_000);
    expect(closer(s, 1e-9, 0).scale).toBe(1.6e10);
  });

  it('draws back to go far, and comes down where it was to go', () => {
    const [a, b] = [seeing(day(1994, 6, 1), day(1994, 6, 30), 1000), seeing(day(2026, 6, 1), day(2026, 6, 30), 1000)];
    const f = flight(a, b, 1000);
    expect(f.at(0)).toEqual(a);
    expect(f.at(1)).toEqual(b);
    expect(f.at(1e-9).scale / a.scale).toBeCloseTo(1, 3);
    expect(f.at(1 - 1e-9).scale / b.scale).toBeCloseTo(1, 3);
    expect(Math.max(...[0.3, 0.5, 0.7].map((t) => f.at(t).scale))).toBeGreaterThan(a.scale * 50);
    let last = a.at;
    for (let t = 0.05; t < 1; t += 0.05) {
      expect(f.at(t).at).toBeGreaterThanOrEqual(last);
      last = f.at(t).at;
    }
    // On the spot, it only comes down.
    expect(flight(a, { ...a, scale: a.scale / 16 }, 1000).at(0.5).scale).toBeCloseTo(a.scale / 4);
  });

  it('goes to a century, a year, a month or a day of what is in sight', () => {
    const now = at('2026-12-15T14:20');
    const here = { at: at('2026-11-20T00:00'), scale: DAY / 10 };
    // Now is on the screen: one stays around it, and a day is seen from its first hour.
    const day = atLevel('day', here, now, 1300);
    expect(day.at - 650 * day.scale).toBeLessThan(at('2026-12-15T00:00'));
    expect(day.at + 650 * day.scale).toBeGreaterThan(at('2026-12-16T00:00'));
    expect(atLevel('month', here, now, 1300).at).toBe(now);
    expect(atLevel('century', here, now, 1300).at).toBeLessThan(now);
    // Elsewhere, one stays there.
    expect(atLevel('year', { ...here, at: at('1998-05-01T00:00') }, now, 1300).at).toBe(at('1998-05-01T00:00'));
  });

  it('opens around today, on the dates there are', () => {
    const make = (offsets: number[], key = 'event') => momentsOf(offsets.map((d) => obj(key, key === 'event' ? { date: new Date(now.getTime() + d * DAY).toISOString().slice(0, 10) } : {})), typeOf, now);
    const span = (s: { scale: number }) => (s.scale * 1000) / DAY;
    expect(span(opening(make([1, 2, 3, 5]), now.getTime(), 1000))).toBeCloseTo(24);
    expect(span(opening(make([-40, 2, 60]), now.getTime(), 1000))).toBeGreaterThan(110);
    expect(span(opening(make([-9000, -5000, -4000]), now.getTime(), 1000))).toBeCloseTo(400);
    expect(span(opening([], now.getTime(), 1000))).toBeCloseTo(24);
  });
});

describe('the calendar', () => {
  it('has its marks at midnight, on the first of the month, also when the clocks change', () => {
    const { day: d, month, year, century, week, hour, quarterDay } = UNITS;
    expect(d.start(at('2026-03-29T12:00Z'))).toBe(day(2026, 3, 29));
    expect(d.next(day(2026, 3, 29)) - day(2026, 3, 29)).toBe(23 * 3_600_000);
    expect(month.next(day(2026, 12, 1))).toBe(day(2027, 1, 1));
    expect(year.start(day(2026, 7, 3))).toBe(day(2026, 1, 1));
    expect(new Date(century.start(day(1998, 7, 3))).getFullYear()).toBe(1900);
    expect(week.start(day(2026, 12, 20))).toBe(day(2026, 12, 14));
    expect(new Date(quarterDay.start(at('2026-06-01T15:00Z'))).getHours()).toBe(12);
    // Through the night that has an hour twice, one after the other.
    let t = day(2026, 10, 25);
    for (let i = 0; i < 24; i++) t = hour.next(t);
    expect(t).toBe(day(2026, 10, 26));
  });

  it('is named as there is room for it', () => {
    expect(nameOf(UNITS.month, day(2026, 12, 1), 90)).toBe('décembre');
    expect(nameOf(UNITS.month, day(2026, 12, 1), 50)).toBe('déc.');
    expect(nameOf(UNITS.month, day(2026, 12, 1), 20)).toBe('');
    expect(nameOf(UNITS.day, day(2026, 12, 12), 30)).toBe('12');
    expect(nameOf(UNITS.day, day(2026, 12, 12), 80)).toBe('sam. 12');
    expect(nameOf(UNITS.century, day(1900, 1, 1), 0, true)).toBe('XXe siècle');
    expect(nameOf(UNITS.century, day(1700, 1, 1), 0, true)).toBe('XVIIIe siècle');
    expect(nameOf(UNITS.decade, day(1990, 1, 1), 0, true)).toBe('Années 1990');
    expect(sayPeriod(seeing(day(2026, 12, 12), day(2026, 12, 13), 800), 800)).toBe('samedi 12 décembre 2026');
    expect(sayPeriod(seeing(day(1926, 1, 1), day(2026, 1, 1), 800), 800)).toBe('1926 – 2026');
    for (const l of LEVELS) expect(levelOf({ at: 0, scale: l.span / 900 }, 900)).toBe(l.key);
  });

  it('reads the date one goes to', () => {
    const read = (text: string) => {
      const p = readPeriod(text, now);
      return p && [new Date(p.from).toLocaleDateString('sv'), new Date(p.to).toLocaleDateString('sv')];
    };
    expect(read('1850')).toEqual(['1850-01-01', '1851-01-01']);
    expect(read('mars 1998')).toEqual(['1998-03-01', '1998-04-01']);
    expect(read('Mars')).toEqual(['2026-03-01', '2026-04-01']);
    expect(read('14 juillet 1789')).toEqual(['1789-07-14', '1789-07-15']);
    expect(read('le 1er août')).toEqual(['2026-08-01', '2026-08-02']);
    expect(read('samedi 12 décembre 2026')).toEqual(['2026-12-12', '2026-12-13']);
    expect(read('12/03/2024')).toEqual(['2024-03-12', '2024-03-13']);
    expect(read('3/98')).toEqual(['1998-03-01', '1998-04-01']);
    expect(read('2026-12-22')).toEqual(['2026-12-22', '2026-12-23']);
    expect(read('XIXe siècle')).toEqual(['1800-01-01', '1900-01-01']);
    expect(read('19e siècle')).toEqual(['1800-01-01', '1900-01-01']);
    expect(read('années 90')).toEqual(['1990-01-01', '2000-01-01']);
    expect(read('aujourd’hui')).toEqual(['2026-12-22', '2026-12-23']);
    for (const bad of ['', 'bientôt', '31 juin 2026', '45', '12/13/2024', '99999', '2024-14']) expect(readPeriod(bad, now)).toBeNull();
  });
});

describe('how much there is of it', () => {
  it('rises where more was done, the same wherever one looks from', () => {
    const r = random(3);
    const pulses = Array.from({ length: 800 }, () => ({ at: day(2026, 1, 1) + (r() < 0.6 ? 40 + r() * 8 : r() * 300) * DAY, count: 1 + Math.floor(r() * 4) })).sort((a, b) => a.at - b.at);
    const relief = reliefOf(pulses);
    expect(relief.count(-Infinity, Infinity)).toBe(pulses.reduce((n, p) => n + p.count, 0));
    expect(relief.at(day(2026, 2, 14), DAY / 8)).toBeGreaterThan(relief.at(day(2026, 6, 1), DAY / 8));
    expect(relief.at(day(2020, 1, 1), DAY / 8)).toBe(0);
    // Going nearer, it changes little by little.
    for (let scale = DAY; scale > 60_000; scale /= 1.02) expect(Math.abs(relief.at(day(2026, 2, 12), scale) - relief.at(day(2026, 2, 12), scale / 1.02))).toBeLessThan(0.16);
    expect(reliefOf([]).at(0, DAY)).toBe(0);
  });

  it('says which part of the calendar it is', () => {
    expect(sliceAt(at('2026-12-12T13:20Z'), 20_000, now)).toMatchObject({ name: 'samedi 12 décembre, 14 h – 15 h' });
    expect(sliceAt(at('2026-12-12T13:20Z'), DAY / 30, now)).toMatchObject({ name: 'samedi 12 décembre', from: day(2026, 12, 12), to: day(2026, 12, 13) });
    expect(sliceAt(at('2025-12-12T13:20Z'), DAY / 4, now).name).toBe('semaine du 8 décembre 2025');
    expect(sliceAt(at('2025-12-12T13:20Z'), DAY, now).name).toBe('décembre 2025');
  });
});
