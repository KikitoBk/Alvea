/** Calendars other apps read (iCalendar, RFC 5545), reminders included: a phone rings even when Alvéa is closed. Pure. */
import type { CalendarItem } from './calendar';
import { remindersOf, reminderTime } from './reminders';
import { whereIs } from './where';
import { addDays } from './when';

const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const moment = (d: Date) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const day = (d: string) => d.replace(/-/g, '');

/** 75 bytes a line at most, without cutting a letter. */
function fold(line: string): string {
  const out: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  return [...out, current].join('\r\n ');
}

export function toIcs(items: readonly CalendarItem[], now: Date): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Alvea//Calendrier//FR', 'CALSCALE:GREGORIAN'];
  for (const i of items) {
    const p = i.object.properties;
    lines.push('BEGIN:VEVENT', `UID:${i.id}@alvea`, `DTSTAMP:${moment(now)}`);
    if (i.allDay) lines.push(`DTSTART;VALUE=DATE:${day(i.first)}`, `DTEND;VALUE=DATE:${day(addDays(i.last, 1))}`);
    else lines.push(`DTSTART:${moment(i.start)}`, ...(i.end > i.start ? [`DTEND:${moment(i.end)}`] : []));
    const label = i.def.key === 'release' && typeof p.release_label === 'string' ? ` : ${p.release_label}` : '';
    lines.push(`SUMMARY:${escape(`${i.title || i.object.title || i.type?.name || 'Sans titre'}${label}`)}`);
    const where = whereIs(i.object);
    if (where?.name) lines.push(`LOCATION:${escape(where.name)}`);
    if (where?.at) lines.push(`GEO:${where.at.lat};${where.at.lon}`);
    for (const r of remindersOf(p).filter((x) => x.field === i.def.key)) {
      const at = reminderTime(i.value, r);
      if (at) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(i.title || i.object.title || 'Rappel')}`, `TRIGGER;VALUE=DATE-TIME:${moment(at)}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
