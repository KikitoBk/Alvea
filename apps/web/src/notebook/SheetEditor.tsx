import {
  KEPT_AT,
  PAPERS,
  SHEET,
  aligned,
  angleTo,
  boundsOf,
  flows,
  mm,
  placeFor,
  rankBetween,
  resized,
  snap,
  turned,
  type Align,
  type AlvObject,
  type Frame,
  type Grip,
  type Guide,
  type Point,
  type SheetElement,
  type SheetItem,
  type SheetKind,
} from '@alvea/model';
import { addElement, patchElement, removeElement, setPaper } from '@alvea/model/sheet-doc';
import { RotateCw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { InkDesk } from '../ink/InkDesk';
import type { Look } from '../ink/InkSurface';
import type { DrawnSheet } from './drawn';
import { autoOn } from './PageInk';
import { MM, Paper } from './Paper';
import { SheetTools, type Panel } from './SheetTools';
import { useStage } from './stage';

const newId = () => crypto.randomUUID().slice(0, 13);
const CORNERS: Grip[] = [{ u: -1, v: -1 }, { u: 1, v: -1 }, { u: 1, v: 1 }, { u: -1, v: 1 }];
const SIDES: Grip[] = [{ u: -1, v: 0 }, { u: 1, v: 0 }];
const ENDS: Grip[] = [{ u: 0, v: -1 }, { u: 0, v: 1 }];
/** What one writes in. */
const written = (e: SheetElement) => e.kind !== 'picture' && !(e.kind === 'shape' && e.shape === 'line');

/** What one's hand is doing, from where it began. */
/** Puts the caret where a point is, in the words that are there; else it stays where writing begins. */
function caretAt(el: HTMLElement | undefined, { x, y }: Point) {
  const spot = document.caretPositionFromPoint?.(x, y);
  const old = spot ? null : document.caretRangeFromPoint?.(x, y);
  const [node, offset] = spot ? [spot.offsetNode, spot.offset] : [old?.startContainer, old?.startOffset ?? 0];
  const words = (node instanceof HTMLElement ? node : node?.parentElement)?.closest<HTMLElement>('[contenteditable]');
  if (!node || !words || !el?.contains(words)) return;
  words.focus({ preventScroll: true });
  window.getSelection()?.collapse(node, offset);
}

type Gesture = { id: string; from: Point; frame: Frame; moved: boolean; again: boolean } & ({ what: 'move' } | { what: 'pull'; grip: Grip } | { what: 'turn' });

/** A page and what one does to it: carry, pull, turn, write; the tools are below. */
export function SheetEditor({ object, page, drawing, onDraw, onTitle }: { object: AlvObject; page: DrawnSheet; /** One draws by hand: the page itself no longer moves under it. */ drawing: boolean; onDraw(on: boolean): void; onTitle(title: string): void }) {
  const { sheet, edit } = page;
  const stage = useRef<HTMLDivElement>(null);
  const wide = window.innerWidth >= 768;
  const look = useStage(stage, { top: 78, bottom: wide ? 104 : 150, side: wide ? 64 : 12 });
  const [picked, setPicked] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [held, setHeld] = useState<ReadonlyMap<string, Frame> | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, Point>());
  const pinch = useRef<{ d: number; k: number } | null>(null);
  const places = useRef(new Map<string, HTMLElement>());
  const [, measured] = useState(0);
  const element = sheet.elements.find((e) => e.id === picked) ?? null;
  const register = useCallback((id: string, el: HTMLElement | null) => void (el ? places.current.set(id, el) : places.current.delete(id)), []);

  /** Texts are as high as what is in them: read from the page as it is drawn. */
  const frameOf = (e: SheetElement): Frame => ({ x: e.x, y: e.y, w: e.w, h: flows(e) ? (places.current.get(e.id)?.offsetHeight ?? 20) / MM : (e.h ?? 20), turn: e.turn, ...held?.get(e.id) });
  // Its height is known once it is drawn.
  const heightNow = element && flows(element) ? places.current.get(element.id)?.offsetHeight : 0;
  useLayoutEffect(() => {
    if (element && flows(element) && places.current.get(element.id)?.offsetHeight !== heightNow) measured((n) => n + 1);
  });

  /** Where one touched it to write: the caret goes there. */
  const aim = useRef<Point | null>(null);
  useEffect(() => {
    const p = aim.current;
    aim.current = null;
    if (writing && p) caretAt(places.current.get(writing), p);
  }, [writing]);
  const write = (id: string, e: { clientX: number; clientY: number }) => {
    aim.current = { x: e.clientX, y: e.clientY };
    setWriting(id);
  };

  const pick = (id: string | null) => {
    setPicked(id);
    setPanel(null);
    if (writing !== id) setWriting(null);
  };
  const put = (id: string, patch: Partial<SheetElement>, apart = true) => edit((doc) => patchElement(doc, id, patch), apart);
  const place = (id: string, f: Frame) => {
    const e = sheet.elements.find((x) => x.id === id)!;
    put(id, { x: mm(f.x), y: mm(f.y), w: mm(f.w), ...(flows(e) ? {} : { h: mm(f.h) }), turn: f.turn ? mm(f.turn) : undefined });
  };

  const make = (kind: SheetKind, more: Partial<SheetElement> = {}) => {
    const size: Record<SheetKind, Partial<SheetElement> & { w: number; h?: number }> = {
      text: { w: 80, text: '', size: 12 },
      picture: { w: 80, h: 60 },
      shape: { w: 40, h: 40, shape: 'round', fill: 'honey', text: '', size: 12, align: 'center' },
      note: { w: 44, h: 40, text: '', fill: 'honey', font: 'hand', size: 15, turn: 2 },
      checklist: { w: 70, size: 12, marks: 'box', items: [{ id: newId(), text: '', done: false, z: 'V' }] },
    };
    const base = size[kind];
    const id = newId();
    // Those that grow as one writes: room for a few lines.
    const h = base.h ?? (kind === 'checklist' ? 34 : 18);
    const e: SheetElement = { id, kind, ...placeFor({ w: base.w, h }, sheet.elements.map((x) => boundsOf(frameOf(x)))), z: rankBetween(sheet.elements.at(-1)?.z ?? null, null), ...base, ...more };
    edit((doc) => addElement(doc, e));
    pick(id);
    if (kind === 'picture') {
      if (!more.hash) setPanel('picture');
    } else if (kind !== 'shape') setWriting(id);
  };
  const duplicate = (e: SheetElement) => {
    const id = newId();
    page.together(() => {
      edit((doc) => addElement(doc, { ...e, id, x: mm(e.x + 5), y: mm(e.y + 5), z: rankBetween(sheet.elements.at(-1)!.z, null), ...(e.items ? { items: e.items.map((i) => ({ ...i, id: newId() })) } : {}) }));
      if (e.kind === 'picture') page.ink.follow(e.id, id);
    });
    pick(id);
  };
  const remove = (id: string) => {
    edit((doc) => removeElement(doc, id));
    pick(null);
  };
  /** Over or under the others: one step, or all the way. */
  const order = (e: SheetElement, by: 1 | -1) => put(e.id, { z: by === 1 ? rankBetween(sheet.elements.at(-1)!.z, null) : rankBetween(null, sheet.elements[0]!.z) });
  const align = (e: SheetElement, to: Align) => place(e.id, aligned(frameOf(e), to));

  // -------------------------------------------------------------------------
  // The hand

  const here = (e: { clientX: number; clientY: number }): Point => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const p = here(e);
    fingers.current.set(e.pointerId, p);
    if (fingers.current.size === 2) {
      // Two fingers look closer: what one of them had begun to move goes back.
      const [a, b] = [...fingers.current.values()] as [Point, Point];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), k: look.k };
      gesture.current = null;
      setHeld(null);
      return setGuides([]);
    }
    const grip = target.closest<HTMLElement>('[data-grip]')?.dataset.grip;
    if (grip && element) {
      const begin = { id: element.id, from: p, frame: frameOf(element), moved: false, again: true };
      const [u, v] = grip.split(',').map(Number) as [Grip['u'], Grip['v']];
      gesture.current = grip === 'turn' ? { ...begin, what: 'turn' } : { ...begin, what: 'pull', grip: { u, v } };
      e.preventDefault();
      return stage.current!.setPointerCapture(e.pointerId);
    }
    const id = target.closest<HTMLElement>('[data-element]')?.dataset.element;
    if (id && id === writing) return;
    if (!id) return pick(null);
    const e2 = sheet.elements.find((x) => x.id === id)!;
    gesture.current = { what: 'move', id, from: p, frame: frameOf(e2), moved: false, again: picked === id };
    pick(id);
    stage.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent) => {
    const p = here(e);
    const before = fingers.current.get(e.pointerId);
    if (before) fingers.current.set(e.pointerId, p);
    if (pinch.current && fingers.current.size === 2 && before) {
      const [a, b] = [...fingers.current.values()] as [Point, Point];
      return look.zoomAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, (pinch.current.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.d, { x: (p.x - before.x) / 2, y: (p.y - before.y) / 2 });
    }
    const g = gesture.current;
    // Nothing under the hand, and closer: one looks around.
    if (!g) return void (before && look.closer && !picked && look.pan({ x: p.x - before.x, y: p.y - before.y }));
    const by = { x: (p.x - g.from.x) / look.scale, y: (p.y - g.from.y) / look.scale };
    if (!g.moved && Math.hypot(p.x - g.from.x, p.y - g.from.y) < (e.pointerType === 'mouse' ? 3 : 8)) return;
    g.moved = true;
    if (writing) setWriting(null);
    const subject = sheet.elements.find((x) => x.id === g.id);
    if (!subject) return;
    const others = sheet.elements.filter((x) => x.id !== g.id).map((x) => boundsOf(frameOf(x)));
    const near = e.altKey ? 0 : 6 / look.scale;
    let next: Frame;
    let lines: Guide[] = [];
    if (g.what === 'turn') next = turned(g.frame, angleTo(g.frame, look.toPage(p), e.altKey));
    else if (g.what === 'move') {
      const free = { ...g.frame, x: g.frame.x + by.x, y: g.frame.y + by.y };
      const s = near ? snap(boundsOf(free), others, near) : { dx: 0, dy: 0, guides: [] };
      next = { ...free, x: free.x + s.dx, y: free.y + s.dy };
      lines = s.guides;
    } else {
      const both = g.grip.u !== 0 && g.grip.v !== 0;
      const pull = (b: Point) => resized(g.frame, g.grip, b, { ratio: both && (subject.kind === 'picture' || flows(subject)) });
      next = pull(by);
      // Straight things align by the side one pulls.
      if (near && !g.frame.turn && !(both && subject.kind === 'picture') && !flows(subject)) {
        const b = boundsOf(next);
        const edge = { left: g.grip.u < 0 ? b.left : b.right, right: g.grip.u < 0 ? b.left : b.right, top: g.grip.v < 0 ? b.top : b.bottom, bottom: g.grip.v < 0 ? b.top : b.bottom };
        const s = snap(edge, others, near);
        next = pull({ x: by.x + (g.grip.u ? s.dx : 0), y: by.y + (g.grip.v ? s.dy : 0) });
        lines = s.guides.filter((l) => (l.axis === 'x' ? g.grip.u : g.grip.v) !== 0);
      }
    }
    setHeld(new Map([[g.id, next]]));
    setGuides(lines);
  };
  const up = (e: ReactPointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size < 2) pinch.current = null;
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const last = held?.get(g.id);
    setHeld(null);
    setGuides([]);
    if (e.type === 'pointercancel') return;
    const subject = sheet.elements.find((x) => x.id === g.id);
    if (!subject) return;
    if (g.moved && last) {
      // Pulled by a corner, a text grows with its letters.
      if (g.what === 'pull' && flows(subject) && g.grip.v !== 0) {
        const size = Math.max(5, Math.round((subject.size ?? 11) * (last.w / g.frame.w) * 2) / 2);
        return put(g.id, { x: mm(last.x), y: mm(last.y), w: mm(last.w), size });
      }
      return place(g.id, last);
    }
    // Touched again, it is written in; an empty picture asks for one at once.
    if (g.what === 'move' && subject.kind === 'picture' && !subject.hash) setPanel('picture');
    else if (g.what === 'move' && g.again && written(subject)) write(g.id, e);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The scanner is over the page: what one presses is for it.
      if (panel === 'scan') return;
      const key = e.key.toLowerCase();
      const command = e.ctrlKey || e.metaKey;
      if (command && (key === 'z' || key === 'y')) {
        // One goes back on what one did here, not on what was done before in the app.
        e.preventDefault();
        e.stopPropagation();
        return key === 'y' || e.shiftKey ? page.redo() : page.undo();
      }
      // The rest is for the pen's own tools.
      if (drawing) return;
      const target = e.target as HTMLElement;
      if (e.key === 'Escape') {
        if (writing) setWriting(null);
        else if (panel) setPanel(null);
        else if (picked) pick(null);
        return e.stopPropagation();
      }
      if (!element || writing || target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const step = e.shiftKey ? 5 : 1;
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (by) put(element.id, { x: mm(element.x + by[0]!), y: mm(element.y + by[1]!) });
      else if (e.key === 'Delete' || e.key === 'Backspace') remove(element.id);
      else if (command && key === 'd') duplicate(element);
      else if (e.key === 'Enter' && written(element)) setWriting(element.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const onWheel = (e: ReactWheelEvent) => (e.ctrlKey ? look.zoomAt(here(e), look.k * Math.exp(-e.deltaY / 220)) : look.pan({ x: -e.deltaX, y: -e.deltaY }));
  const lookFrom = useRef(1);
  /** Fingers that move the page while one draws. */
  const onLook = ({ at, by, ratio, began }: Look) => {
    if (began) lookFrom.current = look.k;
    look.zoomAt(at, lookFrom.current * ratio, by);
  };

  const f = element && frameOf(element);
  // A finger needs room between two handles: on something small, the corners are enough.
  const roomy = f ? { w: f.w * look.scale > 88, h: f.h * look.scale > 88 } : { w: false, h: false };
  const line = element?.kind === 'shape' && element.shape === 'line';
  const grips = !element ? [] : flows(element) ? [...SIDES, { u: 1, v: 1 } as Grip] : line ? SIDES : [...CORNERS, ...(roomy.h ? SIDES : []), ...(roomy.w ? ENDS : [])];
  const width = SHEET.width * look.scale;

  return (
    <div className="absolute inset-0 z-10">
      <div ref={stage} className="absolute inset-0 touch-none overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-element]')?.dataset.element;
        const e2 = sheet.elements.find((x) => x.id === id);
        if (e2 && written(e2) && writing !== e2.id) write(e2.id, e);
      }} onMouseDown={(e) => {
        // Beside the words of what one writes in, the paper of a note, the box of a line: one goes on writing.
        const target = e.target as HTMLElement;
        if (writing && !target.isContentEditable && target.closest<HTMLElement>('[data-element]')?.dataset.element === writing) e.preventDefault();
      }} onWheel={onWheel} data-testid="sheet-stage">
        <div className="absolute top-0 left-0" style={{ transform: `translate(${look.left}px, ${look.up}px)` }}>
          <div className="sheet-lying sheet-editing" data-writing={writing !== null || undefined}>
            <Paper
              sheet={sheet}
              title={object.title}
              spaceId={object.spaceId}
              kept={object.properties[KEPT_AT]}
              width={width}
              page={object.id}
              hands={{
                writing,
                held,
                register,
                onTitle,
                onText: (id, text) => put(id, { text }, false),
                onItems: (id, items: SheetItem[]) => put(id, { items }, false),
              }}
            />
          </div>
          {guides.map((g) => (
            <span key={`${g.axis}${g.at}`} aria-hidden className="sheet-guide" style={g.axis === 'x' ? { left: g.at * look.scale, top: g.from * look.scale, width: 1.5, height: (g.to - g.from) * look.scale } : { top: g.at * look.scale, left: g.from * look.scale, height: 1.5, width: (g.to - g.from) * look.scale }} />
          ))}
          {element && f && (
            <div className="sheet-frame" data-held={held !== null || undefined} style={{ width: f.w * look.scale, height: f.h * look.scale, transform: `translate(${f.x * look.scale}px, ${f.y * look.scale}px) rotate(${f.turn ?? 0}deg)` }}>
              {!writing && (
                <>
                  {grips.map(({ u, v }) => (
                    <span key={`${u},${v}`} data-grip={`${u},${v}`} className="sheet-grip" data-side={u === 0 ? 'v' : v === 0 ? 'h' : undefined} style={{ left: `${(u + 1) * 50}%`, top: `${(v + 1) * 50}%` }} />
                  ))}
                  <span data-grip="turn" className="sheet-turn" title="Tourner">
                    <RotateCw size={14} strokeWidth={2.5} />
                  </span>
                </>
              )}
              {held && gesture.current?.what === 'turn' && <span className="sheet-angle">{Math.round(((f.turn ?? 0) + 180) % 360) - 180}°</span>}
            </div>
          )}
        </div>
      </div>
      {drawing && (
        <InkDesk
          view={{ scale: look.scale, left: look.left, up: look.up }}
          strokes={page.ink.strokes}
          autoAt={page.ink.autoAt}
          auto={autoOn(PAPERS[sheet.paper], null)}
          onStroke={page.ink.add}
          onRub={page.ink.rub}
          onHide={page.ink.hide}
          onChange={page.ink.change}
          onCopy={page.ink.copy}
          onLook={onLook}
          onWheel={onWheel}
          onDone={() => onDraw(false)}
        />
      )}
      <div className={`pointer-events-none absolute inset-x-3 bottom-4 flex justify-center max-md:bottom-3 [&>*]:pointer-events-auto ${drawing ? 'hidden' : ''}`}>
        <SheetTools
          object={object}
          sheet={sheet}
          element={element}
          panel={panel}
          onPanel={setPanel}
          onMake={make}
          onDraw={() => {
            pick(null);
            onDraw(true);
          }}
          onPut={(patch) => element && put(element.id, patch)}
          onPaper={(paper: keyof typeof PAPERS) => edit((doc) => setPaper(doc, paper))}
          onDuplicate={() => element && duplicate(element)}
          onRemove={() => element && remove(element.id)}
          onOrder={(by) => element && order(element, by)}
          onAlign={(to) => element && align(element, to)}
        />
      </div>
    </div>
  );
}
