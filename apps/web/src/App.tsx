import { PowerSyncContext } from '@powersync/react';
import type { PowerSyncDatabase } from '@powersync/web';
import type { PropertyValues, ViewDef, ViewRenderer } from '@alvea/model';
import { Columns3, LayoutGrid, Network, Plus, Table2, Frame } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { ContextPanel } from './components/ContextPanel';
import { Sidebar } from './components/Sidebar';
import { Hexagon } from './components/ui';
import { openDatabase } from './data/db';
import { useDb, useObjectTypes, useObjects, useSpaces, useViews } from './data/hooks';
import { createObject } from './data/repo';
import { spaceKey, useUi } from './state/ui';
import { CanvasView } from './views/canvas/CanvasView';
import { GraphView } from './views/graph/GraphView';
import { KanbanView } from './views/KanbanView';
import { TableView } from './views/TableView';
import { defaultTypeFor } from './views/viewModel';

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

function Splash({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-ink-muted">
      <Hexagon size={40} accent>
        ◆
      </Hexagon>
      {children}
    </div>
  );
}

const RENDERER_ICONS: Partial<Record<ViewRenderer, typeof Table2>> = {
  table: Table2,
  kanban: Columns3,
  canvas: Frame,
  graph: Network,
};

function Workspace() {
  const db = useDb();
  const spaces = useSpaces();
  const types = useObjectTypes();
  const spaceId = useUi((s) => s.spaceId);
  const viewBySpace = useUi((s) => s.viewBySpace);
  const openView = useUi((s) => s.openView);
  const select = useUi((s) => s.select);

  // A remembered space may no longer exist (other device, reset): fall back to Home.
  const space = spaces.find((s) => s.id === spaceId) ?? null;
  const currentSpaceId = space?.id ?? null;

  const views = useViews(currentSpaceId);
  const objects = useObjects(currentSpaceId);
  const view: ViewDef | undefined = views.find((v) => v.id === viewBySpace[spaceKey(currentSpaceId)]) ?? views[0];
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);

  /** New objects go to the current space; from Home, to the first group space. */
  const create = async (properties: PropertyValues = {}, typeKey?: string) => {
    const target = space ?? spaces.find((s) => s.kind === 'group') ?? spaces[0];
    // Views over every type (canvas, graph) create tasks; typed views create their type.
    const type = typeKey ? types.byKey.get(typeKey) : view ? defaultTypeFor(view, types) : types.byKey.get('task');
    if (!target || !type) return undefined;
    const id = await createObject(db, { spaceId: target.id, type, title: '', properties });
    select(id);
    return id;
  };

  const viewProps = view && {
    view,
    objects,
    types,
    spaces: spaceMap,
    showSpace: currentSpaceId === null,
  };

  return (
    <div className="flex h-full">
      <Sidebar spaces={spaces} />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-line px-4 pt-3">
          <div className="flex items-center gap-2 pb-2.5">
            <Hexagon size={22} active>
              {space ? space.icon : '◆'}
            </Hexagon>
            <h1 className="text-[15px] font-semibold">{space ? space.name : 'Accueil'}</h1>
          </div>

          <nav className="ml-4 flex items-end gap-1 self-end" aria-label="Vues">
            {views.map((v) => {
              const Icon = RENDERER_ICONS[v.renderer] ?? LayoutGrid;
              const active = v.id === view?.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => openView(currentSpaceId, v.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`-mb-px flex items-center gap-1.5 border-b-2 px-2.5 pb-2.5 ${
                    active ? 'border-amber text-ink' : 'border-transparent text-ink-faint hover:text-ink-muted'
                  }`}
                >
                  <Icon size={13} /> {v.name}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => create()}
            className="mb-2.5 ml-auto inline-flex items-center gap-1.5 rounded-md bg-amber px-2.5 py-1.5 font-medium text-bg hover:bg-amber-strong"
          >
            <Plus size={14} /> Nouvelle tâche
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1">
            {viewProps ? (
              view.renderer === 'kanban' ? (
                <KanbanView key={view.id} {...viewProps} onCreate={(props) => void create(props)} />
              ) : view.renderer === 'canvas' ? (
                <CanvasView key={view.id} {...viewProps} onCreate={(props) => create(props, 'task')} />
              ) : view.renderer === 'graph' ? (
                <GraphView key={view.id} {...viewProps} />
              ) : (
                <TableView key={view.id} {...viewProps} onCreate={() => void create()} />
              )
            ) : (
              <p className="p-6 text-ink-faint">Aucune vue dans cette alvéole.</p>
            )}
          </div>
          <ContextPanel types={types} />
        </div>
      </main>

      <CommandPalette spaces={spaces} types={types} onCreateTask={() => create({}, 'task')} />
    </div>
  );
}
