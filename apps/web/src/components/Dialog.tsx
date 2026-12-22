import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

/** A window over the app: one title, one way out, Escape and a click beside. */
export function Dialog({ title, onClose, busy = false, children }: { title: string; onClose(): void; /** Something is being written: it cannot be left halfway. */ busy?: boolean; children: ReactNode }) {
  useEffect(() => {
    if (busy) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return (
    <div className="scrim fixed inset-0 z-50 grid grid-cols-[minmax(0,560px)] place-items-start justify-center overflow-y-auto px-4 py-[8vh]" onMouseDown={() => !busy && onClose()}>
      <section role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()} className="glass-strong animate-pop w-full rounded-[22px] p-6 max-sm:p-5">
        <header className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display min-w-0 text-[26px] leading-tight font-bold">{title}</h2>
          {!busy && (
            <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
              <X size={18} />
            </button>
          )}
        </header>
        {children}
      </section>
    </div>
  );
}
