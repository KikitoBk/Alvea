import type { Id } from '@alvea/model';
import { create } from 'zustand';

/**
 * What one carries, from whatever view it was taken (decision 0052). Several
 * views drag in their own way, between their columns or their days: outside
 * of them, an alvéole takes what is let go on it, the same for all.
 */
export interface Carried {
  id: Id;
  name: string;
}
interface Carrying {
  carried: Carried | null;
  /** The alvéole under it, among those that can take it. */
  over: string | null;
}
export const useCarrying = create<Carrying>(() => ({ carried: null, over: null }));

/** Says, under what one carries, where it would go. Moved here: not a render at each move. */
export const hint: { el: HTMLElement | null } = { el: null };

const last = { x: 0, y: 0, from: { x: 0, y: 0 }, touch: false, still: false };
const pointOf = (e: Event | null) => (e instanceof MouseEvent ? { x: e.clientX, y: e.clientY } : typeof TouchEvent !== 'undefined' && e instanceof TouchEvent && e.touches[0] ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null);

/** Cells hold in one another: of those under the pointer, the one whose middle is nearest. */
function placeAt(x: number, y: number): string | null {
  let best: { key: string; far: number } | null = null;
  for (const el of document.elementsFromPoint(x, y)) {
    const place = el.closest<HTMLElement>('[data-place]');
    if (!place || (place.dataset.drop !== 'yes' && place.dataset.drop !== 'over')) continue;
    const box = place.getBoundingClientRect();
    const far = Math.hypot(x - box.left - box.width / 2, y - box.top - box.height / 2);
    if (!best || far < best.far) best = { key: place.dataset.place!, far };
  }
  return best?.key ?? null;
}

/** On the document too: what the view draws under the pointer gives way to the alvéole that takes it. */
function say(over: string | null) {
  document.documentElement.toggleAttribute('data-into', over !== null);
  useCarrying.setState({ over });
}

function follow(e: Event) {
  const at = pointOf(e);
  if (!at) return;
  Object.assign(last, at);
  if (Math.hypot(at.x - last.from.x, at.y - last.from.y) > 10) last.still = false;
  if (hint.el) hint.el.style.transform = `translate(${at.x}px, ${at.y}px)`;
  const over = placeAt(at.x, at.y);
  if (over !== useCarrying.getState().over) say(over);
}

export function take(carried: Carried, by: Event | null) {
  const at = pointOf(by);
  Object.assign(last, at, { from: at ?? { x: 0, y: 0 }, touch: at !== null && (by instanceof PointerEvent ? by.pointerType !== 'mouse' : !(by instanceof MouseEvent)), still: true });
  if (last.touch) navigator.vibrate?.(12);
  window.addEventListener('mousemove', follow, true);
  window.addEventListener('touchmove', follow, { capture: true, passive: true });
  useCarrying.setState({ carried, over: null });
}

/** Let go: what one had, over what, and whether a finger held it there without moving. */
export function release() {
  const { carried, over } = useCarrying.getState();
  window.removeEventListener('mousemove', follow, true);
  window.removeEventListener('touchmove', follow, true);
  say(null);
  useCarrying.setState({ carried: null });
  return { carried, over, held: last.touch && last.still ? { x: last.x, y: last.y } : null };
}
