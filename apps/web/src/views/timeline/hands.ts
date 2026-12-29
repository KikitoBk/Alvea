import { closer, flight, within, type Sight } from '@alvea/model';
import { useEffect, type RefObject } from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const eased = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** What one looks at, and how it goes from there: under the hand, on its own way after it, or to somewhere one asked for. */
export class Eye {
  /** How wide the screen is, and where its middle is once the glass is taken off. */
  width = 1000;
  middle = 500;
  private frame = 0;
  private going: ((now: number) => boolean) | null = null;
  private goal: { scale: number; x: number } | null = null;
  private toward: number | null = null;
  private drifting = 0;
  /** How far down the tracks one has gone, and how far one can. */
  rise = 0;
  most = 0;
  private resting = 0;
  /** Once nothing moves any more. */
  onRest: (() => void) | null = null;

  constructor(
    public sight: Sight,
    private readonly paint: () => void,
  ) {}

  /** Where a moment is on the screen, and what is at a place. */
  x(at: number) {
    return this.middle + (at - this.sight.at) / this.sight.scale;
  }
  when(x: number) {
    return this.sight.at + (x - this.middle) * this.sight.scale;
  }

  /** Paints once at the next frame, however often it is asked. */
  ask() {
    if (!this.frame) this.frame = requestAnimationFrame(this.step);
  }
  private step = (now: number) => {
    this.frame = 0;
    const more = this.going?.(now) ?? false;
    if (!more) this.going = null;
    this.paint();
    window.clearTimeout(this.resting);
    if (more) this.ask();
    else this.resting = window.setTimeout(() => this.onRest?.(), 140);
  };
  see(sight: Sight) {
    this.sight = within(sight);
    this.ask();
  }
  get moving() {
    return this.going !== null;
  }
  stop() {
    this.going = null;
    this.goal = null;
    this.toward = null;
    this.drifting = 0;
  }
  end() {
    this.stop();
    window.clearTimeout(this.resting);
    cancelAnimationFrame(this.frame);
    // React may take it up again where it left it.
    this.frame = 0;
  }

  /** As a camera would: back, over, and down. */
  fly(to: Sight) {
    this.stop();
    const way = flight(this.sight, within(to), this.width);
    if (calm() || way.length < 1e-3) return this.see(to);
    const lasts = Math.max(260, Math.min(1500, way.length * 420));
    let from = 0;
    this.going = (now) => {
      from ||= now;
      const t = Math.min(1, (now - from) / lasts);
      this.sight = way.at(eased(t));
      return t < 1;
    };
    this.ask();
  }
  /** Down the tracks, or up. */
  climb(by: number) {
    this.rise = Math.max(0, Math.min(this.most, this.rise + by));
    this.ask();
  }
  /** The same, to a place, smoothly. */
  climbTo(rise: number) {
    const [from, to] = [this.rise, Math.max(0, Math.min(this.most, rise))];
    if (calm()) return this.climb(to - from);
    this.stop();
    let since = 0;
    this.going = (now) => {
      since ||= now;
      const t = Math.min(1, (now - since) / 320);
      this.rise = from + (to - from) * eased(t);
      return t < 1;
    };
    this.ask();
  }
  /** Goes along by itself, for as long as something is held at the edge. `speed`: pixels in a millisecond. */
  drift(speed: number) {
    const already = this.drifting !== 0;
    if (speed === 0) return void (already && this.stop());
    if (!already) this.stop();
    this.drifting = speed;
    if (already) return;
    let last = 0;
    this.going = (now) => {
      const dt = last ? Math.min(50, now - last) : 16;
      last = now;
      this.sight = within({ ...this.sight, at: this.sight.at + this.drifting * dt * this.sight.scale });
      return true;
    };
    this.ask();
  }
  /** Goes on a little after the hand lets go. `speed`: pixels in a millisecond; `up`: down the tracks. */
  slide(speed: number, up = false) {
    if (Math.abs(speed) < 0.05 || calm()) return;
    let last = 0;
    this.going = (now) => {
      const dt = last ? Math.min(50, now - last) : 16;
      last = now;
      if (up) this.climb(-speed * dt);
      else this.sight = within({ ...this.sight, at: this.sight.at - speed * dt * this.sight.scale });
      speed *= Math.exp(-dt / 320);
      return Math.abs(speed) > 0.02;
    };
    this.ask();
  }
  /** So many pixels further; asked again on the way, it adds up. */
  along(by: number) {
    const to = within({ scale: this.sight.scale, at: (this.toward ?? this.sight.at) + by * this.sight.scale }).at;
    this.stop();
    this.toward = to;
    let last = 0;
    this.going = (now) => {
      const dt = last ? Math.min(50, now - last) : 16;
      last = now;
      const left = to - this.sight.at;
      const done = calm() || Math.abs(left) < this.sight.scale / 2;
      this.sight = { ...this.sight, at: done ? to : this.sight.at + left * (1 - Math.exp(-dt / 90)) };
      if (done) this.toward = null;
      return !done;
    };
    this.ask();
  }
  /** Each notch of a wheel is a jump: it gets there smoothly. `x`: what stays where it is. */
  wheel(by: number, x: number) {
    this.toward = null;
    this.goal = { scale: within({ at: 0, scale: (this.goal?.scale ?? this.sight.scale) / by }).scale, x: x - this.middle };
    let last = 0;
    this.going = (now) => {
      const goal = this.goal;
      if (!goal) return false;
      const left = Math.log(this.sight.scale / goal.scale);
      const dt = last ? Math.min(50, now - last) : 16;
      last = now;
      const done = calm() || Math.abs(left) < 0.002;
      this.sight = closer(this.sight, Math.exp(done ? left : left * (1 - Math.exp(-dt / 70))), goal.x);
      if (done) this.goal = null;
      return !done;
    };
    this.ask();
  }
}

/** What a hand does with a thing it holds: how it is held, taken along, and let go. */
export interface Lift {
  start(el: HTMLElement, e: PointerEvent): void;
  move(e: PointerEvent): void;
  /** `null`: given up. */
  end(e: PointerEvent | null): void;
  /** One step before or after, with the keyboard. */
  step(el: HTMLElement, by: 1 | -1): void;
}
/** How long one waits on a thing to take it, as in the other views. */
const HOLD = 260;

/**
 * One finger goes along, two go nearer, the wheel too; the arrows and + and -
 * do the same. A finger that goes along opens nothing; one that waits on a
 * thing takes it.
 */
export function useHands(box: RefObject<HTMLElement | null>, eye: Eye, onToday: () => void, lift: Lift) {
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const down = new Map<number, { x: number; y: number }>();
    const at = new Map<number, number>();
    let moved = false;
    /** Which way the finger went first: along, or down the tracks when they do not all fit. */
    let up: { y: number } | null = null;
    /** The pointer that holds a thing. */
    let holding: number | null = null;
    let waiting = 0;
    const wait = (item: HTMLElement, e: PointerEvent) => {
      waiting = window.setTimeout(() => {
        waiting = 0;
        holding = e.pointerId;
        el.classList.remove('is-held');
        el.setPointerCapture(e.pointerId);
        lift.start(item, e);
      }, HOLD);
    };
    const noWait = () => {
      window.clearTimeout(waiting);
      waiting = 0;
    };
    let speed = 0;
    let last = 0;
    let edge = 0;
    const left = () => (edge = el.getBoundingClientRect().left);
    const spread = () => {
      const [a = 0, b] = [...at.values()];
      return { center: b === undefined ? a : (a + b) / 2, apart: b === undefined ? 0 : Math.max(24, Math.abs(a - b)) };
    };
    /** The buttons and the menus over it have their own. */
    const apart = (e: Event) => (e.target as Element).closest('[data-apart]') !== null;
    const onDown = (e: PointerEvent) => {
      if (apart(e) || holding !== null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (at.size === 0) {
        moved = false;
        up = null;
      }
      noWait();
      left();
      if (at.size >= 2) return;
      const item = (e.target as Element).closest<HTMLElement>('.timeline-item:not([data-said="life"])');
      if (at.size === 0 && item && !eye.moving) wait(item, e);
      // It stops under the finger, and that is all this touch does.
      if (eye.moving) moved = true;
      eye.stop();
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      at.set(e.pointerId, e.clientX);
      speed = 0;
      last = e.timeStamp;
      el.classList.add('is-held');
    };
    const onMove = (e: PointerEvent) => {
      if (holding === e.pointerId) {
        const from = down.get(e.pointerId)!;
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4) moved = true;
        return lift.move(e);
      }
      const was = at.get(e.pointerId);
      if (was === undefined || holding !== null) return;
      if (!moved) {
        const from = down.get(e.pointerId)!;
        const [dx, dy] = [Math.abs(e.clientX - from.x), Math.abs(e.clientY - from.y)];
        const enough = e.pointerType === 'mouse' ? 4 : 9;
        if (dx < enough && dy < enough) return;
        noWait();
        if (dx < enough && eye.most === 0) return;
        moved = true;
        if (dy > dx && eye.most > 0 && at.size === 1) up = { y: from.y };
      }
      if (!el.hasPointerCapture(e.pointerId)) for (const id of at.keys()) el.setPointerCapture(id);
      if (up && at.size === 1) {
        const step = e.clientY - up.y;
        up.y = e.clientY;
        at.set(e.pointerId, e.clientX);
        eye.climb(-step);
        const dt = Math.max(1, e.timeStamp - last);
        last = e.timeStamp;
        speed = speed * 0.7 + (step / dt) * 0.3;
        return;
      }
      up = null;
      const before = spread();
      at.set(e.pointerId, e.clientX);
      const after = spread();
      const by = before.apart && after.apart ? after.apart / before.apart : 1;
      const step = after.center - before.center;
      const s = by === 1 ? eye.sight : closer(eye.sight, by, before.center - edge - eye.middle);
      eye.see({ ...s, at: s.at - step * s.scale });
      const dt = Math.max(1, e.timeStamp - last);
      last = e.timeStamp;
      speed = at.size > 1 ? 0 : speed * 0.7 + (step / dt) * 0.3;
    };
    const onUp = (e: PointerEvent) => {
      if (!at.delete(e.pointerId)) return;
      down.delete(e.pointerId);
      noWait();
      if (holding === e.pointerId) {
        holding = null;
        // A finger that waited has asked for something else than to open it.
        if (e.pointerType !== 'mouse') moved = true;
        return lift.end(e.type === 'pointerup' ? e : null);
      }
      // The finger that stays goes on from where it is.
      for (const [id, x] of at) down.set(id, { x, y: down.get(id)?.y ?? 0 });
      if (at.size > 0) return;
      el.classList.remove('is-held');
      // Held still before it left: it stays there.
      if (moved && e.type === 'pointerup' && e.timeStamp - last < 60) eye.slide(speed, up !== null);
      if (!eye.moving) eye.ask();
    };
    /** Escape puts back what one holds. */
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || holding === null) return;
      e.stopPropagation();
      e.preventDefault();
      at.delete(holding);
      holding = null;
      moved = true;
      lift.end(null);
    };
    const onClick = (e: MouseEvent) => {
      if (!moved || e.detail === 0 || apart(e)) return;
      e.stopPropagation();
      e.preventDefault();
    };
    const onWheel = (e: WheelEvent) => {
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
      const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
      // On the name of a track, it goes down to the others.
      if (eye.most > 0 && !e.ctrlKey && (e.target as Element).closest('.timeline-shelf')) {
        e.preventDefault();
        return eye.climb(dy);
      }
      if (apart(e)) return;
      e.preventDefault();
      if (!e.ctrlKey && (e.shiftKey || Math.abs(dx) > Math.abs(dy))) {
        eye.stop();
        return eye.see({ ...eye.sight, at: eye.sight.at + (Math.abs(dx) > Math.abs(dy) ? dx : dy) * eye.sight.scale });
      }
      eye.wheel(Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022)), e.clientX - left());
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, [role=dialog], [role=menu], [role=radiogroup]')) return;
      const item = (e.target as HTMLElement).closest<HTMLElement>('.timeline-item');
      if (e.shiftKey && item && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        return lift.step(item, e.key === 'ArrowLeft' ? -1 : 1);
      }
      const down = { ArrowUp: -90, ArrowDown: 90 }[e.key];
      const along = { ArrowLeft: -0.22, ArrowRight: 0.22, PageUp: -0.85, PageDown: 0.85 }[e.key];
      const nearer = { '+': 1.7, '=': 1.7, '-': 1 / 1.7, _: 1 / 1.7 }[e.key];
      if (down && eye.most > 0) eye.climb(down);
      else if (along) eye.along(along * eye.width);
      else if (nearer) eye.wheel(nearer, eye.middle);
      else if (e.key === 'Home') onToday();
      else return;
      e.preventDefault();
    };
    // What takes the focus beside the screen would pull the whole along.
    const still = () => (el.scrollLeft = el.scrollTop = 0);
    el.addEventListener('scroll', still);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('click', onClick, true);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onEscape, true);
    return () => {
      noWait();
      window.removeEventListener('keydown', onEscape, true);
      el.removeEventListener('scroll', still);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('keydown', onKey);
    };
  }, [box, eye, onToday, lift]);
}
