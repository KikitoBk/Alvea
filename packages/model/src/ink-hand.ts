/**
 * Who draws, who moves (decision 0058). With a pen, the pen draws, a finger
 * moves the page, and the palm that rests on the glass is nothing. Without one,
 * a finger draws and two move. Pure: told what touches the screen, it says what
 * to make of it.
 */
import type { Point } from './sheets';

export interface Contact extends Point {
  id: number;
  kind: 'pen' | 'touch' | 'mouse';
  /** In milliseconds. */
  at: number;
  /** How wide it is on the screen, when the device says so. */
  size?: number;
  /** The other end of the pen, or its button. */
  rub?: boolean;
}
export type HandOrder =
  /** This one draws from here (`rub`: it rubs out). */
  | { do: 'draw'; id: number; rub: boolean }
  /** What had begun was not a line: nothing of it stays. */
  | { do: 'drop' }
  | { do: 'end' }
  /** One looks around: how far since the last time, and how much closer since it `began`. */
  | { do: 'look'; at: Point; by: Point; ratio: number; began: boolean };

/** After the pen leaves, a hand may still be there for a moment. */
const PALM_MS = 500;
/** Wider than a finger. */
const PALM = 64;
/** A finger that moves less is only resting. */
const REST = 8;
/** A second finger this soon after the first: they came together, to move. */
const TOGETHER_MS = 260;
const TOGETHER = 28;

export class InkHand {
  /** A pen was seen on this device: fingers no longer draw. */
  pen: boolean;
  /** What draws now. */
  drawing: number | null = null;
  private from: (Point & { at: number }) | null = null;
  private far = 0;
  private penAt = -Infinity;
  private readonly fingers = new Map<number, Point>();
  private readonly palms = new Set<number>();
  private apart: number | null = null;
  private looks = false;

  constructor(pen: boolean) {
    this.pen = pen;
  }

  /** The pen is near, without touching. Returns whether it is the first time one is seen. */
  hover(at: number): boolean {
    this.penAt = at;
    const first = !this.pen;
    this.pen = true;
    return first;
  }

  down(c: Contact): HandOrder[] {
    if (c.kind !== 'touch') {
      if (this.drawing !== null && c.kind === 'mouse') return [];
      const out: HandOrder[] = this.drawing !== null ? [{ do: 'drop' }] : [];
      if (c.kind === 'pen') {
        this.hover(c.at);
        // What was there before it is the hand that holds it.
        for (const id of this.fingers.keys()) this.palms.add(id);
        this.fingers.clear();
        this.settle();
      }
      return [...out, this.begin(c)];
    }
    const pen = this.pen && (this.drawing !== null || c.at - this.penAt < PALM_MS);
    if (pen || (c.size ?? 0) > PALM) {
      this.palms.add(c.id);
      return [];
    }
    if (this.pen) {
      this.fingers.set(c.id, { x: c.x, y: c.y });
      this.settle();
      return [];
    }
    if (this.drawing === null && this.fingers.size === 0 && !this.looks) {
      this.fingers.set(c.id, { x: c.x, y: c.y });
      return [this.begin(c)];
    }
    // A line that is well under way goes on: the other finger is one that slipped.
    if (this.drawing !== null && !(c.at - this.from!.at < TOGETHER_MS || this.far < TOGETHER)) {
      this.palms.add(c.id);
      return [];
    }
    const out: HandOrder[] = this.drawing !== null ? [{ do: 'drop' }] : [];
    this.drawing = null;
    this.fingers.set(c.id, { x: c.x, y: c.y });
    this.looks = true;
    this.settle();
    return out;
  }

  move(c: Contact): HandOrder[] {
    if (c.kind === 'pen') this.penAt = c.at;
    if (c.id === this.drawing) {
      this.far = Math.max(this.far, Math.hypot(c.x - this.from!.x, c.y - this.from!.y));
      if (this.fingers.has(c.id)) this.fingers.set(c.id, { x: c.x, y: c.y });
      return [];
    }
    const before = this.fingers.get(c.id);
    if (!before || this.drawing !== null || (!this.pen && !this.looks)) return [];
    const [a, b] = [...this.fingers.keys()];
    const now = { x: c.x, y: c.y };
    if (b === undefined) {
      // After two fingers, the one that stays does not carry the page along, unless a pen draws.
      if (!this.pen) {
        this.fingers.set(c.id, now);
        return [];
      }
      if (this.apart === null && Math.hypot(now.x - before.x, now.y - before.y) < REST) return [];
      this.fingers.set(c.id, now);
      const began = this.apart === null;
      this.apart = 1;
      return [{ do: 'look', at: now, by: began ? { x: 0, y: 0 } : { x: now.x - before.x, y: now.y - before.y }, ratio: 1, began }];
    }
    this.fingers.set(c.id, now);
    if (c.id !== a && c.id !== b) return [];
    const [p, q] = [this.fingers.get(a!)!, this.fingers.get(b)!];
    const d = Math.max(1, Math.hypot(p.x - q.x, p.y - q.y));
    const began = this.apart === null;
    if (began) this.apart = d;
    return [{ do: 'look', at: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, by: { x: (now.x - before.x) / 2, y: (now.y - before.y) / 2 }, ratio: d / this.apart!, began }];
  }

  /** `lost`: the system took it, as it does with a palm. */
  up(id: number, at: number, lost = false): HandOrder[] {
    this.palms.delete(id);
    const finger = this.fingers.delete(id);
    if (finger) this.settle();
    if (this.fingers.size === 0) this.looks = false;
    if (id !== this.drawing) return [];
    this.drawing = null;
    if (this.pen && !finger) this.penAt = at;
    // A pen that leaves the glass by its edge has drawn all the same.
    return [lost && finger ? { do: 'drop' } : { do: 'end' }];
  }

  private begin(c: Contact): HandOrder {
    this.drawing = c.id;
    this.from = { x: c.x, y: c.y, at: c.at };
    this.far = 0;
    return { do: 'draw', id: c.id, rub: c.rub ?? false };
  }
  /** Other fingers: how far apart they are is counted from here. */
  private settle() {
    this.apart = null;
  }
}
