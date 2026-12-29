import { PowerSyncContext } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import { asFilters, CELLS, START, chosenForm, filterDefs, fitChosen, insideOf, seeThrough, tabOf, tabsFor, withForm, type Id, type ViewDef } from '@alvea/model';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountDialog, SyncBadge } from './components/Account';
import { AppMenu } from './components/AppMenu';
import { CreateMenu } from './components/CreateMenu';
import { CommandPalette } from './components/CommandPalette';
import { SpaceDialog, useInviteFromLink } from './components/Spaces';
import { useGitHubAutoRefresh, useGitHubSender, useIssueColumns } from './components/GitHub';
import { IssuesDialog } from './components/Issues';
import { useShareMyGitHub } from './components/GitHubAccess';
import { FileDrop, pickFiles, useAddFiles } from './components/Files';
import { useGitHubReturn } from './components/GitHubProjects';
import { ContextPanel } from './components/ContextPanel';
import { Arrive } from './components/Comb';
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
import { useAgenda, useAgendaSync } from './data/agenda';
import { useMediaAccounts, useMediaAccountSync } from './data/mediaAccounts';
import { createRelation, createView, setTab, updateView } from './data/repo';
import { HereContext, useWhere } from './data/places';
import { useNoticeKeeper, useOpenFromNotice } from './data/notices';
import { holdsAt, kindsAt, ownHoldsAt, useOpening, usePlaced } from './data/tabs';
import { useAgendaSender, usePushKeeper } from './data/push';
import { useReleaseKeeper } from './data/releases';
import { NoticeBell, NoticeToast } from './components/Notices';
import { ActToast } from './components/ActToast';
import { CarryTray } from './components/Carry';
import { CarryPlaces, MovePlaceDialog } from './components/MovePlace';
import { ObjectMenu } from './components/ObjectMenu';
import { MovePageDialog } from './components/PageTree';
import { PlaceScreen } from './components/Places';
import { TrashDialog } from './components/Trash';
import { ViewBar } from './components/ViewBar';
import { useUndoKeys } from './data/undo';
import { useSharedAddress } from './shared';
import { useTreeFromHestia } from './data/trees';
import { PageView } from './pages/PageView';
import { InstallDialog, PwaToasts } from './pwa';
import { useCanvasInk } from './state/ink';
import { PUT_ON_MAP, useMapUi } from './map/state';
import { placeKey, settleIn, useUi } from './state/ui';
import { libraryKind, useCreate } from './views/useCreate';
import { FilterBar } from './views/FilterBar';
import { ViewBody } from './views/ViewBody';
import { defaultTypeFor, viewTypes } from './views/viewModel';

const AddMedia = lazy(() => import('./components/AddMedia'));
const MediaAccounts = lazy(() => import('./components/MediaAccounts'));
const TypesDialog = lazy(() => import('./components/Types'));
const NewSheet = lazy(() => import('./notebook/NewSheet'));
const MealDialog = lazy(() => import('./menu/MealDialog'));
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
  const here = useWhere(spaces, allTypes);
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
  useIssueColumns();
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
  useAgendaSync();
  useSharedAddress();
  useTreeFromHestia(db, spaces, allTypes);
  const addDialog = useUi((s) => s.addDialog);
  const issuesDialog = useUi((s) => s.issuesDialog);
  const sheetDialog = useUi((s) => s.sheetDialog);
  const mealDialog = useUi((s) => s.mealDialog);
  const typeDialog = useUi((s) => s.typeDialog);
  const accountsOpen = useUi((s) => s.accountsOpen);
  const accountsReturned = useMediaAccounts((s) => s.returned);
  const agendaReturned = useAgenda((s) => s.returned);
  const backupOpen = useUi((s) => s.backupOpen);
  const readingId = useUi((s) => s.readingId);
  const addFiles = useAddFiles();
  const place = placeKey({ spaceId: currentSpaceId, door, insideId: inside?.id ?? null });
  const requestedView = viewBySpace[place];
  const views = useViews(currentSpaceId, inside?.id ?? null, requestedView);
  // Taken out of everything: from one canvas to the next, what is in the first is never laid out on the second.
  const ofSpace = useMemo(() => (currentSpaceId ? everything.filter((o) => o.spaceId === currentSpaceId) : everything), [everything, currentSpaceId]);
  // An alvéole shows all it holds, that of the alvéoles in it too.
  const objects = useMemo(() => {
    if (inside) {
      const held = insideOf(here.places, inside.id);
      return ofSpace.filter((o) => held.has(o.id));
    }
    if (!door) return ofSpace;
    const mine = new Set(spaces.filter((s) => s.kind === door).map((s) => s.id));
    return ofSpace.filter((o) => mine.has(o.spaceId));
  }, [ofSpace, inside, door, spaces, here.places]);
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  // The same view everywhere, about what there is here (decision 0045).
  const chosenKind = useUi((s) => s.kindByPlace[place] ?? null);
  // What it is said to be for (decision 0052), even with nothing of it yet.
  const said = useMemo(() => (currentSpaceId ? chosenForm(views) : undefined), [currentSpaceId, views]);
  const there = useMemo(() => withForm(kindsAt(objects, inside, types), said, (key) => types.byKey.get(key)), [objects, types, inside, said]);
  // Its tabs follow from what is in it, and how it opens too (decision 0049).
  const placed = usePlaced();
  const holds = useMemo(() => ownHoldsAt(here, { spaceId: currentSpaceId, door, insideId: inside?.id ?? null }, types), [here, currentSpaceId, door, inside, types]);
  const within = useMemo(() => holdsAt(here, { spaceId: currentSpaceId, door, insideId: inside?.id ?? null }, types), [here, currentSpaceId, door, inside, types]);
  const opens = useOpening(place, views, holds, said);
  const way = (renderer: ViewDef['renderer']) => views.find((v) => v.config.way && v.renderer === renderer)!;
  const asked = !overview ? undefined : requestedView === CELLS ? (holds.cells ? CELLS : undefined) : views.find((v) => v.id === requestedView)?.id;
  const isThrough = opens === CELLS || opens === START;
  // Everything one has, from the start: how it all holds together. And what was asked for may be gone, or on its way.
  const at = asked ?? (!overview || !isThrough ? opens : way(space || door ? 'list' : 'graph').id);
  const view: ViewDef | undefined = views.find((v) => v.id === at);
  const tabs = useMemo(() => tabsFor(views, holds, placed, view?.id, said, within), [views, holds, placed, view?.id, said, within]);
  const viewPending = overview && Boolean(requestedView) && at !== requestedView && Date.now() - lastViewRequest.current < 3000;
  const seen = useMemo(() => view && seeThrough(view, there, chosenKind), [view, there, chosenKind]);
  // What one keeps to there (decision 0053), as filters of the view that are not written.
  const kept = useUi((s) => s.keptByPlace[place]);
  const { drawn, chosen } = useMemo(() => {
    if (!seen) return { drawn: undefined, chosen: {} };
    const defs = filterDefs(viewTypes(seen.view, types));
    const chosen = seen.view.renderer === 'notebook' || seen.view.renderer === 'pages' || seen.view.renderer === 'menu' ? {} : fitChosen(kept, defs);
    const filters = asFilters(chosen, defs);
    return { drawn: filters.length > 0 ? { ...seen.view, query: { ...seen.view.query, filters: [...(seen.view.query.filters ?? []), ...filters] } } : seen.view, chosen };
  }, [seen, kept, types]);
  /** Going through the alvéoles, rather than in a view or on a page. */
  const comb = !pageId && !view;

  /** New objects go to the current space; from Home, to the one chosen when creating, else the one last opened. */
  const [homeTarget, setHomeTarget] = useState<Id | null>(null);
  const lastSpaceId = useUi((s) => s.lastSpaceId);
  // In what is shared, or mine: one of these.
  const near = door ? spaces.filter((s) => s.kind === door) : spaces;
  const target = space ?? spaces.find((s) => s.id === homeTarget) ?? near.find((s) => s.id === lastSpaceId) ?? near.find((s) => s.kind === 'group') ?? near[0] ?? spaces[0];
  // In a view, what it shows; going through, what the alvéole is for.
  const form = space ? here.form(inside?.id ?? space.id) : null;
  const adds = view ? libraryKind(seen?.view, types) : form?.makes === 'media_item' ? undefined : null;
  const makes = view ? seen && defaultTypeFor(seen.view, types) : form?.makes ? types.byKey.get(form.makes) : undefined;
  const create = useCreate({
    view: drawn,
    types,
    allTypes,
    spaceId: target?.id,
    insideId: inside?.id,
    files: () => onAddFiles(),
    made: (id, typeKey) => {
      // A note is written where it is, a design where one draws.
      if (typeKey !== 'note' && typeKey !== 'drawing') select(id);
      if (typeKey === 'design') openDesign({ id, mode: 'edit' });
    },
  });

  /** Makes one from a menu, and opens it where it is worked on. */
  const make = async (typeKey: string) => {
    // Named first, then one is in it.
    if (typeKey === 'project') return useUi.getState().setSpaceDialog({ mode: 'create' });
    // Drawn where one is on a canvas: this one, or the one every alvéole has.
    if (typeKey === 'drawing') {
      useCanvasInk.setState({ asked: true });
      if (pageId || view?.renderer !== 'canvas') openView(currentSpaceId, way('canvas').id);
      return;
    }
    // On a map it goes where one touches it.
    if (view?.renderer === 'map' && !pageId && (PUT_ON_MAP.has(typeKey) || types.byKey.get(typeKey)?.spaceId)) return useMapUi.setState({ adding: typeKey });
    const id = await create({}, typeKey);
    if (!id) return;
    if (typeKey === 'document' || typeKey === 'diagram' || typeKey === 'family_tree') openPage(id);
    // On a canvas a note is written in place; from a menu, in its panel.
    else if (typeKey === 'note') select(id);
  };
  const createFromView = async () => {
    if (!view) return adds !== null ? useUi.getState().setAddDialog({ spaceId: target?.id, placeId: inside?.id }) : makes && make(makes.key);
    if (view.renderer === 'map' && makes) return make(makes.key);
    const id = await create();
    if (id && (makes?.key === 'document' || makes?.key === 'diagram' || makes?.key === 'family_tree')) openPage(id);
  };
  const onGddTemplate = async () => {
    const id = target && (await newGddTemplate(target.id));
    if (id) openPage(id);
    if (id && inside) await createRelation(db, id, inside.id, 'relation.belongs_to');
  };
  const onAddFiles = () =>
    pickFiles((files) => {
      if (target) void addFiles(files, { spaceId: target.id, attachTo: inside?.id }).then((ids) => ids.length === 1 && select(ids[0]!));
    });
  /** Those behind a number: the list, kept to them. */
  const openList = () => {
    const list = views.find((v) => v.config.way && v.renderer === 'list');
    if (list) openView(currentSpaceId, list.id);
  };
  const viewProps = drawn && {
    view: drawn,
    objects,
    types,
    spaces: spaceMap,
    showSpace: currentSpaceId === null,
  };

  const panelOpen = useUi((s) => s.selectedId !== null);
  const spatial = !pageId && (view?.renderer === 'graph' || view?.renderer === 'canvas' || view?.renderer === 'timeline' || view?.renderer === 'map');
  const addView = async () => {
    openView(currentSpaceId, await createView(db, currentSpaceId, { name: 'Nouvelle vue', renderer: 'table', query: {}, config: inside ? { place: inside.id } : {} }));
    setSettingsOpen(true);
  };
  /** A tab one adds is opened; the one that is open and goes leaves the alvéole as it opens. */
  const onTab = async (tab: ViewDef, on: boolean) => {
    if (on) openView(currentSpaceId, tab.id);
    else setOverview(false);
    await setTab(db, tab, on, tabOf(tab, on, holds, placed, said));
  };

  return (
    <HereContext.Provider value={here}>
    <CarryPlaces>
    <CarryTray comb={comb} />
    <ObjectMenu types={allTypes} />
    <div className="relative h-full overflow-hidden">
      <Ambient />
      <LiquidLens />
      {/* The open alvéole's name, cast huge behind the work; keyed so it re-enters on change. */}
      {(comb || pageId || (view?.renderer !== 'timeline' && view?.renderer !== 'map')) && ( // There, the name of the period is in its place, or the map covers it.
        <div key={place} className="space-title" data-behind={comb ? undefined : ''} aria-hidden>
          {here.name}
        </div>
      )}

      {/* Full-bleed stage: the view sits directly on the light, the chrome floats over it. */}
      <main
        className={`absolute inset-0 z-10 transition-[padding-right] duration-300 ${
          spatial ? '' : 'pt-[92px] pb-4 pl-[132px] max-md:pl-4 max-md:pb-[96px]'
        } ${spatial ? '' : panelOpen ? 'xl:pr-[436px]' : 'pr-4'}`}
      >
        {/* Going through, the place says its name itself. */}
        {(!comb || here.path.length === 0) && <h1 className="sr-only">{here.name}</h1>}
        <Crash shows={`${place} ${pageId ?? view?.id ?? ''}`}>
        <Suspense fallback={<p className="p-6 text-ink-faint">Ouverture de la vue…</p>}>
          {pageId ? (
            <PageView key={pageId} id={pageId} types={types} />
          ) : comb ? (
            // What is there is still being read: nothing is said of it yet.
            at === START && !here.read ? null : <PlaceScreen empty={at === START} types={types} onCreate={create} onMake={(key) => void make(key)} onFiles={onAddFiles} />
          ) : viewProps ? (
            <Stage key={place} lands={!overview && !spatial}>
              <FilterBar view={view!} seen={seen!} drawn={drawn!} chosen={chosen} objects={objects} types={types} place={place} spatial={spatial} onSettings={() => setSettingsOpen(true)} />
              <div className="min-h-0 flex-1">
                <ViewBody {...viewProps} spaceId={target?.id ?? null} onCreate={create} onSort={(sort) => void updateView(db, view!, { query: { ...view!.query, sort } })}
                    onConfig={(config) => updateView(db, view!, { config: { ...view!.config, ...config } })}
                    onKeep={(field, value) => (useUi.getState().keepTo(place, field, [value]), openList())}
                    onKind={(key) => (useUi.getState().setKind(place, seen!.kinds.find((k) => k.type.key === key && !k.media)?.key ?? null), openList())}
                  />
              </div>
            </Stage>
          ) : null}
        </Suspense>
        </Crash>
      </main>

      <CombDock view={view} types={allTypes} />

      {/* Lens bar: one floating capsule for views, count and the main action. */}
      <header className="liquid fixed top-4 left-1/2 z-20 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-full p-1.5 max-sm:gap-1">
        <AppMenu space={space} name={here.name} />
        <span className="mr-1 h-5 w-px shrink-0 bg-ink/15 max-sm:hidden" aria-hidden />
        {/* Nothing there yet, and nothing one put there: there is nothing to look at in one way or another. */}
        {(at !== START || (here.read && tabs.shown.length > 1)) && (
          <ViewBar
            {...tabs}
            name={here.name}
            openId={view?.id ?? null}
            onCells={() => (opens === CELLS ? setOverview(false) : openView(currentSpaceId, CELLS))}
            // The one that is open: out of the page one is on, and nothing else.
            onOpen={(id) => (id === view?.id ? setOverview(overview) : openView(currentSpaceId, id))}
            // Looked at once, or kept: a tab is only added when one says so (decision 0053).
            kept={view === undefined || !view.config.way || view.renderer === 'list' ? null : !tabs.more.includes(view)}
            onKeep={(on) => view && void onTab(view, on)}
            onNew={() => void addView()}
            onSettings={() => setSettingsOpen(true)}
          />
        )}
        <SyncBadge />
        <NoticeBell objects={everything} types={allTypes} />
        <CreateMenu
          types={allTypes.in(target?.id ?? null)}
          spaces={spaces}
          target={target}
          onTarget={space ? undefined : setHomeTarget}
          main={adds !== null ? null : makes}
          onMain={() => void createFromView()}
          onCreate={(key) => void make(key)}
          onFiles={onAddFiles}
        />
      </header>

      <ContextPanel types={types} />
      <CommandPalette
        spaces={spaces}
        types={types}
        onCreate={(key) => void make(key)}
        onCreateGddTemplate={() => void onGddTemplate()}
        views={views}
        onView={(id) => openView(currentSpaceId, id)}
        onAddFiles={onAddFiles}
      />
      {/* A view just created is opened before it is read back: wait for it, so settings never edit the previous one. */}
      {settingsOpen && view && !viewPending && (
        <Suspense fallback={null}>
          <ViewSettings key={view.id} view={view} about={seen?.view} views={views} types={types} onClose={() => setSettingsOpen(false)} />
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
        {issuesDialog && <IssuesDialog request={issuesDialog} />}
        {sheetDialog && <NewSheet request={sheetDialog} types={allTypes} />}
        {mealDialog && <MealDialog request={mealDialog} types={allTypes} />}
        {addDialog && <AddMedia request={addDialog} defaultSpaceId={target?.id ?? null} />}
        {(accountsOpen || accountsReturned || agendaReturned) && <MediaAccounts defaultSpaceId={target?.id ?? null} />}
        <Designs types={types} />
        {backupOpen && <BackupDialog />}
        {readingId && <EpubReader key={readingId} id={readingId} />}
      </Suspense>
    </div>
    </CarryPlaces>
    </HereContext.Provider>
  );
}

/** What a view is drawn on. When it is how the alvéole opens, it opens as one does, from the cell one clicked. */
function Stage({ lands, children }: { lands: boolean; children: React.ReactNode }) {
  // As it was when one came: a tab one clicks changes nothing to it.
  const [opens] = useState(lands);
  if (opens) return <Arrive className="flex h-full flex-col">{children}</Arrive>;
  return <div className="flex h-full flex-col">{children}</div>;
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
