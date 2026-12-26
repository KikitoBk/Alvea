import { staysIn, viewLike, viewsHere, type ViewDef } from '@alvea/model';
import { Glyph } from './ui';
import { House, Search, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAllViews, type TypeIndex } from '../data/hooks';
import { useHere, type Step } from '../data/places';
import { holdsAt } from '../data/tabs';
import { currentUserId } from '../data/user';
import { useCarrying } from '../state/carry';
import { placeKey, useUi } from '../state/ui';
import { AppCell } from './AppMenu';
import { usePlaceDrop } from './Carry';
import { useNarrow } from './narrow';

/** Cell geometry: pointy-top hexagon, circumradius R. */
const R = 31;
const W = Math.sqrt(3) * R; // ≈ 53.7
const STEP = 1.5 * R + 3; // vertical distance between rows, with a hairline gap

/**
 * Navigation as an actual piece of comb: cells zig-zag down the left edge,
 * each one a hexagon of liquid glass. Search, the Home and its two alvéoles, the
 * way to where one is, filled with molten amber, and the app itself at the end. The view one chose
 * stays from one to the next, a canvas to the canvas there (decision 0041);
 * without one, or where there is nothing for it, each opens its own way.
 */
export function CombDock({ view, types }: { /** The one that is open. */ view?: ViewDef; types: TypeIndex }) {
  // Narrow screens: the comb lies along the bottom edge instead of the left one.
  const narrow = useNarrow();
  const here = useHere();
  const { goToSpace, select, setPaletteOpen } = useUi.getState();
  const carrying = useCarrying((s) => s.carried !== null);
  const overview = useUi((s) => s.overview);
  const views = useAllViews();
  const go = (step: Pick<Step, 'at' | 'go'>) => () => {
    const { viewBySpace, openViewAt, spaceId, door, insideId, pageId } = useUi.getState();
    // Pressed where one is already: back to its alvéoles, as one goes back to the top of anything.
    if (overview && !pageId && placeKey(step.at) === placeKey({ spaceId, door, insideId })) return step.go();
    const last = viewBySpace[placeKey(step.at)];
    const there = overview && view ? viewLike(viewsHere(views, { spaceId: step.at.spaceId, placeId: step.at.insideId }, currentUserId(), last), view, last) : undefined;
    if (there && (!there.config.way || staysIn(there.renderer, holdsAt(here, step.at, types)))) openViewAt(step.at, there.id);
    else step.go();
    select(null);
  };

  // The two doors stay; under the one that is open, the way to where one is.
  const at = here.path.at(-1)?.key;
  const way = here.path.slice(1).slice(narrow ? -1 : -3);
  // In a view nothing else on the screen leads to the alvéoles behind a door. On a phone, when there is room.
  const behind = view && here.door ? here.spaces.filter((s) => s.kind === here.door).map(here.step) : [];
  const next = narrow && behind.length > 1 ? [] : behind.slice(0, 5);
  const steps = here.doors.flatMap((d) => (d.key === here.path[0]?.key ? [d, ...way, ...next] : [d]));
  const home = { at: { spaceId: null, door: null, insideId: null }, go: () => goToSpace(null) };
  const cells: Array<{ key: string; label: string; hint?: string; active: boolean; onClick: () => void; glyph: ReactNode }> = [
    { key: 'search', label: 'Rechercher', hint: 'Ctrl K', active: false, onClick: () => setPaletteOpen(true), glyph: <Search size={17} /> },
    { key: 'home', label: 'Accueil', active: here.path.length === 0, onClick: go(home), glyph: <House size={17} /> },
    ...steps.map((s) => ({ key: s.key, label: s.name, active: s.key === at, onClick: go(s), glyph: <Glyph of={here.doors.includes(s) ? { door: s === here.doors[0] ? 'personal' : 'group' } : s.glyph} size={17} /> })),
  ];

  return (
    <nav
      aria-label="Navigation principale"
      data-names={carrying || undefined}
      className={`rail transition-opacity ${narrow ? 'fixed bottom-4 left-1/2 z-20 -translate-x-1/2' : 'fixed top-1/2 left-5 z-20 -translate-y-1/2'}`}
      style={
        narrow
          ? { width: (W + 4) * (cells.length + 1), height: 2 * R }
          : { width: W * 1.5 + 2, height: STEP * cells.length + 2 * R }
      }
    >
      {cells.map(({ key, ...cell }, i) => (
        <CombCell key={key} id={key} index={i} narrow={narrow} {...cell} />
      ))}
      <CellSpot index={cells.length} narrow={narrow} label="L’app" hint="apparence, compte, sauvegarde">
        <AppCell narrow={narrow} className={`${CELL} liquid text-ink-muted hover:text-(--comb-hover)`}>
          <Edge />
          <span className="relative">
            <Settings size={17} />
          </span>
        </AppCell>
      </CellSpot>
    </nav>
  );
}

const CELL = 'comb-cell relative flex size-full items-center justify-center transition-[transform,filter] duration-200 hover:scale-[1.06] focus-visible:scale-[1.06]';

function Edge({ active = false }: { active?: boolean }) {
  return (
    <svg viewBox="0 0 100 115.47" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
      <polygon points="50,1 99,29.3 99,86.2 50,114.5 1,86.2 1,29.3" fill="none" style={{ stroke: active ? 'var(--comb-stroke-active)' : 'var(--comb-stroke)' }} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function CellSpot({ index, narrow, label, hint, children }: { index: number; narrow: boolean; label: string; hint?: string; children: ReactNode }) {
  // Zig-zag: odd rows shift right by half a cell, which is how a comb tessellates.
  const left = narrow ? index * (W + 4) : (index % 2) * (W / 2);
  const top = narrow ? 0 : index * STEP;
  return (
    <div className="group absolute" style={{ left, top, width: W, height: 2 * R }}>
      {children}
      {/* A drawing says little: with the pointer on the comb, or something in hand, every cell says its name. */}
      <span className="comb-name glass-strong pointer-events-none absolute top-1/2 left-full ml-3 flex -translate-y-1/2 items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-ink max-md:hidden" aria-hidden>
        {label}
        {hint && <span className="hidden text-[12px] text-ink-faint group-hover:inline">{hint}</span>}
      </span>
    </div>
  );
}

function CombCell({ id, index, narrow, label, hint, active, onClick, glyph }: { id: string; index: number; narrow: boolean; label: string; hint?: string; active: boolean; onClick: () => void; glyph: ReactNode }) {
  return (
    <CellSpot index={index} narrow={narrow} label={label} hint={hint}>
      <button {...usePlaceDrop(id)} type="button" onClick={onClick} aria-label={label} aria-current={active ? 'page' : undefined} className={`${CELL} ${active ? 'comb-cell--active text-on-amber' : 'liquid text-ink-muted hover:text-(--comb-hover)'}`}>
        <Edge active={active} />
        <span className="relative">{glyph}</span>
      </button>
    </CellSpot>
  );
}
