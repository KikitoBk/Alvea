import type { Id } from '@alvea/model';
import { create } from 'zustand';
import { useUi } from './ui';

/**
 * The voyage one prepares or presents (decision 0059): where one is in it, on
 * this device. A page opened from a step is not the end of it: coming back, one
 * is at the same step.
 */
interface Now {
  mode: 'prepare' | 'present' | null;
  /** The canvas it is on. */
  view: Id | null;
  voyage: string | null;
  step: string | null;
  /** Wanted from elsewhere (a menu, the palette): it opens once the canvas is there. */
  asked: boolean;
}
const NOT: Now = { mode: null, view: null, voyage: null, step: null, asked: false };
export const useVoyage = create<Now>(() => NOT);

/** Begun or gone on with, on the canvas one is on. */
export const openVoyage = (view: Id, mode: 'prepare' | 'present') => useVoyage.setState({ mode, view, asked: false });
export const closeVoyage = () => useVoyage.setState({ ...NOT });
let there: Id | null = null;
/** The canvas is on the screen. Gone from it other than by opening a page, one is no longer on a voyage. */
export function onCanvas(view: Id): () => void {
  there = view;
  const { mode, view: on } = useVoyage.getState();
  if (mode && on !== view) closeVoyage();
  return () => {
    there = null;
    window.setTimeout(() => there === null && !useUi.getState().pageId && !useVoyage.getState().asked && closeVoyage());
  };
}

useUi.subscribe((now, before) => {
  // Gone somewhere else than back to it.
  if (useVoyage.getState().mode && (now.spaceId !== before.spaceId || now.insideId !== before.insideId || now.door !== before.door)) closeVoyage();
});

/** Seconds on each step when it goes by itself; null: it waits for one's hand. */
export const PACES = [3, 5, 8, 12, 20] as const;
const KEY = 'alvea.voyage.pace';
const kept = Number(localStorage.getItem(KEY));
export const usePace = create<{ seconds: number | null; last: number }>(() => ({ seconds: null, last: (PACES as readonly number[]).includes(kept) ? kept : 5 }));
export function setPaceLength(seconds: number) {
  usePace.setState((s) => ({ last: seconds, seconds: s.seconds === null ? null : seconds }));
  localStorage.setItem(KEY, String(seconds));
}
export function setPace(seconds: number | null) {
  usePace.setState({ seconds });
}
