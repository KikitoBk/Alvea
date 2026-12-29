import type { AlvObject, CanvasLayout, Id } from '@alvea/model';
import { ON_CANVAS, boxOf, broughtBy, copied, drawing, drawingFor, movedBy, onCanvas, redrawn, rubbingOut, undone, type Box, type Drawn, type InkChange, type InkRow, type Stroke } from '@alvea/model/ink';
import { useEffect, useMemo, useReducer, useRef } from 'react';
import { gather, whole } from '../../data/acts';
import { useDb } from '../../data/hooks';
import { drawingOf, useInks } from '../../data/ink';
import { deleteObject, eraseObjects } from '../../data/repo';

/** A drawing as it lies on the canvas. */
export interface Laid {
  id: Id;
  at: CanvasLayout;
  strokes: readonly Drawn[];
  /** Less what one is moving or rubbing out. */
  shown: readonly Drawn[];
  /** In its own units; null when nothing is left of it. */
  box: Box | null;
}
type How = (rows: readonly InkRow[], id: () => string) => InkChange;
/** One step back or forward can be about several drawings. */
type Step = ReadonlyArray<{ id: Id; how: How }>;
interface Given {
  drawings: readonly AlvObject[];
  /** Where they are; `saved`: only where someone put them. */
  positions: ReadonlyMap<Id, CanvasLayout>;
  saved: ReadonlyMap<Id, CanvasLayout> | null;
  /** What one can draw on, from the bottom one to the top one, in units of drawing. */
  cards(): ReadonlyArray<{ id: Id; box: Box }>;
  zoom(): number;
  /** Makes one, there. */
  make(id: Id, at: CanvasLayout): Promise<unknown>;
}

/** Words and schemes stay in one piece when they are this close, as one sees it; from afar, not what is at the other end of the canvas. */
const [NEAR, FARTHEST] = [64, 96];

/**
 * What is drawn by hand on a canvas (decision 0058). One draws anywhere: a line
 * goes to the drawing beside it, or begins another. Going back is by line while
 * one draws; once done, all of it is one action of the app.
 */
export function useDrawings(given: Given) {
  const db = useDb();
  const latest = useRef(given);
  latest.current = given;
  const [, tell] = useReducer((n: number) => n + 1, 0);
  /** Begun since one draws: shown before the database has them. */
  const fresh = useRef(new Map<Id, CanvasLayout>());
  const session = useRef<{ since: number; used: Set<Id>; last: Id | null; done: Step[]; undone: Step[] }>({ since: 0, used: new Set(), last: null, done: [], undone: [] });

  const { drawings, positions, saved } = given;
  const ids = useMemo(() => {
    const known = drawings.map((o) => o.id);
    return [...known, ...[...fresh.current.keys()].filter((id) => !known.includes(id))];
    // `fresh` changes with a new drawing only, that `tell` shows.
  }, [drawings, fresh.current.size]);
  const inks = useInks(ids);
  const cache = useRef(new Map<Id, Laid>());
  const kept = useRef<readonly Laid[]>([]);
  const now = ids.flatMap((id): Laid[] => {
    const at = (saved?.has(id) ? null : fresh.current.get(id)) ?? positions.get(id);
    const ink = inks.get(id);
    if (!at || !ink) return [];
    const before = cache.current.get(id);
    if (before && before.at === at && before.strokes === ink.strokes && before.shown === ink.shown) return [before];
    const next = { id, at, strokes: ink.strokes, shown: ink.shown, box: before?.strokes === ink.strokes ? before.box : boxOf(ink.strokes) };
    cache.current.set(id, next);
    return [next];
  });
  // The same list as long as nothing of it changed.
  if (now.length !== kept.current.length || now.some((l, i) => l !== kept.current[i])) kept.current = now;
  const laid = kept.current;

  // The same lines, where they are on the canvas: each worked out once.
  const spots = useRef(new Map<string, { of: Drawn; at: CanvasLayout; out: Drawn }>());
  const strokes = useMemo(() => {
    const out: Drawn[] = [];
    const next = new Map<string, { of: Drawn; at: CanvasLayout; out: Drawn }>();
    for (const { id, at, strokes } of laid)
      for (const s of strokes) {
        const before = spots.current.get(s.id);
        const spot = before && before.of === s && before.at === at ? before : { of: s, at, out: { ...s, ...movedBy(s, onCanvas(at)), on: id } };
        next.set(s.id, spot);
        out.push(spot.out);
      }
    spots.current = next;
    return out;
  }, [laid]);

  const roomOn = (l: Laid) => (l.box ? boxOf([movedBy({ tool: 'pen', color: 'auto', points: [{ x: l.box.left, y: l.box.top, r: 0 }, { x: l.box.right, y: l.box.bottom, r: 0 }] }, onCanvas(l.at))]) : null);
  const reach = () => Math.min(NEAR / latest.current.zoom(), FARTHEST) / ON_CANVAS;
  const homeOf = (box: Box, but?: Id): { id: Id } | { on: Id | null } =>
    drawingFor(box, laid.filter((l) => l.id !== but).map((l) => ({ id: l.id, box: roomOn(l), on: l.at.on ?? null })), latest.current.cards(), reach(), session.current.last);
  const atOf = (id: Id) => laid.find((l) => l.id === id)?.at ?? fresh.current.get(id)!;

  /** The drawing for something new there: the one beside it, or another one. */
  const home = (box: Box, but?: Id): Id => {
    const found = homeOf(box, but);
    if ('id' in found) return found.id;
    const id = crypto.randomUUID();
    const at: CanvasLayout = { x: Math.round(box.left * ON_CANVAS), y: Math.round(box.top * ON_CANVAS), ...(found.on ? { on: found.on } : {}) };
    fresh.current.set(id, at);
    drawingOf(db, id).after(latest.current.make(id, at));
    return id;
  };
  const did = (step: Step) => {
    const s = session.current;
    if (step.length === 0) return;
    for (const { id } of step) s.used.add(id);
    s.last = step.at(-1)!.id;
    s.done.push(step);
    s.undone = [];
    tell();
  };
  /** Does it, and returns how to take it back, and what it brought. */
  const change = (parts: Step): { back: Step; names: string[] } => {
    const names: string[] = [];
    const back = parts.flatMap(({ id, how }) => {
      const other = drawingOf(db, id).change(how);
      if (!other) return [];
      names.push(...broughtBy({ put: other.drop, drop: [] }));
      return [{ id, how: () => other }];
    });
    return { back: back.reverse(), names };
  };
  const doing = (parts: Step): string[] => {
    const { back, names } = change(parts);
    did(back);
    return names;
  };
  const go = (forward: boolean) => {
    const s = session.current;
    const [from, to] = forward ? [s.undone, s.done] : [s.done, s.undone];
    for (let step = from.pop(); step; step = from.pop()) {
      const { back } = change(step);
      if (back.length === 0) continue;
      to.push(back);
      break;
    }
    tell();
  };
  const own = (s: Drawn): Id => s.on!;
  const byDrawing = <T,>(list: readonly T[], of: (t: T) => Id): [Id, T[]][] => {
    const out = new Map<Id, T[]>();
    for (const t of list) out.set(of(t), [...(out.get(of(t)) ?? []), t]);
    return [...out];
  };
  const into = (id: Id, s: Stroke): Stroke => movedBy(s, undone(onCanvas(atOf(id))));

  const ink = {
    strokes,
    hide: (names: ReadonlySet<string> | null) => {
      for (const l of laid) drawingOf(db, l.id).hide(names && l.strokes.some((s) => names.has(s.id)) ? names : null);
    },
    add: (stroke: Stroke) => {
      const id = home(boxOf([stroke])!);
      const name = drawingOf(db, id).add(into(id, stroke), null);
      did([{ id, how: (rows, row) => rubbingOut(rows, new Set([name]), row) }]);
    },
    rub: (names: ReadonlySet<string>) =>
      void doing(byDrawing(strokes.filter((s) => names.has(s.id)), own).map(([id]) => ({ id, how: (rows, row) => rubbingOut(rows, names, row) }))),
    change: (list: ReadonlyArray<{ was: string; now: Stroke }>): string[] => {
      const at = new Map(strokes.map((s) => [s.id, s]));
      const parts = byDrawing(list.filter((x) => at.has(x.was)), (x) => own(at.get(x.was)!)).flatMap(([id, some]): Step => {
        const stay = [{ id, how: ((rows, row) => redrawn(rows, some.map(({ was, now }) => ({ was, now: into(id, now), on: null })), row)) as How }];
        const names = new Set(some.map((x) => x.was));
        const rest = strokes.filter((s) => own(s) === id && !names.has(s.id));
        if (rest.length === 0 || some.every(({ was, now }) => now.points === at.get(was)!.points)) return stay;
        // Taken away from the rest: it is a drawing of its own, or part of the one it is now beside.
        const [box, left] = [boxOf(some.map((x) => x.now))!, boxOf(rest)!];
        const r = reach();
        if (box.left <= left.right + r && left.left <= box.right + r && box.top <= left.bottom + r && left.top <= box.bottom + r) return stay;
        const to = home(box, id);
        return [
          { id, how: (rows, row) => rubbingOut(rows, names, row) },
          { id: to, how: (_, row) => drawing(some.map(({ now }) => ({ stroke: into(to, now), on: null })), row) },
        ];
      });
      return doing(parts);
    },
    copy: (list: readonly Drawn[]): string[] =>
      doing(byDrawing(list, own).map(([id, some]) => ({ id, how: (_, row) => copied(some.map((s) => ({ ...s, ...into(id, movedBy({ tool: s.tool, color: s.color, points: s.points }, { x: 5, y: 5, k: 1, turn: 0 })) })), () => null, row) }))),
    undo: () => go(false),
    redo: () => go(true),
    canUndo: session.current.done.length > 0,
    canRedo: session.current.undone.length > 0,
  };

  const begin = () => (session.current = { since: Date.now(), used: new Set(), last: null, done: [], undone: [] });
  /** Done drawing: what one did is one action, and what is empty was nothing. */
  const finish = () => whole(ended());
  const ended = async () => {
    const { since, used } = session.current;
    const begun = new Set(fresh.current.keys());
    begin();
    if (used.size === 0) return;
    const all = [...used].map((id) => drawingOf(db, id));
    await Promise.all(all.map((d) => d.done()));
    const empty = all.filter((d) => d.strokes.length === 0).map((d) => d.id);
    const never = empty.filter((id) => begun.has(id));
    if (never.length > 0) await eraseObjects(db, never);
    for (const id of empty) if (!begun.has(id)) await deleteObject(db, id);
    gather(since, 'dessin', new Set(never));
    for (const id of begun) fresh.current.delete(id);
    tell();
  };
  const ending = useRef(finish);
  ending.current = finish;
  useEffect(() => () => void ending.current(), []);

  return { laid, ink, begin, finish };
}
