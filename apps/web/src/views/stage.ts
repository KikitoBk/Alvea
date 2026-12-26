/**
 * Room the floating chrome takes over full-bleed views (lens bar on top,
 * comb dock on the left, or along the bottom on narrow screens), so "fit to
 * view" frames the content in the free area rather than under the glass.
 */
const NARROW = '(max-width: 767px)';
const isNarrow = () => typeof window !== 'undefined' && window.matchMedia(NARROW).matches;

export function stagePadding() {
  // What one keeps to is laid over the top (`FilterBar`): one line, or two.
  const bar = typeof document !== 'undefined' ? document.querySelector('[data-testid="filter-bar"]')?.getBoundingClientRect() : undefined;
  const top = Math.max(isNarrow() ? 90 : 100, (bar?.bottom ?? 0) + 18);
  return isNarrow()
    ? ({ top: `${top}px`, left: '24px', right: '24px', bottom: '120px' } as const)
    : ({ top: `${top}px`, left: '150px', right: '48px', bottom: '80px' } as const);
}

/** Offsets for panels placed inside a full-bleed view. */
export const UNDER_BAR = { marginTop: 84 } as const;
/** Bottom-left panels: right of the comb dock, or above it on narrow screens (see .beside-dock). */
export const BESIDE_DOCK = 'beside-dock';
