import { create } from 'zustand';
import type { Id, MediaKind } from '@alvea/model';

/**
 * Navigation state only: which space, which view, which object is open.
 * Never data — data lives in the database and is read through hooks.
 */
interface UiState {
  /** null = Home (every space). */
  spaceId: Id | null;
  /** The alvéole last opened: what is made from the Home goes there. */
  lastSpaceId: Id | null;
  /** Last view opened in each space; key "home" for Home. */
  viewBySpace: Record<string, Id>;
  selectedId: Id | null;
  /** Object whose page is open full screen, over the current view. */
  pageId: Id | null;
  /** The page one is choosing a place for. */
  movingPageId: Id | null;
  paletteOpen: boolean;
  /** Alvéole dialog: create one, its settings, or join one with a code. */
  spaceDialog: SpaceDialog | null;
  /** Adding to the library: a game, a film, a video, a link… */
  addDialog: AddRequest | null;
  /** Steam, MyAnimeList and TMDB. */
  accountsOpen: boolean;
  /** Making a document from a template. */
  templateDialog: TemplateRequest | null;
  /** The types and properties of an alvéole. */
  typeDialog: TypeRequest | null;
  trashOpen: boolean;
  /** Making a backup, or restoring one. */
  backupOpen: boolean;
  /** The design open in Penpot, to edit or to present. */
  design: DesignRequest | null;
  /** The book open in the reader (its file's id). */
  readingId: Id | null;
  /** Visual theme of this device. Not data: it never leaves the browser. */
  theme: Theme;

  goToSpace(spaceId: Id | null): void;
  openView(spaceId: Id | null, viewId: Id): void;
  /** Opens an object's page (and selects it, so its properties sit beside). `spaceId`: when it is seen from another alvéole. */
  openPage(id: Id, spaceId?: Id): void;
  /** Back to the page one came from, or to the view: also what the phone's own back does. */
  leavePage(): void;
  setMovingPage(id: Id | null): void;
  select(objectId: Id | null): void;
  setPaletteOpen(open: boolean): void;
  setSpaceDialog(dialog: SpaceDialog | null): void;
  setAddDialog(request: AddRequest | null): void;
  setAccountsOpen(open: boolean): void;
  setTemplateDialog(request: TemplateRequest | null): void;
  setTypeDialog(request: TypeRequest | null): void;
  setTrashOpen(open: boolean): void;
  setBackupOpen(open: boolean): void;
  read(fileId: Id | null): void;
  openDesign(design: DesignRequest | null): void;
  setTheme(theme: Theme): void;
}

export interface TemplateRequest {
  templateId?: Id;
  projectId?: Id;
}

export interface TypeRequest {
  spaceId?: Id;
  typeId?: Id;
  /** Straight to adding a property. */
  add?: boolean;
  /** Straight to making a type. */
  create?: boolean;
}

export interface DesignRequest {
  id: Id;
  mode: 'edit' | 'present';
  /** An element to go to, once the drawing is there. */
  element?: { page: string; shape: string };
}

export type AddKind = MediaKind | 'video' | 'link';
export interface AddRequest {
  kind?: AddKind;
  /** What was pasted or shared. */
  text?: string;
  title?: string;
  spaceId?: Id;
  listId?: Id;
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

function loadPersisted(): Pick<UiState, 'spaceId' | 'lastSpaceId' | 'viewBySpace'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { spaceId: null, lastSpaceId: null, viewBySpace: {}, ...(JSON.parse(raw) as object) };
  } catch {
    // Storage can be unavailable (private mode…): start fresh.
  }
  return { spaceId: null, lastSpaceId: null, viewBySpace: {} };
}

/**
 * Pages open one from another: each has its place in the browser's history, so
 * that "Retour", the phone's back and a reload do what one expects. The address
 * does not change: a page is only there for who has its alvéole.
 */
interface PageState {
  /** Null: a view, that one left for a page. */
  page: Id | null;
  space: Id | null;
}
const pageOf = (state: unknown): Id | null => {
  const page = (state as Partial<PageState> | null)?.page;
  return typeof page === 'string' ? page : null;
};
/** From a page to a view: back leads to that page again. */
function leftForView() {
  if (pageOf(window.history.state) !== null && useUi.getState().pageId !== null) window.history.pushState(null, '');
}
/** On a phone the panel would cover the page it goes with. */
const beside = (pageId: Id) => ({ selectedId: window.matchMedia('(max-width: 767px)').matches ? null : pageId });

/** Reloaded on a page: still there. */
const opened = pageOf(window.history.state);

export const spaceKey = (spaceId: Id | null) => spaceId ?? 'home';

export const useUi = create<UiState>((set, get) => ({
  ...loadPersisted(),
  selectedId: null,
  ...(opened && beside(opened)),
  pageId: opened,
  movingPageId: null,
  paletteOpen: false,
  spaceDialog: null,
  addDialog: null,
  accountsOpen: false,
  templateDialog: null,
  typeDialog: null,
  trashOpen: false,
  backupOpen: false,
  design: null,
  readingId: null,
  theme: loadTheme(),

  goToSpace: (spaceId) => {
    leftForView();
    set((s) => ({ spaceId, lastSpaceId: spaceId ?? s.lastSpaceId, pageId: null }));
  },
  openView: (spaceId, viewId) => {
    leftForView();
    set((s) => ({ spaceId, lastSpaceId: spaceId ?? s.lastSpaceId, pageId: null, viewBySpace: { ...s.viewBySpace, [spaceKey(spaceId)]: viewId } }));
  },
  openPage: (pageId, spaceId) => {
    const s = get();
    const at = spaceId ?? s.spaceId;
    if (s.pageId === null) window.history.replaceState({ page: null, space: s.spaceId } satisfies PageState, '');
    if (s.pageId !== pageId) window.history.pushState({ page: pageId, space: at } satisfies PageState, '');
    set({ pageId, spaceId: at, lastSpaceId: at ?? s.lastSpaceId, ...beside(pageId) });
  },
  leavePage: () => {
    if (pageOf(window.history.state) !== null && window.history.length > 1) window.history.back();
    else set({ pageId: null });
  },
  setMovingPage: (movingPageId) => set({ movingPageId }),
  select: (selectedId) => set({ selectedId }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSpaceDialog: (spaceDialog) => set({ spaceDialog }),
  setAddDialog: (addDialog) => set({ addDialog }),
  setAccountsOpen: (accountsOpen) => set({ accountsOpen }),
  setTemplateDialog: (templateDialog) => set({ templateDialog }),
  setTypeDialog: (typeDialog) => set({ typeDialog }),
  setTrashOpen: (trashOpen) => set({ trashOpen }),
  setBackupOpen: (backupOpen) => set({ backupOpen }),
  read: (readingId) => set({ readingId }),
  openDesign: (design) => set({ design }),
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

window.addEventListener('popstate', (e) => {
  const pageId = pageOf(e.state);
  const space = (e.state as PageState | null)?.space;
  if (pageId === null) return useUi.setState(space === undefined ? { pageId: null } : { pageId: null, spaceId: space });
  useUi.setState({ pageId, spaceId: space ?? null, ...beside(pageId) });
});

useUi.subscribe((s) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ spaceId: s.spaceId, lastSpaceId: s.lastSpaceId, viewBySpace: s.viewBySpace }));
  } catch {
    // Not critical: navigation just won't be restored.
  }
});
