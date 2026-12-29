import type { AlvObject, Id, PropertyValues, Sort, Space, ViewConfig, ViewDef } from '@alvea/model';
import { lazy } from 'react';
import type { TypeIndex } from '../data/hooks';
import { GraphView } from './graph/GraphView';
import { TableView } from './TableView';

// Home opens on the graph; other views, and their libraries, load when first opened.
const CanvasView = lazy(() => import('./canvas/CanvasView').then((m) => ({ default: m.CanvasView })));
const KanbanView = lazy(() => import('./KanbanView').then((m) => ({ default: m.KanbanView })));
const ListView = lazy(() => import('./ListView').then((m) => ({ default: m.ListView })));
const DashboardView = lazy(() => import('./DashboardView').then((m) => ({ default: m.DashboardView })));
const CalendarView = lazy(() => import('./CalendarView').then((m) => ({ default: m.CalendarView })));
const TimelineView = lazy(() => import('./timeline/TimelineView').then((m) => ({ default: m.TimelineView })));
const MapView = lazy(() => import('../map/MapView'));
const GalleryView = lazy(() => import('./GalleryView').then((m) => ({ default: m.GalleryView })));
const NotebookView = lazy(() => import('../notebook/NotebookView'));
const MenuView = lazy(() => import('../menu/MenuView'));
const PagesView = lazy(() => import('./PagesView').then((m) => ({ default: m.PagesView })));

/** A view, drawn its way: full screen, or in the text of a page. */
export function ViewBody({
  spaceId,
  onCreate,
  onSort,
  onKeep,
  onKind,
  onConfig,
  ...props
}: {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
  /** Where what is made on a canvas goes. */
  spaceId: Id | null;
  /** Sorted by a click on a column of a table. */
  onSort?(sort: Sort[]): void;
  /** Shows those behind a number of the summary. */
  onKeep?(field: string, value: string): void;
  onKind?(typeKey: string): void;
  /** Its settings, set in the view itself. Written on the view as it is kept, never as it is drawn: what one keeps to for a moment would be written with them. */
  onConfig?(config: Partial<ViewConfig>): Promise<void>;
  onCreate(properties?: PropertyValues, typeKey?: string, placeId?: Id, title?: string, id?: Id): Promise<Id | undefined>;
}) {
  const { view } = props;
  switch (view.renderer) {
    case 'kanban':
      return <KanbanView key={view.id} {...props} onCreate={(p, title) => void onCreate(p, undefined, undefined, title)} />;
    case 'canvas':
      return <CanvasView key={view.id} {...props} spaceId={spaceId} onCreate={(p, typeKey, title, id) => onCreate(p, typeKey ?? 'task', view.query.within, title, id)} />;
    case 'graph':
      return <GraphView key={view.id} {...props} />;
    case 'list':
      return <ListView key={view.id} {...props} onCreate={(p, title) => void onCreate(p, undefined, undefined, title)} />;
    case 'calendar':
      return <CalendarView key={view.id} {...props} onCreate={(p, typeKey, title) => void onCreate(p, typeKey, view.query.within, title)} />;
    case 'timeline':
      return <TimelineView key={view.id} {...props} onConfig={onConfig} />;
    case 'map':
      return <MapView key={view.id} {...props} spaceId={spaceId} onConfig={onConfig} onCreate={(p, typeKey) => onCreate(p, typeKey, view.query.within)} />;
    case 'gallery':
      return <GalleryView key={view.id} {...props} onCreate={() => void onCreate()} />;
    case 'dashboard':
      return <DashboardView key={view.id} {...props} onKeep={onKeep} onKind={onKind} />;
    case 'notebook':
      return <NotebookView key={view.id} {...props} spaceId={spaceId} />;
    case 'menu':
      return <MenuView key={view.id} {...props} spaceId={spaceId} />;
    case 'pages':
      return <PagesView key={view.id} {...props} />;
    default:
      return <TableView key={view.id} {...props} onSort={onSort} onCreate={(title) => void onCreate({}, undefined, undefined, title)} />;
  }
}
