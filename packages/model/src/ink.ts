/**
 * Drawing by hand, on a page of a notebook and on a canvas (decision 0058).
 * A stroke is a line of points, each with its radius: what is drawn is worked
 * out from them, sharp at any size, on a screen and on paper. Pure. Apart from
 * the index (`@alvea/model/ink`): only what shows a drawing loads it.
 *
 * Millimetres everywhere, as on a page; a canvas has its own way to them.
 */
import { SHEET_COLORS, rotate, type Point, type SheetColor, type SheetElement, pictureIn } from './sheets';

export interface InkPoint extends Point {
  /** Half of how thick it is there. */
  r: number;
}
export type InkTool = 'pen' | 'marker';
/** `auto`: what reads on what is behind, whatever it is. */
export type InkColor = SheetColor | 'auto';
export interface Stroke {
  tool: InkTool;
  color: InkColor;
  points: InkPoint[];
}
/** How thick, in millimetres. */
export const INK_WIDTHS: Record<InkTool, readonly [number, number, number]> = { pen: [0.4, 0.8, 1.6], marker: [3.5, 5.5, 9] };
/** What is under a highlighter is still read through it. */
export const MARKER_OPACITY = 0.42;

// ---------------------------------------------------------------------------
// From the hand to a line

/** Where a pen says it is, and when. `pressure`: null when the device has none. */
export interface Touch extends Point {
  pressure: number | null;
  /** In milliseconds. */
  at: number;
}
/** What a pen presses when it does not say how hard: as thick as one chose. */
export const PRESSED = 0.48;
/** A pen that weighs draws thicker. Without pressure, the same all along. */
export function radiusFor(width: number, pressure: number | null): number {
  if (pressure === null) return width / 2;
  return (width / 2) * (0.38 + 1.12 * Math.min(1, Math.max(0, pressure)) ** 0.8);
}

/**
 * Takes away the trembling, not the movement (the « one euro » filter): slow,
 * it smooths; fast, it follows. The line is never more than a quarter of a
 * millimetre behind the pen.
 */
export function steady(width: number) {
  const SLOW_HZ = 7;
  const FOLLOW = 0.75; // Hz for each mm/s
  let last: Touch | null = null;
  let [x, y, vx, vy, p] = [0, 0, 0, 0, 0];
  return (t: Touch): InkPoint => {
    if (!last) [x, y, p] = [t.x, t.y, t.pressure ?? 0];
    else {
      const dt = Math.max(0.5, Math.min(50, t.at - last.at)) / 1000;
      const mix = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
      const slow = mix(25);
      vx += slow * ((t.x - last.x) / dt - vx);
      vy += slow * ((t.y - last.y) / dt - vy);
      const k = mix(SLOW_HZ + FOLLOW * Math.hypot(vx, vy));
      x += k * (t.x - x);
      y += k * (t.y - y);
      // How hard one presses changes more slowly than where one is.
      if (t.pressure !== null) p += mix(9) * (t.pressure - p);
    }
    last = t;
    return { x, y, r: radiusFor(width, t.pressure === null ? null : p) };
  };
}

/**
 * Where the pen will be in a moment, for what is on the screen to meet it: a
 * screen shows things a little late. Straight on, less where it turns, nothing
 * when it slows down: rather short than wrong.
 */
export function ahead(points: readonly Touch[], ms: number): Point | null {
  const c = points.at(-1);
  // Far enough back for the grid of the sensor not to be taken for a direction.
  const b = points.findLast((p) => c && c.at - p.at >= 10);
  const a = points.findLast((p) => b && b.at - p.at >= 10);
  if (!c || !b || !a) return null;
  const now = { x: (c.x - b.x) / (c.at - b.at), y: (c.y - b.y) / (c.at - b.at) };
  const was = { x: (b.x - a.x) / (b.at - a.at), y: (b.y - a.y) / (b.at - a.at) };
  const [speed, before] = [Math.hypot(now.x, now.y), Math.hypot(was.x, was.y)];
  if (speed < 0.01 || before < 0.01) return null;
  const straight = Math.max(0, (now.x * was.x + now.y * was.y) / (speed * before));
  const reach = ms * straight ** 2 * Math.min(1, speed / before);
  const far = Math.min(1, 3 / Math.max(1e-6, speed * reach));
  return { x: c.x + now.x * reach * far, y: c.y + now.y * reach * far };
}

/** Finer than anyone sees on a page, even close to it. */
const FINE = 0.045;
/** Only the points the line needs: what is between two of them is where one would draw it. */
export function simplified(points: readonly InkPoint[], fine = FINE): InkPoint[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const todo: Array<[number, number]> = [[0, points.length - 1]];
  while (todo.length > 0) {
    const [i, j] = todo.pop()!;
    const [a, b] = [points[i]!, points[j]!];
    const [dx, dy, dr] = [b.x - a.x, b.y - a.y, b.r - a.r];
    const long = dx * dx + dy * dy;
    let [far, at] = [fine, -1];
    for (let n = i + 1; n < j; n++) {
      const p = points[n]!;
      const t = long > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
      const d = Math.max(Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy), Math.abs(p.r - a.r - t * dr) * 0.8);
      if (d > far) [far, at] = [d, n];
    }
    if (at > 0) {
      keep[at] = 1;
      todo.push([i, at], [at, j]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// ---------------------------------------------------------------------------
// Short, in a text

/** A fiftieth of a millimetre, and a hundredth for how thick. */
const GRAIN = 50;
const THICK = 100;
/** One letter each, none that a JSON would write in two. */
const LETTERS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '"' && c !== '\\');
const RANK = new Map(LETTERS.map((c, i) => [c, i]));
const N = LETTERS.length; // 93
const NEAR = 40;
const TWO = 11;
const TWO_MOST = Math.floor((TWO * N) / 2);

function put(v: number): string {
  if (Math.abs(v) <= NEAR) return LETTERS[v + NEAR]!;
  const past = v > 0 ? v - NEAR - 1 : v + NEAR + 1;
  // A sign for each: zero, on both sides, is taken by the letter before.
  const n = past >= 0 && v > 0 ? past * 2 : -past * 2 + 1;
  if (n < 2 * TWO_MOST) return LETTERS[2 * NEAR + 1 + Math.floor(n / N)]! + LETTERS[n % N]!;
  return LETTERS[N - 1]! + LETTERS[Math.floor(n / N / N) % N]! + LETTERS[Math.floor(n / N) % N]! + LETTERS[n % N]!;
}
function reader(text: string) {
  let i = 0;
  const next = () => {
    const r = RANK.get(text[i++] ?? '');
    if (r === undefined) throw new Error('cut');
    return r;
  };
  return {
    more: () => i < text.length,
    letter: next,
    number: (): number => {
      const c = next();
      if (c <= 2 * NEAR) return c - NEAR;
      const n = c === N - 1 ? (next() * N + next()) * N + next() : (c - 2 * NEAR - 1) * N + next();
      return n % 2 === 0 ? n / 2 + NEAR + 1 : -((n - 1) / 2) - NEAR - 1;
    },
  };
}

const TOOLS: readonly InkTool[] = ['pen', 'marker'];
/** Only ever added to: a colour is stored by its place. */
const COLORS: readonly InkColor[] = ['auto', 'ink', 'stone', 'sand', 'white', 'honey', 'copper', 'coral', 'rose', 'violet', 'blue', 'lagoon', 'sage'];
export const INK_COLORS = COLORS;

export function strokeText({ tool, color, points }: Stroke): string {
  const q = points.map((p) => [Math.round(p.x * GRAIN), Math.round(p.y * GRAIN), Math.round(p.r * THICK)] as const);
  const same = q.every((p) => p[2] === q[0]![2]);
  let out = LETTERS[TOOLS.indexOf(tool) * 2 + (same ? 1 : 0)]! + LETTERS[Math.max(0, COLORS.indexOf(color))]!;
  let [x, y, r] = [0, 0, 0];
  for (const [i, p] of q.entries()) {
    out += put(p[0] - x) + put(p[1] - y) + (i === 0 || !same ? put(p[2] - r) : '');
    [x, y, r] = p;
  }
  return out;
}
/** null for what this version cannot read: the rest is drawn all the same. */
export function readStroke(text: unknown): Stroke | null {
  if (typeof text !== 'string') return null;
  try {
    const read = reader(text);
    const kind = read.letter();
    const tool = TOOLS[kind >> 1];
    const color = COLORS[read.letter()] ?? 'auto';
    const points: InkPoint[] = [];
    let [x, y, r] = [0, 0, 0];
    while (read.more()) {
      x += read.number();
      y += read.number();
      if (points.length === 0 || kind % 2 === 0) r += read.number();
      points.push({ x: x / GRAIN, y: y / GRAIN, r: r / THICK });
    }
    return tool && points.length > 0 ? { tool, color, points } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Drawn

/** The curve between two points of a line: a cubic, by its two handles. */
interface Piece {
  a: InkPoint;
  b: InkPoint;
  c1: Point;
  c2: Point;
}
/** Past this, the hand turned back: a corner, not a curve. */
const CORNER = Math.cos((62 * Math.PI) / 180);
function pieces(points: readonly InkPoint[]): Piece[] {
  const n = points.length;
  const far = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
  /** Which way the line goes through a point, for a length of one: none at a corner or an end. */
  const way = points.map((p, i): Point | null => {
    const [a, b] = [points[i - 1], points[i + 1]];
    if (!a || !b) return null;
    const [da, db] = [far(a, p), far(p, b)];
    if (da < 1e-6 || db < 1e-6) return null;
    const [ua, ub] = [{ x: (p.x - a.x) / da, y: (p.y - a.y) / da }, { x: (b.x - p.x) / db, y: (b.y - p.y) / db }];
    if (ua.x * ub.x + ua.y * ub.y < CORNER) return null;
    // The nearer neighbour says more about the direction here.
    const w = { x: (ua.x * db + ub.x * da) / (da + db), y: (ua.y * db + ub.y * da) / (da + db) };
    const long = Math.hypot(w.x, w.y);
    return { x: w.x / long, y: w.y / long };
  });
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => {
    const [a, b] = [points[i]!, points[i + 1]!];
    const third = far(a, b) / 3;
    const [out, into] = [way[i], way[i + 1]];
    // An end goes on the way the other side came.
    const c1 = out ? { x: a.x + out.x * third, y: a.y + out.y * third } : null;
    const c2 = into ? { x: b.x - into.x * third, y: b.y - into.y * third } : null;
    const middle = (from: Point, to: Point) => ({ x: from.x + (to.x - from.x) / 2, y: from.y + (to.y - from.y) / 2 });
    return { a, b, c1: c1 ?? middle(a, c2 ?? b), c2: c2 ?? middle(b, c1 ?? a) };
  });
}

const short = (v: number) => String(Math.round(v * 100) / 100).replace(/^(-?)0\./, '$1.');
const pair = (p: Point) => `${short(p.x)} ${short(p.y)}`;

/** Drawn with a stroke of one width: the lightest for a screen, when the line is as thick all along. */
export const isEven = ({ points }: Stroke): boolean => points.every((p) => Math.abs(p.r - points[0]!.r) < 0.006);
/** The middle of the line. */
export function linePath({ points }: Stroke): string {
  const first = points[0]!;
  // A dot is a line of no length: its ends are round.
  if (points.length === 1) return `M${pair(first)}h.01`;
  return `M${pair(first)}${pieces(points).map((p) => `C${pair(p.c1)} ${pair(p.c2)} ${pair(p.b)}`).join('')}`;
}

/** Half a turn, in straight steps too short to be seen: a PDF has no arcs, and a page is the same everywhere. */
const stepsOf = (r: number) => Math.max(5, Math.ceil(12 * Math.sqrt(r)));
/** From one side of an end to the other, around it. */
function* around({ x, y, r }: InkPoint, from: number, turn: number, steps: number): Generator<string> {
  for (let i = 1; i < steps; i++) yield `${short(x + r * Math.cos(from + (turn * i) / steps))} ${short(y + r * Math.sin(from + (turn * i) / steps))}`;
}
const disc = (p: InkPoint) => `M${short(p.x + p.r)} ${short(p.y)}L${[...around(p, 0, 2 * Math.PI, 2 * stepsOf(p.r))].join('L')}z`;
/** Along the curves, close enough together for the sides to look round. */
function along(points: readonly InkPoint[]): Array<InkPoint & { nx: number; ny: number; corner: boolean }> {
  const out: Array<InkPoint & { nx: number; ny: number; corner: boolean }> = [];
  const all = pieces(points);
  for (const [i, { a, b, c1, c2 }] of all.entries()) {
    const turn = (p: Point, q: Point, s: Point, t: Point) => Math.abs(Math.atan2((q.x - p.x) * (t.y - s.y) - (q.y - p.y) * (t.x - s.x), (q.x - p.x) * (t.x - s.x) + (q.y - p.y) * (t.y - s.y)));
    const steps = Math.min(10, Math.max(1, Math.ceil((turn(a, c1, c1, c2) + turn(c1, c2, c2, b)) / 0.24)));
    for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      const [k0, k1, k2, k3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      const [d0, d1, d2] = [u * u, 2 * u * t, t * t];
      const [tx, ty] = [d0 * (c1.x - a.x) + d1 * (c2.x - c1.x) + d2 * (b.x - c2.x), d0 * (c1.y - a.y) + d1 * (c2.y - c1.y) + d2 * (b.y - c2.y)];
      const long = Math.hypot(tx, ty) || 1;
      out.push({ x: k0 * a.x + k1 * c1.x + k2 * c2.x + k3 * b.x, y: k0 * a.y + k1 * c1.y + k2 * c2.y + k3 * b.y, r: u * a.r + t * b.r, nx: -ty / long, ny: tx / long, corner: false });
    }
    // Where the hand turned back, the two sides do not meet: a disc joins them.
    const next = all[i + 1];
    if (next) {
      const [p, q] = [{ x: b.x - c2.x, y: b.y - c2.y }, { x: next.c1.x - b.x, y: next.c1.y - b.y }];
      const [lp, lq] = [Math.hypot(p.x, p.y), Math.hypot(q.x, q.y)];
      if (lp > 0 && lq > 0 && (p.x * q.x + p.y * q.y) / (lp * lq) < 0.94) {
        out.at(-1)!.corner = true;
        out.push({ ...b, nx: -q.y / lq, ny: q.x / lq, corner: false });
      }
    }
  }
  return out;
}
/** All around the line: what is filled, on a screen and on paper. Only straight steps: `M`, `L` and `z`. */
export function outlinePath(stroke: Stroke): string {
  const { points } = stroke;
  if (points.length === 1) return disc(points[0]!);
  const line = along(points);
  const side = (k: 1 | -1) => line.map((p) => `${short(p.x + k * p.nx * p.r)} ${short(p.y + k * p.ny * p.r)}`);
  const [first, last] = [line[0]!, line.at(-1)!];
  const end = (p: (typeof line)[number], k: 1 | -1) => [...around(p, Math.atan2(k * p.ny, k * p.nx), -Math.PI, stepsOf(p.r))];
  return `M${[...side(1), ...end(last, 1), ...side(-1).reverse(), ...end(first, -1)].join('L')}z${line.filter((p) => p.corner).map(disc).join('')}`;
}

// ---------------------------------------------------------------------------
// Where it is

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export function boxOf(strokes: readonly Pick<Stroke, 'points'>[]): Box | null {
  const out: Box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const { points } of strokes)
    for (const { x, y, r } of points) {
      if (x - r < out.left) out.left = x - r;
      if (x + r > out.right) out.right = x + r;
      if (y - r < out.top) out.top = y - r;
      if (y + r > out.bottom) out.bottom = y + r;
    }
  return out.left === Infinity ? null : out;
}
const apart = (a: Point, b: Point, p: Point) => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const long = dx * dx + dy * dy;
  const t = long > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const side = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
const cross = (a: Point, b: Point, c: Point, d: Point) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
/** Whether a rubber that goes from one point to another touches the line. */
export function touches({ points }: Pick<Stroke, 'points'>, from: Point, to: Point, reach: number): boolean {
  for (const [i, a] of points.entries()) {
    const b = points[i + 1] ?? (i === 0 ? a : null);
    if (!b) return false;
    const near = reach + Math.max(a.r, b.r);
    if (Math.min(apart(a, b, from), apart(a, b, to), apart(from, to, a), apart(from, to, b)) <= near || cross(a, b, from, to)) return true;
  }
  return false;
}
/** Whether most of the line is in what one drew around it. */
export function isWithin({ points }: Pick<Stroke, 'points'>, around: readonly Point[]): boolean {
  if (around.length < 3) return false;
  const holds = (p: Point) => {
    let odd = false;
    for (let i = 0, j = around.length - 1; i < around.length; j = i++) {
      const [a, b] = [around[i]!, around[j]!];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
    }
    return odd;
  };
  // A long straight line has two points: those between count too.
  const some = points.flatMap((p, i) => {
    const b = points[i + 1];
    const n = b ? Math.max(1, Math.ceil(Math.hypot(b.x - p.x, b.y - p.y) / 2)) : 1;
    return Array.from({ length: n }, (_, k) => (b ? { x: p.x + ((b.x - p.x) * k) / n, y: p.y + ((b.y - p.y) * k) / n } : p));
  });
  return some.filter(holds).length > some.length * 0.55;
}

/** Moved, turned, made larger: the same in both directions. */
export interface Place extends Point {
  k: number;
  turn: number;
}
export const NO_MOVE: Place = { x: 0, y: 0, k: 1, turn: 0 };
export function placed(p: Point, at: Place): Point {
  const q = rotate({ x: p.x * at.k, y: p.y * at.k }, at.turn);
  return { x: at.x + q.x, y: at.y + q.y };
}
/** What `outer` does to what `inner` did. (Never called `then`: a module that exports one is taken for a promise.) */
export const followedBy = (outer: Place, inner: Place): Place => ({ ...placed(inner, outer), k: outer.k * inner.k, turn: outer.turn + inner.turn });
/** Back to where it was. */
export function undone(at: Place): Place {
  const back = rotate({ x: -at.x / at.k, y: -at.y / at.k }, -at.turn);
  return { x: back.x, y: back.y, k: 1 / at.k, turn: -at.turn };
}
export const movedBy = (stroke: Stroke, at: Place): Stroke => ({ ...stroke, points: stroke.points.map((p) => ({ ...placed(p, at), r: p.r * at.k })) });

/** What is drawn on a picture is measured on the picture itself, as if it were this wide, whole. */
export const PICTURE = 200;
type Shown = Pick<SheetElement, 'x' | 'y' | 'w' | 'h' | 'turn' | 'ratio' | 'cx' | 'cy' | 'zoom'>;
/** From a picture to the page: what one draws on it follows it, and what it shows. */
export function onPicture(e: Shown): Place {
  const seen = pictureIn(e);
  const at = rotate({ x: seen.left * e.w, y: seen.top * (e.h ?? 1) }, e.turn ?? 0);
  return { x: e.x + at.x, y: e.y + at.y, k: (seen.w * e.w) / PICTURE, turn: e.turn ?? 0 };
}
/** How much of a line is in the frame of a picture. The line is on the page. */
function partIn({ points }: Pick<Stroke, 'points'>, e: Shown): number {
  const inside = points.filter((p) => {
    const q = rotate({ x: p.x - e.x, y: p.y - e.y }, -(e.turn ?? 0));
    return q.x >= 0 && q.x <= e.w && q.y >= 0 && q.y <= (e.h ?? 0);
  });
  return inside.length / points.length;
}
/** The picture a line is drawn on: the one over the others, if most of the line is on it. `elements` from the bottom one to the top one. */
export function pictureUnder(stroke: Pick<Stroke, 'points'>, elements: readonly SheetElement[]): SheetElement | null {
  return elements.findLast((e) => e.kind === 'picture' && e.hash !== undefined && partIn(stroke, e) >= 0.5) ?? null;
}
/** A line of a picture (measured on it) is seen as long as some of it is in the frame. */
export const seenOnPicture = (stroke: Stroke, e: Shown): boolean => partIn(movedBy(stroke, onPicture(e)), e) >= 0.25;

// ---------------------------------------------------------------------------
// Stored

/**
 * What an object holds of drawing is rows of `view_items` that stand for
 * themselves, like those of a tree: some strokes each, written once and never
 * changed, or the names of those one rubbed out. Whoever draws at the same time
 * writes other rows: put together in any order, they give the same drawing, and
 * no line is lost. A page saved again does not send its drawing again.
 */
export interface InkRow {
  id: string;
  layout: { ink: 1; /** Which element of the page they are on. */ on?: string; s: string[] } | { ink: 1; off: string[] };
}
export interface Drawn extends Stroke {
  /** Its row, and its place in it. */
  id: string;
  on: string | null;
}
const MARK = '.ink.';
/** Rows sort as they were drawn: what comes last is over the rest. */
export const inkRowId = (object: string, at: number, random: string): string => `${object}${MARK}${at.toString(36).padStart(9, '0')}${random}`;
export const isInkRowId = (id: unknown): boolean => typeof id === 'string' && id.includes(MARK);
const nameOf = (rowId: string) => rowId.slice(rowId.lastIndexOf(MARK) + MARK.length);

export function readInkRow(id: string, layout: string | null): InkRow | null {
  try {
    const l = JSON.parse(layout ?? 'null') as { ink?: unknown; s?: unknown; off?: unknown } | null;
    return l?.ink === 1 && (Array.isArray(l.s) || Array.isArray(l.off)) ? { id, layout: l as InkRow['layout'] } : null;
  } catch {
    return null;
  }
}
const known = new WeakMap<object, Array<Drawn | null>>();
/** The strokes of a row: read once, as it never changes. */
function strokesOf(row: InkRow): Array<Drawn | null> {
  const { layout } = row;
  if (!('s' in layout)) return [];
  let out = known.get(layout);
  if (!out) {
    out = layout.s.map((text, i) => {
      const stroke = readStroke(text);
      return stroke && { ...stroke, id: `${nameOf(row.id)}/${i}`, on: layout.on ?? null };
    });
    known.set(layout, out);
  }
  return out;
}
const rubbed = (rows: readonly InkRow[]) => new Set(rows.flatMap((r) => ('off' in r.layout ? r.layout.off : [])));
/** The drawing its rows make. */
export function drawnIn(rows: readonly InkRow[]): Drawn[] {
  const off = rubbed(rows);
  return [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap((r) => strokesOf(r).flatMap((s) => (s && !off.has(s.id) ? [s] : [])));
}

/** What one does to a drawing: rows that come, rows that go. Taken back, it is the other way round. */
export interface InkChange {
  put: InkRow[];
  drop: InkRow[];
}
export const reversed = ({ put, drop }: InkChange): InkChange => ({ put: drop, drop: put });
/**
 * Several changes as one: what was rubbed out then put back never leaves. Written
 * one by one, an app closed in the middle would have kept the middle.
 */
export function together(changes: readonly InkChange[]): InkChange {
  const [put, drop] = [new Map<string, InkRow>(), new Map<string, InkRow>()];
  for (const c of changes) {
    for (const r of c.drop) if (!put.delete(r.id)) drop.set(r.id, r);
    // A row never changes: put back, it is the one that was there.
    for (const r of c.put) if (!drop.delete(r.id)) put.set(r.id, r);
  }
  return { put: [...put.values()], drop: [...drop.values()] };
}
export const rowsWith = (rows: readonly InkRow[], { put, drop }: InkChange): InkRow[] => {
  const gone = new Set([...drop, ...put].map((r) => r.id));
  return [...rows.filter((r) => !gone.has(r.id)), ...put];
};
/** Some new strokes, in one row for each element they are on. `id` makes a new one at each call. */
export function drawing(strokes: ReadonlyArray<{ stroke: Stroke; on: string | null }>, id: () => string): InkChange {
  const by = new Map<string | null, string[]>();
  for (const { stroke, on } of strokes) by.set(on, [...(by.get(on) ?? []), strokeText(stroke)]);
  return { put: [...by].map(([on, s]) => ({ id: id(), layout: { ink: 1, ...(on ? { on } : {}), s } })), drop: [] };
}
/** Whole strokes, rubbed out. A row that has none left goes, and what was said of it. */
export function rubbingOut(rows: readonly InkRow[], strokes: ReadonlySet<string>, id: () => string): InkChange {
  const off = rubbed(rows);
  const left = (r: InkRow) => strokesOf(r).filter((s) => s && !off.has(s.id) && !strokes.has(s.id)).length;
  const touched = (r: InkRow) => strokesOf(r).some((s) => s && strokes.has(s.id));
  const drop = rows.filter((r) => touched(r) && left(r) === 0);
  const gone = new Set(drop.map((r) => nameOf(r.id)));
  const about = (stroke: string) => gone.has(stroke.slice(0, stroke.lastIndexOf('/')));
  drop.push(...rows.filter((r) => 'off' in r.layout && r.layout.off.every(about)));
  const rest = [...strokes].filter((s) => !about(s));
  return { put: rest.length > 0 ? [{ id: id(), layout: { ink: 1, off: rest } }] : [], drop };
}
/** Moved or recoloured: new strokes in the place of those. */
export function redrawn(rows: readonly InkRow[], strokes: ReadonlyArray<{ was: string; now: Stroke; on: string | null }>, id: () => string): InkChange {
  const { put, drop } = rubbingOut(rows, new Set(strokes.map((s) => s.was)), id);
  return { put: [...put, ...drawing(strokes.map(({ now, on }) => ({ stroke: now, on })), id).put], drop };
}

/** The strokes a change brings, by their names: those one goes on holding after moving them. */
export const broughtBy = ({ put }: InkChange): string[] => put.flatMap((r) => ('s' in r.layout ? r.layout.s.map((_, i) => `${nameOf(r.id)}/${i}`) : []));
/** Another one of a drawing: the same strokes, on another element or another object. */
export const copied = (strokes: readonly Drawn[], on: (was: string | null) => string | null, id: () => string): InkChange => drawing(strokes.map((s) => ({ stroke: s, on: on(s.on) })), id);

/** What is behind says it, or the colour one chose. */
export const inkColor = (color: InkColor, auto: string): string => (color === 'auto' ? auto : SHEET_COLORS[color]);

// ---------------------------------------------------------------------------
// On a canvas

/** Pixels of a canvas, not zoomed, for one unit of a drawing: a line is as thick there as on a page. */
export const ON_CANVAS = 4;
/** Where a drawing is on a canvas, as a place in units of drawing. Its layout says where its own origin is: more drawn at its left moves nothing. */
export const onCanvas = ({ x, y, k = 1 }: { x: number; y: number; k?: number }): Place => ({ x: x / ON_CANVAS, y: y / ON_CANVAS, k, turn: 0 });

const overlap = (a: Box, b: Box, reach: number) => a.left <= b.right + reach && b.left <= a.right + reach && a.top <= b.bottom + reach && b.top <= a.bottom + reach;
const partOf = (box: Box, of: Box) => {
  const [w, h] = [Math.min(box.right, of.right) - Math.max(box.left, of.left), Math.min(box.bottom, of.bottom) - Math.max(box.top, of.top)];
  // A straight line has no surface: what counts is how long it is.
  const side = (part: number, whole: number) => (whole < 1e-6 ? (part >= 0 ? 1 : 0) : Math.max(0, part) / whole);
  return side(w, box.right - box.left) * side(h, box.bottom - box.top);
};
/** The card something is drawn on: the one over the others, if most of it is there. From the bottom one to the top one. */
export const cardUnder = (box: Box, cards: ReadonlyArray<{ id: string; box: Box }>): string | null => cards.findLast((c) => partOf(box, c.box) >= 0.5)?.id ?? null;

/**
 * Which drawing a line belongs to: the one it is close to, so that a word and
 * a scheme stay each in one piece. The one drawn last comes first. What is on a
 * card goes with it: never with what is beside.
 */
export function drawingFor(box: Box, drawings: ReadonlyArray<{ id: string; box: Box | null; on: string | null }>, cards: ReadonlyArray<{ id: string; box: Box }>, reach: number, last: string | null = null): { id: string } | { on: string | null } {
  const on = cardUnder(box, cards);
  const near = drawings.filter((d) => d.box && overlap(box, d.box, reach) && (on === null || d.on === on));
  const found = near.find((d) => d.id === last) ?? near.at(-1);
  return found ? { id: found.id } : { on };
}

export * from './ink-hand';
