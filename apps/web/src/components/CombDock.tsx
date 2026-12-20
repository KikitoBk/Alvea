import type { Space } from '@alvea/model';
import { House, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useUi } from '../state/ui';

/** Cell geometry: pointy-top hexagon, circumradius R. */
const R = 31;
const W = Math.sqrt(3) * R; // ≈ 53.7
const STEP = 1.5 * R + 3; // vertical distance between rows, with a hairline gap

/**
 * Navigation as an actual piece of comb: cells zig-zag down the left edge,
 * each one a hexagon of liquid glass. The open alvéole is filled with molten amber.
 */
/** Narrow screens: the comb lies along the bottom edge instead of the left one. */
function useNarrow() {
  const query = '(max-width: 767px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

export function CombDock({ spaces }: { spaces: Space[] }) {
  const narrow = useNarrow();
  const spaceId = useUi((s) => s.spaceId);
  const goToSpace = useUi((s) => s.goToSpace);
  const select = useUi((s) => s.select);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);

  const go = (id: string | null) => {
    goToSpace(id);
    select(null);
  };

  const cells: Array<{ key: string; label: string; hint?: string; active: boolean; onClick: () => void; glyph: ReactNode }> = [
    { key: 'search', label: 'Rechercher', hint: 'Ctrl K', active: false, onClick: () => setPaletteOpen(true), glyph: <Search size={17} /> },
    { key: 'home', label: 'Accueil', active: spaceId === null, onClick: () => go(null), glyph: <House size={17} /> },
    ...spaces.map((s) => ({
      key: s.id,
      label: s.name,
      hint: s.kind === 'personal' ? 'perso' : 'groupe',
      active: spaceId === s.id,
      onClick: () => go(s.id),
      glyph: <span className="font-display text-[17px] font-bold">{s.icon}</span>,
    })),
  ];

  return (
    <nav
      aria-label="Navigation principale"
      className={narrow ? 'fixed bottom-4 left-1/2 z-20 -translate-x-1/2' : 'fixed top-1/2 left-5 z-20 -translate-y-1/2'}
      style={
        narrow
          ? { width: (W + 4) * cells.length, height: 2 * R }
          : { width: W * 1.5 + 2, height: STEP * (cells.length - 1) + 2 * R }
      }
    >
      {cells.map(({ key, ...cell }, i) => (
        <CombCell key={key} index={i} narrow={narrow} {...cell} />
      ))}
    </nav>
  );
}

function CombCell({
  index,
  narrow,
  label,
  hint,
  active,
  onClick,
  glyph,
}: {
  index: number;
  narrow: boolean;
  label: string;
  hint?: string;
  active: boolean;
  onClick: () => void;
  glyph: ReactNode;
}) {
  // Zig-zag: odd rows shift right by half a cell, which is how a comb tessellates.
  const left = narrow ? index * (W + 4) : (index % 2) * (W / 2);
  const top = narrow ? 0 : index * STEP;
  return (
    <div className="group absolute" style={{ left, top, width: W, height: 2 * R }}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        className={`comb-cell relative flex size-full items-center justify-center transition-[transform,filter] duration-200 hover:scale-[1.06] focus-visible:scale-[1.06] ${
          active ? 'text-[#2b1605]' : 'liquid text-ink-muted hover:text-wax'
        }`}
        style={
          active
            ? {
                background:
                  'radial-gradient(90% 70% at 35% 20%, #fff0d0 0%, rgb(255 240 208 / 0) 45%), linear-gradient(170deg, #ffc96f 0%, #f59e2b 55%, #b4561a 100%)',
              }
            : undefined
        }
      >
        <svg viewBox="0 0 100 115.47" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
          <polygon
            points="50,1 99,29.3 99,86.2 50,114.5 1,86.2 1,29.3"
            fill="none"
            stroke={active ? 'rgb(255 245 225 / 0.8)' : 'rgb(255 236 210 / 0.28)'}
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span className="relative">{glyph}</span>
      </button>
      {/* Label on hover or keyboard focus, so the comb stays a pure shape at rest. */}
      <span
        className="glass-strong pointer-events-none absolute top-1/2 left-full ml-3 flex -translate-x-1 -translate-y-1/2 max-md:hidden items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-ink opacity-0 transition duration-150 group-focus-within:translate-x-0 group-focus-within:opacity-100 group-hover:translate-x-0 group-hover:opacity-100"
        aria-hidden
      >
        {label}
        {hint && <span className="text-[12px] text-ink-faint">{hint}</span>}
      </span>
    </div>
  );
}
