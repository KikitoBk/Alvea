import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragStartEvent } from '@dnd-kit/core';
import { KEPT_AT, SHEET, readSheetBlocks, withTags, type AlvObject, type Id, type ViewDef } from '@alvea/model';
import { BookOpen, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDb, type TypeIndex } from '../data/hooks';
import { useHere } from '../data/places';
import { movePage, shelf, useNotebook, usePageLayouts } from '../data/sheets';
import { useLetGo } from '../components/Carry';
import { release, take } from '../state/carry';
import { useUi } from '../state/ui';
import { ExportPdf } from './ExportPdf';
import { TemplateGrid } from './NewSheet';
import { Paper } from './Paper';

/**
 * An alvéole as a notebook (decision 0048): its pages, small, in the order one
 * gave them. A page opens to be read; tags keep only some of them.
 */
export default function NotebookView({ view, objects, types, spaceId }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaceId: Id | null }) {
  const db = useDb();
  const pages = useNotebook(view, objects);
  const { name } = useHere();
  const layouts = usePageLayouts(view);
  const [chosen, setChosen] = useState<string[]>([]);
  const [carried, setCarried] = useState<Id | null>(null);
  const { shown, tags } = useMemo(() => withTags(pages ?? [], chosen), [pages, chosen]);
  const openPage = (id: Id) => {
    shelf.ids = chosen.length > 0 ? new Set(shown.map((p) => p.id)) : null;
    useUi.getState().openPage(id);
  };
  const list = useRef<HTMLUListElement>(null);
  const width = useColumn(list, shown.length);

  const letGo = useLetGo();
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }), useSensor(KeyboardSensor));

  if (!pages) return null;
  const add = () => spaceId && useUi.getState().setSheetDialog({ spaceId, placeId: view.config.place ?? undefined, tags: chosen });
  if (pages.length === 0)
    return (
      <div className="mx-auto h-full max-w-[860px] overflow-y-auto px-1 pb-10" data-testid="notebook-view">
        <h2 className="font-display mt-4 mb-1 text-[28px] font-bold">Commence par une page</h2>
        <p className="mb-6 text-ink-muted">Une recette, un jour de voyage, une image : choisis de quoi partir, tout se déplace ensuite.</p>
        {spaceId && <TemplateGrid request={{ spaceId, placeId: view.config.place ?? undefined }} types={types} />}
      </div>
    );

  const at = (id: Id) => shown.findIndex((p) => p.id === id);
  const drop = (moved: Id, over: Id) => {
    if (moved === over) return;
    // It takes the place of the page it is put on. Some may be hidden by the tags: they stay where they are.
    const later = at(moved) < at(over);
    const rest = pages.filter((p) => p.id !== moved);
    const i = rest.findIndex((p) => p.id === over);
    void movePage(db, view, layouts, pages, moved, later ? over : (rest[i - 1]?.id ?? null));
  };
  const pick = ({ active, activatorEvent }: DragStartEvent) => {
    const id = String(active.id);
    setCarried(id);
    take({ id, name: pages.find((p) => p.id === id)?.title || 'Page' }, activatorEvent);
  };
  const held = carried ? pages.find((p) => p.id === carried) : undefined;

  return (
    <div className="mx-auto flex h-full max-w-[1240px] flex-col" data-testid="notebook-view">
      <div className="mb-4 flex shrink-0 items-center gap-2 px-1">
        <button type="button" onClick={() => shown[0] && openPage(shown[0].id)} className="btn-amber flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 font-semibold">
          <BookOpen size={17} /> Lire
        </button>
        {tags.length > 0 && (
          <div role="group" aria-label="Tags" className="flex min-w-0 gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]">
            <Chip on={chosen.length === 0} onClick={() => setChosen([])}>
              Tout
            </Chip>
            {tags.map(({ tag, count }) => (
              <Chip key={tag} on={chosen.includes(tag)} count={count} onClick={() => setChosen((c) => (c.includes(tag) ? c.filter((t) => t !== tag) : [...c, tag]))}>
                {tag}
              </Chip>
            ))}
          </div>
        )}
        <ExportPdf pages={shown} name={[name, ...chosen].join(', ')} />
      </div>
      <DndContext sensors={sensors} onDragStart={pick} onDragCancel={() => (setCarried(null), void release())} onDragEnd={(e) => (setCarried(null), !letGo() && e.over && drop(String(e.active.id), String(e.over.id)))}>
        <ul ref={list} className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(176px,1fr))] content-start gap-x-5 gap-y-6 overflow-y-auto px-1 pt-1 pb-10 max-sm:grid-cols-2 max-sm:gap-x-4">
          {shown.map((p) => (
            <Leaf key={p.id} page={p} number={pages.indexOf(p) + 1} width={width} carried={carried} later={carried !== null && at(carried) < at(p.id)} onOpen={() => openPage(p.id)} />
          ))}
          <li>
            <button type="button" onClick={add} className="sheet-add flex w-full flex-col items-center justify-center gap-2 rounded-[4px] text-ink-muted hover:text-ink" style={{ aspectRatio: SHEET.width / SHEET.height }}>
              <Plus size={24} /> Page
            </button>
          </li>
        </ul>
        {createPortal(<DragOverlay className="in-hand" dropAnimation={{ duration: 160 }}>{held && <Sheet page={held} width={width} className="rotate-2 shadow-2xl" />}</DragOverlay>, document.body)}
      </DndContext>
    </div>
  );
}

function Chip({ on, count, onClick, children }: { on: boolean; count?: number; onClick(): void; children: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label={children} onClick={onClick} className={`glass-lite shrink-0 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${on ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
      {children}
      {count !== undefined && <span className="ml-1.5 tabular-nums opacity-60">{count}</span>}
    </button>
  );
}

/** How wide a page of the grid is. */
function useColumn(list: React.RefObject<HTMLUListElement | null>, count: number): number {
  const [width, setWidth] = useState(150);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const read = () => el.firstElementChild && setWidth(el.firstElementChild.clientWidth);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, [list, count]);
  return width;
}

function Sheet({ page, width, className = '' }: { page: AlvObject; width: number; className?: string }) {
  const sheet = useMemo(() => readSheetBlocks(page.content), [page.content]);
  return (
    <div className={`sheet-lying ${className}`} inert>
      <Paper sheet={sheet} title={page.title} spaceId={page.spaceId} kept={page.properties[KEPT_AT]} width={width} small />
    </div>
  );
}

function Leaf({ page, number, width, carried, later, onOpen }: { page: AlvObject; number: number; width: number; carried: Id | null; later: boolean; onOpen(): void }) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: page.id });
  const { setNodeRef: setDrop, isOver } = useDroppable({ id: page.id });
  const mine = carried === page.id;
  return (
    <li ref={setDrop} data-object={page.id} className="relative self-start" style={{ contentVisibility: 'auto', containIntrinsicSize: `${width}px ${Math.round((width * SHEET.height) / SHEET.width) + 48}px` }} data-testid="leaf">
      {isOver && !mine && <span aria-hidden className={`sheet-drop absolute top-0 z-10 w-[3px] rounded-full ${later ? '-right-[11px]' : '-left-[11px]'}`} style={{ height: (width * SHEET.height) / SHEET.width }} />}
      <button ref={setNodeRef} {...listeners} {...attributes} type="button" onClick={onOpen} aria-label={`Page ${number}, ${page.title || 'sans titre'}`} className={`block w-full touch-manipulation text-left transition-opacity ${mine ? 'opacity-25' : ''}`}>
        <Sheet page={page} width={width} />
        <span className="mt-2 flex items-baseline gap-2 px-0.5">
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{page.title || 'Sans titre'}</span>
          <span className="text-[12.5px] text-ink-faint tabular-nums">{number}</span>
        </span>
      </button>
    </li>
  );
}
