import { KEPT_AT, type AlvObject, type Id } from '@alvea/model';
import { patchItem } from '@alvea/model/sheet-doc';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useSheet } from '../data/sheets';
import { useUi } from '../state/ui';
import { Paper } from './Paper';
import { ROUND, useStage } from './stage';
import { lift, still, turnedTo, type Turning } from './turning';

const ROOM = { top: 76, bottom: 78, side: 12 };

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

/** A page to read: only the boxes one ticks can be touched. */
const Leaf = memo(function Leaf({ object, width, here, foot }: { object: AlvObject; width: number; here: boolean; foot: HTMLElement | null }) {
  const { sheet, edit } = useSheet(object);
  const hands = useMemo(() => ({ onTick: (el: string, item: string, done: boolean) => edit((doc) => patchItem(doc, el, item, { done })) }), [edit]);
  const ticked = here && sheet.elements.some((e) => e.items?.some((i) => i.done));
  const untick = () => edit((doc) => sheet.elements.forEach((e) => e.items?.forEach((i) => i.done && patchItem(doc, e.id, i.id, { done: false }))));
  return (
    <>
      <Paper sheet={sheet} title={object.title} spaceId={object.spaceId} kept={object.properties[KEPT_AT]} width={width} bare page={object.id} hands={hands} />
      {ticked &&
        foot &&
        createPortal(
          <button type="button" onClick={untick} className="liquid liquid-dense flex h-13 items-center gap-2 rounded-full px-4 font-medium text-ink-muted hover:text-ink">
            <RotateCcw size={16} /> Tout décocher
          </button>,
          foot,
        )}
    </>
  );
});

/**
 * The notebook open at a page. Those before and after are there too, not shown:
 * what turning uncovers has its pictures already.
 */
export function SheetReader({ pages, object, onShow }: { pages: readonly AlvObject[]; object: AlvObject; onShow(id: Id): void }) {
  const stage = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const leaves = useRef(new Map<Id, HTMLElement>());
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const look = useStage(stage, ROOM);
  const at = pages.findIndex((p) => p.id === object.id);
  const width = 148 * look.scale;
  useStaysOn();

  const turning = useRef<{ by: 1 | -1; turn: Turning; settle(go: boolean): void } | null>(null);
  /** The finger that holds the page. */
  const held = useRef<number | null>(null);
  const now = useRef({ pages, at, object, look, onShow });
  now.current = { pages, at, object, look, onShow };

  /** Takes the page by its edge: this one to go on, the one before to go back. */
  const take = useCallback((by: 1 | -1) => {
    if (turning.current) {
      // One already on its way lands first; one still held goes back.
      if (held.current !== null) turning.current.settle(false);
      held.current = null;
      turning.current.turn.finish();
    }
    const { pages, at, object, onShow } = now.current;
    const next = at < 0 ? undefined : pages[at + by];
    if (!next) return null;
    const [over, under] = by === 1 ? [object.id, next.id] : [next.id, object.id];
    const page = leaves.current.get(over)?.querySelector<HTMLElement>('.sheet');
    if (!page || !layer.current || !shade.current) return null;
    const turn = lift(layer.current, shade.current, page);
    const show = (id: Id, on: boolean) => leaves.current.get(id)?.style.setProperty('visibility', on ? 'visible' : 'hidden');
    turn.set(by === 1 ? 0 : 1);
    show(over, false);
    show(under, true);
    turning.current = {
      by,
      turn,
      settle: (go) =>
        turn.go((by === 1) === go ? 1 : 0, () => {
          turning.current = null;
          show(object.id, !go);
          show(next.id, go);
          if (go) flushSync(() => onShow(next.id));
        }),
    };
    return turning.current;
  }, []);
  useEffect(() => () => turning.current?.turn.drop(), []);

  const flip = useCallback(
    (by: 1 | -1) => {
      if (now.current.look.closer) flushSync(() => now.current.look.whole());
      if (!still()) return take(by)?.settle(true);
      const { pages, at, onShow } = now.current;
      const next = at < 0 ? undefined : pages[at + by];
      if (next) onShow(next.id);
    },
    [take],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') flip(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') flip(-1);
      else if (e.key === 'Escape' && useUi.getState().selectedId) useUi.getState().select(null);
      else if (e.key === 'Escape' && !document.fullscreenElement) useUi.getState().leavePage();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flip]);

  // -------------------------------------------------------------------------
  // The hand

  const fingers = useRef(new Map<number, { x: number; y: number; from: { x: number; y: number }; at: number; speed: number }>());
  const apart = useRef<{ d: number; k: number } | null>(null);
  const tapped = useRef(0);
  const here = (e: ReactPointerEvent) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: ReactPointerEvent) => {
    const p = here(e);
    fingers.current.set(e.pointerId, { ...p, from: p, at: e.timeStamp, speed: 0 });
    apart.current = null;
  };
  const move = (e: ReactPointerEvent) => {
    const f = fingers.current.get(e.pointerId);
    if (!f) return;
    const p = here(e);
    const by = { x: p.x - f.x, y: p.y - f.y };
    const ms = Math.max(1, e.timeStamp - f.at);
    fingers.current.set(e.pointerId, { ...f, ...p, at: e.timeStamp, speed: 0.6 * (by.x / ms) + 0.4 * f.speed });
    const [a, b] = [...fingers.current.values()];
    if (a && b) {
      if (held.current !== null) {
        held.current = null;
        turning.current?.settle(false);
      }
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (!apart.current) apart.current = { d, k: look.k };
      else look.zoomAt(middle, (apart.current.k * d) / apart.current.d, { x: by.x / 2, y: by.y / 2 });
      return;
    }
    if (look.closer) return look.pan(by);
    const [dx, dy] = [p.x - f.from.x, p.y - f.from.y];
    if (held.current === null && !still() && Math.abs(dx) > 10 && Math.abs(dx) > 1.5 * Math.abs(dy) && take(dx < 0 ? 1 : -1)) {
      held.current = e.pointerId;
      // The hand may leave the page, and what is under it when it lets go is not ticked.
      stage.current!.setPointerCapture(e.pointerId);
    }
    const t = turning.current;
    if (held.current !== e.pointerId || !t) return;
    const pulled = Math.max(0, -t.by * dx - 10) * 1.5;
    t.turn.set(turnedTo(t.by === 1 ? width - pulled : pulled - width, width));
  };
  const up = (e: ReactPointerEvent) => {
    const f = fingers.current.get(e.pointerId);
    fingers.current.delete(e.pointerId);
    if (!f) return;
    const [dx, dy] = [f.x - f.from.x, f.y - f.from.y];
    if (held.current === e.pointerId) {
      held.current = null;
      const t = turning.current;
      if (!t) return;
      const speed = e.timeStamp - f.at > 80 ? 0 : -t.by * f.speed;
      const done = t.by === 1 ? t.turn.q : 1 - t.turn.q;
      return t.settle(e.type !== 'pointercancel' && speed > -0.3 && (speed > 0.3 || done > 0.33));
    }
    if (apart.current || e.type === 'pointercancel') return;
    if (Math.hypot(dx, dy) > 10) {
      if (still() && !look.closer && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) flip(dx < 0 ? 1 : -1);
      return;
    }
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.timeStamp - tapped.current > 320) return void (tapped.current = e.timeStamp);
    tapped.current = 0;
    if (look.closer) return look.whole();
    // What one touched twice, as wide as the screen: the ingredients, on a phone.
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-element]');
    if (!el || el.dataset.kind === 'picture') return look.zoomAt(f, 2);
    const box = el.getBoundingClientRect();
    const origin = stage.current!.getBoundingClientRect();
    const [lo, hi] = [look.toPage({ x: box.left - origin.left, y: 0 }), look.toPage({ x: box.right - origin.left, y: 0 })];
    look.zoomTo({ left: lo.x, right: hi.x, top: 0 }, look.toPage(f).y);
  };

  const shown = at < 0 ? [object] : [pages[at - 1], object, pages[at + 1]].filter((p): p is AlvObject => !!p);
  return (
    <div className="absolute inset-0 flex flex-col">
      <div ref={stage} className="relative min-h-0 flex-1 touch-none overflow-hidden select-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-testid="sheet-stage">
        <div className="absolute top-0 left-0 will-change-transform" style={{ transform: `translate(${look.left}px, ${look.up}px)` }}>
          <div className="sheet-lying" style={{ width, height: (width * 210) / 148 }}>
            {shown.map((p) => (
              <div key={p.id} data-leaf={p.id} ref={(el) => void (el ? leaves.current.set(p.id, el) : leaves.current.delete(p.id))} className="absolute inset-0" style={{ visibility: p.id === object.id ? 'visible' : 'hidden' }}>
                <Leaf object={p} width={width} here={p.id === object.id} foot={foot} />
              </div>
            ))}
            <div ref={shade} className="sheet-shade" aria-hidden />
            <div ref={layer} className="sheet-turning" aria-hidden inert data-testid="sheet-turning" />
          </div>
        </div>
      </div>
      <footer className="pointer-events-none absolute inset-x-3 bottom-4 flex items-center justify-center gap-2 [&>*]:pointer-events-auto">
        <div className="liquid liquid-dense flex items-center rounded-full p-1">
          <button type="button" onClick={() => flip(-1)} disabled={at <= 0} aria-label="Page précédente" className={ROUND}>
            <ChevronLeft size={22} />
          </button>
          <span className="min-w-16 text-center font-medium tabular-nums">{at < 0 ? '' : `${at + 1} sur ${pages.length}`}</span>
          <button type="button" onClick={() => flip(1)} disabled={at < 0 || at >= pages.length - 1} aria-label="Page suivante" className={ROUND}>
            <ChevronRight size={22} />
          </button>
        </div>
        <span ref={setFoot} className="contents" />
      </footer>
    </div>
  );
}
