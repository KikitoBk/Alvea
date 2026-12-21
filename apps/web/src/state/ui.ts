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
  /** Object whose page is open full screen, over the current view. */
  pageId: Id | null;
  paletteOpen: boolean;
  /** Alvéole dialog: create one, its settings, or join one with a code. */
  spaceDialog: SpaceDialog | null;
  /** Visual theme of this device. Not data: it never leaves the browser. */
  theme: Theme;

  goToSpace(spaceId: Id | null): void;
  openView(spaceId: Id | null, viewId: Id): void;
  /** Opens an object's page (and selects it, so its properties sit beside). */
  openPage(id: Id | null): void;
  select(objectId: Id | null): void;
  setPaletteOpen(open: boolean): void;
  setSpaceDialog(dialog: SpaceDialog | null): void;
  setTheme(theme: Theme): void;
}

export type SpaceDialog = { mode: 'create' } | { mode: 'settings'; spaceId: Id } | { mode: 'join'; code?: string } | { mode: 'github'; spaceId?: Id };

export const THEMES = [
  { id: 'ambre', name: 'Ambre vivant' },
  { id: 'miel', name: 'Miel brut' },
] as const;
export type Theme = (typeof THEMES)[number]['id'];

/** Read before the first render by index.html too, so the page never flashes the wrong theme. */
const THEME_KEY = 'alvea.theme';

function loadTheme(): Theme {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (THEMES.some((t) => t.id === raw)) return raw as Theme;
  } catch {
    // Storage unavailable: default theme.
  }
  return 'ambre';
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'miel' ? '#ffad1f' : '#0d0906');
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
  pageId: null,
  paletteOpen: false,
  spaceDialog: null,
  theme: loadTheme(),

  goToSpace: (spaceId) => set({ spaceId, pageId: null }),
  openView: (spaceId, viewId) =>
    set((s) => ({ spaceId, pageId: null, viewBySpace: { ...s.viewBySpace, [spaceKey(spaceId)]: viewId } })),
  // On a phone the panel would cover the page it goes with.
  openPage: (pageId) => set(pageId ? { pageId, selectedId: window.matchMedia('(max-width: 767px)').matches ? null : pageId } : { pageId: null }),
  select: (selectedId) => set({ selectedId }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSpaceDialog: (spaceDialog) => set({ spaceDialog }),
  setTheme: (theme) => {
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // The theme just won't be remembered.
    }
    set({ theme });
  },
}));

applyTheme(useUi.getState().theme);

useUi.subscribe((s) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ spaceId: s.spaceId, viewBySpace: s.viewBySpace }));
  } catch {
    // Not critical: navigation just won't be restored.
  }
});
