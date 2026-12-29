/**
 * What the map works out (decision 0060): which points are gathered, what to
 * show of them, who comes after whom, and what the search services answer.
 * Loaded with the map, never at the start. Pure.
 */
import { fold } from './search';
import { momentsOf } from './timeline';
import type { AlvObject, Id, ObjectType } from './types';
import { addressOf, pointAt, whereIs, type GeoPoint } from './where';
import { dayOf, formatWhen } from './when';

export * from './exif';
export * from './tree-places';

// ---------------------------------------------------------------------------
// The Earth, flat

const LIMIT = 85.0511;
/** On a map one unit wide, from the north-west. */
export function flat({ lat, lon }: GeoPoint): { x: number; y: number } {
  const s = Math.sin((Math.max(-LIMIT, Math.min(LIMIT, lat)) * Math.PI) / 180);
  return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
}
/** Pixels round the world at zoom 0, as MapLibre counts them. */
const TILE = 512;

/** In metres, over the ground. */
export function apart(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Bounds {
  west: number;
  south: number;
  /** Beyond 180 when it goes over the line of the change of date. */
  east: number;
  north: number;
}
/** The smallest part of the world that holds them all, across the Pacific if need be. */
export function boundsOf(points: readonly GeoPoint[]): Bounds | null {
  if (points.length === 0) return null;
  const lons = points.map((p) => p.lon).sort((a, b) => a - b);
  // The widest hole between two of them is what one does not look at.
  let hole = lons[0]! + 360 - lons.at(-1)!;
  let west = lons[0]!;
  let east = lons.at(-1)!;
  for (let i = 1; i < lons.length; i++) {
    const gap = lons[i]! - lons[i - 1]!;
    if (gap > hole) [hole, west, east] = [gap, lons[i]!, lons[i - 1]! + 360];
  }
  const lats = points.map((p) => p.lat);
  return { west, east, south: lats.reduce((a, b) => Math.min(a, b)), north: lats.reduce((a, b) => Math.max(a, b)) };
}

// ---------------------------------------------------------------------------
// Points gathered from afar

export interface Pin extends GeoPoint {
  id: Id;
  /** The one of a group that is seen comes first: what has a picture, what is selected. */
  weight: number;
}
export interface Group<T extends Pin> {
  /** That of the first: the group keeps its place and its name while one comes nearer. */
  id: Id;
  at: GeoPoint;
  pins: T[];
  /** At the same spot, or nearly: coming nearer would not part them. */
  together: boolean;
}
export const NEAREST_ZOOM = 17;

/** Points that would touch at this zoom make one. `reach`: how far apart they have to be, in pixels. */
export function gather<T extends Pin>(pins: readonly T[], zoom: number, reach: number): Group<T>[] {
  const size = TILE * 2 ** zoom;
  // Squares as wide as the reach: only what is in those around is near enough.
  const squares = new Map<string, Array<{ x: number; y: number; group: Group<T> }>>();
  const groups: Group<T>[] = [];
  const near = reach / 2 ** (NEAREST_ZOOM - zoom);
  for (const pin of [...pins].sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1))) {
    const { x: fx, y: fy } = flat(pin);
    const [x, y] = [fx * size, fy * size];
    const [cx, cy] = [Math.floor(x / reach), Math.floor(y / reach)];
    let best: { x: number; y: number; group: Group<T> } | null = null;
    let least = reach;
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cy - 1; j <= cy + 1; j++)
        for (const s of squares.get(`${i} ${j}`) ?? []) {
          const d = Math.hypot(s.x - x, s.y - y);
          if (d < least) [best, least] = [s, d];
        }
    if (best) {
      best.group.pins.push(pin);
      if (least > near) best.group.together = false;
      continue;
    }
    const group: Group<T> = { id: pin.id, at: { lat: pin.lat, lon: pin.lon }, pins: [pin], together: true };
    const key = `${cx} ${cy}`;
    squares.set(key, [...(squares.get(key) ?? []), { x, y, group }]);
    groups.push(group);
  }
  return groups;
}

/** Those whose name can be written under them: over no other point, and over no other name. The first ones first. */
export function withNames<T extends Pin>(groups: readonly Group<T>[], zoom: number, { pin, width, height }: { pin: number; width: number; height: number }): Set<Id> {
  const size = TILE * 2 ** zoom;
  const spots = groups.map((g) => {
    const { x, y } = flat(g.at);
    return { id: g.id, x: x * size, y: y * size };
  });
  const [half, reachX, reachY] = [pin / 2, width / 2 + pin / 2, pin + height];
  // Squares as wide as a name is far: what could be under it is in those around.
  const squares = new Map<string, typeof spots>();
  const square = (s: { x: number; y: number }) => [Math.floor(s.x / width), Math.floor(s.y / width)] as const;
  for (const s of spots) {
    const key = square(s).join(' ');
    squares.set(key, [...(squares.get(key) ?? []), s]);
  }
  const named = new Set<Id>();
  for (const s of spots) {
    const [cx, cy] = square(s);
    let free = true;
    for (let i = cx - 1; free && i <= cx + 1; i++)
      for (let j = cy - 1; free && j <= cy + 1; j++)
        for (const o of squares.get(`${i} ${j}`) ?? []) {
          if (o === s) continue;
          const [dx, dy] = [Math.abs(o.x - s.x), o.y - s.y];
          const under = dx < reachX && dy > 0 && dy < reachY;
          const beside = named.has(o.id) && dx < width && Math.abs(dy) < height;
          // Its own point under a name that is there already.
          const over = named.has(o.id) && dx < reachX && dy < 0 && -dy < half + pin / 2 + height;
          if (under || beside || over) free = false;
        }
    if (free) named.add(s.id);
  }
  return named;
}

/** The places of a group in a few letters, the one most of them are in first. */
export function placesIn(names: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const n of names) if (n) counts.set(shortPlace(n), (counts.get(shortPlace(n)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(([n]) => n);
}
/** « Poitiers », « Poitiers et 2 autres lieux »: what a group is about. */
export function sayPlaces(names: readonly string[]): string {
  const [first, ...rest] = placesIn(names);
  return first === undefined ? '' : rest.length === 0 ? first : `${first} et ${rest.length} autre${rest.length > 1 ? 's' : ''} lieu${rest.length > 1 ? 'x' : ''}`;
}
/** « Poitiers, Vienne, France » → « Poitiers ». The number of a street goes with it. */
export const shortPlace = (name: string): string => {
  const [first = '', second = ''] = name.split(/[,(]/).map((s) => s.trim());
  return (/^\d+\s?(?:bis|ter)?$/i.test(first) ? [first, second].filter(Boolean).join(' ') : first) || name.trim();
};

// ---------------------------------------------------------------------------
// In the order of time

/** Something that is somewhere, at some time. */
export interface Visit {
  id: Id;
  at: GeoPoint;
  start: number;
  end: number;
  when: string;
}
/** What has a place and a date of its own, from the first to the last. Of what happens again, the time nearest to now. */
export function visitsOf(objects: readonly AlvObject[], typeOf: (o: AlvObject) => ObjectType | undefined, now = new Date()): Visit[] {
  const placed = new Map(objects.flatMap((o) => { const at = whereIs(o)?.at; return at ? [[o.id, at] as const] : []; }));
  const best = new Map<Id, Visit>();
  for (const m of momentsOf(objects.filter((o) => placed.has(o.id)), typeOf, now)) {
    if (m.said !== 'own' || m.every) continue;
    const { id } = m.object;
    const known = best.get(id);
    if (known && Math.abs(known.start - now.getTime()) <= Math.abs(m.start - now.getTime())) continue;
    best.set(id, { id, at: placed.get(id)!, start: m.start, end: m.end, when: m.when });
  }
  return [...best.values()].sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1));
}

export interface TimeStep {
  /** Up to there: the start of the last of its things. */
  at: number;
  say: string;
  ids: Id[];
}
/** A few days are followed hour by hour, a year day by day. */
const HOURLY = 3;
export function timeSteps(visits: readonly Visit[], now = new Date()): TimeStep[] {
  const dayAt = (v: Visit) => dayOf(new Date(v.start));
  const hourly = new Set(visits.map(dayAt)).size <= HOURLY;
  const steps: TimeStep[] = [];
  let last: string | null = null;
  for (const v of visits) {
    const key = hourly ? String(v.start) : dayAt(v);
    if (key !== last) steps.push({ at: v.start, say: hourly ? v.when : formatWhen(dayAt(v), now), ids: [] });
    last = key;
    const step = steps.at(-1)!;
    step.at = v.start;
    step.ids.push(v.id);
  }
  return steps;
}

/** Nearer than this, one has not moved. */
const SAME_SPOT = 40;
/** The journey: where one goes, one after the other. */
export function wayOf(visits: readonly Visit[]): GeoPoint[] {
  const way: GeoPoint[] = [];
  for (const { at } of visits) if (way.length === 0 || apart(way.at(-1)!, at) > SAME_SPOT) way.push(at);
  return way;
}

const LONG = 400_000;
/** The line that joins them: over a long way, the shortest one, as planes go. Longitudes never jump. */
export function lineOf(way: readonly GeoPoint[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const add = (p: GeoPoint) => {
    let { lon } = p;
    const last = out.at(-1)?.[0];
    if (last !== undefined) {
      while (lon - last > 180) lon -= 360;
      while (lon - last < -180) lon += 360;
    }
    out.push([lon, p.lat]);
  };
  way.forEach((p, i) => {
    const from = way[i - 1];
    const far = from ? apart(from, p) : 0;
    if (from && far > LONG) {
      const parts = Math.min(64, Math.ceil(far / 200_000));
      for (let k = 1; k < parts; k++) add(between(from, p, k / parts));
    }
    add(p);
  });
  return out;
}
/** On the way from one to the other, over the globe. */
export function between(a: GeoPoint, b: GeoPoint, part: number): GeoPoint {
  const rad = Math.PI / 180;
  const v = ({ lat, lon }: GeoPoint) => [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)] as const;
  const [p, q] = [v(a), v(b)];
  const angle = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  const sin = Math.sin(angle);
  // At the same spot, or on the other side of the world, where any way is the shortest.
  if (sin < 1e-9) return part < 0.5 ? a : b;
  const [m, n] = [Math.sin((1 - part) * angle) / sin, Math.sin(part * angle) / sin];
  const [x, y, z] = [m * p[0] + n * q[0], m * p[1] + n * q[1], m * p[2] + n * q[2]];
  return { lat: Math.atan2(z, Math.hypot(x, y)) / rad, lon: Math.atan2(y, x) / rad };
}

// ---------------------------------------------------------------------------
// Places one already has

export interface Known {
  name: string;
  at: GeoPoint;
  /** How many things are there. */
  count: number;
}
/** As wide as a large town: the photographs of one bear its name, each at its own point. */
const SAME_NAME = 15_000;
/** The places of what one has, the most used first: looked for once, never again. */
export function knownPlaces(objects: Iterable<Pick<AlvObject, 'properties' | 'deletedAt'>>): Known[] {
  const by = new Map<string, Known[]>();
  for (const o of objects) {
    const where = o.deletedAt ? null : whereIs(o);
    if (!where?.at || !where.name) continue;
    // A name is one place; the same one far from there is another.
    const at = where.at;
    const key = fold(where.name);
    const same = by.get(key) ?? [];
    const known = same.find((k) => apart(k.at, at) < SAME_NAME);
    if (known) known.count++;
    else by.set(key, [...same, { name: where.name, at, count: 1 }]);
  }
  return [...by.values()].flat().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'));
}
/** Those the words are in, the same name first. */
export function findKnown(known: readonly Known[], text: string): Known[] {
  const words = fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length === 0) return [];
  const whole = words.join(' ');
  const plain = (k: Known) => fold(k.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
  return known.filter((k) => words.every((w) => ` ${plain(k)}`.includes(` ${w}`))).sort((a, b) => Number(plain(b) === whole) - Number(plain(a) === whole));
}
/** The one a point is at, as one named it before. */
export function knownAt(known: readonly Known[], at: GeoPoint, within = 150): Known | null {
  let best: Known | null = null;
  let least = within;
  for (const k of known) {
    const d = apart(k.at, at);
    if (d < least) [best, least] = [k, d];
  }
  return best;
}

/** Written on the map, as it is drawn: a town, a hamlet. */
export interface Lettered {
  name: string;
  class: string;
  at: GeoPoint;
}
/** How far around a name is about, in metres: past a village one is no longer in it. */
const AROUND: Record<string, number> = { city: 14_000, town: 6000, village: 3500, suburb: 2200, hamlet: 1200, neighbourhood: 900 };
/** The one a point is in, by what is written around it: nobody is asked. */
export function nearestName(names: readonly Lettered[], at: GeoPoint): string {
  let [best, least] = ['', 1];
  for (const n of names) {
    const far = apart(n.at, at) / (AROUND[n.class] ?? 0.001);
    if (far < least) [best, least] = [n.name, far];
  }
  return best;
}

// ---------------------------------------------------------------------------
// What the search services answer

/** Somewhere a service found. */
export interface Found {
  name: string;
  /** To tell it from the others: « Vienne, France ». */
  label: string;
  at: GeoPoint;
  /** How well it answers, for the service; what is asked for word by word is told apart here. */
  sure: number;
  people: number;
  exact?: boolean;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && x !== '');
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** IGN, Géoplateforme: every address of France, and every town, hamlet, wood or monument. */
export function readIgn(data: unknown): Found[] {
  return (Array.isArray(record(data).features) ? (record(data).features as unknown[]) : []).flatMap((f): Found[] => {
    const p = record(record(f).properties);
    const [lon, lat] = (record(record(f).geometry).coordinates ?? []) as unknown[];
    if (typeof lat !== 'number' || typeof lon !== 'number') return [];
    const at = pointAt(lat, lon);
    if (typeof p.toponym === 'string') {
      const city = list(p.city).find((c) => c !== p.toponym);
      const code = list(p.depcode)[0];
      return [{ name: p.toponym, label: [city, code && `(${code})`].filter(Boolean).join(' ') || 'France', at, sure: num(p.score) || 0.6, people: num(record(p.extrafields).population) }];
    }
    const label = typeof p.label === 'string' ? p.label : '';
    if (!label) return [];
    const city = list(p.city)[0] ?? '';
    const street = p.type === 'municipality' ? '' : (list(p.name)[0] ?? '');
    const context = typeof p.context === 'string' ? p.context.split(',').slice(1, 2).join('').trim() : '';
    return [{ name: street && city ? `${street}, ${city}` : label, label: [list(p.postcode)[0], street ? city : context].filter(Boolean).join(' '), at, sure: num(p.score), people: num(p.population) }];
  });
}

/** Open-Meteo: the towns of the whole world (GeoNames). */
export function readMeteo(data: unknown): Found[] {
  return (Array.isArray(record(data).results) ? (record(data).results as unknown[]) : []).flatMap((r): Found[] => {
    const p = record(r);
    if (typeof p.name !== 'string' || typeof p.latitude !== 'number' || typeof p.longitude !== 'number') return [];
    return [{ name: p.name, label: [...new Set([...list(p.admin2 ?? p.admin1), ...list(p.country)])].join(', '), at: pointAt(p.latitude, p.longitude), sure: 0.6, people: num(p.population) }];
  });
}

const words = (s: string) => fold(s).replace(/\bst(e?)\b/g, 'saint$1').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const LITTLE = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'a', 'au', 'aux', 'en', 'et', 'sur', 'sous', 'rue', 'avenue', 'av', 'boulevard', 'bd', 'place', 'route', 'chemin', 'france', 'cedex']);
/** Beyond this an address is one that looks like it, somewhere else. */
const LIKELY = 0.55;

/** What was found, the most likely first, each once. `near`: between two of the same name, the one around. */
export function rankFound(text: string, found: readonly Found[], near: GeoPoint | null = null): Found[] {
  const wanted = words(text);
  const telling = wanted.filter((w) => !LITTLE.has(w));
  const asked = wanted.join(' ');
  const first = words(text.split(',')[0]!).join(' ');
  const scored = found.flatMap((f) => {
    const name = words(f.name).join(' ');
    const held = new Set(words(`${f.name} ${f.label}`));
    const exact = name === asked || name === first;
    const share = telling.length === 0 ? 1 : telling.filter((w) => held.has(w) || [...held].some((h) => h.startsWith(w))).length / telling.length;
    // Nothing of what was asked for is in it.
    if (!exact && (share < 0.5 || (share < 1 && f.sure < LIKELY))) return [];
    const around = near ? Math.min(30, Math.log2(1 + apart(near, f.at) / 20_000) * 4) : 0;
    return [{ f: { ...f, exact }, score: (exact ? 60 : 0) + share * 60 + f.sure * 30 + Math.log10(f.people + 1) * 7 - around }];
  });
  const out: Found[] = [];
  for (const { f } of scored.sort((a, b) => b.score - a.score)) {
    if (out.some((o) => apart(o.at, f.at) < (words(o.name).join() === words(f.name).join() ? 8000 : 25))) continue;
    out.push(f);
    if (out.length === 7) break;
  }
  return out;
}

/** What to ask of a service that only knows towns: in « Piazza del Colosseo, 1, 00184 Roma RM, Italia », « Roma ». */
export function townsIn(text: string): string[] {
  const parts = text.split(/[,\n(]/).map((s) => s.replace(/\b[\p{L}-]*\d[\p{L}\d-]*\b/gu, ' ').replace(/[^\p{L}\s'’.-]/gu, ' ').replace(/\s+/g, ' ').trim()).filter((s) => s.length > 1);
  if (parts.length <= 1) return parts;
  // From the end, where the town is, without the country.
  const last = parts.slice(1).reverse();
  const towns = (last.length > 1 ? last.slice(1) : last).concat(last.length > 1 ? last[0]! : []);
  const short = towns.flatMap((t) => (/ \p{Lu}{2}$/u.test(t) ? [t.slice(0, -3).trim()] : [t]));
  return [...new Set([...short.slice(0, 2), parts[0]!])].slice(0, 3);
}

// ---------------------------------------------------------------------------
// What could be on the map, and is not

export interface Unplaced {
  /** The address, as it is written. */
  name: string;
  objects: AlvObject[];
}
/** The addresses nobody put on the map yet, each with all it stands for, those of most things first. */
export function unplacedIn(objects: readonly AlvObject[]): Unplaced[] {
  const by = new Map<string, Unplaced>();
  for (const o of objects) {
    const name = addressOf(o);
    if (!name) continue;
    const key = fold(name);
    const known = by.get(key);
    if (known) known.objects.push(o);
    else by.set(key, { name, objects: [o] });
  }
  return [...by.values()].sort((a, b) => b.objects.length - a.objects.length || a.name.localeCompare(b.name, 'fr'));
}

/** Photos taken around the same spot are placed at once: each keeps its own point. */
export function spotsOf<T extends Pin>(photos: readonly T[], within = 400): T[][] {
  const spots: T[][] = [];
  for (const p of photos) {
    const near = spots.find((s) => apart(s[0]!, p) < within);
    if (near) near.push(p);
    else spots.push([p]);
  }
  return spots.sort((a, b) => b.length - a.length);
}
