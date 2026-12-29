import { create } from 'zustand';
import type { Chosen, Destination, Id, MediaKind, PropertyValues, Slot, SpaceKind } from '@alvea/model';

/**
 * Navigation state only: which space, which view, which object is open.
 * Never data — data lives in the database and is read through hooks.
 */
interface UiState {
  /** null = Home (every space). */
  spaceId: Id | null;
  /** From the Home, one of its two alvéoles (decision 0038): what is mine, what is shared. */
  door: SpaceKind | null;
  /** The alvéole one went in, in that one. */
  insideId: Id | null;
  /** In one of the views; else in the first tab, the alvéoles one goes through. */
  overview: boolean;
  /** The alvéole last opened: what is made from the Home goes there. */
  lastSpaceId: Id | null;
  /** Last view opened in each place (see `placeKey`). */
  viewBySpace: Record<string, Id>;
  /** What one keeps to in each place: the games, the tasks… Not kept: what is there is never hidden from one day to the next. */
  kindByPlace: Record<string, string | null>;
  setKind(place: string, kind: string | null): void;
  /** What else one keeps to there, by property (decision 0053): a tag, what is late… It is always told above the view. */
  keptByPlace: Record<string, Chosen>;
  /** Any of these for that property; none, and it no longer counts. */
  keepTo(place: string, field: string, values: readonly string[]): void;
  keepToAll(place: string, chosen: Chosen): void;
  selectedId: Id | null;
  /** Object whose page is open full screen, over the current view. */
  pageId: Id | null;
  /** The alvéole one is choosing a place for (behind one `door`, or anywhere), or, with `to`, about to put there. */
  movingPlace: MovingPlace | null;
  setMovingPlace(moving: MovingPlace | null): void;
  /** What one can do with an object, where one asked for it (decision 0052). */
  objectMenu: ObjectMenuAt | null;
  setObjectMenu(at: ObjectMenuAt | null): void;
  /** The page one is choosing a place for. */
  movingPageId: Id | null;
  paletteOpen: boolean;
  /** What was looked for in a page that is being opened: shown there, once (decision 0040). */
  found: { pageId: Id; block?: string; words: string[] } | null;
  /** Alvéole dialog: create one, its settings, or join one with a code. */
  spaceDialog: SpaceDialog | null;
  /** Adding to the library: a game, a film, a video, a link… */
  addDialog: AddRequest | null;
  /** Writing a list of GitHub issues (decision 0047). */
  issuesDialog: IssuesRequest | null;
  /** Choosing what a page of a notebook starts from (decision 0048). */
  sheetDialog: SheetRequest | null;
  mealDialog: MealRequest | null;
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
  /** Into the alvéole of the Home for what is mine, or shared. */
  goToDoor(door: SpaceKind): void;
  /** Into an alvéole of an alvéole. */
  enter(place: { id: Id; spaceId: Id }): void;
  setOverview(overview: boolean): void;
  /** What one has just made is seen, even where one kept to another kind. */
  showMade(kind: string): void;
  openView(spaceId: Id | null, viewId: Id): void;
  /** Elsewhere, still in the views (decision 0041). */
  openViewAt(place: Place, viewId: Id): void;
  /** Opens an object's page, by itself: its properties are beside when `PageView` or the person asks. `spaceId`: when it is seen from another alvéole. */
  openPage(id: Id, spaceId?: Id, found?: { block?: string; words: string[] }): void;
  /** Back to the page one came from, or to the view: also what the phone's own back does. */
  leavePage(): void;
  setMovingPage(id: Id | null): void;
  /** An object in its panel, out of the page one is on: Back returns to that page. */
  showAlone(id: Id): void;
  select(objectId: Id | null): void;
  setPaletteOpen(open: boolean): void;
  setSpaceDialog(dialog: SpaceDialog | null): void;
  setAddDialog(request: AddRequest | null): void;
  setIssuesDialog(request: IssuesRequest | null): void;
  setSheetDialog(request: SheetRequest | null): void;
  setMealDialog(request: MealRequest | null): void;
  /** An object goes by another id from now on: one stays on it. */
  follow(from: Id, to: Id): void;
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
  /** The alvéole in the alvéole it is for. */
  placeId?: Id;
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
  /** The alvéole in the alvéole it goes in. */
  placeId?: Id;
}

export interface IssuesRequest {
  spaceId?: Id;
  /** The alvéole in the alvéole they go in. */
  placeId?: Id;
  /** What they all start with: the priority of the column one adds to. */
  properties?: PropertyValues;
}

/** What one eats, chosen (decision 0057). */
export interface MealRequest {
  spaceId: Id;
  placeId?: Id | null;
  /** When it is for; without it, one says. */
  slot?: Slot;
  /** Something else in place of this one. */
  change?: Id;
}
export interface SheetRequest {
  spaceId: Id;
  /** The alvéole in the alvéole it goes in. */
  placeId?: Id;
  /** Those one kept to: the page has them from the start. */
  tags?: readonly string[];
  /** Of paper, taken in photo. */
  scan?: boolean;
}

export type SpaceDialog = { mode: 'create'; kind?: SpaceKind; /** In that one, rather than where one is. */ within?: Id } | { mode: 'settings'; /** Any alvéole, by itself or in another. */ id: Id } | { mode: 'join'; code?: string } | { mode: 'github'; spaceId?: Id };

export interface ObjectMenuAt {
  id: Id;
  x: number;
  y: number;
}

export interface MovingPlace {
  id: Id;
  to?: Destination;
  door?: SpaceKind;
}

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

/** What one keeps to is for now: a reload leaves it, the next visit shows everything. */
const KINDS_KEY = 'alvea.kinds';
const KEPT_KEY = 'alvea.kept';
function keptIn<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? '{}') as Record<string, T>;
  } catch {
    return {};
  }
}

function loadPersisted(): Pick<UiState, 'lastSpaceId' | 'viewBySpace'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    // Under a name of its own since every alvéole has the same views (decision 0045): what was open before is not among them.
    const { lastSpaceId = null, viewAt = {} } = raw ? (JSON.parse(raw) as { lastSpaceId?: Id | null; viewAt?: Record<string, Id> }) : {};
    return { lastSpaceId, viewBySpace: viewAt };
  } catch {
    // Storage can be unavailable (private mode…): start fresh.
  }
  return { lastSpaceId: null, viewBySpace: {} };
}

/**
 * Where one is. Alvéoles open one in another and pages one from another: each
 * has its place in the browser's history, so that "Retour", the phone's back
 * and a reload do what one expects. The address does not change: a place is
 * only there for who has its alvéole. The app itself always opens on the Home.
 */
type Nav = Pick<UiState, 'spaceId' | 'door' | 'insideId' | 'overview' | 'pageId'>;
/** Of these, what says which alvéole: not how one looks at it. */
export type Place = Pick<Nav, 'spaceId' | 'door' | 'insideId'>;
const HOME: Nav = { spaceId: null, door: null, insideId: null, overview: false, pageId: null };
const navOf = (state: unknown): Nav => ({ ...HOME, ...((state as { alvea?: Partial<Nav> } | null)?.alvea ?? {}) });
const sameNav = (a: Nav, b: Nav) => (Object.keys(HOME) as (keyof Nav)[]).every((k) => a[k] === b[k]);
const pick = ({ spaceId, door, insideId, overview, pageId }: Nav): Nav => ({ spaceId, door, insideId, overview, pageId });

/** How one came to where one is: the comb opens from the cell one clicked, or closes back. */
export const arrival: { way: 'in' | 'out' | null; from: { x: number; y: number } | null } = { way: null, from: null };
const depth = (n: Nav) => (n.insideId ? 3 : n.spaceId ? 2 : n.door ? 1 : 0);

function travel(patch: Partial<Nav>, more: Partial<UiState> = {}) {
  const s = useUi.getState();
  const was = pick(s);
  const next = { ...was, ...patch };
  if (!sameNav(was, next)) window.history.pushState({ alvea: next }, '');
  arrive(was, next);
  // The panel is about something of where one was: elsewhere, it is closed.
  const left = placeKey(was) !== placeKey(next) && !next.pageId;
  useUi.setState({ ...next, lastSpaceId: next.spaceId ?? s.lastSpaceId, found: stillFound(next), ...(left && { selectedId: null }), ...more });
}
/** Coming back to a page later is not looking for something in it again. */
const stillFound = (next: Nav) => {
  const { found } = useUi.getState();
  return found?.pageId === next.pageId ? found : null;
};
/** The same place, known better now: nothing to come back to. */
export function settleIn(spaceId: Id) {
  const next = { ...pick(useUi.getState()), door: null, spaceId };
  window.history.replaceState({ alvea: next }, '');
  useUi.setState({ ...next, lastSpaceId: spaceId });
}
function arrive(was: Nav, next: Nav) {
  arrival.way = sameNav(was, next) ? null : depth(next) >= depth(was) ? 'in' : 'out';
}

/** Reloaded: still there. "?ensemble" is the shortcut of the installed app, straight to everything at once. */
const start = navOf(window.history.state);
{
  const q = new URLSearchParams(window.location.search);
  if (q.has('ensemble')) {
    Object.assign(start, HOME, { overview: true });
    window.history.replaceState({ alvea: start }, '', window.location.pathname);
  }
}

/** Leaving the app to sign in elsewhere, in this tab: one comes back where one was. */
const AWAY_KEY = 'alvea.away';
export function keepPlace() {
  try {
    sessionStorage.setItem(AWAY_KEY, JSON.stringify(pick(useUi.getState())));
  } catch {
    // Then one comes back to the Home.
  }
}
try {
  const kept = sessionStorage.getItem(AWAY_KEY);
  sessionStorage.removeItem(AWAY_KEY);
  // The answer is still in the address: left there for who asked.
  if (kept && !window.history.state && /[?#&](access_token|error|error_description|code|request_token|denied|openid\.mode)=/.test(window.location.hash + window.location.search)) {
    Object.assign(start, navOf({ alvea: JSON.parse(kept) as Partial<Nav> }));
    window.history.replaceState({ alvea: start }, '');
  }
} catch {
  // The Home, then.
}

// Every entry says where it is, the first one too.
window.history.replaceState({ alvea: start }, '');

/** The view one looks through is remembered for each place. */
export const placeKey = (n: Place) => n.insideId ?? n.spaceId ?? (n.door ? `door:${n.door}` : 'home');

export const useUi = create<UiState>((set, get) => ({
  ...loadPersisted(),
  ...start,
  selectedId: null,
  kindByPlace: keptIn<string | null>(KINDS_KEY),
  showMade: (kind) => {
    const s = get();
    const chosen = s.kindByPlace[placeKey(s)];
    if (chosen && chosen !== kind) s.setKind(placeKey(s), null);
  },
  setKind: (place, kind) => set({ kindByPlace: { ...get().kindByPlace, [place]: kind } }),
  keptByPlace: keptIn<Chosen>(KEPT_KEY),
  keepTo: (place, field, values) => {
    const { [field]: _, ...others } = get().keptByPlace[place] ?? {};
    get().keepToAll(place, values.length > 0 ? { ...others, [field]: values } : others);
  },
  keepToAll: (place, chosen) => set({ keptByPlace: { ...get().keptByPlace, [place]: chosen } }),
  movingPageId: null,
  movingPlace: null,
  objectMenu: null,
  paletteOpen: false,
  found: null,
  spaceDialog: null,
  addDialog: null,
  issuesDialog: null,
  sheetDialog: null,
  mealDialog: null,
  accountsOpen: false,
  templateDialog: null,
  typeDialog: null,
  trashOpen: false,
  backupOpen: false,
  design: null,
  readingId: null,
  theme: loadTheme(),

  goToSpace: (spaceId) => travel({ ...HOME, spaceId }),
  goToDoor: (door) => travel({ ...HOME, door }),
  enter: ({ id, spaceId }) => travel({ ...HOME, spaceId, insideId: id }, { selectedId: null }),
  setOverview: (overview) => travel({ overview, pageId: null }),
  openView: (spaceId, viewId) => {
    const s = get();
    s.openViewAt(spaceId === s.spaceId ? { spaceId, door: s.door, insideId: s.insideId } : { spaceId, door: null, insideId: null }, viewId);
  },
  openViewAt: (place, viewId) => travel({ ...HOME, ...place, overview: true }, { viewBySpace: { ...get().viewBySpace, [placeKey(place)]: viewId } }),
  openPage: (pageId, spaceId, found) => {
    const s = get();
    if (found) set({ found: { pageId, ...found } });
    travel(spaceId && spaceId !== s.spaceId ? { ...HOME, overview: s.overview, spaceId, pageId } : { pageId }, { selectedId: null });
  },
  leavePage: () => {
    if (navOf(window.history.state).pageId !== null && window.history.length > 1) window.history.back();
    else set({ pageId: null });
  },
  showAlone: (selectedId) => travel({ pageId: null }, { selectedId }),
  setMovingPlace: (movingPlace) => set({ movingPlace }),
  setObjectMenu: (objectMenu) => set({ objectMenu }),
  setMovingPage: (movingPageId) => set({ movingPageId }),
  select: (selectedId) => set({ selectedId }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSpaceDialog: (spaceDialog) => set({ spaceDialog }),
  // What is added goes where one is, whoever asks: a menu, the palette, something pasted.
  setAddDialog: (request) => {
    const { spaceId, insideId } = get();
    const here = insideId && (request?.spaceId ?? spaceId) === spaceId ? insideId : undefined;
    set({ addDialog: request && { ...request, placeId: request.placeId ?? here } });
  },
  setIssuesDialog: (issuesDialog) => set({ issuesDialog }),
  setSheetDialog: (sheetDialog) => set({ sheetDialog }),
  setMealDialog: (mealDialog) => set({ mealDialog }),
  follow: (from, to) => {
    const { selectedId, pageId } = get();
    if (selectedId === from) set({ selectedId: to });
    if (pageId !== from) return;
    window.history.replaceState({ alvea: { ...pick(get()), pageId: to } }, '');
    set({ pageId: to });
  },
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
  // Not a step back: the address changed by itself (Supabase takes its answer out of it). One is still there.
  if (!(e.state as { alvea?: unknown } | null)?.alvea) return window.history.replaceState({ alvea: pick(useUi.getState()) }, '');
  const next = navOf(e.state);
  const was = pick(useUi.getState());
  arrive(was, next);
  useUi.setState({ ...next, found: stillFound(next), ...((next.pageId || placeKey(was) !== placeKey(next)) && { selectedId: null }) });
});

useUi.subscribe((s) => {
  try {
    sessionStorage.setItem(KINDS_KEY, JSON.stringify(s.kindByPlace));
    sessionStorage.setItem(KEPT_KEY, JSON.stringify(s.keptByPlace));
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ lastSpaceId: s.lastSpaceId, viewAt: s.viewBySpace }));
  } catch {
    // Not critical: navigation just won't be restored.
  }
});
