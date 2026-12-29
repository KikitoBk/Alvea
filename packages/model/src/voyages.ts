/**
 * Voyages on a canvas (decision 0059): steps one goes through, the camera flying
 * from one to the next. Pure: what a step shows, wherever the cards are now and
 * whatever the screen, and the way of the camera.
 *
 * A voyage, a step and one's own word on a step are each a row of the view:
 * several people prepare one at once, and nothing of it is in an object.
 */
import { rankBetween } from './sheets';
import type { Id } from './types';

export interface Spot {
  x: number;
  y: number;
}
/** A part of the canvas, from its top left corner. */
export interface Area extends Spot {
  w: number;
  h: number;
}
export interface Step {
  id: string;
  name: string;
  /** Its place among the others, see `rankBetween`. */
  rank: string;
  frame: Area;
  /** The card it goes with, and where that one was when it was framed. */
  card?: Id;
  from?: Spot;
}
export interface Voyage {
  id: string;
  name: string;
  rank: string;
  steps: Step[];
}

// ---------------------------------------------------------------------------
// Rows

const VOYAGE = 'voyage:';
const STEP = 'etape:';
/** One's own word on a step: a row that is one's own, that the server gives to nobody else. */
const WORD = 'mot:';
type Row = { id?: unknown; object_id?: unknown };
const starts = (row: Row, ...with_: string[]) => typeof row.object_id === 'string' && with_.some((w) => (row.object_id as string).startsWith(w));
export const isVoyageRow = (row: Row): boolean => starts(row, VOYAGE, STEP, WORD);
export const isOwnWord = (row: Row): boolean => starts(row, WORD);
/** One's own word when one is called otherwise: an account opened, a backup brought elsewhere. */
export const wordFor = (id: string, was: Id, is: Id): string => (id.endsWith(`:${was}`) ? id.slice(0, -was.length) + is : id);

/** What to write in the view: null takes it away. */
export interface VoyageWrite {
  id: string;
  value: Record<string, unknown> | null;
  /** For oneself only. */
  own?: boolean;
  /** Only these change, on what the row says when it is written: two changes in a row never undo each other. Null takes one away. */
  part?: boolean;
}
/** What a row says once a write is done; null: no row. A part of what is gone brings nothing back. */
export function rowAfter(before: string | null, { value, part }: { value: unknown; part?: boolean }): unknown {
  if (!part || value === null) return value;
  if (before === null) return null;
  const now: Record<string, unknown> = { ...(JSON.parse(before) as Record<string, unknown> | null), ...(value as Record<string, unknown>) };
  for (const [key, v] of Object.entries(now)) if (v === null) delete now[key];
  return now;
}
export const writeVoyage = ({ id, name, rank }: Omit<Voyage, 'steps'>): VoyageWrite => ({ id: VOYAGE + id, value: { name, rank } });
export const writeStep = (voyage: string, { id, name, rank, frame, card, from }: Step): VoyageWrite => ({
  id: STEP + id,
  value: { voyage, name, rank, frame: rounded(frame), ...(card && from ? { card, from: { x: Math.round(from.x), y: Math.round(from.y) } } : {}) },
});
/** Some of a step, the rest as it is by then. */
export const changeStep = (id: string, { name, rank, frame, card, from }: Partial<Omit<Step, 'id' | 'card' | 'from'>> & { card?: Id | null; from?: Spot | null }): VoyageWrite => ({
  id: STEP + id,
  part: true,
  value: { ...(name !== undefined && { name }), ...(rank !== undefined && { rank }), ...(frame && { frame: rounded(frame) }), ...(card !== undefined && { card }), ...(from !== undefined && { from: from && { x: Math.round(from.x), y: Math.round(from.y) } }) },
});
export const renameVoyage = (id: string, name: string): VoyageWrite => ({ id: VOYAGE + id, part: true, value: { name } });
export const writeWord = (step: string, me: Id, text: string): VoyageWrite => ({ id: `${WORD}${step}:${me}`, value: text.trim() ? { text: text.trim() } : null, own: true });
export const removeStep = (step: string, me: Id): VoyageWrite[] => [{ id: STEP + step, value: null }, writeWord(step, me, '')];
export const removeVoyage = ({ id, steps }: Voyage, me: Id): VoyageWrite[] => [{ id: VOYAGE + id, value: null }, ...steps.flatMap((s) => removeStep(s.id, me))];

const rounded = (f: Area): Area => ({ x: Math.round(f.x), y: Math.round(f.y), w: Math.max(1, Math.round(f.w)), h: Math.max(1, Math.round(f.h)) });
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const inOrder = (a: { rank: string; id: string }, b: { rank: string; id: string }) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1);

function readSpot(v: unknown): Spot | null {
  const { x, y } = (v ?? {}) as Partial<Spot>;
  return isNumber(x) && isNumber(y) ? { x, y } : null;
}
function readFrame(v: unknown): Area | null {
  const at = readSpot(v);
  const { w, h } = (v ?? {}) as Partial<Area>;
  return at && isNumber(w) && isNumber(h) && w > 0 && h > 0 ? { ...at, w, h } : null;
}

/** The voyages of a view, and one's own words by step. What cannot be read is left out. */
export function readVoyages(rows: ReadonlyArray<{ object_id: string; layout: string | null }>, me: Id): { voyages: Voyage[]; words: Map<string, string> } {
  const voyages = new Map<string, Voyage>();
  const steps: Array<{ voyage: string; step: Step }> = [];
  const words = new Map<string, string>();
  for (const row of rows) {
    if (!isVoyageRow(row)) continue;
    let v: Record<string, unknown>;
    try {
      v = (JSON.parse(row.layout ?? '') as Record<string, unknown> | null) ?? {};
    } catch {
      continue;
    }
    const id = row.object_id.slice(row.object_id.indexOf(':') + 1);
    if (starts(row, VOYAGE)) voyages.set(id, { id, name: text(v.name), rank: text(v.rank), steps: [] });
    else if (starts(row, WORD)) {
      if (id.endsWith(`:${me}`)) words.set(id.slice(0, -me.length - 1), text(v.text));
    } else {
      const frame = readFrame(v.frame);
      const from = readSpot(v.from);
      if (frame) steps.push({ voyage: text(v.voyage), step: { id, name: text(v.name), rank: text(v.rank), frame, ...(typeof v.card === 'string' && from ? { card: v.card, from } : {}) } });
    }
  }
  for (const { voyage, step } of steps) voyages.get(voyage)?.steps.push(step);
  const all = [...voyages.values()].sort(inOrder);
  for (const v of all) v.steps.sort(inOrder);
  return { voyages: all, words };
}

/** The rank that puts something at a place among the others (itself aside). */
export function rankAt(others: ReadonlyArray<{ rank: string }>, index: number): string {
  const at = Math.max(0, Math.min(others.length, index));
  return rankBetween(others[at - 1]?.rank ?? null, others[at]?.rank ?? null);
}
export const stepName = (step: Step, index: number, titles: ReadonlyMap<Id, string>): string => step.name || (step.card && titles.get(step.card)) || `Étape ${index + 1}`;

// ---------------------------------------------------------------------------
// What a step shows

/** Where a step is now: with its card if it has one that is still there. */
export function frameNow({ frame, card, from }: Step, positions: ReadonlyMap<Id, Spot>): Area {
  const now = card && from ? positions.get(card) : undefined;
  return now ? { ...frame, x: frame.x + now.x - from!.x, y: frame.y + now.y - from!.y } : frame;
}
/** The card is gone for good: the step stays where it was last. */
export function withoutCard(step: Step, last: Spot | undefined): Step {
  const { card: _, from: __, ...rest } = step;
  return { ...rest, frame: last && step.card ? frameNow(step, new Map([[step.card, last]])) : step.frame };
}

export function around(boxes: readonly Area[], room = 0): Area | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const [right, bottom] = [Math.max(...boxes.map((b) => b.x + b.w)), Math.max(...boxes.map((b) => b.y + b.h))];
  return { x: x - room, y: y - room, w: right - x + 2 * room, h: bottom - y + 2 * room };
}
/** Around what one chose, so that one reads it and still sees it is among others: never so close that one card fills the wall. */
export function framed(boxes: readonly Area[]): Area | null {
  const f = around(boxes, 40);
  if (!f) return null;
  const [w, h] = [Math.max(f.w, 560), Math.max(f.h, 350)];
  return { x: f.x - (w - f.w) / 2, y: f.y - (h - f.h) / 2, w, h };
}

/** Whether something is part of a step: most of it is in the frame, or it fills it. */
export function isInFrame(box: Area, frame: Area): boolean {
  const w = Math.min(box.x + box.w, frame.x + frame.w) - Math.max(box.x, frame.x);
  const h = Math.min(box.y + box.h, frame.y + frame.h) - Math.max(box.y, frame.y);
  if (w <= 0 || h <= 0) return false;
  return w * h >= 0.5 * Math.min(box.w * box.h, frame.w * frame.h);
}

/** Where the camera looks: the middle of the screen, on the canvas. */
export interface Camera extends Spot {
  zoom: number;
}
export interface Screen {
  w: number;
  h: number;
}
const CLOSEST = 3;

/**
 * How a step is seen on a screen. On one of the same shape, exactly as it was
 * framed. On another, what is in it comes first: it fills the screen as long as
 * all of it is seen, rather than leaving two thirds of a phone empty.
 */
export function cameraFor(frame: Area, inside: readonly Area[], screen: Screen, closest = CLOSEST): Camera {
  const whole = Math.min(screen.w / frame.w, screen.h / frame.h);
  const filled = Math.max(screen.w / frame.w, screen.h / frame.h);
  const middle = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 };
  // Only what was seen counts: a card half out of the frame is not to be shown whole.
  const seen = around(inside.map((b) => cut(b, frame)).filter((b) => b.w > 0 && b.h > 0));
  if (!seen) return { ...middle, zoom: Math.min(whole, closest) };
  const room = 0.92;
  const zoom = Math.min(closest, Math.max(whole, Math.min(filled, (screen.w * room) / seen.w, (screen.h * room) / seen.h)));
  const [w, h] = [screen.w / zoom, screen.h / zoom];
  // As close to the middle of the frame as what is in it allows.
  const held = (at: number, from: number, size: number, view: number) => (size >= view ? from + size / 2 : Math.max(from + size - view / 2, Math.min(from + view / 2, at)));
  const free = { w: w - (w * (1 - room)), h: h - (h * (1 - room)) };
  return { x: held(middle.x, seen.x, seen.w, free.w), y: held(middle.y, seen.y, seen.h, free.h), zoom };
}
const cut = (b: Area, f: Area): Area => {
  const [x, y] = [Math.max(b.x, f.x), Math.max(b.y, f.y)];
  return { x, y, w: Math.min(b.x + b.w, f.x + f.w) - x, h: Math.min(b.y + b.h, f.y + f.h) - y };
};
export const frameOf = ({ x, y, zoom }: Camera, screen: Screen): Area => ({ x: x - screen.w / zoom / 2, y: y - screen.h / zoom / 2, w: screen.w / zoom, h: screen.h / zoom });

// ---------------------------------------------------------------------------
// The flight

export interface Flight {
  ms: number;
  /** `t` from 0 to 1, in time. */
  at(t: number): Camera;
}
/** How much it draws back for the way it goes (van Wijk and Nuij, « Smooth and efficient zooming and panning », 2003). */
const RHO = 1.3;
const [SHORTEST, LONGEST] = [450, 2400];
const eased = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * The camera draws back, crosses, then dives: the further, the higher. What one
 * sees goes by at the same pace all along, which is what makes it easy to follow.
 */
export function cameraWay(from: Camera, to: Camera, screen: Screen): Flight {
  const size = Math.hypot(screen.w, screen.h);
  const [w0, w1] = [size / from.zoom, size / to.zoom];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const far = Math.hypot(dx, dy);
  let length: number;
  /** How far along the way, and how wide one sees. */
  let along: (s: number) => { u: number; w: number };
  if (far < 1e-3 * Math.min(w0, w1)) {
    const k = w1 < w0 ? -1 : 1;
    length = Math.abs(Math.log(w1 / w0)) / RHO;
    along = (s) => ({ u: length ? s / length : 1, w: w0 * Math.exp(k * RHO * s) });
  } else {
    const b = (i: 0 | 1) => (w1 ** 2 - w0 ** 2 + (i ? -1 : 1) * RHO ** 4 * far ** 2) / (2 * (i ? w1 : w0) * RHO ** 2 * far);
    const r = (i: 0 | 1) => Math.log(-b(i) + Math.sqrt(b(i) ** 2 + 1));
    const [r0, r1] = [r(0), r(1)];
    length = (r1 - r0) / RHO;
    along = (s) => ({
      u: ((w0 / RHO ** 2) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0))) / far,
      w: (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0),
    });
  }
  return {
    ms: length < 1e-6 ? 0 : Math.round(Math.max(SHORTEST, Math.min(LONGEST, 380 + length * 420))),
    at: (t) => {
      if (t <= 0) return from;
      if (t >= 1) return to;
      const { u, w } = along(eased(t) * length);
      return { x: from.x + dx * u, y: from.y + dy * u, zoom: size / w };
    },
  };
}

/** A quick move of the finger to a side turns to the next step; a slow one looks around. */
export function flick(by: Spot, ms: number): 'next' | 'back' | null {
  if (ms > 320 || Math.abs(by.x) < 50 || Math.abs(by.x) < 2 * Math.abs(by.y)) return null;
  return by.x < 0 ? 'next' : 'back';
}
