import { flick, isInFrame, type Area, type Id, type Step } from '@alvea/model';
import type { Edge, Node, Viewport } from '@xyflow/react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePace, setPace, useVoyage } from '../../state/voyage';
import { useUi } from '../../state/ui';
import type { CanvasCamera } from './useCamera';

/** A finger that moves less is only touching. */
const STILL = 9;
/** When the hand did it, not when the page got to it: on a slow device a flick stays a flick. */
const when = (e: unknown): number => (e instanceof Event && e.timeStamp > 0 ? e.timeStamp : performance.now());
/** More than this many cards that change light do it at once: fading, each would be a picture of its own, and the flight would wait for all of them. */
const FADING = 40;
/** What one presents with goes away by itself. */
const SHOWN_MS = 2800;

export interface Stop {
  step: Step;
  name: string;
  /** Where it is now, with its card. */
  frame: Area;
}
interface Given {
  stage: RefObject<HTMLElement | null>;
  camera: CanvasCamera;
  stops: readonly Stop[];
  nodes: readonly Node[];
  edges: readonly Edge[];
  boxes(): ReadonlyArray<{ id: Id; box: Area }>;
  /** Where the camera is for a step, on this screen. */
  seat(stop: Stop): ReturnType<CanvasCamera['here']>;
  /** The canvas has its cards, where they are. */
  ready: boolean;
}

/**
 * Presenting a voyage (decision 0059): one touches and the camera goes to the
 * next step. One can look around at any time, open a card, and go on from where
 * one was.
 */
export function usePresenter(given: Given) {
  const on = useVoyage((s) => s.mode === 'present') && given.stops.length > 0;
  const stepId = useVoyage((s) => s.step);
  const open = useUi((s) => s.selectedId);
  const { seconds } = usePace();
  const latest = useRef(given);
  latest.current = given;
  const { stops, ready, nodes, edges } = given;
  const index = Math.max(0, stops.findIndex((s) => s.step.id === stepId));
  /** Looking around, away from the step. */
  const [away, setAway] = useState(false);
  const [landed, setLanded] = useState(false);
  const [shown, setShown] = useState(true);
  const now = useRef({ on, index, away });
  now.current = { on, index, away };

  const timer = useRef<number | undefined>(undefined);
  const show = () => {
    setShown(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShown(false), SHOWN_MS);
  };
  const goTo = (i: number) => {
    const { stops, camera, seat } = latest.current;
    const to = stops[Math.max(0, Math.min(stops.length - 1, i))];
    if (!to) return;
    useVoyage.setState({ step: to.step.id });
    setAway(false);
    setLanded(false);
    void camera.fly(seat(to)).then((there) => there && setLanded(true));
  };
  const next = () => {
    // At the end, one more touch says where one is.
    if (now.current.index >= latest.current.stops.length - 1 && !now.current.away) return show();
    goTo(now.current.index + 1);
  };
  const back = () => goTo(now.current.index - 1);
  const resume = () => goTo(now.current.index);
  const leave = () => {
    if (!now.current.on) return;
    latest.current.camera.stop();
    setPace(null);
    useVoyage.setState({ mode: 'prepare' });
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  /** Touched, nowhere in particular. */
  const tap = () => (now.current.away ? resume() : next());

  // It begins where one is in it, and starts again there after a page one opened.
  const began = useRef(false);
  useEffect(() => {
    if (!on) began.current = false;
    if (!on || !ready || began.current) return;
    began.current = true;
    show();
    resume();
  });

  // Full screen, and a screen that stays lit. Neither is owed: a phone can refuse both.
  useEffect(() => {
    if (!on) return;
    let lit: WakeLockSentinel | null = null;
    let over = false;
    const light = () => {
      if (document.hidden) return;
      navigator.wakeLock?.request('screen').then(
        (lock) => {
          if (over) void lock.release();
          else lit = lock;
        },
        () => {},
      );
    };
    let full = document.fullscreenElement !== null;
    const onFull = () => {
      // Left by the device's own gesture: that is leaving.
      if (full && !document.fullscreenElement) leave();
      full = document.fullscreenElement !== null;
    };
    light();
    document.addEventListener('visibilitychange', light);
    document.addEventListener('fullscreenchange', onFull);
    // Turned, or gone full screen: the step is framed for what the screen is now.
    const size = new ResizeObserver(() => {
      const { camera, stops, seat } = latest.current;
      const stop = stops[now.current.index];
      if (!began.current || now.current.away || !stop) return;
      if (camera.isFlying()) resume();
      else camera.look(seat(stop));
    });
    size.observe(latest.current.stage.current!);
    return () => {
      over = true;
      void lit?.release();
      size.disconnect();
      document.removeEventListener('visibilitychange', light);
      document.removeEventListener('fullscreenchange', onFull);
      // A page opened from a step comes back to it; anything else ends it.
      if (!useUi.getState().pageId && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, [on]);

  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]')) return;
      // What is open has its own Escape.
      if (useUi.getState().selectedId) return;
      const does = { ArrowRight: next, ArrowDown: next, ' ': next, PageDown: next, Enter: next, ArrowLeft: back, ArrowUp: back, PageUp: back, Backspace: back, Home: () => goTo(0), End: () => goTo(latest.current.stops.length - 1), Escape: leave }[e.key];
      if (!does) return;
      // A button one is on is pressed by its own keys.
      if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement).closest?.('button')) return;
      e.preventDefault();
      e.stopPropagation();
      does();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on]);

  // A card one closes brings back to the step.
  const opened = useRef(open);
  useEffect(() => {
    if (on && opened.current && !open) resume();
    opened.current = open;
  }, [on, open]);

  // By itself, if one wants it to: not while one looks at something.
  const last = index >= stops.length - 1;
  useEffect(() => {
    if (!on || seconds === null || !landed || away || open) return;
    const t = window.setTimeout(() => (last ? setPace(null) : next()), seconds * 1000);
    return () => window.clearTimeout(t);
  }, [on, seconds, landed, away, open, index, last]);

  // What is not in the step steps back a little. Straight on the page: 300 cards are not drawn again for it.
  const stop = on && !away ? stops[index] : undefined;
  useEffect(() => {
    const el = latest.current.stage.current;
    if (!el) return;
    const inside = stop && new Set(latest.current.boxes().flatMap(({ id, box }) => (id === stop.step.card || isInFrame(box, stop.frame) ? [id] : [])));
    const changed: Element[] = [];
    const mark = (one: Element, out: boolean) => one.hasAttribute('data-aside') !== out && changed.push(one);
    for (const n of el.querySelectorAll('.react-flow__node')) mark(n, Boolean(inside && !inside.has(n.getAttribute('data-id')!)));
    const ends = new Map(edges.map((e) => [e.id, e]));
    for (const n of el.querySelectorAll('.react-flow__edge')) {
      const e = ends.get(n.getAttribute('data-id')!);
      mark(n, Boolean(inside && e && !(inside.has(e.source) && inside.has(e.target))));
    }
    el.toggleAttribute('data-soft', changed.length <= FADING);
    for (const one of changed) one.toggleAttribute('data-aside');
  }, [stop?.step.id, stop?.frame, nodes, edges]);

  // A hand on the canvas: a touch, a flick, or a look around.
  const slow = useRef<number | undefined>(undefined);
  const hand = useRef<{ from: Viewport; at: number; moved: boolean } | null>(null);
  const hands = {
    onMoveStart: (e: unknown, v: Viewport) => {
      if (e && now.current.on) hand.current = { from: v, at: when(e), moved: false };
    },
    onMove: (e: unknown, v: Viewport) => {
      const h = hand.current;
      if (!e || !h || h.moved || (Math.hypot(v.x - h.from.x, v.y - h.from.y) < STILL && Math.abs(v.zoom / h.from.zoom - 1) < 0.02)) return;
      h.moved = true;
      latest.current.camera.stop();
      setLanded(false);
      show();
      // A flick is over by then.
      slow.current = window.setTimeout(() => setAway(true), 330);
    },
    onMoveEnd: (e: unknown, v: Viewport) => {
      const h = hand.current;
      hand.current = null;
      window.clearTimeout(slow.current);
      if (!e || !h || !now.current.on) return;
      if (!h.moved) {
        // A mouse that shook a little is still a click, that the canvas keeps for itself.
        if (e instanceof MouseEvent && !(e instanceof WheelEvent) && v.x !== h.from.x && !(e.target as Element).closest?.('.react-flow__node')) tap();
        return;
      }
      const way = v.zoom === h.from.zoom && !(e instanceof WheelEvent) ? flick({ x: v.x - h.from.x, y: v.y - h.from.y }, when(e) - h.at) : null;
      if (way) goTo(now.current.index + (way === 'next' ? 1 : -1));
      else setAway(true);
    },
  };

  return { on, index, stop: stops[index], away, shown, show, next, back, resume, leave, tap, hands };
}
