/**
 * Where something is (decision 0060): anything can have a place, as it has a
 * date. It is one text, a name and what a map needs, « Poitiers, Vienne
 * geo:46.58023,0.34037 » (RFC 5870), so that it is copied, undone and sent like
 * the rest. A name alone is a place one has not put on the map yet. Never read
 * it but through here. Pure.
 */
import type { AlvObject, PropertyDef, PropertyValue } from './types';

export interface GeoPoint {
  lat: number;
  lon: number;
}
export interface Where {
  /** What it is called. Empty: only a point of the map. */
  name: string;
  at: GeoPoint | null;
}

export const PLACE_KEY = 'place';
/** Beside an address that is written elsewhere (Google): where that address is. */
export const SPOT_KEY = 'spot';
/** Every type has one without asking for it, like the date (decision 0029). */
export const PLACE: PropertyDef = { key: PLACE_KEY, label: 'Lieu', kind: 'place', implied: true };
export const SPOT: PropertyDef = { key: SPOT_KEY, label: 'Sur la carte', kind: 'place' };

const POINT = /\s*\bgeo:(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/;
/** To the metre: more says nothing. */
const round = (n: number) => Math.round(n * 1e5) / 1e5;
/** Once round the world is the same place. */
export const pointAt = (lat: number, lon: number): GeoPoint => ({ lat: round(Math.max(-90, Math.min(90, lat))), lon: round(((((lon + 180) % 360) + 360) % 360) - 180) });
const cleaned = (name: string) => name.replace(/\s+/g, ' ').trim();

export function parseWhere(value: unknown): Where | null {
  if (typeof value !== 'string') return null;
  const m = POINT.exec(value.trim());
  const [lat, lon] = m ? [Number(m[1]), Number(m[2])] : [NaN, NaN];
  const real = m !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const name = cleaned(real ? value.trim().slice(0, m.index) : value);
  return name || real ? { name, at: real ? { lat, lon } : null } : null;
}

export function writeWhere({ name, at }: Where): string | null {
  const point = at ? pointAt(at.lat, at.lon) : null;
  return [cleaned(name), point && `geo:${point.lat},${point.lon}`].filter(Boolean).join(' ') || null;
}

/** "48,8566° N, 2,3522° E". */
export function sayPoint({ lat, lon }: GeoPoint): string {
  const say = (n: number) => Math.abs(n).toLocaleString('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return `${say(lat)}° ${lat < 0 ? 'S' : 'N'}, ${say(lon)}° ${lon < 0 ? 'O' : 'E'}`;
}
/** Its name, or where it is when it has none. */
export function sayWhere(value: PropertyValue | undefined): string {
  const where = parseWhere(value);
  return where ? where.name || sayPoint(where.at!) : '';
}

type Held = Pick<AlvObject, 'properties'>;
/** Where an object is. What Google says of an event has the last word: found for another address, a point is no longer its own. */
export function whereIs({ properties }: Held): Where | null {
  const said = parseWhere(properties[PLACE_KEY]);
  if (said?.at) return said;
  const spot = parseWhere(properties[SPOT_KEY]);
  if (!said || !spot) return said ?? spot;
  return { name: said.name, at: spot.name === said.name ? spot.at : null };
}
const MEETING = /\b(?:zoom|teams|meet|webex|jitsi|skype|discord|visio(?:conférence)?|en ligne|online|téléphone)\b/i;
/** A name worth looking for on the map: not the address of a call, nor a room without a building. */
export function addressOf(object: Held): string | null {
  const where = whereIs(object);
  if (!where || where.at || /:\/\//.test(where.name) || MEETING.test(where.name)) return null;
  return /\p{L}{2}/u.test(where.name) ? where.name : null;
}
