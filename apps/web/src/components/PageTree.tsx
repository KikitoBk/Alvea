import { DndContext, DragOverlay, MouseSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent, type Modifier } from '@dnd-kit/core';
import { PLACE_TYPE, canHold, isPage, isPlace, sortPages, type AlvObject, type Id, type PageNode, type Space } from '@alvea/model';
import { ChevronRight, CornerLeftUp, Ellipsis, FilePlus, FolderInput, ListTree, PencilLine, Plus, Trash as TrashIcon, X } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { useDb, useSpaces, type TypeIndex } from '../data/hooks';
import { childPages, newPage, pathOf, putPage, usePageTree, usePages, type Pages } from '../data/pages';
import { patchObject } from '../data/repo';
import { openThere } from '../data/places';
import { release, take } from '../state/carry';
import { useUi } from '../state/ui';
import { useLetGo } from './Carry';
import { Dialog } from './Dialog';
import { Menu, MenuItem } from './Menu';
import { trash } from './Trash';
import { Hexagon, TypeIcon, typeColor } from './ui';

/** Pages in pages (decision 0036), seen: the tree, the way to a page, what is under it, and where to put it. */

// Which branches are open: of this device, like the rest of the navigation.
const OPEN_KEY = 'alvea.pages.open';
const useBranches = create<Record<Id, boolean>>(() => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') as Record<Id, boolean>;
  } catch {
    return {};
  }
});
function toggle(id: Id, open: boolean) {
  useBranches.setState({ [id]: open });
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify(useBranches.getState()));
  } catch {
    // It opens as it did, next time.
  }
}

interface TreeState {
  types: TypeIndex;
  current: Id | null;
  isOpen(node: PageNode, depth: number): boolean;
  open(object: AlvObject): void;
  add(parent: AlvObject): void;
  pages: Pages;
  spaces: ReadonlyMap<Id, Space>;
}
const Tree = createContext<TreeState | null>(null);
const useTree = () => useContext(Tree)!;

/** A row is as wide as the tree: what one carries is its name, by the pointer. */
const underPointer: Modifier = ({ activatorEvent, draggingNodeRect: r, transform }) =>
  activatorEvent instanceof MouseEvent && r ? { ...transform, x: transform.x + activatorEvent.clientX - r.left + 10, y: transform.y + activatorEvent.clientY - r.top + 6 } : transform;

const top = (spaceId: Id) => `top:${spaceId}`;

/** The tree of one alvéole, or of each of them. */
export function PageTree({ spaceId, types, current = null, wanted, root = null, onOpened }: { spaceId: Id | null; /** Only what is in this alvéole. */ root?: Id | null; types: TypeIndex; current?: Id | null; wanted?: (o: AlvObject) => boolean; onOpened?: () => void }) {
  const db = useDb();
  const spaces = useSpaces();
  const pages = usePages();
  const whole = usePageTree(spaceId, wanted);
  const roots = useMemo(() => (root ? (nodeOf(whole, root)?.children ?? []) : whole), [whole, root]);
  const openPage = useUi((s) => s.openPage);
  const opened = useBranches();
  const [dragged, setDragged] = useState<Id | null>(null);
  // A finger scrolls: there, a page is moved from its menu.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  /** The way to the page one is on is open. */
  const way = useMemo(() => new Set(current ? pathOf(pages, current).map((o) => o.id) : []), [pages, current]);

  const go = (id: Id, space: Id) => {
    openPage(id, spaceId === null && useUi.getState().spaceId === null ? undefined : space);
    onOpened?.();
  };
  const add = async (space: Id, parent: AlvObject | null) => {
    const id = await newPage(db, types, { spaceId: space, parentId: parent?.id ?? root });
    if (parent) toggle(parent.id, true);
    if (id) go(id, space);
  };
  const state: TreeState = {
    types,
    current,
    pages,
    spaces: spaceMap,
    isOpen: (node, depth) => opened[node.object.id] ?? (depth === 0 || way.has(node.object.id)),
    open: (o) => {
      if (!isPlace(o)) return go(o.id, o.spaceId);
      useUi.getState().enter(o);
      onOpened?.();
    },
    add: (parent) => void add(parent.spaceId, parent),
  };

  const letGo = useLetGo();
  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    const id = String(active.id);
    setDragged(id);
    take({ id, name: pages.index.get(id)?.title ?? '' }, activatorEvent);
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    if (letGo()) return;
    const id = String(active.id);
    const target = over ? String(over.id) : null;
    if (!target) return;
    const space = spaces.find((s) => target === top(s.id));
    const parent = space ? null : pages.index.get(target);
    const to = space ?? (parent && spaceMap.get(parent.spaceId));
    if (!to || (parent && !canHold(parent.id, id, pages.parents))) return;
    if (parent) toggle(parent.id, true);
    void putPage(db, pages, id, { parentId: parent?.id ?? root, space: to });
  };

  const shown = spaceId === null ? spaces.filter((s) => roots.some((r) => r.object.spaceId === s.id)) : spaces.filter((s) => s.id === spaceId);
  const held = dragged ? pages.index.get(dragged) : undefined;
  return (
    <Tree.Provider value={state}>
      <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => (setDragged(null), void release())}>
        {shown.map((space) => {
          const mine = spaceId === null ? roots.filter((r) => r.object.spaceId === space.id) : roots;
          return (
            <section key={space.id} className="mb-5 last:mb-0">
              {spaceId === null && (
                <h3 className="mb-1 flex items-center gap-2 px-2 text-[13px] font-semibold text-ink-muted">
                  <Hexagon size={18}>{space.icon}</Hexagon> {space.name}
                </h3>
              )}
              {mine.length > 0 && (
                <ul role="tree" aria-label={spaceId === null ? `Documents de ${space.name}` : 'Documents'}>
                  {mine.map((node) => (
                    <Branch key={node.object.id} node={node} depth={0} />
                  ))}
                </ul>
              )}
              <TopZone id={top(space.id)} active={dragged !== null && ((pages.parents.get(dragged) ?? null) !== root || held?.spaceId !== space.id)}>
                <button type="button" onClick={() => void add(space.id, null)} className="mt-0.5 flex h-9 w-full items-center gap-2 rounded-xl px-2.5 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted">
                  <Plus size={15} /> Nouveau document
                </button>
              </TopZone>
            </section>
          );
        })}
        {createPortal(
          <DragOverlay className="in-hand" dropAnimation={null} modifiers={[underPointer]}>
            {held && (
              <span className="glass-strong flex w-max max-w-64 items-center gap-2 rounded-xl px-3 py-1.5 font-medium">
                <TypeIcon name={types.of(held)?.icon ?? 'box'} size={15} />
                <span className="truncate">{held.title || 'Sans titre'}</span>
              </span>
            )}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
    </Tree.Provider>
  );
}

function nodeOf(nodes: readonly PageNode[], id: Id): PageNode | undefined {
  for (const n of nodes) {
    const found = n.object.id === id ? n : nodeOf(n.children, id);
    if (found) return found;
  }
  return undefined;
}

/** Where a page let go leaves the one it is in. */
function TopZone({ id, active, children }: { id: string; active: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !active });
  return (
    <div ref={setNodeRef} data-testid="page-top" className={active ? `is-drop-zone rounded-xl border border-dashed ${isOver ? 'is-drop border-amber bg-amber/10' : 'border-ink/20'}` : ''}>
      {active ? <p className="flex h-9 items-center gap-2 px-2.5 text-ink-muted"><CornerLeftUp size={15} /> Mettre tout en haut</p> : children}
    </div>
  );
}

const TOOL = 'grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-ink/[0.08] hover:text-ink';

function Branch({ node, depth }: { node: PageNode; depth: number }) {
  const { types, current, isOpen, open, add, pages } = useTree();
  const { object, children } = node;
  const db = useDb();
  const type = types.of(object);
  const expanded = children.length > 0 && isOpen(node, depth);
  // An alvéole is there for the pages it holds: it is not moved from here.
  const page = isPage(object);
  const drag = useDraggable({ id: object.id, disabled: !page });
  const drop = useDroppable({ id: object.id, disabled: drag.isDragging });
  const parentId = pages.parents.get(object.id) ?? null;
  const parent = parentId ? pages.index.get(parentId) : undefined;
  return (
    <li role="treeitem" aria-expanded={children.length > 0 ? expanded : undefined} aria-selected={object.id === current} aria-label={object.title || 'Sans titre'}>
      <div
        ref={drop.setNodeRef}
        data-testid="page-row"
        data-object={object.id}
        className={`group/row flex h-10 items-center gap-0.5 rounded-xl pr-1 transition-colors ${object.id === current ? 'ui-active' : 'hover:bg-ink/[0.06]'} ${drop.isOver ? 'is-drop bg-amber/15 ring-2 ring-amber ring-inset' : ''} ${drag.isDragging ? 'opacity-45' : ''}`}
        style={{ paddingLeft: 2 + Math.min(depth, 8) * 18 }}
      >
        {children.length > 0 ? (
          <button type="button" aria-label={expanded ? 'Replier' : 'Déplier'} onClick={() => toggle(object.id, !expanded)} className="grid size-7 shrink-0 place-items-center rounded-lg opacity-70 hover:bg-ink/[0.08] hover:opacity-100">
            <ChevronRight size={15} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
          </button>
        ) : (
          <span className="w-7 shrink-0" />
        )}
        <button ref={drag.setNodeRef} {...drag.listeners} type="button" onClick={() => open(object)} className="flex h-full min-w-0 flex-1 items-center gap-2 text-left">
          <span className="shrink-0" style={object.id === current ? undefined : { color: typeColor(type) }}>
            <TypeIcon name={type?.icon ?? 'box'} size={16} />
          </span>
          <span className={`truncate ${object.title ? 'font-medium' : 'opacity-60'}`}>{object.title || 'Sans titre'}</span>
          {object.properties.draft === true && <span className="shrink-0 rounded-full bg-ink/10 px-2 py-px text-[12px] opacity-80">Brouillon</span>}
        </button>
        <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100">
          <button type="button" aria-label={`Ajouter une page dans ${object.title || 'Sans titre'}`} title="Ajouter une page dedans" onClick={() => add(object)} className={TOOL}>
            <Plus size={16} />
          </button>
          {page && (
            <Menu label={`Actions sur ${object.title || 'Sans titre'}`} align="right" width={250} buttonClass={TOOL} button={() => <Ellipsis size={16} />}>
              {(close) => {
                const run = (what: () => void) => () => {
                  close();
                  what();
                };
                return (
                  <>
                    <MenuItem icon={<FilePlus size={16} />} onClick={run(() => add(object))}>
                      Nouvelle sous-page
                    </MenuItem>
                    <MenuItem icon={<FolderInput size={16} />} onClick={run(() => useUi.getState().setMovingPage(object.id))}>
                      Ranger dans…
                    </MenuItem>
                    {type?.properties.some((d) => d.key === 'draft') && (
                      <MenuItem icon={<PencilLine size={16} />} onClick={run(() => void patchObject(db, object.id, { properties: { draft: object.properties.draft === true ? null : true } }, type))}>
                        {object.properties.draft === true ? 'Ce n’est plus un brouillon' : 'Marquer comme brouillon'}
                      </MenuItem>
                    )}
                    {parent && (
                      <MenuItem icon={<CornerLeftUp size={16} />} onClick={run(() => void putPage(db, pages, object.id, { parentId: parents(pages, parent.id), space: { id: object.spaceId, name: '' } }))}>
                        Sortir de {parent.title ? `«\u00a0${parent.title}\u00a0»` : 'cette page'}
                      </MenuItem>
                    )}
                    <MenuItem icon={<TrashIcon size={16} />} onClick={run(() => void trash(db, object))}>
                      Mettre à la corbeille
                    </MenuItem>
                  </>
                );
              }}
            </Menu>
          )}
        </span>
      </div>
      {expanded && (
        <ul role="group">
          {children.map((child) => (
            <Branch key={child.object.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}
const parents = (pages: Pages, id: Id): Id | null => pages.parents.get(id) ?? null;

/** The tree beside a page, called from it. */
export function PagesButton({ object, types }: { object: AlvObject; types: TypeIndex }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-9 shrink-0 items-center gap-2 rounded-full px-3 text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
        <ListTree size={16} /> <span className="max-sm:sr-only">Documents</span>
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-40" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
            <aside aria-label="Documents de l’alvéole" className="glass-strong animate-pop absolute top-[88px] bottom-4 left-4 flex w-[360px] max-w-[calc(100vw-32px)] flex-col rounded-[22px] p-3 max-md:top-4">
              <header className="mb-2 flex items-center justify-between pl-2">
                <h2 className="font-display text-[20px] font-bold">Documents</h2>
                <button type="button" aria-label="Fermer" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
                  <X size={18} />
                </button>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <PageTree spaceId={object.spaceId} types={types} current={object.id} onOpened={() => setOpen(false)} />
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </>
  );
}

/** What a page is in, each a way back up. */
export function Crumbs({ object }: { object: AlvObject }) {
  const path = pathOf(usePages(), object.id);
  if (path.length === 0) return null;
  // Deep down, the middle is left out: the alvéole's tree shows it all.
  const shown = path.length > 3 ? [path[0]!, null, ...path.slice(-2)] : path;
  return (
    <nav aria-label="Chemin de la page" className="flex min-w-0 items-center text-[13px]">
      {shown.map((o, i) => (
        <span key={o?.id ?? 'more'} className="flex min-w-0 items-center">
          {i > 0 && <ChevronRight size={13} className="shrink-0 text-ink-faint" aria-hidden />}
          {o ? (
            <button type="button" onClick={() => openThere(o)} className="max-w-44 min-w-0 truncate rounded-lg px-1.5 py-1 text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
              {o.title || 'Sans titre'}
            </button>
          ) : (
            <span className="px-1 text-ink-faint">…</span>
          )}
        </span>
      ))}
    </nav>
  );
}

/** The pages in this one that its text does not place, and a new one. `placed`: those it does. */
export function SubPages({ object, types, placed }: { object: AlvObject; types: TypeIndex; placed: readonly Id[] }) {
  const db = useDb();
  const pages = usePages();
  const openPage = useUi((s) => s.openPage);
  const children = childPages(pages, object.id);
  const rest = sortPages(children.filter((o) => !placed.includes(o.id)), object);
  return (
    <section aria-label="Sous-pages" className="mt-6 px-[54px] max-md:px-[18px]">
      {rest.length > 0 && <h2 className="mb-1.5 text-[13px] font-semibold text-ink-muted">{placed.length > 0 ? 'Autres sous-pages' : 'Sous-pages'}</h2>}
      <ul className="-mx-2">
        {rest.map((o) => (
          <li key={o.id}>
            <PageLink object={o} count={childPages(pages, o.id).length} types={types} onOpen={() => openPage(o.id)} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => void newPage(db, types, { spaceId: object.spaceId, parentId: object.id }).then((id) => id && openPage(id))}
        className="-mx-2 flex h-10 items-center gap-2.5 rounded-xl px-2 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted"
      >
        <FilePlus size={17} /> Nouvelle sous-page
      </button>
    </section>
  );
}

/** A page as a line to open. */
export function PageLink({ object, count, types, onOpen, elsewhere = false }: { object: AlvObject; count: number; types: TypeIndex; onOpen(): void; elsewhere?: boolean }) {
  const type = types.of(object);
  return (
    <button type="button" data-testid="page-link" onClick={onOpen} className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 text-left transition-colors hover:bg-ink/[0.06]">
      <span className="shrink-0" style={{ color: typeColor(type) }}>
        <TypeIcon name={type?.icon ?? 'box'} size={18} />
      </span>
      <span className={`min-w-0 truncate font-medium underline decoration-ink/20 underline-offset-4 ${object.title ? '' : 'opacity-60'}`}>{object.title || 'Sans titre'}</span>
      {object.properties.draft === true && <span className="shrink-0 rounded-full bg-ink/10 px-2 py-px text-[12px] text-ink-muted">Brouillon</span>}
      {elsewhere && <span className="shrink-0 text-[13px] text-ink-faint">rangée ailleurs</span>}
      {count > 0 && <span className="shrink-0 text-[13px] text-ink-faint">{count > 1 ? `${count} pages` : '1 page'}</span>}
    </button>
  );
}

/** Choosing the page another goes in: by its name, wherever it is. */
export function MovePageDialog({ types }: { types: TypeIndex }) {
  const id = useUi((s) => s.movingPageId);
  return id ? <MovePage key={id} id={id} types={types} /> : null;
}

function MovePage({ id, types }: { id: Id; types: TypeIndex }) {
  const db = useDb();
  const pages = usePages();
  const spaces = useSpaces();
  const close = () => useUi.getState().setMovingPage(null);
  const [query, setQuery] = useState('');
  const object = pages.index.get(id);
  const parentId = pages.parents.get(id) ?? null;
  const words = query.trim().toLocaleLowerCase('fr');
  const places = useMemo(() => {
    if (!object) return [];
    const out = [...pages.index.values()]
      .filter((o) => (isPage(o) || o.typeId === PLACE_TYPE) && o.id !== parentId && canHold(o.id, id, pages.parents))
      .map((o) => ({ object: o, path: pathOf(pages, o.id).map((a) => a.title || 'Sans titre') }));
    return out.sort((a, b) => Number(b.object.spaceId === object.spaceId) - Number(a.object.spaceId === object.spaceId) || a.object.title.localeCompare(b.object.title, 'fr', { numeric: true }));
  }, [pages, object, id, parentId]);
  if (!object) return null;
  const found = places.filter((p) => !words || p.object.title.toLocaleLowerCase('fr').includes(words)).slice(0, 60);
  const put = (to: { parentId: Id | null; space: Space }) => {
    close();
    if (to.parentId) toggle(to.parentId, true);
    void putPage(db, pages, id, to);
  };
  const LINE = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-ink/[0.06]';
  return (
    <Dialog title={`Ranger ${object.title ? `«\u00a0${object.title}\u00a0»` : 'cette page'}`} onClose={close}>
      <input autoFocus type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Dans quelle page ?" aria-label="Chercher une page" className="mb-3 h-11 w-full rounded-xl bg-field px-3.5 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber" />
      <ul className="-mx-2 max-h-[50vh] overflow-y-auto" aria-label="Où la ranger">
        {!words &&
          spaces
            .filter((s) => parentId !== null || s.id !== object.spaceId)
            .sort((a, b) => Number(b.id === object.spaceId) - Number(a.id === object.spaceId))
            .map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => put({ parentId: null, space: s })} className={LINE}>
                  <span className="grid w-6 shrink-0 place-items-center">
                    <Hexagon size={20}>{s.icon}</Hexagon>
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">Tout en haut de {s.name}</span>
                </button>
              </li>
            ))}
        {found.map(({ object: o, path }) => {
          const type = types.of(o);
          const space = spaces.find((s) => s.id === o.spaceId);
          return (
            <li key={o.id}>
              <button type="button" disabled={!space} onClick={() => put({ parentId: o.id, space: space! })} className={LINE}>
                <span className="grid w-6 shrink-0 place-items-center" style={{ color: typeColor(type) }}>
                  <TypeIcon name={type?.icon ?? 'box'} size={18} />
                </span>
                <span className="min-w-0 flex-1 py-1.5">
                  <span className="block truncate font-medium">{o.title || 'Sans titre'}</span>
                  <span className="block truncate text-[13px] text-ink-faint">{[space?.name ?? 'Autre alvéole', ...path].join(' › ')}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {words && found.length === 0 && <p className="py-4 text-center text-ink-faint">Aucune page de ce nom.</p>}
    </Dialog>
  );
}
