import { create } from 'zustand';
import type { Id } from '@alvea/model';

/**
 * Navigation state only: which space, which view, which object is open.
 * Never data — data lives in the database and is read through hooks.
 */
interface UiState {
  /** null = Home (every space). */
  spaceId: Id | null;
  /** Last view opened in each space; key "home" for Home. */
  viewBySpace: Record<string, Id>;
  selectedId: Id | null;
  paletteOpen: boolean;

  goToSpace(spaceId: Id | null): void;
  openView(spaceId: Id | null, viewId: Id): void;
  select(objectId: Id | null): void;
  setPaletteOpen(open: boolean): void;
}

const STORAGE_KEY = 'alvea.ui';

function loadPersisted(): Pick<UiState, 'spaceId' | 'viewBySpace'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Storage can be unavailable (private mode…): start fresh.
  }
  return { spaceId: null, viewBySpace: {} };
}

export const spaceKey = (spaceId: Id | null) => spaceId ?? 'home';

export const useUi = create<UiState>((set) => ({
  ...loadPersisted(),
  selectedId: null,
  paletteOpen: false,

  goToSpace: (spaceId) => set({ spaceId }),
  openView: (spaceId, viewId) =>
    set((s) => ({ spaceId, viewBySpace: { ...s.viewBySpace, [spaceKey(spaceId)]: viewId } })),
  select: (selectedId) => set({ selectedId }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
}));

useUi.subscribe((s) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ spaceId: s.spaceId, viewBySpace: s.viewBySpace }));
  } catch {
    // Not critical: navigation just won't be restored.
  }
});
