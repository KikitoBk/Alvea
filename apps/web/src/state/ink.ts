import type { InkColor, InkTool } from '@alvea/model/ink';
import type { Id } from '@alvea/model';
import { create } from 'zustand';

/** What one draws with, on this device (decision 0058). */
export type InkMode = InkTool | 'rubber' | 'lasso';
export interface InkStyle {
  color: InkColor;
  /** Fine, medium, thick. */
  width: 0 | 1 | 2;
}
interface Saved {
  mode: InkMode;
  pen: InkStyle;
  marker: InkStyle;
  /** A pen was seen here: fingers move the page, they no longer draw. */
  stylus: boolean;
  /** One has drawn here already: what draws and what moves is known. */
  drawn: boolean;
}

const KEY = 'alvea.ink';
const FIRST: Saved = { mode: 'pen', pen: { color: 'auto', width: 1 }, marker: { color: 'honey', width: 1 }, stylus: false, drawn: false };
function saved(): Saved {
  try {
    return { ...FIRST, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return FIRST;
  }
}
/** Drawing on a canvas, asked from elsewhere: it begins once there. `at`: the drawing one goes on with, to bring it in front. */
export const useCanvasInk = create<{ asked: boolean; at: Id | null }>(() => ({ asked: false, at: null }));

export const useInkBox = create<Saved & { keep(some: Partial<Saved>): void }>((set, get) => ({
  ...saved(),
  // One comes to draw: the pen is in hand, whatever one did last.
  mode: 'pen',
  keep: (some) => {
    set(some);
    const { keep: _, ...now } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      // Only a preference of this device.
    }
  },
}));
