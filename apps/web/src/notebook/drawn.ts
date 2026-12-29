import { SHEET_COLORS, inkOn, PAPERS, type AlvObject, type SheetElement } from '@alvea/model';
import { broughtBy, copied, movedBy, onPicture, pictureUnder, redrawn, rubbingOut, seenOnPicture, undone, type Drawn, type InkChange, type InkRow, type Stroke } from '@alvea/model/ink';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDrawing, useInk } from '../data/ink';
import { useSheet } from '../data/sheets';

/** One step back or forward: on the page itself, in what is drawn on it, or both at once. */
type Step = 'page' | { ink(rows: readonly InkRow[], id: () => string): InkChange | null } | { all: Step[] };

/**
 * A page being changed, and what is drawn on it (decision 0058). The two are
 * kept apart, and one goes back on them in the order one did them.
 */
export function useDrawnSheet(object: AlvObject) {
  const page = useSheet(object);
  const drawing = useDrawing(object.id);
  const strokes = useInk(object.id, true);
  const { history, sheet } = page;
  const steps = useRef<{ done: Step[]; undone: Step[]; group: Step[] | null }>({ done: [], undone: [], group: null });
  const [, tell] = useState(0);

  const did = (step: Step) => {
    const s = steps.current;
    if (s.group) return void s.group.push(step);
    s.done.push(step);
    s.undone = [];
    tell((n) => n + 1);
  };
  const latest = useRef(did);
  latest.current = did;
  useEffect(() => {
    // Not what going back or forward writes: only what one just did.
    const onStep = ({ type, origin }: { type: 'undo' | 'redo'; origin: unknown }) => type === 'undo' && origin !== history && latest.current('page');
    history.on('stack-item-added', onStep);
    return () => history.off('stack-item-added', onStep);
  }, [history]);

  const back = (step: Step, forward: boolean): Step | null => {
    if (step === 'page') return (forward ? history.redo() : history.undo()) ? 'page' : null;
    if ('all' in step) {
      const other = [...step.all].reverse().flatMap((s) => back(s, forward) ?? []);
      return other.length > 0 ? { all: other } : null;
    }
    const other = drawing.change((rows, id) => step.ink(rows, id) ?? { put: [], drop: [] });
    return other && { ink: () => other };
  };
  const go = (forward: boolean) => {
    const s = steps.current;
    const [from, to] = forward ? [s.undone, s.done] : [s.done, s.undone];
    // One that no longer changes anything (someone else took it away) is not a step.
    for (let step = from.pop(); step; step = from.pop()) {
      const other = back(step, forward);
      if (!other) continue;
      to.push(other);
      break;
    }
    tell((n) => n + 1);
  };
  const ink = (how: (rows: readonly InkRow[], id: () => string) => InkChange): readonly string[] => {
    history.stopCapturing();
    const other = drawing.change(how);
    if (!other) return [];
    history.clear(false, true);
    did({ ink: () => other });
    return broughtBy({ put: other.drop, drop: [] });
  };

  /** Where a stroke of the page is kept: on the picture under it, or on the page. */
  const kept = (stroke: Stroke, elements: readonly SheetElement[] = sheet.elements): { stroke: Stroke; on: string | null } => {
    const e = pictureUnder(stroke, elements);
    return e ? { stroke: movedBy(stroke, undone(onPicture(e))), on: e.id } : { stroke, on: null };
  };
  /** All of it, where it is on the page. */
  const laid = useMemo((): Drawn[] => {
    const at = new Map(sheet.elements.map((e) => [e.id, e]));
    return strokes.flatMap((s) => {
      const e = s.on ? at.get(s.on) : null;
      if (e === null) return [s];
      return e && seenOnPicture(s, e) ? [{ ...s, ...movedBy(s, onPicture(e)) }] : [];
    });
  }, [strokes, sheet.elements]);

  return {
    ...page,
    undo: () => go(false),
    redo: () => go(true),
    canUndo: steps.current.done.length > 0,
    canRedo: steps.current.undone.length > 0,
    /** Several changes that are one for whoever makes them. */
    together: (work: () => void) => {
      const s = steps.current;
      s.group = [];
      work();
      const all = s.group;
      s.group = null;
      if (all.length > 0) did(all.length === 1 ? all[0]! : { all });
    },
    ink: {
      strokes: laid,
      autoAt: (p: { x: number; y: number }) => (pictureUnder({ points: [{ ...p, r: 0 }] }, sheet.elements) ? SHEET_COLORS.ink : inkOn(PAPERS[sheet.paper])),
      hide: (ids: ReadonlySet<string> | null) => drawing.hide(ids),
      add: (stroke: Stroke) => {
        const { stroke: s, on } = kept(stroke);
        history.stopCapturing();
        history.clear(false, true);
        const name = drawing.add(s, on);
        did({ ink: (rows, id) => rubbingOut(rows, new Set([name]), id) });
      },
      rub: (ids: ReadonlySet<string>) => void ink((rows, id) => rubbingOut(rows, ids, id)),
      change: (list: ReadonlyArray<{ was: string; now: Stroke }>) => ink((rows, id) => redrawn(rows, list.map(({ was, now }) => ({ was, now: kept(now).stroke, on: kept(now).on })), id)),
      copy: (list: readonly Drawn[]) => ink((_, id) => ({ put: list.length > 0 ? copyOf(list, kept, id) : [], drop: [] })),
      /** What is drawn on a picture, on another one too. */
      follow: (from: string, to: string) => void ink((_, id) => copied(strokes.filter((s) => s.on === from), () => to, id)),
    },
  };
}
export type DrawnSheet = ReturnType<typeof useDrawnSheet>;

function copyOf(list: readonly Drawn[], kept: (stroke: Stroke) => { stroke: Stroke; on: string | null }, id: () => string) {
  const some = list.map((s) => kept(movedBy({ tool: s.tool, color: s.color, points: s.points }, { x: 5, y: 5, k: 1, turn: 0 })));
  return copied(some.map(({ stroke, on }, i) => ({ ...stroke, id: String(i), on })), (on) => on, id).put;
}
