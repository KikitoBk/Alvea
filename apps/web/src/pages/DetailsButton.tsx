import type { Id } from '@alvea/model';
import { PanelRight } from 'lucide-react';
import { useUi } from '../state/ui';

/** Beside a page, what is about it: a text opens without (decision 0052). */
export function DetailsButton({ id, className = '' }: { id: Id; className?: string }) {
  const open = useUi((s) => s.selectedId === id);
  return (
    <button type="button" aria-pressed={open} onClick={() => useUi.getState().select(open ? null : id)} title="Propriétés, relations, historique" className={`flex h-9 items-center gap-2 rounded-full px-3 transition-colors ${open ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'} ${className}`}>
      <PanelRight size={16} /> <span className="max-sm:sr-only">Détails</span>
    </button>
  );
}
