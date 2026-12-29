import { LEVELS, readPeriod, type sliceAt } from '@alvea/model';
import { CalendarSearch, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Popover } from '../../components/Menu';
import type { Stage } from './ground';

/** What was done in a part of the calendar, in words. */
export function Told({ slice, changes, done, closed, x, stage }: { slice: ReturnType<typeof sliceAt>; changes: number; done: number; closed: number; x: number; stage: Stage }) {
  const many = (n: number, word: string) => (n === 0 ? null : `${n.toLocaleString('fr-FR')} ${word}${n > 1 ? 's' : ''}`);
  return (
    <p role="status" className="menu-solid pointer-events-none absolute z-10 w-max max-w-64 -translate-x-1/2 rounded-xl px-3 py-1.5 text-[13px]" style={{ left: Math.max(130, Math.min(stage.width - 130, x)), bottom: stage.height - stage.ground + 14 }}>
      <span className="block font-semibold first-letter:uppercase">{slice.name}</span>
      <span className="text-ink-muted">{[many(changes, 'modification'), many(done - closed, 'commit'), closed === 0 ? null : `${closed.toLocaleString('fr-FR')} ${closed > 1 ? 'issues fermées' : 'issue fermée'}`].filter(Boolean).join(', ')}</span>
    </p>
  );
}

/** On a phone two fingers do it, and there is no room. */
const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full max-md:hidden text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink';

/** Where one is, and how to go elsewhere: under the line of time, where a thumb is. */
export function Controls({ level, said, onLevel, onNearer, onToday, onShow, onAll, tracks }: { level: string; said: React.RefObject<HTMLSpanElement | null>; onLevel(key: (typeof LEVELS)[number]['key']): void; onNearer(by: number): void; onToday(): void; onShow(from: number, to: number): void; onAll?(): void; /** The button of the tracks, when there are several. */ tracks?: React.ReactNode }) {
  return (
    <div data-apart onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} className="timeline-controls">
      <div className="liquid liquid-dense flex items-center rounded-full p-1">
        <Popover
          label="Aller à une date"
          buttonTitle="Aller à une date"
          width={300}
          buttonClass="flex h-11 min-w-0 items-center gap-2 rounded-full pr-4 pl-3.5 text-left transition-colors hover:bg-ink/[0.07]"
          button={
            <>
              <CalendarSearch size={17} className="shrink-0 text-ink-muted" />
              <span ref={said} data-testid="timeline-period" className="font-display w-[13.6em] truncate text-[16px] font-bold first-letter:uppercase max-md:w-[13.4em] max-md:text-[15px]" />
            </>
          }
        >
          {(close) => <GoTo onShow={onShow} onAll={onAll} close={close} />}
        </Popover>
        <button type="button" onClick={onToday} className="h-11 shrink-0 rounded-full px-3.5 font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
          Aujourd’hui
        </button>
      </div>
      <div className="flex gap-2">
        {tracks && <div className="liquid liquid-dense flex items-center rounded-full p-1">{tracks}</div>}
        <div className="liquid liquid-dense flex items-center rounded-full p-1">
          <button type="button" onClick={() => onNearer(1 / 2)} aria-label="Plus loin" title="Plus loin" className={ROUND}>
            <Minus size={17} />
          </button>
          <div role="radiogroup" aria-label="Échelle" className="flex">
            {LEVELS.map((l) => (
              <button key={l.key} type="button" role="radio" aria-checked={level === l.key} onClick={() => onLevel(l.key)} className={`h-11 rounded-full px-3 font-medium transition-colors ${level === l.key ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
                {l.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => onNearer(2)} aria-label="Plus près" title="Plus près" className={ROUND}>
            <Plus size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** A date as one says it: a year, a month, a day, a century. */
function GoTo({ onShow, onAll, close }: { onShow(from: number, to: number): void; onAll?(): void; close(): void }) {
  const [text, setText] = useState('');
  const period = readPeriod(text);
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (!period) return;
    close();
    onShow(period.from, period.to);
  };
  return (
    <form onSubmit={go} className="flex flex-col gap-2.5 p-3.5">
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Date" placeholder="1998, mars 2024, 14 juillet…" enterKeyHint="go" className="h-11 rounded-xl bg-field px-3 text-[16px] ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber" />
      {text.trim() !== '' && !period && <p className="px-1 text-[13px] text-ink-muted">Une année, un mois, un jour, ou « XIXe siècle ».</p>}
      <div className="flex gap-2">
        {onAll && (
          <button
            type="button"
            onClick={() => {
              close();
              onAll();
            }}
            className="h-10 flex-1 rounded-xl px-3 font-medium text-ink-muted ring-1 ring-line ring-inset hover:bg-ink/[0.06] hover:text-ink"
          >
            Tout voir
          </button>
        )}
        <button type="submit" disabled={!period} className="btn-amber h-10 flex-1 rounded-xl px-3 font-semibold disabled:opacity-50">
          Y aller
        </button>
      </div>
    </form>
  );
}
