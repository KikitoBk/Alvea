import type { Point } from '@alvea/model';
import { INK_WIDTHS, InkHand, NO_MOVE, PRESSED, ahead, boxOf, inkColor, isWithin, movedBy, placed, simplified, steady, touches, type Box, type Contact, type Drawn, type HandOrder, type InkColor, type InkPoint, type InkTool, type Place, type Stroke, type Touch } from '@alvea/model/ink';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type WheelEvent as ReactWheelEvent } from 'react';
import { useInkBox } from '../state/ink';
import { InkPaths } from './InkPaths';
import { WET_WAY, Wet, type WetWay } from './wet';
import './ink.css';

/** Where the page is on the screen, and how many pixels a millimetre makes. */
export interface InkView {
  scale: number;
  left: number;
  up: number;
}
export type Look = Extract<HandOrder, { do: 'look' }>;
/** What one finds out of the pen as one draws: to tell whether a device follows. */
export interface InkNews {
  kind: string;
  pressure: number;
  /** Points given since the last time, and how late they came, in milliseconds. */
  points: number;
  late: number;
}

export interface InkSurfaceProps {
  view: InkView;
  /** What is drawn already, where it is on the page. */
  strokes: readonly Drawn[];
  picked: ReadonlySet<string>;
  onPick(ids: ReadonlySet<string>): void;
  /** The colour of a stroke that has none of its own, by where it begins, as the browser reads it. */
  autoAt(p: Point): string;
  /** The same, for the strokes one moves. */
  auto: string;
  onStroke(stroke: Stroke): void;
  onRub(ids: ReadonlySet<string>): void;
  onHide(ids: ReadonlySet<string> | null): void;
  onMove(strokes: ReadonlyArray<{ was: string; now: Stroke }>): void;
  onLook(look: Look): void;
  onWheel?(e: ReactWheelEvent): void;
  way?: WetWay;
  onNews?(news: InkNews): void;
}

const boxes = new WeakMap<object, Box>();
const boxed = (s: Drawn): Box => {
  let b = boxes.get(s.points);
  if (!b) boxes.set(s.points, (b = boxOf([s])!));
  return b;
};
/** Around a finger, in pixels. */
const RUBBER = 9;
const HANDLE = 24;
const PAD = 8;
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

/** What the hand is doing now. */
type Doing =
  | { what: 'line'; tool: InkTool; color: InkColor; points: InkPoint[]; next(t: Touch): InkPoint; raw: Touch[]; pressed: boolean }
  | { what: 'rub'; last: Point; ids: Set<string> }
  | { what: 'loop'; around: Point[] }
  | { what: 'move'; from: Point }
  | { what: 'pull'; fixed: Point; far: number };

/** Over the page while one draws: it takes everything that touches the glass, and says what became of it. */
export function InkSurface(props: InkSurfaceProps) {
  const { view, strokes, picked, auto, way = WET_WAY } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvases = { pen: useRef<HTMLCanvasElement>(null), mark: useRef<HTMLCanvasElement>(null), tip: useRef<HTMLCanvasElement>(null) };
  const ring = useRef<HTMLSpanElement>(null);
  const loop = useRef<SVGPathElement>(null);
  const wet = useRef<Wet | null>(null);
  const [held, setHeld] = useState<Place | null>(null);
  const now = useRef({ ...props, held });
  now.current = { ...props, held };

  const chosen = useMemo(() => strokes.filter((s) => picked.has(s.id)), [strokes, picked]);
  const frame = useMemo(() => boxOf(chosen), [chosen]);
  const around = useRef<Box | null>(null);
  around.current = frame;

  useLayoutEffect(() => {
    const el = root.current!;
    wet.current = new Wet({ pen: canvases.pen.current!, mark: canvases.mark.current!, tip: canvases.tip.current! }, way);
    const read = () => wet.current!.size(el.clientWidth, el.clientHeight);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
    // The canvases are made for one way of painting: another one comes with a new surface (its key).
  }, []);

  useEffect(() => {
    const el = root.current!;
    const hand = new InkHand(useInkBox.getState().stylus);
    let doing: Doing | null = null;
    let origin = el.getBoundingClientRect();
    const raw = 'onpointerrawupdate' in window;

    const at = (e: PointerEvent): Point => ({ x: e.clientX - origin.left, y: e.clientY - origin.top });
    const toPage = (p: Point): Point => {
      const { scale, left, up } = now.current.view;
      return { x: (p.x - left) / scale, y: (p.y - up) / scale };
    };
    const contact = (e: PointerEvent): Contact => ({ ...at(e), id: e.pointerId, kind: e.pointerType === 'pen' ? 'pen' : e.pointerType === 'mouse' ? 'mouse' : 'touch', at: e.timeStamp, size: Math.max(e.width, e.height), rub: (e.buttons & 34) !== 0 && e.pointerType === 'pen' });
    const showRing = (p: Point | null) => {
      const r = ring.current!;
      r.style.opacity = p ? '1' : '0';
      if (p) r.style.transform = `translate(${p.x}px, ${p.y}px)`;
    };
    const showLoop = (points: readonly Point[] | null) => loop.current!.setAttribute('d', points && points.length > 1 ? `M${points.map((p) => `${p.x} ${p.y}`).join('L')}` : '');

    const start = (e: PointerEvent, rub: boolean) => {
      const box = useInkBox.getState();
      const p = at(e);
      const on = toPage(p);
      if (rub || box.mode === 'rubber') {
        doing = { what: 'rub', last: on, ids: new Set() };
        showRing(p);
        return rubTo(on);
      }
      if (box.mode === 'lasso') {
        const f = around.current;
        const { scale } = now.current.view;
        if (f) {
          const pad = PAD / scale;
          const [w, h] = [f.right - f.left + 2 * pad, f.bottom - f.top + 2 * pad];
          const corner = CORNERS.find(([u, v]) => Math.hypot(on.x - (f.left - pad + u * w), on.y - (f.top - pad + v * h)) * scale < HANDLE);
          if (corner) {
            const fixed = { x: f.left - pad + (1 - corner[0]) * w, y: f.top - pad + (1 - corner[1]) * h };
            doing = { what: 'pull', fixed, far: Math.hypot(w, h) };
          } else if (on.x > f.left - pad && on.x < f.right + pad && on.y > f.top - pad && on.y < f.bottom + pad) doing = { what: 'move', from: on };
          if (doing) {
            now.current.onHide(now.current.picked);
            return setHeld(NO_MOVE);
          }
          now.current.onPick(new Set());
        }
        doing = { what: 'loop', around: [on] };
        return;
      }
      const tool = box.mode;
      const { color, width } = box[tool];
      wet.current!.begin(tool, inkColor(color, now.current.autoAt(on)));
      doing = { what: 'line', tool, color, points: [], next: steady(INK_WIDTHS[tool][width]), raw: [], pressed: e.pointerType === 'pen' && tool === 'pen' };
      draw([e]);
    };

    const draw = (events: readonly PointerEvent[]) => {
      if (doing?.what !== 'line') return;
      const { scale, left, up } = now.current.view;
      const screen = (p: Point) => ({ x: p.x * scale + left, y: p.y * scale + up });
      for (const e of events) {
        const p = toPage(at(e));
        const t: Touch = { ...p, pressure: doing.pressed ? e.pressure || PRESSED : null, at: e.timeStamp };
        const last = doing.raw.at(-1);
        if (last && (t.at < last.at || (t.x === last.x && t.y === last.y && t.pressure === last.pressure))) continue;
        doing.raw.push(t);
        const q = doing.next(t);
        doing.points.push(q);
        wet.current!.add({ ...screen(q), r: q.r * scale });
      }
      const here = doing.raw.at(-1)!;
      wet.current!.reach(screen((way.lead > 0 && ahead(doing.raw.slice(-24), way.lead)) || here));
      const e = events.at(-1);
      if (e && now.current.onNews) now.current.onNews({ kind: e.pointerType, pressure: e.pressure, points: events.length, late: performance.now() - e.timeStamp });
    };
    const rubTo = (to: Point) => {
      if (doing?.what !== 'rub') return;
      const { strokes, onHide, view } = now.current;
      const reach = RUBBER / view.scale;
      const [l, r] = [Math.min(doing.last.x, to.x) - reach, Math.max(doing.last.x, to.x) + reach];
      const [t, b] = [Math.min(doing.last.y, to.y) - reach, Math.max(doing.last.y, to.y) + reach];
      const before = doing.ids.size;
      for (const s of strokes) {
        const box = boxed(s);
        if (doing.ids.has(s.id) || box.right < l || box.left > r || box.bottom < t || box.top > b) continue;
        if (touches(s, doing.last, to, reach)) doing.ids.add(s.id);
      }
      doing.last = to;
      if (doing.ids.size > before) onHide(new Set(doing.ids));
    };

    const go = (e: PointerEvent, events: readonly PointerEvent[]) => {
      if (!doing) return;
      const p = at(e);
      const on = toPage(p);
      if (doing.what === 'line') draw(events);
      else if (doing.what === 'rub') {
        for (const x of events) rubTo(toPage(at(x)));
        showRing(p);
      } else if (doing.what === 'loop') {
        doing.around.push(...events.map((x) => toPage(at(x))));
        const { scale, left, up } = now.current.view;
        showLoop(doing.around.map((q) => ({ x: q.x * scale + left, y: q.y * scale + up })));
      } else if (doing.what === 'move') setHeld({ ...NO_MOVE, x: on.x - doing.from.x, y: on.y - doing.from.y });
      else {
        const k = Math.max(0.15, Math.min(8, Math.hypot(on.x - doing.fixed.x, on.y - doing.fixed.y) / doing.far));
        setHeld({ x: doing.fixed.x * (1 - k), y: doing.fixed.y * (1 - k), k, turn: 0 });
      }
    };

    const drop = () => {
      wet.current!.drop();
      showRing(null);
      showLoop(null);
      setHeld(null);
      now.current.onHide(null);
      doing = null;
    };
    const end = () => {
      const d = doing;
      doing = null;
      if (!d) return;
      const { strokes, onStroke, onRub, onHide, onPick, onMove, picked, held, view } = now.current;
      if (d.what === 'line') {
        // The line ends where the pen did, not a hair before.
        const last = d.raw.at(-1);
        const points = last ? [...d.points, { x: last.x, y: last.y, r: d.points.at(-1)!.r }] : d.points;
        if (points.length > 0) onStroke({ tool: d.tool, color: d.color, points: simplified(points) });
        if (!useInkBox.getState().drawn) useInkBox.getState().keep({ drawn: true });
        return wet.current!.lift();
      }
      showRing(null);
      if (d.what === 'rub') return d.ids.size > 0 ? onRub(d.ids) : onHide(null);
      if (d.what === 'loop') {
        showLoop(null);
        const box = boxOf([{ points: d.around.map((p) => ({ ...p, r: 0 })) }])!;
        // Only touched: the stroke that is there.
        if (Math.max(box.right - box.left, box.bottom - box.top) * view.scale < 10) {
          const one = strokes.findLast((s) => touches(s, d.around[0]!, d.around[0]!, 10 / view.scale));
          return onPick(new Set(one ? [one.id] : []));
        }
        return onPick(new Set(strokes.filter((s) => isWithin(s, d.around)).map((s) => s.id)));
      }
      setHeld(null);
      if (!held || (held.k === 1 && Math.hypot(held.x, held.y) * view.scale < 2)) return onHide(null);
      onMove(strokes.filter((s) => picked.has(s.id)).map((s) => ({ was: s.id, now: movedBy(s, held) })));
    };

    const follow = (orders: readonly HandOrder[], e: PointerEvent) => {
      for (const o of orders) {
        if (o.do === 'drop') drop();
        else if (o.do === 'end') end();
        else if (o.do === 'look') now.current.onLook(o);
        else {
          el.setPointerCapture(e.pointerId);
          start(e, o.rub);
        }
      }
    };
    const seen = () => useInkBox.getState().stylus || useInkBox.getState().keep({ stylus: true });
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      origin = el.getBoundingClientRect();
      if (e.pointerType === 'pen') seen();
      follow(hand.down(contact(e)), e);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId === hand.drawing) {
        hand.move(contact(e));
        if (!raw || e.type === 'pointerrawupdate') {
          const all = e.getCoalescedEvents?.() ?? [];
          go(e, all.length > 0 ? all : [e]);
        }
        return;
      }
      if (e.type === 'pointerrawupdate') return;
      if (e.pointerType === 'pen' && e.buttons === 0) {
        if (hand.hover(e.timeStamp)) seen();
        return;
      }
      if (e.pointerType === 'mouse') return;
      follow(hand.move(contact(e)), e);
    };
    const up = (e: PointerEvent) => follow(hand.up(e.pointerId, e.timeStamp, e.type === 'pointercancel'), e);
    // Long pressing, selecting, scrolling: none of it while one draws.
    const no = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    if (raw) el.addEventListener('pointerrawupdate' as 'pointermove', move);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', no);
    el.addEventListener('touchstart', no, { passive: false });
    return () => {
      if (doing) end();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerrawupdate' as 'pointermove', move);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('contextmenu', no);
      el.removeEventListener('touchstart', no);
    };
  }, []);

  const { scale, left, up } = view;
  const at = held ?? NO_MOVE;
  const corner = frame && placed({ x: frame.left, y: frame.top }, at);
  return (
    <div ref={root} className="ink-surface" data-testid="ink-surface" onWheel={props.onWheel}>
      <canvas ref={canvases.mark} className="ink-mark" />
      <canvas ref={canvases.pen} />
      <canvas ref={canvases.tip} />
      <svg className="ink-over" aria-hidden>
        {held && (
          <g transform={`translate(${left} ${up}) scale(${scale}) translate(${held.x} ${held.y}) scale(${held.k})`}>
            <InkPaths strokes={chosen} auto={auto} />
          </g>
        )}
        <path ref={loop} className="ink-loop" />
      </svg>
      {frame && corner && (
        <div className="ink-frame" data-testid="ink-frame" style={{ left: corner.x * scale + left - PAD, top: corner.y * scale + up - PAD, width: (frame.right - frame.left) * scale * at.k + 2 * PAD, height: (frame.bottom - frame.top) * scale * at.k + 2 * PAD }}>
          {CORNERS.map(([u, v]) => (
            <span key={`${u}${v}`} className="sheet-grip" style={{ left: `${u * 100}%`, top: `${v * 100}%` }} />
          ))}
        </div>
      )}
      <span ref={ring} aria-hidden className="ink-ring" style={{ width: 2 * RUBBER, height: 2 * RUBBER, margin: -RUBBER }} />
    </div>
  );
}
