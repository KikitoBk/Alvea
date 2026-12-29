import { ideasOf, type AlvObject } from '@alvea/model';
import { Dices, Lightbulb, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { DishPicture, since, type Kitchen } from './kitchen';

/**
 * « Une idée ? »: a recipe one has not made for long, among those that have the
 * tags one picked. Another each time one asks, never the same twice in a row.
 */
export function useIdea(kitchen: Kitchen, tags: readonly string[], today: string) {
  const [order, setOrder] = useState<AlvObject[] | null>(null);
  const [at, setAt] = useState(0);
  const key = tags.join();
  // Other tags: another idea, if one had asked for one.
  const [asked, setAsked] = useState(key);
  const draw = (not?: AlvObject) => {
    const ideas = ideasOf(kitchen.recipes, kitchen.last, tags, today, Math.random).map((i) => i.page);
    if (ideas.length > 1 && ideas[0] === not) ideas.push(ideas.shift()!);
    setOrder(ideas);
    setAt(0);
  };
  useEffect(() => {
    if (asked === key) return;
    setAsked(key);
    if (order) draw();
  });
  return {
    page: order?.[at] ?? null,
    next: () => (order && at + 1 < order.length ? setAt(at + 1) : draw(order?.[at])),
    close: () => setOrder(null),
  };
}

export function IdeaButton({ onClick, disabled, className = '' }: { onClick(): void; disabled: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`flex h-10 shrink-0 items-center gap-2 rounded-full px-4 font-medium ring-1 ring-line-strong transition-colors ring-inset hover:bg-ink/[0.07] disabled:opacity-40 ${className}`}>
      <Lightbulb size={16} className="text-amber" /> Une idée ?
    </button>
  );
}

/** The one it came with: taken, or another. `children`: what one does with it. */
export function IdeaCard({ page, kitchen, today, onNext, onClose, children }: { page: AlvObject; kitchen: Kitchen; today: string; onNext(): void; onClose(): void; children?: ReactNode }) {
  return (
    <div role="group" aria-label="Une idée" data-testid="idea" className="glass-lite relative overflow-hidden rounded-[18px]">
      <DishPicture key={page.id} page={page} bare className="h-28 w-full" />
      <button type="button" aria-label="Plus d’idée" onClick={onClose} className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-(--menu-bg) text-ink-muted hover:text-ink">
        <X size={15} />
      </button>
      <div className="p-3.5">
        <p className="font-display pr-8 text-[19px] leading-tight font-bold [overflow-wrap:anywhere]">{page.title || 'Sans titre'}</p>
        <p className="mt-0.5 text-[13.5px] text-ink-muted first-letter:uppercase">{since(kitchen, page, today)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {children}
          <button type="button" onClick={onNext} className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium ring-1 ring-line ring-inset hover:bg-ink/[0.07]">
            <Dices size={15} /> Une autre
          </button>
        </div>
      </div>
    </div>
  );
}
