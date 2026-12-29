import { describe, expect, it } from 'vitest';
import { hasOwn, isAgendaOnly, placedAt, typeFromGoogle } from './agenda';
import { BASE_OBJECT_TYPES } from './base-types';
import { filterFields } from './filters';
import { toIcs } from './ics';
import { calendarItems } from './calendar';
import { foldFields, typesIn } from './own-types';
import { coercePropertyValue, formatPropertyValue } from './properties';
import { fieldValue, matchesFilter } from './query';
import type { AlvObject, ObjectType, PropertyValues } from './types';
import { addressOf, parseWhere, PLACE, pointAt, sayWhere, whereIs, writeWhere } from './where';

const types = typesIn(BASE_OBJECT_TYPES, 'space');
const type = (key: string) => types.find((t) => t.key === key)!;
const object = (properties: PropertyValues, typeKey = 'event', id = 'o'): AlvObject => ({ id, spaceId: 'space', typeId: type(typeKey).id, title: id, properties, content: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null });

describe('a place, as a text', () => {
  it('is a name, a point, or both', () => {
    expect(parseWhere('Poitiers, Vienne geo:46.58023,0.34037')).toEqual({ name: 'Poitiers, Vienne', at: { lat: 46.58023, lon: 0.34037 } });
    expect(parseWhere('geo:-33.9,18.4')).toEqual({ name: '', at: { lat: -33.9, lon: 18.4 } });
    expect(parseWhere(' Salle  des fêtes ')).toEqual({ name: 'Salle des fêtes', at: null });
    for (const nothing of ['', '  ', null, undefined, 12]) expect(parseWhere(nothing)).toBeNull();
  });
  it('is written as it is read, to the metre', () => {
    for (const text of ['Rome geo:41.90278,12.49637', 'geo:0,0', 'Chez Paul', 'L’île @ 3 km geo:-17.5,-149.5']) expect(writeWhere(parseWhere(text)!)).toBe(text);
    expect(writeWhere({ name: 'Ici', at: { lat: 48.123456789, lon: 2.000001 } })).toBe('Ici geo:48.12346,2');
    expect(writeWhere({ name: ' ', at: null })).toBeNull();
  });
  it('keeps what only looks like a point as a name', () => {
    expect(parseWhere('Salle geo:95,12')).toEqual({ name: 'Salle geo:95,12', at: null });
    expect(parseWhere('geo:1,2,3')?.at).toBeNull();
  });
  it('goes round the world', () => {
    expect(pointAt(10, 190)).toEqual({ lat: 10, lon: -170 });
    expect(pointAt(-95, -540)).toEqual({ lat: -90, lon: -180 });
  });
  it('is said by its name, or by where it is', () => {
    expect(sayWhere('Rome geo:41.9,12.5')).toBe('Rome');
    expect(sayWhere('geo:-41.9,-12.5')).toBe('41,9000° S, 12,5000° O');
    expect(sayWhere(null)).toBe('');
  });
});

describe('everything has a place', () => {
  it('without it being written in its type, as for the date', () => {
    expect(type('document').properties.at(-1)).toEqual(PLACE);
    expect(type('task').properties.some((d) => d.key === 'place' && d.kind === 'place')).toBe(true);
    // An event has its own, that comes first even when it is empty.
    expect(type('event').properties.filter((d) => d.key === 'place')).toEqual([{ key: 'place', label: 'Lieu', kind: 'place' }]);
    expect(typesIn(BASE_OBJECT_TYPES, 'space').find((t) => t.key === 'commit')!.properties.some((d) => d.key === 'place')).toBe(false);
  });
  it('says what it is for beside a « Lieu » one wrote oneself', () => {
    const own: ObjectType = { ...type('note'), id: 'mine', key: 'mine', spaceId: 'space', properties: [{ key: 'p_1', label: 'Lieu', kind: 'text' }] };
    expect(typesIn([own], 'space')[0]!.properties.filter((d) => d.label === 'Lieu' || d.label === 'Sur la carte').map((d) => [d.key, d.label])).toEqual([['p_1', 'Lieu'], ['place', 'Sur la carte']]);
  });
  it('waits with the empty fields of a film, not with those of an event', () => {
    expect(foldFields(type('media_item').properties, {}).folded.some((d) => d.key === 'place')).toBe(true);
    expect(foldFields(type('event').properties, {}).shown.some((d) => d.key === 'place')).toBe(true);
  });
  it('is read by its name wherever one looks for it', () => {
    const o = object({ place: 'Poitiers geo:46.58,0.34' });
    const def = type('event').properties.find((d) => d.key === 'place')!;
    expect(formatPropertyValue(def, o.properties.place)).toBe('Poitiers');
    expect(coercePropertyValue(def, ' Poitiers  geo:46.580001,0.34 ')).toBe('Poitiers geo:46.58,0.34');
    expect(fieldValue(o, 'place')).toBe('Poitiers');
    expect(matchesFilter(o, { field: 'place', op: 'contains', value: 'poit' }, type('event'), '2026-01-01')).toBe(true);
    expect(matchesFilter(o, { field: 'place', op: 'contains', value: 'geo' }, type('event'), '2026-01-01')).toBe(false);
    const there = [o, object({ place: 'Poitiers geo:46.6,0.3' }, 'event', 'p'), object({ place: 'Rome' }, 'event', 'q')];
    expect(filterFields(there, () => type('event')).find((f) => f.key === 'place')?.values.map((v) => [v.value, v.count])).toEqual([['Poitiers', 2], ['Rome', 1]]);
  });
  it('goes with a calendar', () => {
    const o = object({ date: '2026-07-01', place: 'Rome geo:41.9,12.5' });
    const ics = toIcs(calendarItems([o], () => type('event'), ['date']), new Date('2026-01-01T00:00:00Z'));
    expect(ics).toContain('LOCATION:Rome\r\n');
    expect(ics).toContain('GEO:41.9;12.5');
  });
});

describe('an event of Google', () => {
  const event = object({ date: '2026-07-01', place: '12 rue des Lilas, Poitiers' }, 'event', 'google:space:abc-1');
  it('keeps its address, and says beside it where that is', () => {
    expect(typeFromGoogle(type('event')).properties.map((d) => d.key).slice(0, 4)).toEqual(['date', 'place', 'spot', 'people']);
    expect(whereIs(event)).toEqual({ name: '12 rue des Lilas, Poitiers', at: null });
    expect(addressOf(event)).toBe('12 rue des Lilas, Poitiers');
    const patch = placedAt(event, { name: 'Autre nom', at: { lat: 46.58, lon: 0.34 } });
    expect(patch).toEqual({ spot: '12 rue des Lilas, Poitiers geo:46.58,0.34' });
    const placed = { ...event, properties: { ...event.properties, ...patch } };
    expect(whereIs(placed)).toEqual({ name: '12 rue des Lilas, Poitiers', at: { lat: 46.58, lon: 0.34 } });
    expect(addressOf(placed)).toBeNull();
    // It is still only what Google brought.
    expect(hasOwn(placed)).toBe(false);
    expect(isAgendaOnly(placed)).toBe(true);
    // Moved at Google: what was found is where it was.
    expect(whereIs({ properties: { ...placed.properties, place: 'Paris' } })).toEqual({ name: 'Paris', at: null });
    expect(placedAt(placed, null)).toEqual({ spot: null });
  });
  it('can have a place when Google says none', () => {
    const none = object({ date: '2026-07-01' }, 'event', 'google:space:abc-2');
    const patch = placedAt(none, { name: 'Rome', at: { lat: 41.9, lon: 12.5 } });
    expect(whereIs({ properties: { ...none.properties, ...patch } })).toEqual({ name: 'Rome', at: { lat: 41.9, lon: 12.5 } });
  });
  it('does not look for a call on the map', () => {
    for (const place of ['https://meet.google.com/abc', 'Microsoft Teams', 'En ligne', 'Visio', '12', '']) expect(addressOf(object({ place }))).toBeNull();
    expect(addressOf(object({ place: 'Salle des fêtes' }))).toBe('Salle des fêtes');
  });
});

it('of anything else is written in its own property', () => {
  expect(placedAt(object({}, 'note'), { name: 'Rome', at: { lat: 41.9, lon: 12.5 } })).toEqual({ place: 'Rome geo:41.9,12.5' });
  expect(placedAt(object({}, 'note'), null)).toEqual({ place: null });
});
