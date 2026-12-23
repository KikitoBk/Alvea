import { PowerSyncContext } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import { insideOf, type AlvObject, type Id, type ViewDef } from '@alvea/model';
import { Hexagon as HexIcon, LayoutGrid, SlidersHorizontal } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccountDialog, SyncBadge } from './components/Account';
import { AppMenu } from './components/AppMenu';
import { CreateMenu } from './components/CreateMenu';
import { CommandPalette } from './components/CommandPalette';
import { SpaceDialog, useInviteFromLink } from './components/Spaces';
import { useGitHubAutoRefresh, useGitHubSender } from './components/GitHub';
import { useShareMyGitHub } from './components/GitHubAccess';
import { FileDrop, pickFiles, useAddFiles } from './components/Files';
import { useGitHubReturn } from './components/GitHubProjects';
import { ContextPanel } from './components/ContextPanel';
import { CombDock } from './components/CombDock';
import { Crash } from './components/Crash';
import { LiquidLens } from './components/LiquidLens';
import { Hexagon } from './components/ui';
import { openDatabase } from './data/db';
import { useDesignKeeper } from './data/designs';
import { useTemplateKeeper } from './data/templates';
import { TemplateDialog, useNewGddTemplate } from './components/Templates';
import { useFileSender } from './data/files';
import { useDb, useObjectTypes, useObjects, useSpaces, useViews, type TypeIndex } from './data/hooks';
import { useMediaAccounts, useMediaAccountSync } from './data/mediaAccounts';
import { addLibraryViews, createRelation, createView } from './data/repo';
import { HereContext, useWhere } from './data/places';
import { useNoticeKeeper, useOpenFromNotice } from './data/notices';
import { useAgendaSender, usePushKeeper } from './data/push';
import { useReleaseKeeper } from './data/releases';
import { NoticeBell, NoticeToast } from './components/Notices';
import { ActToast } from './components/ActToast';
import { CarryPlaces, MovePlaceDialog } from './components/MovePlace';
import { MovePageDialog } from './components/PageTree';
import { PlaceScreen } from './components/Places';
import { TrashDialog } from './components/Trash';
import { useUndoKeys } from './data/undo';
import { useSharedAddress } from './shared';
import { useTreeFromHestia } from './data/trees';
import { PageView } from './pages/PageView';
import { InstallDialog, PwaToasts } from './pwa';
import { RENDERER_ICONS } from './views/rendererIcons';
import { placeKey, settleIn, useUi } from './state/ui';
import { libraryKind, useCreate } from './views/useCreate';
import { ViewBody } from './views/ViewBody';
import { defaultTypeFor } from './views/viewModel';

const AddMedia = lazy(() => import('./components/AddMedia'));
const MediaAccounts = lazy(() => import('./components/MediaAccounts'));
const TypesDialog = lazy(() => import('./components/Types'));
const BackupDialog = lazy(() => import('./components/BackupDialog'));
const EpubReader = lazy(() => import('./pages/EpubReader'));
const DesignEditor = lazy(() => import('./pages/DesignEditor'));
const ViewSettings = lazy(() => import('./views/ViewSettings').then((m) => ({ default: m.ViewSettings })));

export function App() {
  const [db, setDb] = useState<PowerSyncDatabase | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    openDatabase().then(setDb, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) {
    return (
      <Splash>
        <p className="text-danger">La base locale n'a pas pu s'ouvrir.</p>
        <p className="font-mono text-[11.5px] text-ink-faint">{error}</p>
      </Splash>
    );
  }
  if (!db) return <Splash>Ouverture de la base locale…</Splash>;

  return (
    <PowerSyncContext.Provider value={db}>
      <Workspace />
    </PowerSyncContext.Provider>
  );
}

/** The design being edited, and for a moment the one just left (see DesignEditor). */
function Designs({ types }: { types: TypeIndex }) {
  const db = useDb();
  const design = useUi((s) => s.design);
  const [last, setLast] = useState(design);
  useEffect(() => {
    if (!design) return;
    // Another one opened meanwhile: the first is kept as it is.
    setLast((before) => {
      if (before && before.id !== design.id) void import('./data/designs').then((m) => m.closeDesign(db, before.id));
      return design;
    });
  }, [db, design]);
  const gone = useCallback(() => setLast(null), []);
  const shown = design ?? last;
  return shown && <DesignEditor key={shown.id} types={types} id={shown.id} mode={shown.mode} away={!design} onGone={gone} />;
}

function Splash({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative h-full">
      <Ambient />
      <div className="relative z-10 flex h-full flex-col items-center justify-center gap-4 text-ink-muted">
        <Hexagon size={48} accent>
          <span className="text-[18px]">A</span>
        </Hexagon>
        {children}
      </div>
    </div>
  );
}



function Workspace() {
  const db = useDb();
  const spaces = useSpaces();
  const allTypes = useObjectTypes();
  const overview = useUi((s) => s.overview);
  const viewBySpace = useUi((s) => s.viewBySpace);
  const openView = useUi((s) => s.openView);
  const setOverview = useUi((s) => s.setOverview);
  const select = useUi((s) => s.select);
  const pageId = useUi((s) => s.pageId);
  const openPage = useUi((s) => s.openPage);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // When a view was last asked for: a missing one is "on its way" only for a moment (then it was deleted elsewhere).
  const lastViewRequest = useRef(0);
  useEffect(() => useUi.subscribe((s, prev) => {
    if (s.viewBySpace !== prev.viewBySpace) lastViewRequest.current = Date.now();
  }), []);
  useInviteFromLink();

  // A remembered space may no longer exist (other device, reset): fall back to Home.
  const here = useWhere(spaces, useCallback((o: AlvObject) => allTypes.of(o)?.icon ?? 'box', [allTypes]));
  const { space, door, inside } = here;
  const currentSpaceId = space?.id ?? null;
  // One's only alvéole is the door itself: asked for before the alvéoles were read, or the others gone since.
  const only = door === 'personal' ? spaces.filter((s) => s.kind === 'personal') : [];
  const onlyId = only.length === 1 ? only[0]!.id : null;
  useEffect(() => {
    if (onlyId) settleIn(onlyId);
  }, [onlyId]);
  // What the open alvéole added to the types is seen from it alone; the Home sees everyone's.
  const types = useMemo(() => allTypes.in(currentSpaceId), [allTypes, currentSpaceId]);

  useGitHubAutoRefresh(currentSpaceId);
  useGitHubSender();
  useGitHubReturn();
  useShareMyGitHub();
  useFileSender(db);
  useDesignKeeper(db);
  useUndoKeys(db);
  useTemplateKeeper(db);
  const everything = useObjects(null);
  useNoticeKeeper(db, everything, allTypes);
  usePushKeeper();
  useAgendaSender(db, everything, allTypes);
  useReleaseKeeper(db, everything);
  useOpenFromNotice();
  const openDesign = useUi((s) => s.openDesign);
  const newGddTemplate = useNewGddTemplate(types);
  useMediaAccountSync();
  useSharedAddress();
  useTreeFromHestia(db, spaces, allTypes);
  const addDialog = useUi((s) => s.addDialog);
  const setAddDialog = useUi((s) => s.setAddDialog);
  const typeDialog = useUi((s) => s.typeDialog);
  const accountsOpen = useUi((s) => s.accountsOpen);
  const accountsReturned = useMediaAccounts((s) => s.returned);
  const backupOpen = useUi((s) => s.backupOpen);
  const readingId = useUi((s) => s.readingId);
  const addFiles = useAddFiles();
  const views = useViews(currentSpaceId);
  // Taken out of everything: from one canvas to the next, what is in the first is never laid out on the second.
  const ofSpace = useMemo(() => (currentSpaceId ? everything.filter((o) => o.spaceId === currentSpaceId) : everything), [everything, currentSpaceId]);
  // Everything at once is everything in here: a project's views are those of its alvéole, on what it holds.
  const objects = useMemo(() => {
    if (inside) {
      const held = insideOf(here.places, inside.id);
      return ofSpace.filter((o) => held.has(o.id));
    }
    if (!door) return ofSpace;
    const mine = new Set(spaces.filter((s) => s.kind === door).map((s) => s.id));
    return ofSpace.filter((o) => mine.has(o.spaceId));
  }, [ofSpace, inside, door, spaces, here.places]);
  const place = placeKey({ spaceId: currentSpaceId, door, insideId: inside?.id ?? null });
  const requestedView = viewBySpace[place];
  const view: ViewDef | undefined = views.find((v) => v.id === requestedView) ?? views[0];
  const viewPending = Boolean(requestedView) && view?.id !== requestedView && views.length > 0 && Date.now() - lastViewRequest.current < 3000;
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);

  /** New objects go to the current space; from Home, to the one chosen when creating, else the one last opened. */
  const [homeTarget, setHomeTarget] = useState<Id | null>(null);
  const lastSpaceId = useUi((s) => s.lastSpaceId);
  // In what is shared, or mine: one of these.
  const within = door ? spaces.filter((s) => s.kind === door) : spaces;
  const target = space ?? spaces.find((s) => s.id === homeTarget) ?? within.find((s) => s.id === lastSpaceId) ?? within.find((s) => s.kind === 'group') ?? within[0] ?? spaces[0];
  const adds = overview ? libraryKind(view, types) : null;
  // Going through one's alvéoles, one makes a page; in a view, what it shows.
  const makes = overview ? view && defaultTypeFor(view, types) : types.byKey.get('document');
  const create = useCreate({
    view,
    types,
    allTypes,
    spaceId: target?.id,
    insideId: inside?.id,
    made: (id, typeKey) => {
      // A note is written where it is, a design where one draws.
      if (typeKey !== 'note') select(id);
      if (typeKey === 'design') openDesign({ id, mode: 'edit' });
    },
  });

  /** Going through the alvéoles, rather than in a view or on a page. */
  const comb = !pageId && !overview;
  /** Makes one from a menu, and opens it where it is worked on. */
  const make = async (typeKey: string) => {
    // Named first, then one is in it.
    if (comb && space && (typeKey === 'project' || typeKey === 'collection')) return useUi.getState().setSpaceDialog({ mode: 'create', kind: typeKey });
    const id = await create({}, typeKey);
    if (!id) return;
    if (typeKey === 'document' || typeKey === 'diagram' || typeKey === 'family_tree') openPage(id);
    // On a canvas a note is written in place; from a menu, in its panel.
    else if (typeKey === 'note') select(id);
  };
  const createFromView = async () => {
    if (!overview && makes) return make(makes.key);
    const id = await create();
    if (id && (makes?.key === 'document' || makes?.key === 'diagram' || makes?.key === 'family_tree')) openPage(id);
  };
  const onGddTemplate = async () => {
    const id = target && (await newGddTemplate(target.id));
    if (id) openPage(id);
    if (id && inside) await createRelation(db, id, inside.id, 'relation.belongs_to');
  };
  /** The calendar of where one is: the one there is, or a new one. */
  const onCalendar = async () => {
    const known = views.find((v) => v.renderer === 'calendar');
    openView(currentSpaceId, known?.id ?? (await createView(db, currentSpaceId, { name: space ? 'Calendrier' : 'Calendrier global', renderer: 'calendar', query: {}, config: {} })));
  };
  /** The pages of where one is, as a tree: the same way. */
  const onPages = async () => {
    const known = views.find((v) => v.renderer === 'pages');
    openView(currentSpaceId, known?.id ?? (await createView(db, currentSpaceId, { name: 'Pages', renderer: 'pages', query: {}, config: {} })));
  };
  const onAddFiles = () =>
    pickFiles((files) => {
      if (target) void addFiles(files, { spaceId: target.id, attachTo: inside?.id }).then((ids) => ids.length === 1 && select(ids[0]!));
    });
  const onAddLibrary =
    space && !views.some((v) => v.renderer === 'gallery')
      ? async () => {
          openView(space.id, await addLibraryViews(db, space.id));
        }
      : undefined;

  const viewProps = view && {
    view,
    objects,
    types,
    spaces: spaceMap,
    showSpace: currentSpaceId === null,
  };

  const panelOpen = useUi((s) => s.selectedId !== null);
  const spatial = !pageId && overview && (view?.renderer === 'graph' || view?.renderer === 'canvas');

  return (
    <HereContext.Provider value={here}>
    <CarryPlaces>
    <div className="relative h-full overflow-hidden">
      <Ambient />
      <LiquidLens />
      {/* The open alvéole's name, cast huge behind the work; keyed so it re-enters on change. */}
      <div key={place} className="space-title" aria-hidden>
        {here.name}
      </div>

      {/* Full-bleed stage: the view sits directly on the light, the chrome floats over it. */}
      <main
        className={`absolute inset-0 z-10 transition-[padding-right] duration-300 ${
          spatial ? '' : 'pt-[92px] pb-4 pl-[132px] max-md:pl-4 max-md:pb-[96px]'
        } ${panelOpen && !spatial ? 'xl:pr-[436px]' : 'pr-4'}`}
      >
        {/* Going through, the place says its name itself. */}
        {(!comb || here.path.length === 0) && <h1 className="sr-only">{here.name}</h1>}
        <Crash shows={`${place} ${pageId ?? (overview ? view?.id : '')}`}>
        <Suspense fallback={<p className="p-6 text-ink-faint">Ouverture de la vue…</p>}>
          {pageId ? (
            <PageView key={pageId} id={pageId} types={types} />
          ) : comb ? (
            <PlaceScreen types={types} objects={objects} onCreate={create} />
          ) : viewProps ? (
            <ViewBody key={place} {...viewProps} spaceId={target?.id ?? null} onCreate={create} />
          ) : (
            <p className="p-6 text-ink-faint">Cette alvéole n'a pas encore de vue.</p>
          )}
        </Suspense>
        </Crash>
      </main>

      <CombDock view={overview ? view : undefined} />

      {/* Lens bar: one floating capsule for views, count and the main action. */}
      <header className="liquid fixed top-4 left-1/2 z-20 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-full p-1.5 max-sm:gap-1">
        <AppMenu space={space} name={here.name} onAddLibrary={onAddLibrary} />
        <span className="mr-1 h-5 w-px shrink-0 bg-ink/15 max-sm:hidden" aria-hidden />
        {overview ? (
          <>
            <button type="button" onClick={() => setOverview(false)} title="Revenir aux alvéoles" className="flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
              <HexIcon size={16} /> <span className="max-lg:sr-only">Alvéoles</span>
            </button>
            <ViewSwitcher views={views} activeId={view?.id} onOpen={(id) => openView(currentSpaceId, id)} />
            {view && (
              <button
                type="button"
                data-view-settings-toggle
                onClick={() => setSettingsOpen((o) => !o)}
                aria-label="Régler la vue"
                aria-expanded={settingsOpen}
                title="Régler la vue : filtres, tri, affichage"
                className={`grid size-10 shrink-0 place-items-center rounded-full transition-colors ${settingsOpen ? 'ui-active' : 'text-ink-muted hover:bg-ink/[0.07] hover:text-ink'}`}
              >
                <SlidersHorizontal size={17} />
              </button>
            )}
            <span className="shrink-0 px-2 text-[12.5px] text-ink-faint tabular-nums max-2xl:hidden">
              {objects.length} objet{objects.length > 1 ? 's' : ''}
            </span>
          </>
        ) : (
          <button type="button" onClick={() => setOverview(true)} title={`Tout ce qu’il y a dans ${here.name}, d’un coup`} className="flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 font-medium text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
            <LayoutGrid size={16} /> Vue d’ensemble
          </button>
        )}
        <SyncBadge />
        <NoticeBell objects={everything} types={allTypes} />
        <CreateMenu
          types={allTypes.in(target?.id ?? null)}
          spaces={spaces}
          target={target}
          onTarget={space ? undefined : setHomeTarget}
          main={adds !== null ? null : (makes ?? types.byKey.get('task') ?? null)}
          onMain={() => void createFromView()}
          onCreate={(key) => void make(key)}
          onFiles={onAddFiles}
          onGddTemplate={() => void onGddTemplate()}
          onCalendar={() => void onCalendar()}
          onPages={() => void onPages()}
          onView={async () => {
            openView(currentSpaceId, await createView(db, currentSpaceId, { name: 'Nouvelle vue', renderer: 'table', query: {}, config: {} }));
            setSettingsOpen(true);
          }}
        />
      </header>

      <ContextPanel types={types} />
      <CommandPalette
        spaces={spaces}
        types={types}
        onCreate={(key) => void make(key)}
        onCreateGddTemplate={() => void onGddTemplate()}
        onCalendar={() => void onCalendar()}
        onPages={() => void onPages()}
        onAddLibrary={onAddLibrary}
        onAddFiles={onAddFiles}
      />
      {/* A view just created is opened before it is read back: wait for it, so settings never edit the previous one. */}
      {settingsOpen && overview && view && !viewPending && (
        <Suspense fallback={null}>
          <ViewSettings key={view.id} view={view} views={views} types={types} onClose={() => setSettingsOpen(false)} />
        </Suspense>
      )}
      <AccountDialog />
      <FileDrop spaceId={target?.id ?? null} insideId={inside?.id} />
      <InstallDialog />
      <PwaToasts />
      <NoticeToast />
      <ActToast />
      <TrashDialog />
      <MovePageDialog types={types} />
      <MovePlaceDialog types={types} />
      <SpaceDialog />
      <TemplateDialog types={types} defaultSpaceId={target?.id ?? null} />
      <Suspense fallback={null}>
        {typeDialog && <TypesDialog types={allTypes} defaultSpaceId={target?.id ?? null} />}
        {addDialog && <AddMedia request={addDialog} defaultSpaceId={target?.id ?? null} />}
        {(accountsOpen || accountsReturned) && <MediaAccounts defaultSpaceId={target?.id ?? null} />}
        <Designs types={types} />
        {backupOpen && <BackupDialog />}
        {readingId && <EpubReader key={readingId} id={readingId} />}
      </Suspense>
    </div>
    </CarryPlaces>
    </HereContext.Provider>
  );
}

/** The light field behind the glass: amber and copper glows, honeycomb lattice, grain. */
function Ambient() {
  return (
    <div className="ambient" aria-hidden>
      <div className="ambient__glow ambient__glow--amber" />
      <div className="ambient__glow ambient__glow--copper" />
      <div className="ambient__glow ambient__glow--wax" />
      <div className="ambient__lattice" />
      <div className="ambient__grain" />
    </div>
  );
}

/** Segmented control; the amber lens slides to the view you pick. */
function ViewSwitcher({ views, activeId, onOpen }: { views: ViewDef[]; activeId: string | undefined; onOpen: (id: string) => void }) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const [lens, setLens] = useState<{ left: number; right: number; forward: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = activeId ? refs.current.get(activeId) : undefined;
    const nav = el?.parentElement;
    if (el && nav && (el.offsetLeft < nav.scrollLeft || el.offsetLeft + el.offsetWidth > nav.scrollLeft + nav.clientWidth)) {
      nav.scrollTo({ left: el.offsetLeft - 16 });
    }
    setLens((prev) => {
      if (!el || !nav) return null;
      const left = el.offsetLeft;
      // `right` of an absolute child in a scroller counts from the visible box, not the content.
      const right = nav.clientWidth - left - el.offsetWidth;
      return { left, right, forward: prev ? left > prev.left : true };
    });
  }, [activeId, views]);

  return (
    <nav className="relative flex min-w-0 items-center overflow-x-auto rounded-full [scrollbar-width:none]" aria-label="Vues">
      {lens && (
        // How the lens moves is up to the theme (it can stretch: see `.view-lens`).
        <span
          aria-hidden
          data-forward={lens.forward}
          className="view-lens absolute top-0 bottom-0 rounded-full"
          style={{ left: lens.left, right: lens.right }}
        />
      )}
      {views.map((v) => {
        const Icon = RENDERER_ICONS[v.renderer] ?? LayoutGrid;
        const active = v.id === activeId;
        return (
          <button
            key={v.id}
            ref={(el) => {
              if (el) refs.current.set(v.id, el);
              else refs.current.delete(v.id);
            }}
            type="button"
            onClick={() => onOpen(v.id)}
            aria-current={active ? 'page' : undefined}
            className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-2 font-medium whitespace-nowrap transition-colors ${
              active ? 'text-wax' : 'text-ink-faint hover:text-ink-muted'
            }`}
          >
            <Icon size={14} /> {v.name}
          </button>
        );
      })}
    </nav>
  );
}
