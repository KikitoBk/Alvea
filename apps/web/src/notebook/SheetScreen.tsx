import type { AlvObject, Id } from '@alvea/model';
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Expand, PencilLine, Redo2, Shrink, Tag, Undo2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDb, useObject, type TypeIndex } from '../data/hooks';
import { patchObject } from '../data/repo';
import { shelf, useNotebookHere, useSheet } from '../data/sheets';
import { useUi } from '../state/ui';
import { justMade } from './NewSheet';
import { SheetEditor } from './SheetEditor';
import { SheetReader } from './SheetReader';
import { ROUND } from './stage';

/**
 * A page of a notebook, over the whole screen (decision 0048). It opens to be
 * read: nothing can move there but the boxes one ticks. The pencil brings the
 * tools, on the same page, at the same place.
 */
export default function SheetScreen({ first, types }: { first: Id; types: TypeIndex }) {
  const all = useNotebookHere();
  // Opened among those some tags kept: those are the ones to turn.
  const [kept] = useState(() => (shelf.ids?.has(first) ? shelf.ids : null));
  const pages = useMemo(() => (kept ? all.filter((p) => kept.has(p.id)) : all), [all, kept]);
  const [id, setId] = useState(first);
  const [editing, setEditing] = useState(() => justMade.has(first));
  // Not while it is drawn: React may draw it twice before showing it.
  useEffect(() => void justMade.delete(first), [first]);
  // Out of those already read: asked for one by one, the page before would answer for a moment, and a second turn right after the first be lost.
  const opened = useObject(first);
  const last = useRef<AlvObject | null>(null);
  const object = all.find((p) => p.id === id) ?? (id === first ? opened : last.current);
  useEffect(() => void (last.current = object), [object]);
  const at = pages.findIndex((p) => p.id === id);
  // Gone to the trash while one was at it: the next one takes its place, or the one before.
  const was = useRef(0);
  useEffect(() => {
    if (at >= 0) was.current = at;
    else if (id !== first && pages.length > 0) setId(pages[Math.min(was.current, pages.length - 1)]!.id);
  }, [at, pages, id, first]);
  // A page has the whole screen; what it is and where it is come beside it when asked.
  useLayoutEffect(() => useUi.getState().select(null), [id]);
  if (!object) return null;
  return createPortal(
    <div className={`fixed inset-0 z-[25] ${editing ? '' : 'reader'}`} role="dialog" aria-label={object.title || 'Page sans titre'} data-testid="sheet-screen" data-mode={editing ? 'edit' : 'read'}>
      {editing ? (
        <Editing key={id} object={object} types={types} before={pages[at - 1]?.id} after={at < 0 ? undefined : pages[at + 1]?.id} onShow={setId} onRead={() => setEditing(false)} />
      ) : (
        <>
          <SheetReader pages={pages} object={object} onShow={setId} />
          <Header object={object} onMode={() => setEditing(true)} />
        </>
      )}
    </div>,
    document.body,
  );
}

function Editing({ object, types, before, after, onShow, onRead }: { object: AlvObject; types: TypeIndex; before?: Id; after?: Id; onShow(id: Id): void; onRead(): void }) {
  const db = useDb();
  const page = useSheet(object);
  return (
    <>
      <Light />
      <SheetEditor object={object} page={page} onTitle={(title) => void patchObject(db, object.id, { title }, types.of(object))} />
      <Header object={object} page={page} onMode={onRead} />
      {/* The next ones are at its sides, when there is room for it. */}
      {before && <Side side="left" onClick={() => onShow(before)} />}
      {after && <Side side="right" onClick={() => onShow(after)} />}
    </>
  );
}

/** `page`: while one changes it. */
function Header({ object, page, onMode }: { object: AlvObject; page?: ReturnType<typeof useSheet>; onMode(): void }) {
  const leave = useUi((s) => s.leavePage);
  const told = useUi((s) => s.selectedId === object.id);
  return (
    <header className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-center gap-2 [&>*]:pointer-events-auto">
      <div className="liquid liquid-dense flex min-w-0 items-center rounded-full p-1">
        <button type="button" onClick={leave} aria-label="Retour" className={ROUND}>
          <ArrowLeft size={19} />
        </button>
        <p className={`font-display min-w-0 truncate pr-4 text-[16px] font-bold ${page ? 'max-sm:hidden' : ''}`}>{object.title || 'Sans titre'}</p>
      </div>
      <span className="flex-1" />
      {page && (
        <div className="liquid liquid-dense flex rounded-full p-1">
          <button type="button" onClick={page.undo} disabled={!page.canUndo} aria-label="Annuler" className={ROUND}>
            <Undo2 size={18} />
          </button>
          <button type="button" onClick={page.redo} disabled={!page.canRedo} aria-label="Rétablir" className={ROUND}>
            <Redo2 size={18} />
          </button>
        </div>
      )}
      <div className="liquid liquid-dense flex rounded-full p-1">
        <button type="button" onClick={() => useUi.getState().select(told ? null : object.id)} aria-label="Tags et détails" title="Tags et détails" aria-expanded={told} className={`${ROUND} ${told ? 'ui-active' : ''}`}>
          <Tag size={18} />
        </button>
        <button type="button" onClick={onMode} className={`flex h-11 items-center gap-2 rounded-full px-4 font-semibold ${page ? 'btn-amber' : 'hover:bg-ink/[0.07]'}`}>
          {page ? <BookOpen size={17} /> : <PencilLine size={17} />} {page ? 'Lire' : 'Modifier'}
        </button>
        {!page && <FullScreen />}
      </div>
    </header>
  );
}

/** The same light as behind the app: one is still in it. */
const Light = () => (
  <div className="ambient" aria-hidden>
    <div className="ambient__glow ambient__glow--amber" />
    <div className="ambient__glow ambient__glow--copper" />
    <div className="ambient__glow ambient__glow--wax" />
    <div className="ambient__lattice" />
    <div className="ambient__grain" />
  </div>
);

function Side({ side, onClick }: { side: 'left' | 'right'; onClick(): void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight;
  return (
    <button type="button" onClick={onClick} aria-label={side === 'left' ? 'Page précédente' : 'Page suivante'} className={`liquid liquid-dense absolute top-1/2 z-20 grid size-11 -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:text-ink max-md:hidden ${side === 'left' ? 'left-2.5' : 'right-2.5'}`}>
      <Icon size={21} />
    </button>
  );
}

/** Hides the bars of the browser and of the tablet, where it can be asked. */
function FullScreen() {
  const [on, setOn] = useState(Boolean(document.fullscreenElement));
  useEffect(() => {
    const read = () => setOn(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', read);
    return () => document.removeEventListener('fullscreenchange', read);
  }, []);
  if (!document.fullscreenEnabled) return null;
  const Icon = on ? Shrink : Expand;
  return (
    <button type="button" aria-label={on ? 'Quitter le plein écran' : 'Plein écran'} onClick={() => void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)} className={`${ROUND} max-sm:hidden`}>
      <Icon size={18} />
    </button>
  );
}
