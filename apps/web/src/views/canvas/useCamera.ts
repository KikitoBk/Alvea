import { cameraWay, type Camera, type Screen } from '@alvea/model';
import { useReactFlow } from '@xyflow/react';
import { useMemo, useRef, type RefObject } from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** One fades out, then in, where the device asks for fewer animations. */
const FADE_MS = 220;

/** What looks at a canvas, and how it goes from one place to another (decision 0059). */
export function useCamera(stage: RefObject<HTMLElement | null>) {
  const { getViewport, setViewport } = useReactFlow();
  /** The flight that goes on; another one, or a hand, ends it. */
  const going = useRef(0);
  return useMemo(() => {
    const screen = (): Screen => ({ w: stage.current?.clientWidth || 1, h: stage.current?.clientHeight || 1 });
    const here = (): Camera => {
      const [{ x, y, zoom }, { w, h }] = [getViewport(), screen()];
      return { x: (w / 2 - x) / zoom, y: (h / 2 - y) / zoom, zoom };
    };
    const look = ({ x, y, zoom }: Camera) => {
      const { w, h } = screen();
      void setViewport({ x: w / 2 - x * zoom, y: h / 2 - y * zoom, zoom });
    };
    const land = () => {
      const el = stage.current;
      delete el?.dataset.flying;
      delete el?.dataset.fading;
    };
    const stop = () => {
      going.current++;
      land();
    };
    /** Resolves to whether it got there. */
    const fly = (to: Camera): Promise<boolean> => {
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
      const f = cameraWay(here(), to, screen());
      if (f.ms === 0) return Promise.resolve(true);
      el.dataset.flying = '';
      return new Promise((done) => {
        let start: number | null = null;
        const step = (now: number) => {
          if (going.current !== mine) return done(false);
          start ??= now;
          const t = (now - start) / f.ms;
          look(f.at(t));
          if (t < 1) return void requestAnimationFrame(step);
          land();
          done(true);
        };
        requestAnimationFrame(step);
      });
    };
    return { screen, here, look, fly, stop, isFlying: () => stage.current?.dataset.flying !== undefined || stage.current?.dataset.fading !== undefined };
  }, [stage, getViewport, setViewport]);
}
export type CanvasCamera = ReturnType<typeof useCamera>;
