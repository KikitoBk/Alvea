import type { ViewRenderer } from '@alvea/model';
import { CalendarDays, ChartNoAxesGantt, Columns3, Frame, GalleryVerticalEnd, LayoutDashboard, List, ListTree, MapPinned, Network, NotebookText, Table2, Utensils } from 'lucide-react';

/** One icon per way of looking at data: tabs, settings. */
export const RENDERER_ICONS: Record<ViewRenderer, typeof Table2> = {
  table: Table2,
  list: List,
  kanban: Columns3,
  canvas: Frame,
  graph: Network,
  dashboard: LayoutDashboard,
  calendar: CalendarDays,
  timeline: ChartNoAxesGantt,
  map: MapPinned,
  gallery: GalleryVerticalEnd,
  pages: ListTree,
  notebook: NotebookText,
  menu: Utensils,
};
