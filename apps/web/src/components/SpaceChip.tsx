import { canMove, type AlvObject } from '@alvea/model';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDb, useSpaces } from '../data/hooks';
import { moveTo } from '../data/move';
import { useUi } from '../state/ui';
import { Hexagon } from './ui';

/** The alvéole an object is in, and the way to another. */
export function SpaceChip({ object }: { object: AlvObject }) {
  const db = useDb();
  const spaces = useSpaces();
  const current = useUi((s) => s.spaceId);
  const goToSpace = useUi((s) => s.goToSpace);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const space = spaces.find((s) => s.id === object.spaceId);
  if (!space) return null;
  const others = spaces.filter((s) => s.id !== space.id);
  const label = (
    <>
      <Hexagon size={16}>{space.icon}</Hexagon>
      <span className="min-w-0 truncate text-ink-muted">{space.name}</span>
    </>
  );
  if (!canMove(object) || others.length === 0) return <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-faint">dans {label}</span>;
  const ITEM = 'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-ink/[0.07]';
  return (
    <span ref={ref} className="relative inline-flex min-w-0 items-center gap-1.5 text-ink-faint">
      dans
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Dans ${space.name} : changer d’alvéole`}
        title="Changer d’alvéole"
        onClick={() => setOpen(!open)}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 pr-2 pl-1.5 font-medium ring-1 ring-ink/10 transition-shadow ring-inset hover:ring-ink/30"
      >
        {label}
        <ChevronDown size={12} className="shrink-0 text-ink-faint" />
      </button>
      {open && (
        <span role="menu" aria-label="Changer d’alvéole" className="menu-solid animate-pop absolute top-9 left-0 z-20 flex max-h-80 w-60 flex-col overflow-y-auto rounded-2xl p-1.5 text-[13.5px] text-ink max-sm:-left-16">
          <span className="px-2.5 pt-1 pb-1 text-[12.5px] font-semibold text-ink-faint">Déplacer vers</span>
          {others.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void moveTo(db, object.id, s);
              }}
              className={ITEM}
            >
              <Hexagon size={20}>{s.icon}</Hexagon>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
            </button>
          ))}
          {current !== space.id && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                goToSpace(space.id);
              }}
              className={`${ITEM} mt-1 border-t border-line text-ink-muted`}
            >
              <ArrowRight size={16} className="mx-0.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">Ouvrir {space.name}</span>
            </button>
          )}
        </span>
      )}
    </span>
  );
}
