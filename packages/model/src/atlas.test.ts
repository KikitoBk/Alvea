import { beforeAll, describe, expect, it } from 'vitest';
import {
  apart, between, boundsOf, findKnown, flat, gather, knownAt, knownPlaces, lineOf, nearestName, photoFacts, rankFound, readIgn, readMeteo, sayPlaces, shortPlace, spotsOf, timeSteps, townsIn, treePlaces, unplacedIn, visitsOf, wayOf, withNames,
  type Found, type Pin,
} from './atlas';
import { BASE_OBJECT_TYPES, typesIn, type AlvObject, type PropertyValues } from './index';

beforeAll(() => {
  process.env.TZ = 'Europe/Paris';
});

const types = typesIn(BASE_OBJECT_TYPES, null);
const typeOf = (o: AlvObject) => types.find((t) => t.id === o.typeId);
const obj = (id: string, properties: PropertyValues = {}, key = 'event', more: Partial<AlvObject> = {}): AlvObject => ({ id, spaceId: 's', typeId: `type.${key}`, title: id, properties, content: null, createdAt: '2026-03-04T10:00:00.000Z', updatedAt: '2026-03-04T10:00:00.000Z', deletedAt: null, ...more });
const [PARIS, POITIERS, ROME, TOKYO, LA] = [{ lat: 48.8566, lon: 2.3522 }, { lat: 46.5802, lon: 0.3404 }, { lat: 41.9028, lon: 12.4964 }, { lat: 35.6764, lon: 139.65 }, { lat: 34.0522, lon: -118.2437 }] as const;
const pin = (id: string, at: { lat: number; lon: number }, weight = 0): Pin => ({ id, ...at, weight });
/** Always the same draw. */
const draws = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);

describe('the Earth', () => {
  it('is measured over the ground', () => {
    expect(apart(PARIS, POITIERS) / 1000).toBeCloseTo(294, -1);
    expect(apart(PARIS, PARIS)).toBe(0);
    expect(flat({ lat: 0, lon: 0 })).toEqual({ x: 0.5, y: 0.5 });
    expect(flat({ lat: 90, lon: 180 }).y).toBeCloseTo(0, 5);
  });
  it('is framed by its smallest side, across the Pacific if need be', () => {
    expect(boundsOf([])).toBeNull();
    expect(boundsOf([PARIS])).toEqual({ west: 2.3522, east: 2.3522, south: 48.8566, north: 48.8566 });
    expect(boundsOf([PARIS, ROME, POITIERS])).toEqual({ west: 0.3404, east: 12.4964, south: 41.9028, north: 48.8566 });
    expect(boundsOf([TOKYO, LA])).toEqual({ west: 139.65, east: 241.7563, south: 34.0522, north: 35.6764 });
  });
});

describe('points gathered', () => {
  const pins = [pin('a', PARIS), pin('b', { lat: 48.86, lon: 2.35 }), pin('c', POITIERS), pin('d', ROME, 5)];
  it('are one from afar, and themselves from near', () => {
    expect(gather(pins, 1, 56).map((g) => g.pins.map((p) => p.id))).toEqual([['d', 'a', 'b', 'c']]);
    expect(gather(pins, 6, 56).map((g) => g.pins.map((p) => p.id))).toEqual([['d'], ['a', 'b'], ['c']]);
    expect(gather(pins, 14, 56)).toHaveLength(4);
    expect(gather(pins, 6, 56)[1]!.together).toBe(false);
  });
  it('that nothing would part are said to be together', () => {
    const here = gather([pin('a', PARIS), pin('b', PARIS), pin('c', { lat: PARIS.lat + 0.00003, lon: PARIS.lon })], 5, 56);
    expect(here).toHaveLength(1);
    expect(here[0]!.together).toBe(true);
    expect(gather([pin('a', PARIS), pin('b', { lat: PARIS.lat + 0.002, lon: PARIS.lon })], 5, 56)[0]!.together).toBe(false);
  });
  it('keep each point once, apart from each other, whatever the zoom', () => {
    const draw = draws(7);
    const many = Array.from({ length: 3000 }, (_, i) => pin(`p${i}`, { lat: draw() * 140 - 70, lon: draw() * 360 - 180 }, Math.floor(draw() * 3)));
    for (const zoom of [0, 2.5, 5, 9]) {
      const groups = gather(many, zoom, 56);
      expect(groups.flatMap((g) => g.pins.map((p) => p.id)).sort()).toEqual(many.map((p) => p.id).sort());
      const size = 512 * 2 ** zoom;
      const at = groups.map((g) => ({ x: flat(g.at).x * size, y: flat(g.at).y * size }));
      let [nearest, farthest] = [Infinity, 0];
      for (let i = 0; i < Math.min(at.length, 300); i++) for (let j = i + 1; j < at.length; j++) nearest = Math.min(nearest, Math.hypot(at[i]!.x - at[j]!.x, at[i]!.y - at[j]!.y));
      groups.forEach((g, i) => g.pins.forEach((p) => (farthest = Math.max(farthest, Math.hypot(flat(p).x * size - at[i]!.x, flat(p).y * size - at[i]!.y)))));
      expect(nearest).toBeGreaterThanOrEqual(56);
      expect(farthest).toBeLessThan(56);
    }
  });
  it('have a name under them where there is room for it', () => {
    const draw = draws(11);
    const groups = gather(Array.from({ length: 400 }, (_, i) => pin(`p${i}`, { lat: draw() * 100 - 50, lon: draw() * 300 - 150 })), 1.5, 56);
    const room = { pin: 48, width: 120, height: 20 };
    const named = withNames(groups, 1.5, room);
    expect(named.size).toBeGreaterThan(5);
    const size = 512 * 2 ** 1.5;
    const at = groups.map((g) => ({ on: named.has(g.id), x: flat(g.at).x * size, y: flat(g.at).y * size }));
    const hit = at.some((a) => a.on && at.some((b) => a !== b && ((Math.abs(a.x - b.x) < 84 && b.y > a.y && b.y - a.y < 48) || (b.on && Math.abs(a.x - b.x) < 120 && Math.abs(a.y - b.y) < 20))));
    expect(hit).toBe(false);
    expect(withNames(gather([pin('a', PARIS), pin('b', ROME)], 8, 56), 8, room).size).toBe(2);
  });
  it('are named by their places', () => {
    expect(shortPlace('Poitiers, Vienne, France')).toBe('Poitiers');
    expect(shortPlace('12, rue des Lilas, Poitiers')).toBe('12 rue des Lilas');
    expect(sayPlaces(['Rome, Italie', 'Rome', ''])).toBe('Rome');
    expect(sayPlaces(['Rome', 'Rome', 'Paris', 'Naples'])).toBe('Rome et 2 autres lieux');
    expect(sayPlaces([''])).toBe('');
  });
});

describe('a journey', () => {
  const trip = [
    obj('naples', { date: '2026-07-05', place: 'Naples geo:40.85,14.27' }),
    obj('rome', { date: '2026-07-01/2026-07-03', place: 'Rome geo:41.9028,12.4964' }),
    obj('resto', { date: '2026-07-01', place: 'Chez Ada geo:41.9029,12.4965' }, 'document'),
    obj('sans date', { place: 'Paris geo:48.85,2.35' }, 'document'),
    obj('sans lieu', { date: '2026-07-02' }),
    obj('sans point', { date: '2026-07-02', place: 'Quelque part' }),
  ];
  it('follows what has a place and a date, in the order of time', () => {
    const visits = visitsOf(trip, typeOf);
    expect(visits.map((v) => v.id)).toEqual(['resto', 'rome', 'naples']);
    // Two things at the same spot are one stop.
    expect(wayOf(visits)).toHaveLength(2);
    expect(timeSteps(visits).map((s) => s.ids)).toEqual([['resto', 'rome'], ['naples']]);
  });
  it('is told hour by hour when it lasts a day', () => {
    const day = visitsOf([obj('a', { date: '2026-07-01T08:00Z', place: 'A geo:1,1' }), obj('b', { date: '2026-07-01T10:30Z', place: 'B geo:2,2' })], typeOf);
    expect(timeSteps(day)).toHaveLength(2);
    expect(timeSteps(day)[1]!.say).toContain('12:30');
    const week = visitsOf(Array.from({ length: 8 }, (_, i) => [8, 12].map((h) => obj(`${i} ${h}`, { date: `2026-07-0${i + 1}T${String(h).padStart(2, '0')}:00Z`, place: 'A geo:1,1' }))).flat(), typeOf);
    expect(timeSteps(week)).toHaveLength(8);
    expect(timeSteps(week)[0]!.ids).toEqual(['0 8', '0 12']);
  });
  it('says of what happens again the time that is nearest', () => {
    const visits = visitsOf([obj('yoga', { date: '2026-01-05', repeat: ['RRULE:FREQ=WEEKLY'], place: 'Salle geo:1,1' })], typeOf, new Date('2026-06-10T12:00:00Z'));
    expect(visits).toHaveLength(1);
    expect(new Date(visits[0]!.start).getMonth()).toBe(5);
  });
  it('is a line that never jumps, curved over a long way', () => {
    expect(lineOf([PARIS, POITIERS])).toEqual([[2.3522, 48.8566], [0.3404, 46.5802]]);
    const far = lineOf([TOKYO, LA]);
    expect(far.length).toBeGreaterThan(20);
    for (let i = 1; i < far.length; i++) expect(Math.abs(far[i]![0] - far[i - 1]![0])).toBeLessThan(20);
    // By the north, as planes go.
    expect(Math.max(...far.map(([, lat]) => lat))).toBeGreaterThan(45);
    expect(between(PARIS, PARIS, 0.5)).toEqual(PARIS);
  });
});

describe('a name given to several points', () => {
  const at = (name: string, lat: number, lon: number) => ({ deletedAt: null, properties: { place: `${name} geo:${lat},${lon}` } });
  it('is one place in a town, wherever the points fall, and another one far from there', () => {
    const known = knownPlaces([at('Lisbonne', 38.7139, -9.1334), at('Lisbonne', 38.6916, -9.216), at('lisbonne', 38.7512, -9.1501), at('Lisbonne', 43.6, 1.44)]);
    expect(known.map((k) => k.count)).toEqual([3, 1]);
  });
});

describe('the places one has', () => {
  const objects = [obj('a', { place: 'Rome geo:41.9028,12.4964' }), obj('b', { place: 'rome geo:41.9,12.5' }), obj('c', { place: 'Saint-Étienne geo:45.44,4.39' }), obj('d', { place: 'Nulle part' }), obj('e', { place: 'Oublié geo:1,1' }, 'event', { deletedAt: '2026-01-01' })];
  const known = knownPlaces(objects);
  it('are found again without asking anyone', () => {
    expect(known.map((k) => [k.name, k.count])).toEqual([['Rome', 2], ['Saint-Étienne', 1]]);
    expect(findKnown(known, 'etien').map((k) => k.name)).toEqual(['Saint-Étienne']);
    expect(findKnown(known, 'saint et')[0]?.name).toBe('Saint-Étienne');
    expect(findKnown(known, '')).toEqual([]);
    expect(findKnown(known, 'ome')).toEqual([]);
  });
  it('name a point that is there', () => {
    expect(knownAt(known, { lat: 41.9029, lon: 12.4965 })?.name).toBe('Rome');
    expect(knownAt(known, PARIS)).toBeNull();
  });
  it('or what is written on the map around it does', () => {
    const names = [{ name: 'Poitiers', class: 'city', at: POITIERS }, { name: 'Saint-Benoît', class: 'village', at: { lat: 46.5513, lon: 0.3425 } }];
    expect(nearestName(names, { lat: 46.59, lon: 0.35 })).toBe('Poitiers');
    expect(nearestName(names, { lat: 46.552, lon: 0.343 })).toBe('Saint-Benoît');
    expect(nearestName(names, PARIS)).toBe('');
  });
  it('and the addresses that are not on the map yet, each once', () => {
    const list = unplacedIn([obj('a', { place: 'Salle des fêtes' }), obj('b', { place: 'salle des Fêtes' }), obj('c', { place: 'Gymnase' }), obj('d', { place: 'https://meet.example' }), obj('e', { place: 'Rome geo:1,1' })]);
    expect(list.map((l) => [l.name, l.objects.map((o) => o.id)])).toEqual([['Salle des fêtes', ['a', 'b']], ['Gymnase', ['c']]]);
  });
  it('photos of the same spot are placed at once', () => {
    expect(spotsOf([pin('a', PARIS), pin('b', ROME), pin('c', { lat: 48.857, lon: 2.353 })]).map((s) => s.map((p) => p.id))).toEqual([['a', 'c'], ['b']]);
  });
});

describe('what the services answer', () => {
  const poi = { features: [{ geometry: { coordinates: [0.340381, 46.580224] }, properties: { toponym: 'Poitiers', category: ['commune'], depcode: ['86'], city: ['Poitiers'], extrafields: { population: '90033' }, score: 0.97 } }, { geometry: { coordinates: ['x'] }, properties: { toponym: 'Rien' } }] };
  const address = { features: [{ geometry: { coordinates: [0.35, 46.57] }, properties: { label: '12 Rue des Lilas 86000 Poitiers', name: '12 Rue des Lilas', postcode: '86000', city: 'Poitiers', context: '86, Vienne, Nouvelle-Aquitaine', type: 'housenumber', score: 0.96 } }, { geometry: { coordinates: [2, 48] }, properties: { label: 'Lilas 75000 Paris', name: 'Lilas', city: 'Paris', type: 'street', score: 0.31 } }] };
  const world = { results: [{ name: 'Rome', latitude: 41.89193, longitude: 12.51133, country: 'Italie', admin1: 'Latium', admin2: 'Rome', population: 2318895 }, { name: 'Rome', latitude: 34.25704, longitude: -85.16467, country: 'États-Unis', admin1: 'Géorgie', population: 36323 }] };
  it('is read whatever the service', () => {
    expect(readIgn(poi)).toEqual([{ name: 'Poitiers', label: '(86)', at: { lat: 46.58022, lon: 0.34038 }, sure: 0.97, people: 90033 }]);
    expect(readIgn(address)[0]).toMatchObject({ name: '12 Rue des Lilas, Poitiers', label: '86000 Poitiers' });
    expect(readMeteo(world).map((f) => f.label)).toEqual(['Rome, Italie', 'Géorgie, États-Unis']);
    for (const broken of [null, {}, { features: 'x' }, { results: [null, {}] }, []]) expect([...readIgn(broken), ...readMeteo(broken)]).toEqual([]);
  });
  it('comes with the most likely first, and nothing that does not answer', () => {
    expect(rankFound('Rome', readMeteo(world)).map((f) => f.label)).toEqual(['Rome, Italie', 'Géorgie, États-Unis']);
    const found = rankFound('12 rue des lilas, poitiers', [...readIgn(address), ...readIgn(poi)]);
    expect(found[0]!.name).toBe('12 Rue des Lilas, Poitiers');
    expect(found.some((f) => f.name.includes('Paris'))).toBe(false);
    expect(rankFound('Tombouctou', readIgn(poi))).toEqual([]);
    const near = (at: typeof PARIS | typeof POITIERS): Found => ({ name: 'Saint-Jean', label: 'France', at, sure: 0.8, people: 0 });
    expect(rankFound('st jean', [near(PARIS), near(POITIERS)], { lat: 46.6, lon: 0.3 })[0]!.at).toEqual(POITIERS);
  });
  it('asks for the town of an address of elsewhere', () => {
    expect(townsIn('Piazza del Colosseo, 1, 00184 Roma RM, Italia')).toEqual(['Roma', 'Italia', 'Piazza del Colosseo']);
    expect(townsIn('Tokyo')).toEqual(['Tokyo']);
    expect(townsIn('Shibuya, Tokyo')).toEqual(['Tokyo', 'Shibuya']);
    expect(townsIn('12')).toEqual([]);
  });
});

/** A photo with this in its file, as a camera writes it. */
function photo({ lat, lon, taken, zone, little = true }: { lat?: number; lon?: number; taken?: string; zone?: string; little?: boolean }): Uint8Array {
  const out: number[] = [];
  const n = (v: number, size: number) => { for (let i = 0; i < size; i++) out.push((v >>> (8 * (little ? i : size - 1 - i))) & 255); };
  const put = (at: number, v: number) => { for (let i = 0; i < 4; i++) out[at + i] = (v >>> (8 * (little ? i : 3 - i))) & 255; };
  const chars = (s: string) => out.push(...[...s].map((c) => c.charCodeAt(0)), 0);
  out.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]));
  n(42, 2); n(8, 4);
  n(2, 2);
  n(0x8769, 2); n(4, 2); n(1, 4); const exifAt = out.length; n(0, 4);
  n(0x8825, 2); n(4, 2); n(1, 4); const gpsAt = out.length; n(0, 4);
  n(0, 4);
  put(exifAt, out.length);
  n(2, 2);
  n(0x9003, 2); n(2, 2); n(20, 4); const takenAt = out.length; n(0, 4);
  n(0x9011, 2); n(2, 2); n(7, 4); const zoneAt = out.length; n(0, 4);
  n(0, 4);
  put(takenAt, out.length); chars(taken ?? '                   ');
  put(zoneAt, out.length); chars(zone ?? '      ');
  put(gpsAt, out.length);
  const dms = (v: number) => { const a = Math.abs(v); const [d, m] = [Math.floor(a), Math.floor((a % 1) * 60)]; n(d, 4); n(1, 4); n(m, 4); n(1, 4); n(Math.round(((a - d) * 60 - m) * 60 * 1000), 4); n(1000, 4); };
  n(4, 2);
  n(1, 2); n(2, 2); n(2, 4); out.push((lat ?? 0) < 0 ? 83 : 78, 0, 0, 0);
  n(2, 2); n(5, 2); n(3, 4); const latAt = out.length; n(0, 4);
  n(3, 2); n(2, 2); n(2, 4); out.push((lon ?? 0) < 0 ? 87 : 69, 0, 0, 0);
  n(4, 2); n(5, 2); n(3, 4); const lonAt = out.length; n(0, 4);
  n(0, 4);
  put(latAt, out.length); dms(lat ?? 0);
  put(lonAt, out.length); dms(lon ?? 0);
  const size = out.length + 8;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 255, 0x45, 0x78, 0x69, 0x66, 0, 0, ...out, 0xff, 0xda, 1, 2, 3]);
}

describe('a photo', () => {
  it('says where and when it was taken', () => {
    for (const little of [true, false]) {
      expect(photoFacts(photo({ lat: 41.89021, lon: 12.49223, taken: '2025:08:12 14:32:10', zone: '+02:00', little }))).toEqual({ at: { lat: 41.89021, lon: 12.49223 }, taken: '2025-08-12T12:32Z' });
      expect(photoFacts(photo({ lat: -33.85678, lon: -70.6, little }))).toEqual({ at: { lat: -33.85678, lon: -70.6 }, taken: null });
    }
    // Without its zone, the time of the device.
    expect(photoFacts(photo({ lat: 1, lon: 1, taken: '2025:08:12 14:32:10' }))?.taken).toBe('2025-08-12T12:32Z');
  });
  it('whose position Android took away says none', () => {
    expect(photoFacts(photo({ lat: 0, lon: 0, taken: '2025:08:12 14:32:10', zone: '+00:00' }))).toEqual({ at: null, taken: '2025-08-12T14:32Z' });
    expect(photoFacts(photo({}))).toBeNull();
  });
  it('cut short or broken anywhere never throws', () => {
    const whole = photo({ lat: 41.89021, lon: 12.49223, taken: '2025:08:12 14:32:10' });
    for (let cut = 0; cut < whole.length; cut++) expect(() => photoFacts(whole.slice(0, cut))).not.toThrow();
    const draw = draws(3);
    for (let i = 0; i < 2000; i++) {
      const spoilt = whole.slice();
      for (let k = 0; k < 4; k++) spoilt[12 + Math.floor(draw() * (whole.length - 12))] = Math.floor(draw() * 256);
      const facts = photoFacts(spoilt);
      if (facts?.at) expect(Math.abs(facts.at.lat) <= 90 && Math.abs(facts.at.lon) <= 180).toBe(true);
    }
    expect(photoFacts(new Uint8Array())).toBeNull();
  });
});

describe('the places of a family tree', () => {
  const row = (id: string, r: unknown) => ({ tree: 't', id, text: typeof r === 'string' ? r : JSON.stringify(r) });
  it('are those where something happened, with what did', () => {
    const places = treePlaces([
      row('place.vic-sur-aisne-02', { id: 'place.vic-sur-aisne-02', kind: 'place', name: 'Vic-sur-Aisne (02)', lat: 49.4, lon: 3.11, unsure: false }),
      row('place.vide', { kind: 'place', name: 'Vide', lat: 1, lon: 1 }),
      row('p1', { kind: 'person', given: 'Jeanne', surname: 'Vautrin', birth: { date: '1892-03-04', place: 'Vic-sur-Aisne (02)' }, death: { date: '', place: 'Inconnu' }, facts: [{ id: 'f', label: 'Métier', date: '~1910', place: 'Vic sur Aisne 02' }] }),
      row('p2', { kind: 'person', given: 'Paul', surname: 'Roy', birth: { date: '', place: '' }, death: {} }),
      row('u', { kind: 'union', partners: ['p1', 'p2'], type: 'marriage', start: { date: '1912', place: 'Vic-sur-Aisne (02)' } }),
      row('x', '{broken'),
    ]);
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ id: 't.place.vic-sur-aisne-02', tree: 't', name: 'Vic-sur-Aisne (02)' });
    expect(places[0]!.events.map((e) => [e.title, e.when])).toEqual([['Naissance de Jeanne Vautrin', '1892'], ['Métier, Jeanne Vautrin', 'vers 1910'], ['Mariage de Jeanne Vautrin et Paul Roy', '1912']]);
  });
});
