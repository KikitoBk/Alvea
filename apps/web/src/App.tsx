import { PowerSyncContext } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import { insideOf, kindsIn, seeThrough, withIssues, type AlvObject, type Id, type ViewDef } from '@alvea/model';
import { SlidersHorizontal } from 'lucide-react';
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
import { createRelation, createView } from './data/repo';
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
import { Kinds, ViewBar } from './components/ViewBar';
import { useUndoKeys } from './data/undo';
import { useSharedAddress } from './shared';
import { useTreeFromHestia } from './data/trees';
import { PageView } from './pages/PageView';
import { InstallDialog, PwaToasts } from './pwa';
import { placeKey, settleIn, useUi } from './state/ui';
import { libraryKind, useCreate } from './views/useCreate';
import { ViewBody } from './views/ViewBody';
import { defaultTypeFor } from './views/viewModel';

const AddMedia = lazy(() => import('./components/AddMedia'));
const MediaAccounts = lazy(() => import('./components/MediaAccounts'));
const TypesDialog = lazy(() => import('./components/Types'));
const NewSheet = lazy(() => import('./notebook/NewSheet'));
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
  // Everything one has, from the start: how it all holds together.
  const view: ViewDef | undefined = views.find((v) => v.id === requestedView) ?? (space || door ? undefined : views.find((v) => v.renderer === 'graph')) ?? views[0];
  const viewPending = Boolean(requestedView) && view?.id !== requestedView && views.length > 0 && Date.now() - lastViewRequest.current < 3000;
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  // The same view everywhere, about what there is here (decision 0045).
  const chosenKind = useUi((s) => s.kindByPlace[place] ?? null);
  const there = useMemo(() => withIssues(kindsIn(objects, (o) => types.of(o)), inside ? [...objects, inside] : objects, types.byKey.get('issue')), [objects, types, inside]);
  const seen = useMemo(() => view && seeThrough(view, there, chosenKind), [view, there, chosenKind]);
  /** Going through the alvéoles, rather than in a view or on a page. */
  const comb = !pageId && !overview;

  /** New objects go to the current space; from Home, to the one chosen when creating, else the one last opened. */
  const [homeTarget, setHomeTarget] = useState<Id | null>(null);
  const lastSpaceId = useUi((s) => s.lastSpaceId);
  // In what is shared, or mine: one of these.
  const within = door ? spaces.filter((s) => s.kind === door) : spaces;
  const target = space ?? spaces.find((s) => s.id === homeTarget) ?? within.find((s) => s.id === lastSpaceId) ?? within.find((s) => s.kind === 'group') ?? within[0] ?? spaces[0];
  const adds = overview ? libraryKind(seen?.view, types) : null;
  // Going through one's alvéoles, one makes a page; in a view, what it shows.
  const makes = overview ? seen && defaultTypeFor(seen.view, types) : types.byKey.get('document');
  const create = useCreate({
    view: comb ? undefined : seen?.view,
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

  /** Makes one from a menu, and opens it where it is worked on. */
  const make = async (typeKey: string) => {
    // Named first, then one is in it.
    if (typeKey === 'project') return useUi.getState().setSpaceDialog({ mode: 'create' });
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
  const onAddFiles = () =>
    pickFiles((files) => {
      if (target) void addFiles(files, { spaceId: target.id, attachTo: inside?.id }).then((ids) => ids.length === 1 && select(ids[0]!));
    });
  const viewProps = seen && {
    view: seen.view,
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
            <PlaceScreen types={types} onCreate={create} onMake={(key) => void make(key)} onFiles={onAddFiles} />
          ) : viewProps ? (
            <div className="flex h-full flex-col">
              <Kinds
                kinds={seen.kinds}
                chosen={seen.kind?.key ?? null}
                all={view?.renderer !== 'kanban'}
                onChoose={(kind) => useUi.getState().setKind(place, kind)}
                className={spatial ? 'absolute top-[80px] right-[132px] left-[132px] z-10 max-md:right-0 max-md:left-4' : 'mb-3 shrink-0 px-1'}
              />
              <div className="min-h-0 flex-1">
                <ViewBody key={place} {...viewProps} spaceId={target?.id ?? null} onCreate={create} />
              </div>
            </div>
          ) : null}
        </Suspense>
        </Crash>
      </main>

      <CombDock view={overview ? view : undefined} />

      {/* Lens bar: one floating capsule for views, count and the main action. */}
      <header className="liquid fixed top-4 left-1/2 z-20 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-full p-1.5 max-sm:gap-1">
        <AppMenu space={space} name={here.name} />
        <span className="mr-1 h-5 w-px shrink-0 bg-ink/15 max-sm:hidden" aria-hidden />
        <ViewBar views={views} openId={overview ? (view?.id ?? null) : null} onCells={() => setOverview(false)} onOpen={(id) => openView(currentSpaceId, id)} />
        {overview && view && (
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
          comb={comb}
          onView={async () => {
            openView(currentSpaceId, await createView(db, currentSpaceId, { name: 'Nouvelle vue', renderer: 'table', query: {}, config: inside ? { place: inside.id } : {} }));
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
        views={views}
        onView={(id) => openView(currentSpaceId, id)}
        onAddFiles={onAddFiles}
      />
      {/* A view just created is opened before it is read back: wait for it, so settings never edit the previous one. */}
      {settingsOpen && overview && view && !viewPending && (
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
