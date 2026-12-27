/**
 * Pages composed freely (decision 0048): a cookbook, a trip, an artbook. A page
 * is an object; what lies on it is in its `content`, one block per element, so
 * that the search, the history, the trash and a backup read it like any page.
 * Pure: what is measured on a screen is given to these functions.
 */
import { byUse, tagsOf } from './tags';
import { pageBlocks, pagePrint, sharedState, type PageBlock, type SharedState } from './templates';
import type { AlvObject, Id } from './types';

export const SHEET_TYPE = 'type.sheet';
/** A5 upright, in millimetres: what is on a page is placed in these, on every screen and in the PDF. */
export const SHEET = { width: 148, height: 210 } as const;
export const SHEET_MARGIN = 10;

export const SHEET_KINDS = ['text', 'picture', 'shape', 'note', 'checklist'] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];
export const SHEET_FONTS = ['plain', 'title', 'serif', 'hand'] as const;
export type SheetFont = (typeof SHEET_FONTS)[number];
export const SHEET_SHAPES = ['rectangle', 'round', 'ellipse', 'hexagon', 'line'] as const;
export type SheetShape = (typeof SHEET_SHAPES)[number];

/**
 * What a page is drawn with. They belong to the page, not to the theme: it is
 * the same on every device, and on paper.
 */
export const SHEET_COLORS = {
  ink: '#2b1a0f',
  stone: '#8a7a6b',
  sand: '#efe3cf',
  white: '#ffffff',
  honey: '#f5a93b',
  copper: '#c4602a',
  coral: '#e4573d',
  rose: '#d9517f',
  violet: '#7a55c7',
  blue: '#2f6fc0',
  lagoon: '#12857b',
  sage: '#5c8a3f',
} as const;
export type SheetColor = keyof typeof SHEET_COLORS;
/** What notes are made of, and the sheet itself. */
export const NOTE_COLORS = { honey: '#ffd884', rose: '#ffc4d0', sage: '#cfe5b4', sky: '#c3defa', wax: '#f1e4cd' } as const;
export type NoteColor = keyof typeof NOTE_COLORS;
export const PAPERS = { white: '#ffffff', cream: '#fdf6ea', kraft: '#e3cca6', sage: '#e6eedb', sky: '#e2edf6', night: '#241a13' } as const;
export type Paper = keyof typeof PAPERS;

export interface SheetItem {
  id: string;
  text: string;
  done: boolean;
  /** Its place among the others, see `rankBetween`. */
  z: string;
}

/** Something on a page. `x`, `y` is its top left corner, and what it turns around: a text that grows stays where it is. */
export interface SheetElement {
  id: string;
  kind: SheetKind;
  x: number;
  y: number;
  w: number;
  /** Texts and checklists have none: they are as high as what is written. */
  h?: number;
  /** Degrees, clockwise. */
  turn?: number;
  /** What is over what. */
  z: string;
  text?: string;
  /** It shows, and changes, the title of the page: written once, there. */
  bind?: 'title';
  font?: SheetFont;
  /** In points, as on paper. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Missing: what reads on what is behind. */
  color?: SheetColor;
  /** Of a shape or a note. */
  fill?: string;
  stroke?: SheetColor;
  shape?: SheetShape;
  /** A picture: its bytes, as for any file (decision 0016), and the object it was taken from, if it is one. */
  hash?: string;
  object?: Id;
  /** Width over height of the whole picture; what is seen of it: the middle, and how much closer. */
  ratio?: number;
  cx?: number;
  cy?: number;
  zoom?: number;
  round?: number;
  /** What is written in the picture, for the search (decision 0055), and in which one it was read: another one says something else. */
  reading?: { of: string; text: string };
  /** Scanned and not read yet: closed too early, or without network. `title`: the page takes its name from it. */
  unread?: 'words' | 'title';
  /** A checklist: boxes to tick, or numbered steps, done one after the other. */
  marks?: 'box' | 'number';
  items?: SheetItem[];
}

export interface Sheet {
  paper: Paper;
  /** From the bottom one to the top one. */
  elements: SheetElement[];
}

/** A page that is one picture, whole: a paper page that was scanned. An A4 is the shape of ours: it goes to the edges. */
export function pictureSheet(id: string, picture: Pick<SheetElement, 'hash' | 'ratio' | 'unread'>): Sheet {
  const ours = SHEET.width / SHEET.height;
  const ratio = picture.ratio ?? ours;
  const whole = Math.abs(ratio / ours - 1) < 0.02;
  const [w, h] = whole ? [SHEET.width, SHEET.height] : ratio > ours ? [SHEET.width, SHEET.width / ratio] : [SHEET.height * ratio, SHEET.height];
  return { paper: 'white', elements: [{ ...picture, id, kind: 'picture', x: (SHEET.width - w) / 2, y: (SHEET.height - h) / 2, w, h, z: rankBetween(null, null) }] };
}

// ---------------------------------------------------------------------------
// In `content`

const PAPER_BLOCK = 'sheet:paper';
const ITEM_BLOCK = 'sheet:item';
const PREFIX = 'sheet:';
const FLOWS = new Set<SheetKind>(['text', 'checklist']);
/** As high as what is written in it. */
export const flows = (e: Pick<SheetElement, 'kind'>): boolean => FLOWS.has(e.kind);

export const isSheetContent = (content: unknown): boolean => Array.isArray(content) && (content[0] as PageBlock | undefined)?.type === PAPER_BLOCK;

const words = (text: string | undefined) => (text ? [{ type: 'text', text, styles: {} }] : []);
const read = (content: unknown): string => (Array.isArray(content) ? content.map((n: { text?: unknown }) => (typeof n?.text === 'string' ? n.text : '')).join('') : '');
const byRank = (a: { z: string; id: string }, b: { z: string; id: string }) => (a.z < b.z ? -1 : a.z > b.z ? 1 : a.id < b.id ? -1 : 1);

export function sheetBlocks({ paper, elements }: Sheet): PageBlock[] {
  return [
    { id: 'paper', type: PAPER_BLOCK, props: { color: paper } },
    ...[...elements].sort(byRank).map(({ id, kind, text, items, reading, ...props }): PageBlock => ({
      id,
      type: PREFIX + kind,
      props: Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))),
      content: words(props.bind ? undefined : kind === 'picture' ? readIn({ hash: props.hash, reading }) : text),
      ...(items ? { children: [...items].sort(byRank).map((i) => ({ id: i.id, type: ITEM_BLOCK, props: { done: i.done, z: i.z }, content: words(i.text) })) } : {}),
    })),
  ];
}

/** `state`: what lets two people change the page at once (`sheet-doc.ts`), carried like a page's (decision 0033). */
export function sheetContent(sheet: Sheet, state?: string): PageBlock[] {
  const [first, ...rest] = sheetBlocks(sheet);
  const shared: SharedState | undefined = state === undefined ? undefined : { state, print: pagePrint([first!, ...rest]) };
  return [{ ...first!, ...(shared ? { shared } : {}) }, ...rest];
}

/** What was read in the picture it shows now. */
export const readIn = ({ hash, reading }: Pick<SheetElement, 'hash' | 'reading'>): string | undefined => (hash && reading?.of === hash && reading.text ? reading.text : undefined);

const num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
/** A page as it is stored. What this version does not know is left out, never a reason to stop. */
export function readSheetBlocks(content: unknown): Sheet {
  const blocks = pageBlocks(content);
  const paper = blocks.find((b) => b.type === PAPER_BLOCK)?.props?.color as Paper;
  const elements = blocks.flatMap((b): SheetElement[] => {
    const kind = b.type.startsWith(PREFIX) ? (b.type.slice(PREFIX.length) as SheetKind) : null;
    if (!kind || !SHEET_KINDS.includes(kind)) return [];
    const p = (b.props ?? {}) as Partial<SheetElement>;
    const text = read(b.content);
    const e: SheetElement = { ...p, id: b.id, kind, x: num(p.x, 0), y: num(p.y, 0), w: num(p.w, 40), z: String(p.z ?? '') };
    if (!flows(e)) e.h = num(p.h, 30);
    if (kind !== 'picture' && !p.bind) e.text = text;
    if (kind === 'picture' && text && e.hash) e.reading = { of: e.hash, text };
    if (kind === 'checklist') {
      delete e.text;
      e.items = (b.children ?? []).filter((c) => c.type === ITEM_BLOCK).map((c) => ({ id: c.id, text: read(c.content), done: c.props?.done === true, z: String(c.props?.z ?? '') }));
    }
    return [e];
  });
  return { paper: paper in PAPERS ? paper : 'white', elements: elements.sort(byRank) };
}

/** Whether the state a page carries says what its blocks say. */
export const sheetAgrees = (content: unknown): boolean => sharedState(content)?.print === pagePrint(pageBlocks(content));

/** The pictures on a page, for their bytes to follow it everywhere. */
export const sheetFiles = (content: unknown): string[] => (isSheetContent(content) ? [...new Set(readSheetBlocks(content).elements.flatMap((e) => (e.kind === 'picture' && e.hash ? [e.hash] : [])))] : []);

/** Which ink reads on a colour. */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? SHEET_COLORS.ink : '#fdf3e3';
}

// ---------------------------------------------------------------------------
// Drawn the same on a screen and on paper

/** Where the whole picture is, in parts of its frame: it covers it, whatever the shape of each. */
export function pictureIn(e: Pick<SheetElement, 'w' | 'h' | 'ratio' | 'cx' | 'cy' | 'zoom'>): { left: number; top: number; w: number; h: number } {
  const ratio = (e.ratio ?? 1) / (e.w / (e.h ?? 1));
  const zoom = e.zoom ?? 1;
  const [w, h] = [Math.max(1, ratio) * zoom, Math.max(1, 1 / ratio) * zoom];
  return { left: (1 - w) * (e.cx ?? 0.5), top: (1 - h) * (e.cy ?? 0.5), w, h };
}
/** A point up, as everywhere in Alvéa: its corners, in parts of its box. */
export const HEXAGON = [[0.5, 0], [1, 0.25], [1, 0.75], [0.5, 1], [0, 0.75], [0, 0.25]] as const;
export const noteColor = (fill: string | undefined): string => NOTE_COLORS[fill as NoteColor] ?? NOTE_COLORS.honey;
/** null: only its outline. */
export const shapeColor = (fill: string | undefined): string | null => (fill === 'none' ? null : (SHEET_COLORS[fill as SheetColor] ?? SHEET_COLORS.honey));

/** What a file is called: the name of what is in it, without what a device refuses. */
export const fileNameOf = (title: string, or: string): string => title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').trim().slice(0, 80) || or;

// ---------------------------------------------------------------------------
// Ranks: a place between two others, without touching them

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/**
 * A text that sorts between two others (null: before all, after all). Two people
 * who move two things at once each write one rank: neither undoes the other.
 */
export function rankBetween(a: string | null, b: string | null): string {
  let out = '';
  for (let i = 0; ; i++) {
    const low = a && i < a.length ? DIGITS.indexOf(a[i]!) : 0;
    const high = b !== null && i < b.length ? DIGITS.indexOf(b[i]!) : b === null ? DIGITS.length : 0;
    if (low === high) {
      out += DIGITS[low];
      continue;
    }
    const middle = Math.floor((low + high) / 2);
    if (middle > low) return out + DIGITS[middle];
    // Next to each other: longer than the first, before the second whatever follows.
    out += DIGITS[low];
    b = null;
  }
}

export interface Ranked {
  id: Id;
  rank: string | null;
}
/** The order one gave, then what has no place yet, as given. */
export function inTheirOrder<T extends Ranked>(pages: readonly T[]): T[] {
  const placed = pages.filter((p) => p.rank !== null).sort((a, b) => byRank({ z: a.rank!, id: a.id }, { z: b.rank!, id: b.id }));
  return [...placed, ...pages.filter((p) => p.rank === null)];
}
/**
 * The ranks to write so that `moved` comes right after `after` (null: first).
 * Often one alone; more when some had no place yet, or the very same one.
 */
export function ranksToMove(pages: readonly Ranked[], moved: Id, after: Id | null): { id: Id; rank: string }[] {
  const rest = inTheirOrder(pages).filter((p) => p.id !== moved);
  const at = after === null ? 0 : rest.findIndex((p) => p.id === after) + 1;
  const wanted: Ranked[] = [...rest.slice(0, at), { id: moved, rank: null }, ...rest.slice(at)];
  const out: { id: Id; rank: string }[] = [];
  let last: string | null = null;
  for (const [i, p] of wanted.entries()) {
    if (p.rank !== null && (last === null || p.rank > last)) {
      last = p.rank;
      if (i > at) break;
      continue;
    }
    // Those after it without a place still come last.
    if (i > at && p.rank === null) break;
    const next: string | null = wanted.slice(i + 1).find((q) => q.rank !== null && (last === null || q.rank > last))?.rank ?? null;
    last = rankBetween(last, next);
    out.push({ id: p.id, rank: last });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tags

/** The tags there are, the most used first, and the pages that have all those chosen. */
export function withTags<T extends Pick<AlvObject, 'properties'>>(pages: readonly T[], chosen: readonly string[]): { shown: T[]; tags: { tag: string; count: number }[] } {
  const shown = pages.filter((p) => chosen.every((t) => tagsOf(p).includes(t)));
  const counts = new Map<string, number>(chosen.map((t) => [t, 0]));
  // Only what leads somewhere: a tag that would leave no page is not offered.
  for (const p of shown) for (const t of new Set(tagsOf(p))) counts.set(t, (counts.get(t) ?? 0) + 1);
  return { shown, tags: byUse([...counts].map(([tag, count]) => ({ tag, count }))) };
}

// ---------------------------------------------------------------------------
// Geometry

export interface Point {
  x: number;
  y: number;
}
export interface Frame extends Point {
  w: number;
  h: number;
  turn?: number;
}
const RAD = Math.PI / 180;
export const rotate = ({ x, y }: Point, degrees: number): Point => ({ x: x * Math.cos(degrees * RAD) - y * Math.sin(degrees * RAD), y: x * Math.sin(degrees * RAD) + y * Math.cos(degrees * RAD) });
/** A tenth of a millimetre is finer than anyone sees, and keeps what is stored short. */
export const mm = (v: number): number => Math.round(v * 10) / 10 + 0;

const at = (f: Frame, u: number, v: number): Point => {
  const p = rotate({ x: f.w * u, y: f.h * v }, f.turn ?? 0);
  return { x: f.x + p.x, y: f.y + p.y };
};
export const centreOf = (f: Frame): Point => at(f, 0.5, 0.5);
/** What it takes on the page, turned as it is. */
export function boundsOf(f: Frame): { left: number; right: number; top: number; bottom: number } {
  const corners = [at(f, 0, 0), at(f, 1, 0), at(f, 1, 1), at(f, 0, 1)];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** Where something new goes: a little over the middle, or as near to it as there is room. On a page that is full, over the rest, but never right on another. */
export function placeFor({ w, h }: { w: number; h: number }, others: readonly ReturnType<typeof boundsOf>[]): Point {
  const start = { x: mm((SHEET.width - w) / 2), y: mm((SHEET.height - h) / 2 - 20) };
  const gap = 3;
  const free = ({ x, y }: Point) => others.every((o) => x + w + gap <= o.left || x - gap >= o.right || y + h + gap <= o.top || y - gap >= o.bottom);
  const reach = (from: number, size: number, whole: number) => {
    const out: number[] = [];
    for (let v = from; v >= SHEET_MARGIN; v -= 4) out.push(v);
    for (let v = from + 4; v + size <= whole - SHEET_MARGIN; v += 4) out.push(v);
    return out.length > 0 ? out : [from];
  };
  const far = (p: Point) => Math.hypot(p.x - start.x, p.y - start.y);
  const spots = reach(start.x, w, SHEET.width).flatMap((x) => reach(start.y, h, SHEET.height).map((y) => ({ x, y }))).sort((a, b) => far(a) - far(b));
  const found = [start, ...spots].find(free);
  if (found) return { x: mm(found.x), y: mm(found.y) };
  let p = start;
  while (p.y + 15 < SHEET.height && p.x + 15 < SHEET.width && others.some((o) => Math.abs(o.left - p.x) < 2 && Math.abs(o.top - p.y) < 2)) p = { x: p.x + 5, y: p.y + 5 };
  return { x: mm(p.x), y: mm(p.y) };
}

/** The frame of an empty picture, once one knows what goes in it: as large, the shape of what it shows, on the page. */
export function frameFor(f: Frame, ratio: number): Frame {
  const k = Math.min(1, (SHEET.height - 2 * SHEET_MARGIN) / (f.w / ratio));
  const [w, h] = [mm(f.w * k), mm((f.w / ratio) * k)];
  const c = centreOf(f);
  const within = (v: number, size: number, whole: number) => mm(Math.min(whole - SHEET_MARGIN - size, Math.max(SHEET_MARGIN, v)));
  return { ...f, x: within(c.x - w / 2, w, SHEET.width), y: within(c.y - h / 2, h, SHEET.height), w, h };
}

/** Turned around its middle, as one sees it. */
export function turned(f: Frame, turn: number): Frame {
  const c = centreOf(f);
  const half = rotate({ x: f.w / 2, y: f.h / 2 }, turn);
  return { ...f, x: c.x - half.x, y: c.y - half.y, turn: ((Math.round(turn * 10) / 10) % 360 + 360) % 360 };
}
/** The angle a hand gives, held by the straight ones when it is near. */
export function angleTo(f: Frame, hand: Point, free = false): number {
  const c = centreOf(f);
  const angle = (Math.atan2(hand.y - c.y, hand.x - c.x) / RAD - 90 + 720) % 360;
  if (free) return angle;
  const near = Math.round(angle / 45) * 45;
  return Math.abs(angle - near) < 3.5 ? near % 360 : angle;
}

/** Where one holds it: -1, 0 or 1 on each side. */
export interface Grip {
  u: -1 | 0 | 1;
  v: -1 | 0 | 1;
}
/** Pulled by a corner or a side; the other one stays where it is. `ratio`: it keeps its proportions. */
export function resized(f: Frame, { u, v }: Grip, by: Point, { ratio = false, min = 4 } = {}): Frame {
  const local = rotate(by, -(f.turn ?? 0));
  let w = Math.max(min, f.w + local.x * u);
  let h = Math.max(min, f.h + local.y * v);
  if (ratio && f.w > 0 && f.h > 0) {
    const k = Math.max(min / Math.min(f.w, f.h), u && v ? (w / f.w + h / f.h) / 2 : u ? w / f.w : h / f.h);
    w = f.w * k;
    h = f.h * k;
  }
  // The point that stays, in the frame before and in the new one.
  const [a, b] = [u === 0 ? 0.5 : (1 - u) / 2, v === 0 ? 0.5 : (1 - v) / 2];
  const stays = at(f, a, b);
  const corner = rotate({ x: w * a, y: h * b }, f.turn ?? 0);
  return { ...f, w, h, x: stays.x - corner.x, y: stays.y - corner.y };
}

export interface Guide {
  axis: 'x' | 'y';
  /** Where it is, and from where to where it is drawn. */
  at: number;
  from: number;
  to: number;
}
type Bounds = ReturnType<typeof boundsOf>;
/**
 * What a thing aligns with when it comes near: the edges, the margins and the
 * middle of the page, the edges and the middle of the others. Says how much to
 * move it, and the lines to show.
 */
export function snap(b: Bounds, others: readonly Bounds[], near: number): { dx: number; dy: number; guides: Guide[] } {
  const page: Bounds = { left: 0, right: SHEET.width, top: 0, bottom: SHEET.height };
  const inner: Bounds = { left: SHEET_MARGIN, right: SHEET.width - SHEET_MARGIN, top: SHEET_MARGIN, bottom: SHEET.height - SHEET_MARGIN };
  const along = (axis: 'x' | 'y') => {
    const [lo, hi, from, to] = axis === 'x' ? (['left', 'right', 'top', 'bottom'] as const) : (['top', 'bottom', 'left', 'right'] as const);
    const lines = (o: Bounds) => [o[lo], (o[lo] + o[hi]) / 2, o[hi]];
    const mine = lines(b);
    let best: number | null = null;
    for (const o of [page, inner, ...others]) for (const line of lines(o)) for (const m of mine) if (Math.abs(line - m) <= near && (best === null || Math.abs(line - m) < Math.abs(best) - 1e-6)) best = line - m;
    if (best === null) return { by: 0, found: [] as { line: number; with: Bounds; from: typeof from; to: typeof to }[] };
    const moved = mine.map((m) => m + best);
    const found = [page, inner, ...others].flatMap((o) => lines(o).filter((line) => moved.some((m) => Math.abs(m - line) < 0.05)).map((line) => ({ line, with: o, from, to })));
    return { by: best, found };
  };
  const x = along('x');
  const y = along('y');
  const now: Bounds = { left: b.left + x.by, right: b.right + x.by, top: b.top + y.by, bottom: b.bottom + y.by };
  const guides = new Map<string, Guide>();
  for (const [axis, { found }] of [['x', x], ['y', y]] as const)
    for (const f of found) {
      const key = `${axis}${f.line.toFixed(1)}`;
      const known = guides.get(key);
      const whole = f.with === page || f.with === inner;
      const [from, to] = whole ? [page[f.from], page[f.to]] : [Math.min(now[f.from], f.with[f.from]), Math.max(now[f.to], f.with[f.to])];
      guides.set(key, { axis, at: f.line, from: Math.min(from, known?.from ?? from), to: Math.max(to, known?.to ?? to) });
    }
  return { dx: x.by, dy: y.by, guides: [...guides.values()] };
}

export type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
/** Put against a side of the page, or in its middle. */
export function aligned(f: Frame, to: Align): Frame {
  const b = boundsOf(f);
  const [w, h] = [b.right - b.left, b.bottom - b.top];
  const left = to === 'left' ? SHEET_MARGIN : to === 'right' ? SHEET.width - SHEET_MARGIN - w : to === 'centre' ? (SHEET.width - w) / 2 : b.left;
  const top = to === 'top' ? SHEET_MARGIN : to === 'bottom' ? SHEET.height - SHEET_MARGIN - h : to === 'middle' ? (SHEET.height - h) / 2 : b.top;
  return { ...f, x: f.x + left - b.left, y: f.y + top - b.top };
}
