import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useDraft } from './useDraft';

/**
 * A line to write on, that stays for the next one: a name, Enter, a name,
 * Enter. What does not start by a name (`onAsk`) has a dialog of its own.
 */
export function QuickAdd({ label = 'Ajouter', placeholder, onAdd, onAsk, className = '' }: { label?: string; placeholder: string; onAdd(title: string): void; onAsk?(): void; className?: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <Line placeholder={placeholder} onAdd={onAdd} onClose={() => setOpen(false)} />;
  return (
    <button type="button" onClick={() => (onAsk ? onAsk() : setOpen(true))} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted ${className}`}>
      <Plus size={15} /> {label}
    </button>
  );
}

function Line({ placeholder, onAdd, onClose }: { placeholder: string; onAdd(title: string): void; onClose(): void }) {
  // Never what it wrote: it is empty again, for the next one.
  const { draft, change, leave, cancel } = useDraft('', (text) => {
    if (text.trim()) onAdd(text.trim());
    return false;
  });
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-field px-3 ring-2 ring-amber ring-inset">
      <Plus size={15} className="shrink-0 text-ink-faint" />
      <input
        autoFocus
        aria-label={placeholder}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          leave();
          onClose();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (draft.trim()) leave();
            else onClose();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            cancel();
            onClose();
          }
        }}
        className="h-10 min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
      />
    </div>
  );
}
