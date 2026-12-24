import { describe, expect, it } from 'vitest';
import { calendarItems } from './calendar';
import { toIcs } from './ics';
import { matchesFilter } from './query';
import { reminderNotices } from './reminders';
import { occurrenceNow, occurrences, readRule, sayRepeat, shownValue } from './repeat';
import type { AlvObject, ObjectType, PropertyValues } from './types';

// Checked besides against python-dateutil, on thousands of random rules.
const keys = (properties: PropertyValues, first: string, last: string) => occurrences(properties, first, last).map((o) => o.key);
const all = (date: string, ...repeat: string[]) => (first: string, last: string) => keys({ date, repeat }, first, last);

const type = { id: 'type.event', key: 'event', name: 'Événement', properties: [{ key: 'date', label: 'Date', kind: 'date' }] } as unknown as ObjectType;
const object = (properties: PropertyValues, title = 'Réunion'): AlvObject => ({ id: 'e', spaceId: 's', typeId: 'type.event', title, properties, content: null, createdAt: '', updatedAt: '', deletedAt: null });

describe('what happens again', () => {
  it('follows the clock of its place when the time changes', () => {
    // Nine o'clock in Paris, whether it is summer or winter there.
    const paris = all('2026-03-23T08:00Z/2026-03-23T09:00Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO', 'TZID:Europe/Paris');
    expect(paris('2026-03-20', '2026-04-10')).toEqual(['2026-03-23T08:00Z', '2026-03-30T07:00Z', '2026-04-06T07:00Z']);
    // An hour that does not exist that night, and one that comes twice.
    expect(all('2026-03-28T01:30Z', 'RRULE:FREQ=DAILY', 'TZID:Europe/Paris')('2026-03-28', '2026-03-30')).toEqual(['2026-03-28T01:30Z', '2026-03-29T01:30Z', '2026-03-30T00:30Z']);
    expect(all('2026-10-24T00:30Z', 'RRULE:FREQ=DAILY', 'TZID:Europe/Paris')('2026-10-24', '2026-10-26')).toEqual(['2026-10-24T00:30Z', '2026-10-25T00:30Z', '2026-10-26T01:30Z']);
  });

  it('knows the days of the usual rules', () => {
    expect(all('2026-12-22', 'RRULE:FREQ=DAILY;INTERVAL=3;COUNT=4')('2026-12-01', '2027-12-31')).toEqual(['2026-12-22', '2026-12-25', '2026-12-28', '2026-12-31']);
    expect(all('2026-01-31', 'RRULE:FREQ=MONTHLY')('2026-01-01', '2026-06-30')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
    expect(all('2026-01-31', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1')('2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(all('2026-01-13', 'RRULE:FREQ=MONTHLY;BYDAY=2TU')('2026-02-01', '2026-03-31')).toEqual(['2026-02-10', '2026-03-10']);
    expect(all('2026-01-30', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1')('2026-01-01', '2026-03-01')).toEqual(['2026-01-30', '2026-02-27']);
    expect(all('2024-02-29', 'RRULE:FREQ=YEARLY')('2024-01-01', '2032-12-31')).toEqual(['2024-02-29', '2028-02-29', '2032-02-29']);
    expect(all('2026-01-05', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=SU')('2026-01-01', '2026-01-31')).toEqual(['2026-01-05', '2026-01-18', '2026-01-19']);
    expect(all('2026-12-22', 'RRULE:FREQ=WEEKLY;UNTIL=20270105')('2026-12-01', '2027-12-31')).toEqual(['2026-12-22', '2026-12-29', '2027-01-05']);
    // It ends on the moment, not on the day.
    expect(all('2026-12-22T09:00Z', 'RRULE:FREQ=DAILY;UNTIL=20261224T085959Z', 'TZID:Europe/Paris')('2026-12-01', '2027-12-31')).toEqual(['2026-12-22T09:00Z', '2026-12-23T09:00Z']);
  });

  it('skips a time, moves one, adds one, and says nothing of before it was known', () => {
    const properties = { date: '2026-12-01/2026-12-02', repeat: ['RRULE:FREQ=WEEKLY', 'FROM:2026-12-05', 'RDATE:2026-12-24', 'EXDATE:2026-12-15', 'MOVED:2026-12-22>2026-12-20>Chez Léa', 'MOVED:2026-12-23>2026-12-25'] };
    expect(occurrences(properties, '2026-11-01', '2026-12-31')).toEqual([
      { key: '2026-12-08', value: '2026-12-08/2026-12-09' },
      { key: '2026-12-22', value: '2026-12-20', title: 'Chez Léa' },
      { key: '2026-12-24', value: '2026-12-24/2026-12-25' },
      { key: '2026-12-29', value: '2026-12-29/2026-12-30' },
    ]);
    // One that began before the days one looks at is still on.
    expect(keys(properties, '2026-12-30', '2026-12-30')).toEqual(['2026-12-29']);
  });

  it('is read by its next time, then by its last one', () => {
    const weekly = object({ date: '2020-01-06T08:00Z/2020-01-06T09:00Z', repeat: ['RRULE:FREQ=WEEKLY;BYDAY=MO', 'TZID:Europe/Paris'] });
    expect(shownValue(weekly, 'date', new Date('2026-12-24T12:00Z'))).toBe('2026-12-28T08:00Z/2026-12-28T09:00Z');
    expect(shownValue(weekly, 'date', new Date('2026-12-28T08:30Z'))).toBe('2026-12-28T08:00Z/2026-12-28T09:00Z');
    expect(shownValue(weekly, 'date', new Date('2026-12-28T09:00Z'))).toBe('2027-01-04T08:00Z/2027-01-04T09:00Z');
    expect(shownValue(object({ date: '2020-01-06', repeat: ['RRULE:FREQ=DAILY;COUNT=3'] }), 'date', new Date('2026-12-24T12:00Z'))).toBe('2020-01-08');
    expect(shownValue(object({ date: '2024-02-29', repeat: ['RRULE:FREQ=YEARLY'] }), 'date', new Date('2024-03-10T12:00Z'))).toBe('2028-02-29');
    expect(shownValue(object({ date: '2026-12-24' }), 'date')).toBe('2026-12-24');
    // A rule nobody can keep does not make it search for ever.
    expect(occurrenceNow({ date: '2026-02-28', repeat: ['RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30'] })).toBeNull();
  });

  it('is on the calendar each time, one object all along', () => {
    const o = object({ date: '2026-12-07', repeat: ['RRULE:FREQ=WEEKLY', 'MOVED:2026-12-14>2026-12-15>Bilan'], reminders: ['date@0'] });
    const items = calendarItems([o], () => type, undefined, { first: '2026-12-01', last: '2026-12-31' });
    expect(items.map((i) => [i.id, i.first, i.title, i.movable])).toEqual([
      ['e/date@2026-12-07', '2026-12-07', undefined, false],
      ['e/date@2026-12-14', '2026-12-15', 'Bilan', false],
      ['e/date@2026-12-21', '2026-12-21', undefined, false],
      ['e/date@2026-12-28', '2026-12-28', undefined, false],
    ]);
    expect(calendarItems([o], () => type)).toHaveLength(1);
    const ics = toIcs(items, new Date('2026-12-01T00:00Z'));
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(ics).toContain('SUMMARY:Bilan');
    // It rings each time too.
    expect(reminderNotices(o, type, new Date('2026-12-16T12:00Z')).map((n) => n.title).slice(0, 3)).toEqual(['Bilan', 'Réunion', 'Réunion']);
  });

  it('answers a filter by any of its days, or by the next one', () => {
    const o = object({ date: '2020-01-06', repeat: ['RRULE:FREQ=WEEKLY'] });
    expect(matchesFilter(o, { field: 'date', op: 'eq', value: '2021-03-01' })).toBe(true);
    expect(matchesFilter(o, { field: 'date', op: 'eq', value: '2021-03-02' })).toBe(false);
    expect(matchesFilter(o, { field: 'date', op: 'gt', value: '2024-01-01' })).toBe(true);
  });

  it('is said in words', () => {
    const say = (date: string, ...repeat: string[]) => sayRepeat({ date, repeat });
    expect(say('2026-12-21', 'RRULE:FREQ=WEEKLY;BYDAY=MO')).toBe('Chaque lundi');
    expect(say('2026-12-21', 'RRULE:FREQ=WEEKLY;BYDAY=TH,MO,TU')).toBe('Chaque lundi, mardi et jeudi');
    expect(say('2026-12-21', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('Du lundi au vendredi');
    expect(say('2026-12-21', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH')).toBe('Toutes les 2 semaines, le lundi et le jeudi');
    expect(say('2026-12-21', 'RRULE:FREQ=DAILY;COUNT=10')).toBe('Chaque jour, 10 fois');
    expect(say('2026-12-01', 'RRULE:FREQ=MONTHLY')).toBe('Chaque mois, le 1er');
    expect(say('2026-12-08', 'RRULE:FREQ=MONTHLY;BYDAY=2TU')).toBe('Chaque mois, le 2e mardi');
    expect(say('2026-12-25', 'RRULE:FREQ=MONTHLY;INTERVAL=3;BYDAY=-1FR')).toBe('Tous les 3 mois, le dernier vendredi');
    expect(say('2020-07-14', 'RRULE:FREQ=YEARLY;UNTIL=20300714')).toMatch(/^Chaque année, le 14 juillet, jusqu’au 14 juil\. 2030$/);
    // Half past midnight in Paris is still the day before in universal time.
    expect(say('2026-06-30T22:30Z', 'RRULE:FREQ=MONTHLY', 'TZID:Europe/Paris')).toBe('Chaque mois, le 1er');
    expect(say('2026-12-21', 'RRULE:FREQ=YEARLY;BYWEEKNO=20')).toBe('Se répète');
    expect(say('2026-12-21')).toBe('');
    expect(readRule('RRULE:FREQ=HOURLY')).toBeNull();
  });
});
