import type { InkPoint, InkTool } from '@alvea/model/ink';
import type { Point } from '@alvea/model';

/**
 * The line under the pen, before it is part of the page (decision 0058). It is
 * painted the moment the pen says where it is, on canvases of its own: nothing
 * else of the screen is drawn again. The end that is still missing is painted
 * where the pen will be when the screen shows it, and forgotten at once.
 */

export interface WetWay {
  /** Straight to the glass, without waiting for the rest of the page, where the device can. */
  direct: boolean;
  /** How far ahead the end of the line is painted, in milliseconds. */
  lead: number;
}
export const WET_WAY: WetWay = { direct: true, lead: 12 };

interface Layer {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  /** What is painted on it, to wipe only that. */
  used: { x0: number; y0: number; x1: number; y1: number } | null;
}

export class Wet {
  private readonly pen: Layer;
  private readonly mark: Layer;
  private readonly tip: Layer;
  private on: Layer;
  private last: InkPoint | null = null;
  private middle: Point | null = null;
  private wiping: number | null = null;

  constructor(canvases: { pen: HTMLCanvasElement; mark: HTMLCanvasElement; tip: HTMLCanvasElement }, way: WetWay) {
    const layer = (canvas: HTMLCanvasElement, direct: boolean): Layer => ({ canvas, g: canvas.getContext('2d', { desynchronized: direct })!, used: null });
    this.pen = layer(canvases.pen, way.direct);
    this.mark = layer(canvases.mark, false);
    this.tip = layer(canvases.tip, false);
    this.on = this.pen;
  }

  size(w: number, h: number) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const l of [this.pen, this.mark, this.tip]) {
      const [cw, ch] = [Math.round(w * dpr), Math.round(h * dpr)];
      if (l.canvas.width !== cw || l.canvas.height !== ch) [l.canvas.width, l.canvas.height] = [cw, ch];
      l.g.setTransform(dpr, 0, 0, dpr, 0, 0);
      l.g.lineCap = l.g.lineJoin = 'round';
      l.used = null;
    }
  }

  begin(tool: InkTool, color: string) {
    this.on = tool === 'marker' ? this.mark : this.pen;
    this.last = this.middle = null;
    for (const l of [this.on, this.tip]) l.g.strokeStyle = l.g.fillStyle = color;
  }

  /** In pixels of the screen. */
  add(p: InkPoint) {
    const { last, middle } = this;
    this.last = p;
    if (!last) {
      this.middle = p;
      return this.dot(this.on, p);
    }
    // From the middle of a step to the middle of the next: a curve, with no corner where the pen gave a point.
    const to = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 };
    this.line(this.on, middle!, last, to, last.r + p.r);
    this.middle = to;
  }
  /** What is between the line and the pen: painted anew each time. */
  reach(to: Point | null) {
    this.wipe(this.tip);
    const { last, middle } = this;
    if (!last || !middle || this.on === this.mark) return;
    this.line(this.tip, middle, last, to ?? last, 2 * last.r);
  }

  private line({ g, ...l }: Layer, a: Point, by: Point, b: Point, width: number) {
    g.lineWidth = Math.max(0.6, width);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.quadraticCurveTo(by.x, by.y, b.x, b.y);
    g.stroke();
    for (const p of [a, by, b]) this.use(l.canvas, p, width);
  }
  private dot({ g, canvas }: Layer, p: InkPoint) {
    g.beginPath();
    g.arc(p.x, p.y, Math.max(0.3, p.r), 0, 2 * Math.PI);
    g.fill();
    this.use(canvas, p, 2 * p.r);
  }
  private use(canvas: HTMLCanvasElement, { x, y }: Point, width: number) {
    const l = canvas === this.pen.canvas ? this.pen : canvas === this.mark.canvas ? this.mark : this.tip;
    const r = width / 2 + 2;
    const u = l.used;
    l.used = { x0: Math.min(u?.x0 ?? Infinity, x - r), y0: Math.min(u?.y0 ?? Infinity, y - r), x1: Math.max(u?.x1 ?? -Infinity, x + r), y1: Math.max(u?.y1 ?? -Infinity, y + r) };
  }
  private wipe(l: Layer) {
    if (!l.used) return;
    const { x0, y0, x1, y1 } = l.used;
    l.g.clearRect(Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0) + 2, Math.ceil(y1 - y0) + 2);
    l.used = null;
  }

  /** The line is over, and the page has it now. */
  lift() {
    this.last = this.middle = null;
    this.wipe(this.tip);
    // A highlighter twice over itself would be darker for a moment: this one goes in the same breath.
    this.wipe(this.mark);
    this.later();
  }
  /**
   * The page shows it a moment later than this canvas would forget it: it waits,
   * so that nothing blinks. Another line that begins meanwhile is painted over it.
   */
  private later() {
    if (this.wiping !== null) cancelAnimationFrame(this.wiping);
    let frames = 3;
    const step = () => {
      if (this.last) return void (this.wiping = null);
      this.wiping = --frames > 0 ? requestAnimationFrame(step) : (this.wipe(this.pen), null);
    };
    this.wiping = requestAnimationFrame(step);
  }
  /** It was not a line, or the page moves: nothing of it stays. */
  drop() {
    this.last = this.middle = null;
    for (const l of [this.tip, this.mark, this.pen]) this.wipe(l);
  }
}
