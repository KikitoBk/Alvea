/**
 * A page being turned (decision 0048), as paper does: held by its outer edge, it
 * bends, and follows the hand. Drawn from a copy of the page as it is on the
 * screen, cut in upright strips one hinged to the next; the page itself, and
 * what one can do on it, are not touched.
 */
export interface Turning {
  /** 0: lying on the pile. 1: over on the other side. */
  set(q: number): void;
  /** Goes to one side or the other from where it is, then `done`. */
  go(to: 0 | 1, done: () => void): void;
  /** Where `go` was heading, at once. */
  finish(): void;
  /** Left where it is: the page is gone from the screen. */
  drop(): void;
  readonly q: number;
}

/** How far the hinge is behind the edge one holds: what makes it bend. */
const LAG = 0.42;
const WHOLE_MS = 720;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

const veil = (from: number, to: number) => `linear-gradient(90deg, rgb(74 44 18 / ${from}), rgb(74 44 18 / ${to}))`;

export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How far it is turned when its outer edge is `x` from the hinge, for a page `w` wide. */
export const turnedTo = (x: number, w: number): number => Math.acos(Math.max(-1, Math.min(1, x / w))) / Math.PI;

export function lift(layer: HTMLElement, shade: HTMLElement, page: HTMLElement): Turning {
  const [w, h] = [page.offsetWidth, page.offsetHeight];
  const count = w > 480 ? 14 : 10;
  // Whole pixels: between two, the light would come through.
  const strip = Math.ceil(w / count);
  const make = (parent: HTMLElement, name: string) => parent.appendChild(Object.assign(document.createElement('div'), { className: name }));
  layer.replaceChildren();
  layer.style.perspective = `${Math.max(1300, w * 3)}px`;
  const strips: { hinge: HTMLElement; front: HTMLElement; back: HTMLElement }[] = [];
  let parent = layer;
  for (let i = 0; i < count; i++) {
    const hinge = make(parent, 'sheet-strip');
    hinge.style.cssText = `width:${strip}px;height:${h}px;left:${i === 0 ? 0 : strip}px`;
    const face = (name: string) => {
      const el = make(hinge, name);
      // Under the next one by a pixel, for the same reason.
      el.style.width = `${i < count - 1 ? strip + 1 : w - strip * i}px`;
      return el;
    };
    const front = face('sheet-face');
    const copy = page.cloneNode(true) as HTMLElement;
    copy.style.marginLeft = `${-i * strip}px`;
    // Decoded already for the page itself: there at the first frame.
    copy.querySelectorAll('img').forEach((img) => (img.decoding = 'sync'));
    front.append(copy);
    const back = face('sheet-face sheet-face-back');
    back.style.backgroundColor = page.style.backgroundColor;
    strips.push({ hinge, front: make(front, 'sheet-dim'), back: make(back, 'sheet-dim') });
    parent = hinge;
  }

  let q = 0;
  let frame = 0;
  let last: (() => void) | null = null;
  const set = (next: number) => {
    q = clamp(next);
    const angle = (i: number) => (i < 0 ? 0 : Math.PI * smooth(clamp(q * (1 + LAG) - LAG * (1 - (Math.min(i, count - 1) + 1) / count))));
    // Between two strips, as dark as the one and as the other: a curve, not steps.
    const dark = (i: number) => Math.sin((angle(i - 1) + angle(i)) / 2);
    strips.forEach(({ hinge, front, back }, i) => {
      hinge.style.transform = `rotateY(${angle(i - 1) - angle(i)}rad)`;
      front.style.background = veil(dark(i) * 0.26, dark(i + 1) * 0.26);
      back.style.background = veil(0.04 + dark(i + 1) * 0.16, 0.04 + dark(i) * 0.16);
    });
    shade.style.opacity = `${Math.sin(Math.PI * q) * 0.9}`;
    // Over on the other side there is no pile to lie on: it goes.
    layer.style.opacity = `${1 - clamp((q - 0.8) / 0.2)}`;
  };
  const end = () => {
    cancelAnimationFrame(frame);
    const done = last;
    last = null;
    done?.();
    layer.replaceChildren();
    shade.style.opacity = '0';
  };
  return {
    set,
    go(to, done) {
      cancelAnimationFrame(frame);
      last = done;
      const from = q;
      const ms = Math.max(180, WHOLE_MS * Math.abs(to - from) ** 0.6);
      // From rest it gathers speed; let go in full flight, it only slows down.
      const ease = from === 0 || from === 1 ? (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2) : (t: number) => 1 - (1 - t) ** 2.4;
      let start: number | null = null;
      const step = (now: number) => {
        start ??= now;
        const t = clamp((now - start) / ms);
        set(from + (to - from) * ease(t));
        if (t < 1) frame = requestAnimationFrame(step);
        else end();
      };
      frame = requestAnimationFrame(step);
    },
    finish: end,
    drop: () => cancelAnimationFrame(frame),
    get q() {
      return q;
    },
  };
}
