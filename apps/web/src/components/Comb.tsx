import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { arrival } from '../state/ui';
import { usePlaceDrop } from './Carry';
import { useCarry } from './MovePlace';

/**
 * Alvéoles as real cells, side by side: each one is a way in (decision 0038).
 * Every other row is shifted by half a cell, which is how a comb holds.
 */
export interface CombItem {
  key: string;
  name: string;
  /** What is in it, in a few words. */
  hint?: string;
  glyph: ReactNode;
  /** Behind the name: the covers of a list. */
  picture?: ReactNode;
  /** Small cells: what one will find there. */
  inside?: ReactNode[];
  /** It can be taken, and put in another (decision 0039). */
  movable?: boolean;
  /** One of the two of the Home: those that follow are behind it. */
  lead?: boolean;
  /** The way to make one, rather than one. */
  empty?: boolean;
  onClick(): void;
}

const GAP = 8;
const EDGE = '50,1 99,29.3 99,86.2 50,114.5 1,86.2 1,29.3';

export function Comb({ items, size, label, centered = false }: { items: CombItem[]; /** Radius of a cell, for a width. */ size(width: number): number; label: string; centered?: boolean }) {
  const ref = useRef<HTMLUListElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const read = () => setWidth(el.clientWidth);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const r = size(width);
  const w = Math.sqrt(3) * r;
  const step = 1.5 * r + GAP * 0.87;
  // A single row needs no room for the shift of the next one.
  const fit = Math.max(1, Math.floor((width + GAP) / (w + GAP)));
  const perRow = items.length <= fit ? fit : Math.max(1, Math.floor((width + GAP - w / 2) / (w + GAP)));
  const rows = Math.ceil(items.length / perRow);
  const taken = rows > 1 ? perRow * (w + GAP) - GAP + w / 2 : items.length * (w + GAP) - GAP;
  const left = centered ? Math.max(0, (width - taken) / 2) : 0;
  return (
    <ul ref={ref} aria-label={label} className="relative w-full" style={{ height: items.length ? (rows - 1) * step + 2 * r : 0 }}>
      {width > 0 &&
        items.map((item, i) => {
          const row = Math.floor(i / perRow);
          return (
            <li key={item.key} className="absolute" style={{ left: left + (i % perRow) * (w + GAP) + (row % 2) * ((w + GAP) / 2), top: row * step, width: w, height: 2 * r }}>
              <Cell item={item} r={r} />
            </li>
          );
        })}
    </ul>
  );
}

function Cell({ item, r }: { item: CombItem; r: number }) {
  const large = r > 125;
  const carry = useCarry(item);
  const drop = usePlaceDrop(item.key);
  return (
    <button
      ref={carry.ref}
      {...carry.listeners}
      {...drop}
      type="button"
      data-testid="alveole"
      data-object={item.movable ? item.key : undefined}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        arrival.from = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        item.onClick();
      }}
      className={`alveole group/cell relative flex size-full flex-col items-center justify-center text-center ${item.empty ? 'is-empty' : ''} ${item.lead ? 'is-lead' : ''} ${item.picture ? 'has-picture' : ''} ${item.movable ? 'is-movable' : ''} ${carry.taken ? 'is-taken' : ''}`}
      style={{ paddingInline: r * 0.2 }}
    >
      <span className={`alveole__body comb-cell absolute inset-0 ${item.empty ? '' : 'liquid'}`} aria-hidden>
        {item.picture}
        <span className="alveole__glow absolute inset-0" />
      </span>
      <svg viewBox="0 0 100 115.47" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
        <polygon className="alveole__edge" points={EDGE} fill="none" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={`relative ${large ? 'mb-3' : 'mb-1.5'} text-(--cell-glyph)`} aria-hidden>
        {item.glyph}
      </span>
      <span className={`font-display relative line-clamp-2 max-w-full font-bold tracking-[-0.02em] [overflow-wrap:anywhere] ${large ? 'text-[clamp(26px,3.1vw,40px)] leading-[1.02]' : 'text-[17px] leading-[1.12]'}`}>{item.name}</span>
      {item.hint && <span className={`relative mt-1 max-w-full truncate opacity-70 ${large ? 'text-[15px]' : 'text-[13px]'}`}>{item.hint}</span>}
      {item.inside && item.inside.length > 0 && (
        <span className={`relative flex items-center gap-1 ${large ? 'mt-4' : 'mt-2'}`} aria-hidden>
          {item.inside}
        </span>
      )}
    </button>
  );
}

/** One comes in from the cell one clicked, and goes back out the other way. */
export function Arrive({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const { way, from } = arrival;
    arrival.from = null;
    if (!way) return;
    const box = el.getBoundingClientRect();
    if (way === 'in' && from) el.style.transformOrigin = `${from.x - box.left}px ${from.y - box.top}px`;
    el.dataset.arrive = way;
  }, []);
  return (
    <div ref={ref} className={`arrive ${className}`} onAnimationEnd={(e) => e.target === e.currentTarget && delete e.currentTarget.dataset.arrive}>
      {children}
    </div>
  );
}
