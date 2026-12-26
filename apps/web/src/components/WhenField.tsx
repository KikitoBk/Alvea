import {
  addDays,
  dayOf,
  DAY_REMINDERS,
  daysOf,
  fileNameOf,
  fitReminders,
  formatWhen,
  momentOf,
  parseWhen,
  reminderLabel,
  remindersOf,
  spanOf,
  TIMED_REMINDERS,
  toIcs,
  withReminders,
  writeWhen,
  type CalendarItem,
  type PropertyDef,
  type PropertyValue,
  type PropertyValues,
} from '@alvea/model';
import { BellRing, Bell, CalendarPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { allowNotifications, useNotifier } from '../data/notices';
import { usePush } from '../data/push';
import { Popover } from './Menu';
import { saveFile } from './saveFile';
import { useAhead } from './useAhead';

const FIELD = 'h-10 min-w-0 rounded-xl bg-field px-3 ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber';
const pad = (n: number) => String(n).padStart(2, '0');
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (day: string, time: string) => new Date(`${day}T${time}`);

/**
 * A date (decision 0029): a day, a time, from when to when, and the reminders
 * before it. Everything applies as it is changed.
 */
export function WhenField({ def, value, properties, onChange, item, fixed = false, startOpen }: { def: PropertyDef; value: PropertyValue | undefined; properties?: PropertyValues; onChange(patch: PropertyValues): void; item?: CalendarItem; /** Changed elsewhere: only its reminders are set here. */ fixed?: boolean; startOpen?: boolean }) {
  const when = parseWhen(value);
  const reminders = properties ? remindersOf(properties).filter((r) => r.field === def.key).map((r) => r.minutes) : [];
  return (
    <Popover
      label={def.label}
      startOpen={startOpen}
      width={318}
      buttonClass="flex h-7 w-full items-center gap-1.5 rounded-lg px-1.5 text-left whitespace-nowrap transition-colors hover:bg-ink/[0.06]"
      button={
        when ? (
          <>
            <span className="tabular-nums">{formatWhen(value)}</span>
            {reminders.length > 0 && <Bell size={12} className="shrink-0 text-amber" aria-label="avec rappel" />}
          </>
        ) : (
          <span className="text-ink-faint">—</span>
        )
      }
    >
      {(close) =>
        fixed ? (
          <div className="flex flex-col gap-3 p-4">
            <p className="text-[13px] leading-snug text-ink-muted">La date se change dans Google Agenda.</p>
            {when && <Reminders def={def} reminders={reminders} properties={properties ?? {}} allDay={when.allDay} onChange={onChange} />}
          </div>
        ) : (
          <WhenEditor def={def} value={typeof value === 'string' ? value : null} reminders={properties ? reminders : null} properties={properties ?? {}} onChange={onChange} close={close} item={item} />
        )
      }
    </Popover>
  );
}

/** A day, typed or picked: written once it is a whole one, not at each digit of the year. */
function DayInput({ value, onChange, ...rest }: { value: string; onChange(day: string): void } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  return (
    <input
      type="date"
      {...rest}
      value={draft}
      onChange={(e) => {
        const day = e.target.value;
        setDraft(day);
        if (day >= '1000-01-01') onChange(day);
      }}
      onBlur={() => setDraft(value)}
    />
  );
}

function WhenEditor({ def, value: saved, reminders, properties, onChange, close, item }: { def: PropertyDef; value: string | null; reminders: number[] | null; properties: PropertyValues; onChange(patch: PropertyValues): void; close(): void; item?: CalendarItem }) {
  const [value, setAhead] = useAhead(saved);
  const when = parseWhen(value);
  const span = when && spanOf(when);
  const days = when && daysOf(when);
  const allDay = when?.allDay ?? true;
  const start = days?.first ?? '';
  // A moment that ends at midnight ends that day, not the one before.
  const end = when?.end ? (allDay ? when.end : dayOf(span!.end)) : null;
  const from = span && !allDay ? timeOf(span.start) : '09:00';
  const to = span && !allDay && when?.end ? timeOf(span.end) : null;

  const write = (next: { start: string; end: string | null; allDay: boolean; from: string; to: string | null }) => {
    if (!next.start) return;
    let text: string;
    if (next.allDay) text = writeWhen({ allDay: true, start: next.start, end: next.end });
    else {
      const a = at(next.start, next.from);
      let b = next.end || next.to ? at(next.end ?? next.start, next.to ?? next.from) : null;
      // An hour, rather than an end before the start.
      if (b && b <= a) b = new Date(a.getTime() + 3_600_000);
      text = writeWhen({ allDay: false, start: momentOf(a), end: b && momentOf(b) });
    }
    const patch: PropertyValues = { [def.key]: text };
    if (reminders?.length && next.allDay !== allDay) patch.reminders = withReminders(properties, def.key, fitReminders(reminders, next.allDay));
    setAhead(text);
    onChange(patch);
  };
  const now = { start: start || dayOf(new Date()), end, allDay, from, to };

  const today = dayOf(new Date());
  return (
    <div className="flex flex-col gap-3 p-4">
      <div role="group" aria-label="Raccourcis" className="grid grid-cols-3 gap-1.5">
        {[
          { label: 'Aujourd’hui', day: today },
          { label: 'Demain', day: addDays(today, 1) },
          { label: 'Dans 7 jours', day: addDays(today, 7) },
        ].map(({ label, day }) => (
          <button key={label} type="button" aria-pressed={start === day} onClick={() => write({ ...now, start: day, end: end && day > end ? null : end })} className={`h-9 rounded-xl text-[13px] font-medium ring-1 ring-inset transition-colors ${start === day ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:bg-ink/[0.06] hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <DayInput aria-label="Début" autoFocus className={FIELD} value={start} onChange={(day) => write({ ...now, start: day, end: end && day > end ? null : end })} />
        {!allDay && <input type="time" aria-label="Heure de début" className={`${FIELD} w-[104px]`} value={from} onChange={(e) => e.target.value && write({ ...now, from: e.target.value })} />}
        {end && (
          <>
            <DayInput aria-label="Fin" className={FIELD} min={start} value={end} onChange={(day) => day >= start && write({ ...now, end: day })} />
            {!allDay && <input type="time" aria-label="Heure de fin" className={`${FIELD} w-[104px]`} value={to ?? from} onChange={(e) => e.target.value && write({ ...now, to: e.target.value })} />}
          </>
        )}
      </div>
      <div className="flex gap-5">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-amber" checked={!allDay} onChange={(e) => write({ ...now, allDay: !e.target.checked, to: end ? '10:00' : null })} /> Heure
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-amber"
            checked={end !== null}
            onChange={(e) => {
              if (!e.target.checked) return write({ ...now, end: null, to: null });
              const next = new Date(allDay ? at(now.start, '00:00') : at(now.start, from));
              if (allDay) next.setDate(next.getDate() + 1);
              else next.setHours(next.getHours() + 1);
              write({ ...now, end: dayOf(next), to: allDay ? null : timeOf(next) });
            }}
          />
          Fin
        </label>
      </div>

      {reminders && when && <Reminders def={def} reminders={reminders} properties={properties} allDay={allDay} onChange={onChange} />}

      {when && (
        <div className="-mx-1 flex items-center justify-between border-t border-line pt-2.5 text-[13px]">
          {item ? (
            <button type="button" onClick={() => void saveCalendar([item], item.object.title)} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
              <CalendarPlus size={14} /> Agenda du téléphone
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => {
              onChange({ [def.key]: null, ...(reminders?.length ? { reminders: withReminders(properties, def.key, []) } : {}) });
              close();
            }}
            className="h-8 rounded-lg px-2 text-ink-muted hover:bg-danger/10 hover:text-danger"
          >
            Effacer
          </button>
        </div>
      )}
    </div>
  );
}

/** What rings before it. */
function Reminders({ def, reminders, properties, allDay, onChange }: { def: PropertyDef; reminders: number[]; properties: PropertyValues; allDay: boolean; onChange(patch: PropertyValues): void }) {
  const permission = useNotifier((s) => s.permission);
  const push = usePush((s) => s.on);
  const setReminders = (minutes: number[]) => onChange({ reminders: withReminders(properties, def.key, minutes) });
  const offers = (allDay ? DAY_REMINDERS : TIMED_REMINDERS).filter((m) => !reminders.includes(m));
  return (
    <div className="border-t border-line pt-3" role="group" aria-label="Rappels">
      <p className="mb-1.5 text-[13px] font-semibold text-ink-muted">Rappels</p>
      {reminders.length > 0 && (
        <ul className="mb-2 flex flex-col gap-1">
          {reminders.map((m) => (
            <li key={m} className="flex items-center gap-2 rounded-lg bg-well py-1 pr-1 pl-2.5">
              <Bell size={13} className="shrink-0 text-amber" />
              <span className="flex-1">{reminderLabel(m, allDay)}</span>
              <button type="button" aria-label={`Retirer : ${reminderLabel(m, allDay)}`} onClick={() => setReminders(reminders.filter((x) => x !== m))} className="grid size-7 place-items-center rounded-lg text-ink-faint hover:bg-ink/[0.07] hover:text-danger">
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <select aria-label="Ajouter un rappel" className={`${FIELD} w-full`} value="" onChange={(e) => e.target.value && setReminders([...reminders, Number(e.target.value)])}>
        <option value="">Ajouter un rappel…</option>
        {offers.map((m) => (
          <option key={m} value={m}>
            {reminderLabel(m, allDay)}
          </option>
        ))}
      </select>
      {reminders.length > 0 && permission === 'default' && (
        <button type="button" onClick={() => void allowNotifications()} className="btn-amber mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-xl font-semibold">
          <BellRing size={15} /> Autoriser les notifications
        </button>
      )}
      {reminders.length > 0 && <p className="mt-2 text-[12.5px] leading-snug text-ink-faint">{push ? 'Il sonne aussi quand Alvéa est fermée, sur tes appareils où les notifications sont autorisées.' : 'Il sonne quand Alvéa est ouverte, même en arrière-plan. Pour être prévenu l’app fermée, mets la date dans l’agenda de ton téléphone.'}</p>}
    </div>
  );
}

/** A file any calendar opens, with its reminders: a phone hands it to its own. */
export async function saveCalendar(items: readonly CalendarItem[], title: string): Promise<void> {
  saveFile(new Blob([toIcs(items, new Date())], { type: 'text/calendar;charset=utf-8' }), `${fileNameOf(title, 'calendrier')}.ics`);
}
