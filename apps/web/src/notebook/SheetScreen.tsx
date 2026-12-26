import type { AlvObject, Id } from '@alvea/model';
import { patchItem } from '@alvea/model/sheet-doc';
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Expand, PencilLine, Redo2, RotateCcw, Shrink, Tag, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useDb, useObject, type TypeIndex } from '../data/hooks';
import { patchObject } from '../data/repo';
import { shelf, useNotebookHere, useSheet } from '../data/sheets';
import { useUi } from '../state/ui';
import { justMade } from './NewSheet';
import { Paper } from './Paper';
import { SheetEditor } from './SheetEditor';
import { useStage } from './stage';

const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink disabled:opacity-35';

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
  const object = useObject(id);
  const at = pages.findIndex((p) => p.id === id);
  // A page has the whole screen; what it is and where it is come beside it when asked.
  useLayoutEffect(() => useUi.getState().select(null), [id]);
  const turn = (by: 1 | -1) => at >= 0 && pages[at + by] && setId(pages[at + by]!.id);
  if (!object) return null;
  return createPortal(<Screen key={id} object={object} types={types} editing={editing} onMode={setEditing} at={at} count={pages.length} onTurn={turn} />, document.body);
}

export interface Paging {
  at: number;
  count: number;
  onTurn(by: 1 | -1): void;
}

function Screen({ object, types, editing, onMode, ...paging }: { object: AlvObject; types: TypeIndex; editing: boolean; onMode(editing: boolean): void } & Paging) {
  const db = useDb();
  const page = useSheet(object);
  const leave = useUi((s) => s.leavePage);
  const setTitle = (title: string) => void patchObject(db, object.id, { title }, types.of(object));
  const { at, count } = paging;
  const told = useUi((s) => s.selectedId === object.id);
  return (
    <div className={`fixed inset-0 z-[25] ${editing ? '' : 'reader'}`} role="dialog" aria-label={object.title || 'Page sans titre'} data-testid="sheet-screen" data-mode={editing ? 'edit' : 'read'}>
      {editing && <Light />}
      {editing ? <SheetEditor object={object} page={page} onTitle={setTitle} /> : <Reader object={object} page={page} {...paging} />}
      <header className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-center gap-2 [&>*]:pointer-events-auto">
        <div className="liquid liquid-dense flex min-w-0 items-center rounded-full p-1">
          <button type="button" onClick={leave} aria-label="Retour" className={ROUND}>
            <ArrowLeft size={19} />
          </button>
          <p className={`font-display min-w-0 truncate pr-4 text-[16px] font-bold ${editing ? 'max-sm:hidden' : ''}`}>{object.title || 'Sans titre'}</p>
        </div>
        <span className="flex-1" />
        {editing && (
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
          <button type="button" onClick={() => onMode(!editing)} className={`flex h-11 items-center gap-2 rounded-full px-4 font-semibold ${editing ? 'btn-amber' : 'hover:bg-ink/[0.07]'}`}>
            {editing ? <BookOpen size={17} /> : <PencilLine size={17} />} {editing ? 'Lire' : 'Modifier'}
          </button>
          {!editing && <FullScreen />}
        </div>
      </header>
      {/* While one changes a page, the next ones are at its sides, when there is room for it. */}
      {editing && count > 1 && (
        <>
          <Side side="left" show={at > 0} onClick={() => paging.onTurn(-1)} />
          <Side side="right" show={at < count - 1} onClick={() => paging.onTurn(1)} />
        </>
      )}
    </div>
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

function Side({ side, show, onClick }: { side: 'left' | 'right'; show: boolean; onClick(): void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight;
  if (!show) return null;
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

/** The screen stays on while one reads: hands in the dough, one touches nothing for ten minutes. */
function useStaysOn() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let done = false;
    // Asked again each time one comes back: the system lets go of it when the app is hidden.
    const ask = async () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      const got = await navigator.wakeLock.request('screen').catch(() => null);
      if (done) void got?.release();
      else lock = got;
    };
    const onSeen = () => void ask();
    onSeen();
    document.addEventListener('visibilitychange', onSeen);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', onSeen);
      void lock?.release();
    };
  }, []);
}

const ROOM = { top: 76, bottom: 78, side: 12 };

function Reader({ object, page, at, count, onTurn }: { object: AlvObject; page: ReturnType<typeof useSheet> } & Paging) {
  const stage = useRef<HTMLDivElement>(null);
  const look = useStage(stage, ROOM);
  const { sheet, edit } = page;
  const places = useRef(new Map<string, HTMLElement>());
  const fingers = useRef(new Map<number, { x: number; y: number; from: { x: number; y: number }; at: number }>());
  const apart = useRef<{ d: number; k: number } | null>(null);
  const tapped = useRef(0);
  useStaysOn();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') onTurn(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') onTurn(-1);
      else if (e.key === 'Escape' && useUi.getState().selectedId) useUi.getState().select(null);
      else if (e.key === 'Escape' && !document.fullscreenElement) useUi.getState().leavePage();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onTurn]);

  const register = useCallback((id: string, el: HTMLElement | null) => void (el ? places.current.set(id, el) : places.current.delete(id)), []);
  const here = (e: ReactPointerEvent) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: ReactPointerEvent) => {
    const p = here(e);
    fingers.current.set(e.pointerId, { ...p, from: p, at: e.timeStamp });
    apart.current = null;
  };
  const move = (e: ReactPointerEvent) => {
    const f = fingers.current.get(e.pointerId);
    if (!f) return;
    const p = here(e);
    const by = { x: p.x - f.x, y: p.y - f.y };
    fingers.current.set(e.pointerId, { ...f, ...p });
    const [a, b] = [...fingers.current.values()];
    if (a && b) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (!apart.current) apart.current = { d, k: look.k };
      else look.zoomAt(middle, (apart.current.k * d) / apart.current.d, { x: by.x / 2, y: by.y / 2 });
    } else if (look.closer) look.pan(by);
  };
  const up = (e: ReactPointerEvent) => {
    const f = fingers.current.get(e.pointerId);
    fingers.current.delete(e.pointerId);
    if (!f || apart.current || e.type === 'pointercancel') return;
    const [dx, dy] = [f.x - f.from.x, f.y - f.from.y];
    if (Math.hypot(dx, dy) > 10) {
      // Turned like a page; closer, one is only looking around.
      if (!look.closer && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) onTurn(dx < 0 ? 1 : -1);
      return;
    }
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.timeStamp - tapped.current > 320) return void (tapped.current = e.timeStamp);
    tapped.current = 0;
    if (look.closer) return look.whole();
    // What one touched twice, as wide as the screen: the ingredients, on a phone.
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-element]');
    const on = look.toPage(f);
    if (!el || el.dataset.kind === 'picture') return look.zoomAt(f, 2);
    const box = el.getBoundingClientRect();
    const origin = stage.current!.getBoundingClientRect();
    const [lo, hi] = [look.toPage({ x: box.left - origin.left, y: 0 }), look.toPage({ x: box.right - origin.left, y: 0 })];
    look.zoomTo({ left: lo.x, right: hi.x, top: 0 }, on.y);
  };

  const ticked = sheet.elements.some((e) => e.items?.some((i) => i.done));
  const width = 148 * look.scale;
  return (
    <div className="absolute inset-0 flex flex-col">
      <div ref={stage} className="relative min-h-0 flex-1 touch-none overflow-hidden select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="sheet-stage">
        <div className="absolute top-0 left-0 will-change-transform" style={{ transform: `translate(${look.left}px, ${look.up}px)` }}>
          <div className="sheet-lying">
            <Paper sheet={sheet} title={object.title} spaceId={object.spaceId} width={width} bare hands={{ register, onTick: (el, item, done) => edit((doc) => patchItem(doc, el, item, { done })) }} />
          </div>
        </div>
      </div>
      <footer className="pointer-events-none absolute inset-x-3 bottom-4 flex items-center justify-center gap-2 [&>*]:pointer-events-auto">
        <div className="liquid liquid-dense flex items-center rounded-full p-1">
          <button type="button" onClick={() => onTurn(-1)} disabled={at <= 0} aria-label="Page précédente" className={ROUND}>
            <ChevronLeft size={22} />
          </button>
          <span className="min-w-16 text-center font-medium tabular-nums">{at < 0 ? '' : `${at + 1} sur ${count}`}</span>
          <button type="button" onClick={() => onTurn(1)} disabled={at < 0 || at >= count - 1} aria-label="Page suivante" className={ROUND}>
            <ChevronRight size={22} />
          </button>
        </div>
        {ticked && (
          <button type="button" onClick={() => edit((doc) => sheet.elements.forEach((e) => e.items?.forEach((i) => i.done && patchItem(doc, e.id, i.id, { done: false }))))} className="liquid liquid-dense flex h-13 items-center gap-2 rounded-full px-4 font-medium text-ink-muted hover:text-ink">
            <RotateCcw size={16} /> Tout décocher
          </button>
        )}
      </footer>
    </div>
  );
}
