import { SHEET, type Point } from '@alvea/model';
import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';

/** A round button of the bars over a page. */
export const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink disabled:opacity-35';

/** Room around the page, for what floats over it. */
export interface Room {
  top: number;
  bottom: number;
  side: number;
}
interface Look {
  /** How much closer than the whole page. */
  k: number;
  x: number;
  y: number;
}
const WHOLE: Look = { k: 1, x: 0, y: 0 };
export const CLOSEST = 5;

/** Where the page is on the screen: whole, or closer. `scale`: pixels for a millimetre. */
export function useStage(ref: RefObject<HTMLElement | null>, room: Room) {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [look, setLook] = useState(WHOLE);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref]);

  const { top, bottom, side } = room;
  const fit = Math.max(0.5, Math.min((size.w - 2 * side) / SHEET.width, (size.h - top - bottom) / SHEET.height));
  const middle = useMemo(() => ({ x: size.w / 2, y: top + (size.h - top - bottom) / 2 }), [size, top, bottom]);

  /** Never further than the whole page, never lost out of the screen. */
  const held = useCallback(
    ({ k, x, y }: Look): Look => {
      if (k <= 1.02) return WHOLE;
      const most = Math.min(CLOSEST, k);
      const slack = (page: number, seen: number) => Math.max(0, (page * fit * most - seen) / 2 + 24);
      const [mx, my] = [slack(SHEET.width, size.w), slack(SHEET.height, size.h - top - bottom)];
      return { k: most, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
    },
    [fit, size, top, bottom],
  );
  const now = held(look);
  const scale = fit * now.k;
  const left = middle.x + now.x - (SHEET.width * scale) / 2;
  const up = middle.y + now.y - (SHEET.height * scale) / 2;

  /** A point of the screen, on the page. */
  const toPage = (p: Point): Point => ({ x: (p.x - left) / scale, y: (p.y - up) / scale });
  /** Closer or further, what is under the hand staying there; `by`: it also moves. */
  const zoomAt = (p: Point, k: number, by: Point = { x: 0, y: 0 }) =>
    setLook(() => {
      const next = Math.max(1, Math.min(CLOSEST, k));
      const on = toPage(p);
      return held({ k: next, x: p.x + by.x - middle.x - (on.x - SHEET.width / 2) * fit * next, y: p.y + by.y - middle.y - (on.y - SHEET.height / 2) * fit * next });
    });
  /** What is there, as wide as the screen. */
  const zoomTo = (b: { left: number; right: number; top: number }, y: number) => {
    const k = Math.max(1.4, Math.min(3, (size.w - 36) / ((b.right - b.left) * fit)));
    setLook(held({ k, x: -((b.left + b.right) / 2 - SHEET.width / 2) * fit * k, y: -(y - SHEET.height / 2) * fit * k }));
  };
  const pan = (by: Point) => setLook((l) => held({ ...held(l), x: held(l).x + by.x, y: held(l).y + by.y }));
  const whole = useCallback(() => setLook(WHOLE), []);
  return { scale, left, up, k: now.k, closer: now.k > 1, toPage, zoomAt, zoomTo, pan, whole, narrow: size.w < 640 };
}
