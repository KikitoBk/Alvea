import type { Id } from '@alvea/model';
import { create } from 'zustand';

/** How a menu is looked at on this device (decision 0057): the meals or the list, and which week, for the time of a visit. */
export type MenuFace = 'menu' | 'courses';

const KEY = 'alvea.menu';
function saved(): Record<Id, MenuFace> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<Id, MenuFace>;
  } catch {
    return {};
  }
}

interface MenuState {
  faces: Record<Id, MenuFace>;
  /** Their Monday. One opens a recipe, comes back, and is still at that week. */
  weeks: Record<Id, string>;
  setFace(viewId: Id, face: MenuFace): void;
  setWeek(viewId: Id, monday: string): void;
}
export const useMenu = create<MenuState>((set, get) => ({
  faces: saved(),
  weeks: {},
  setFace: (viewId, face) => {
    const faces = { ...get().faces, [viewId]: face };
    set({ faces });
    localStorage.setItem(KEY, JSON.stringify(faces));
  },
  setWeek: (viewId, monday) => set((s) => ({ weeks: { ...s.weeks, [viewId]: monday } })),
}));
