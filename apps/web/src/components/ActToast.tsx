import { Redo2, Undo2, X } from 'lucide-react';
import { useEffect } from 'react';
import { useActs } from '../data/acts';
import { useDb } from '../data/hooks';
import { step } from '../data/undo';

/** What was just undone or put in the trash, with the way back: a phone has no Ctrl+Z. */
export function ActToast() {
  const db = useDb();
  const said = useActs((s) => s.said);
  const close = () => useActs.setState({ said: null });
  useEffect(() => {
    if (!said) return;
    // Time to read it.
    const t = window.setTimeout(close, said.offer ? 8000 : Math.max(3500, said.text.length * 70));
    return () => window.clearTimeout(t);
  }, [said]);
  if (!said) return null;
  return (
    <div role="status" data-testid="act-toast" className="act-toast glass-strong animate-pop fixed bottom-[84px] left-1/2 z-[56] flex w-max max-w-[min(520px,calc(100vw-32px))] -translate-x-1/2 items-center gap-2 max-md:bottom-[112px] rounded-2xl py-2 pr-2 pl-4">
      <span className="min-w-0 py-1 leading-snug">{said.text}</span>
      {said.offer && (
        <button type="button" onClick={() => void step(db, said.offer!)} className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 font-semibold ring-1 ring-line ring-inset transition-colors hover:bg-ink/[0.07]">
          {said.offer === 'undo' ? <Undo2 size={15} className="text-amber" /> : <Redo2 size={15} className="text-amber" />}
          {said.offer === 'undo' ? 'Annuler' : 'Rétablir'}
        </button>
      )}
      <button type="button" aria-label="Fermer" onClick={close} className="shrink-0 rounded-full p-1.5 text-ink-faint hover:bg-ink/[0.07] hover:text-ink">
        <X size={15} />
      </button>
    </div>
  );
}
