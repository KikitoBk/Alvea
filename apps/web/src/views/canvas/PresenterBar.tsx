import { ChevronLeft, ChevronRight, NotebookPen, Pause, Play, Undo2, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { setPace, usePace } from '../../state/voyage';
import type { usePresenter } from './usePresenter';

const Act = ({ icon: Icon, label, onClick, disabled = false, on = false }: { icon: LucideIcon; label: string; onClick(): void; disabled?: boolean; on?: boolean }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={on || undefined} disabled={disabled} onClick={onClick} className={`grid size-11 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-35 ${on ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.08] hover:text-ink'}`}>
    <Icon size={19} />
  </button>
);

/** What one presents with (decision 0059): there for a moment, then only a thin line says how far one is. */
export function PresenterBar({ presenter, total, word }: { presenter: ReturnType<typeof usePresenter>; total: number; /** One's own, never shown unless one asks. */ word: string }) {
  const { index, stop, away, shown, show, next, back, resume, leave } = presenter;
  const { seconds, last } = usePace();
  const [reading, setReading] = useState(false);
  return (
    <div className="pointer-events-none absolute inset-0 z-10" data-testid="presenter">
      <div className="absolute inset-x-0 bottom-0 h-1" aria-hidden>
        <div className="presenter-way h-full rounded-r-full" style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>
      {/* Where the bar comes up, a touch brings it back. */}
      <div className="group pointer-events-auto absolute inset-x-0 bottom-0 flex h-24 items-end justify-center px-3 pb-5" onPointerMove={(e) => e.pointerType === 'mouse' && show()} onClick={(e) => e.target === e.currentTarget && show()}>
        <div role="toolbar" aria-label="Présentation" onClick={show} className={`menu-solid flex max-w-full items-center gap-1 rounded-full p-1.5 transition-[opacity,translate] duration-300 focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100 ${shown || away || reading ? '' : 'pointer-events-none translate-y-3 opacity-0'}`}>
          {away ? (
            <button type="button" onClick={resume} className="btn-amber flex h-11 items-center gap-2 rounded-full px-5 font-semibold">
              <Undo2 size={17} /> Reprendre
            </button>
          ) : (
            <>
              <Act icon={ChevronLeft} label="Étape précédente" disabled={index === 0} onClick={back} />
              <p className="flex min-w-0 items-baseline gap-2 px-2 tabular-nums" aria-live="polite">
                <span className="shrink-0 text-ink-faint">
                  {index + 1} / {total}
                </span>
                <span className="max-w-[34vw] truncate font-medium">{stop?.name}</span>
              </p>
              <Act icon={ChevronRight} label="Étape suivante" disabled={index >= total - 1} onClick={next} />
            </>
          )}
          <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-ink/15" />
          <Act icon={seconds === null ? Play : Pause} label={seconds === null ? `Lecture automatique, ${last} secondes par étape` : 'Arrêter la lecture automatique'} on={seconds !== null} onClick={() => setPace(seconds === null ? last : null)} />
          {word && <Act icon={NotebookPen} label={reading ? 'Cacher ma note' : 'Voir ma note'} on={reading} onClick={() => setReading(!reading)} />}
          <Act icon={X} label="Quitter la présentation" onClick={leave} />
        </div>
      </div>
      {reading && word && <p className="menu-solid pointer-events-auto absolute top-5 left-1/2 max-h-[30vh] w-max max-w-[min(560px,calc(100%-32px))] -translate-x-1/2 overflow-y-auto rounded-[20px] px-5 py-3.5 text-[15px] leading-snug whitespace-pre-wrap">{word}</p>}
    </div>
  );
}
