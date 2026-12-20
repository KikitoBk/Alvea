/**
 * Room the floating chrome takes over full-bleed views (lens bar on top,
 * comb dock on the left, legend at the bottom), so "fit to view" frames the
 * content in the free area rather than under the glass.
 */
export const STAGE_PADDING = { top: '100px', left: '150px', right: '48px', bottom: '80px' } as const;

/** Offsets for panels placed inside a full-bleed view. */
export const UNDER_BAR = { marginTop: 84 } as const;
export const RIGHT_OF_DOCK = { marginLeft: 136 } as const;
