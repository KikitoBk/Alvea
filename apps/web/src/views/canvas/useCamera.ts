import { cameraWay, type Camera, type Flight, type Screen } from '@alvea/model';
import { useReactFlow } from '@xyflow/react';
import { useMemo, useRef, type RefObject } from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** One fades out, then in, where the device asks for fewer animations. */
const FADE_MS = 220;

/** Two images of a flight, at most, are this far apart; between them it goes straight. */
const STEP_MS = 24;

/** A flight that goes on. */
interface Flying {
  way: Flight;
  /** When it left, once it has. */
  begun: number | null;
  played: Animation | null;
}
const timeIn = ({ way, begun }: Flying) => (begun === null ? 0 : Math.min(1, (performance.now() - begun) / way.ms));

/** The browser flies over a picture it takes of the canvas. One serves until one is that much closer, or that much further; the first is taken while one waits. */
const [FIRST, CLOSER, FURTHER] = [1.4, 2, 3];
/** Where a flight is cut, in time, so that no picture is ever a big one: with 300 cards, a single one for the whole flight took it seconds. */
function legsOf(way: Flight): number[] {
  const legs: number[] = [];
  const n = Math.ceil(way.ms / STEP_MS);
  const zooms = Array.from({ length: n + 1 }, (_, i) => way.at(i / n).zoom);
  let from = 0;
  for (let i = 1; i < n; i++) {
    const [then, now, next] = [zooms[from]!, zooms[i]!, zooms[i + 1]!];
    const up = now > then;
    if (up ? next < now || now / then >= (legs.length ? CLOSER : FIRST) : next > now || then / now >= FURTHER) {
      legs.push(i / n);
      from = i;
    }
  }
  return [...legs, 1];
}

/** What looks at a canvas, and how it goes from one place to another (decision 0059). */
export function useCamera(stage: RefObject<HTMLElement | null>) {
  const { getViewport, setViewport } = useReactFlow();
  /** The flight that goes on; another one, or a hand, ends it. */
  const going = useRef(0);
  const flight = useRef<Flying | null>(null);
  return useMemo(() => {
    const screen = (): Screen => ({ w: stage.current?.clientWidth || 1, h: stage.current?.clientHeight || 1 });
    const here = (): Camera => {
      if (flight.current) return flight.current.way.at(timeIn(flight.current));
      const [{ x, y, zoom }, { w, h }] = [getViewport(), screen()];
      return { x: (w / 2 - x) / zoom, y: (h / 2 - y) / zoom, zoom };
    };
    const seen = ({ x, y, zoom }: Camera, { w, h }: Screen) => ({ x: w / 2 - x * zoom, y: h / 2 - y * zoom, zoom });
    const look = (at: Camera) => void setViewport(seen(at, screen()));
    const land = () => {
      const el = stage.current;
      flight.current?.played?.cancel();
      flight.current = null;
      delete el?.dataset.flying;
      delete el?.dataset.fading;
    };
    /** Where it is by now, for good. */
    const stop = () => {
      going.current++;
      if (flight.current) look(here());
      land();
    };
    /** Resolves to whether it got there. */
    const fly = (to: Camera): Promise<boolean> => {
      const from = here();
      stop();
      const mine = going.current;
      const el = stage.current;
      if (!el) return Promise.resolve(false);
      if (calm()) {
        el.dataset.fading = '';
        return new Promise((done) =>
          window.setTimeout(() => {
            if (going.current !== mine) return done(false);
            look(to);
            land();
            window.setTimeout(() => done(going.current === mine), FADE_MS);
          }, FADE_MS),
        );
      }
      const size = screen();
      const way = cameraWay(from, to, size);
      const all = el.querySelector<HTMLElement>('.react-flow__viewport');
      if (way.ms === 0 || !all) return Promise.resolve(true);
      const css = (at: Camera) => {
        const { x, y, zoom } = seen(at, size);
        return `translate(${x}px, ${y}px) scale(${zoom})`;
      };
      const legs = legsOf(way);
      const f = (flight.current = { way, begun: null as number | null, played: null as Animation | null });
      el.dataset.flying = '';
      return new Promise((done) => {
        const leg = (i: number) => {
          if (going.current !== mine) return done(false);
          const t = timeIn(f);
          while (i < legs.length && legs[i]! <= t) i++;
          if (i >= legs.length) {
            look(to);
            land();
            return done(true);
          }
          const until = legs[i]!;
          const n = Math.ceil(((until - t) * way.ms) / STEP_MS);
          const before = f.played;
          const played = all.animate(Array.from({ length: n + 1 }, (_, k) => ({ transform: css(way.at(t + ((until - t) * k) / n)) })), { duration: (until - t) * way.ms, fill: 'forwards' });
          f.played = played;
          before?.cancel();
          // It leaves once the browser has its picture: nothing of the way is skipped.
          void played.ready.then(() => (f.begun ??= performance.now()), () => {});
          played.finished.then(
            () => {
              if (going.current !== mine) return done(false);
              if (way.at(until).zoom >= way.at(t).zoom) return leg(i + 1);
              // Drawing back: one still image, on which it takes a coarser picture.
              all.style.transform = css(way.at(until));
              played.cancel();
              f.played = null;
              requestAnimationFrame(() => requestAnimationFrame(() => leg(i + 1)));
            },
            () => done(false),
          );
        };
        leg(0);
      });
    };
    return { screen, here, look, fly, stop, isFlying: () => stage.current?.dataset.flying !== undefined || stage.current?.dataset.fading !== undefined };
  }, [stage, getViewport, setViewport]);
}
export type CanvasCamera = ReturnType<typeof useCamera>;
