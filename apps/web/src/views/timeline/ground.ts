import { nameOf, UNITS, type Relief, type Unit } from '@alvea/model';
import type { Eye } from './hands';

/** Where things are on the screen, from top to bottom. */
export interface Stage {
  width: number;
  height: number;
  /** Clear of the comb. */
  left: number;
  /** Under the filters. */
  top: number;
  /** The line of time: a tube of honey, from there down. */
  ground: number;
  /** How far down what was done flows. */
  depth: number;
}

/** What holds a thing to its moment: from under it to the ground of its track. */
export interface Stem {
  x: number;
  from: number;
  to: number;
  color: string;
}

/** How thick the line of time is: its dates are in it. */
export const TUBE = 28;

/** The colours of the theme, read once. */
export interface Inks {
  ink: string;
  muted: string;
  /** On the honey. */
  on: string;
  now: string;
  honey: readonly [string, string, string];
  copper: string;
  name: string;
  of(color: string): string;
}
export function readInks(el: HTMLElement): Inks {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const known = new Map<string, string>();
  return {
    ink: v('--color-ink'),
    muted: v('--color-ink-muted'),
    on: v('--hex-active-text'),
    now: v('--color-amber-strong'),
    honey: [v('--hex-accent-0'), v('--hex-accent-1'), v('--hex-accent-2')],
    copper: v('--color-copper'),
    name: v('--timeline-name'),
    // "var(--color-type-task)", as the rest of the app writes it.
    of(color) {
      let found = known.get(color);
      if (found === undefined) known.set(color, (found = color.startsWith('var(') ? v(color.slice(4, -1)) : color));
      return found;
    },
  };
}

/** From 0 to 1, without a corner. */
const rise = (x: number, a: number, b: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** From the largest; `least`: from how wide its name is on the line of time; `like`: what sets the size of its large names. */
const MARKS: ReadonlyArray<{ unit: Unit; least: number; like?: string }> = [
  { unit: UNITS.century, least: 34, like: 'XVIIIe siècle' },
  { unit: UNITS.decade, least: 38, like: 'Années 1990' },
  { unit: UNITS.year, least: 38, like: '2026' },
  { unit: UNITS.quarter, least: 50 },
  { unit: UNITS.month, least: 42, like: 'septembre' },
  { unit: UNITS.week, least: 56 },
  { unit: UNITS.day, least: 24, like: 'mercredi 30' },
  { unit: UNITS.quarterDay, least: 40 },
  { unit: UNITS.hour, least: 40 },
];
const DISPLAY = '"Bricolage Grotesque Variable", sans-serif';
const SANS = '"Instrument Sans Variable", sans-serif';

const starts = new Map<Unit, { from: number; to: number; at: number[] }>();
/** Each start of a unit between two moments, and the one after. Kept as one goes along: asking the calendar each time takes longer than drawing. */
function startsIn(unit: Unit, from: number, to: number): { at: readonly number[]; first: number } {
  let known = starts.get(unit);
  if (!known || from < known.from || to > known.to || known.to - known.from > (to - from) * 8) {
    const beside = to - from;
    known = { from: from - beside, to: to + beside, at: [] };
    for (let at = unit.start(known.from); ; at = unit.next(at)) {
      known.at.push(at);
      if (at >= known.to) break;
    }
    starts.set(unit, known);
  }
  let lo = 0;
  let hi = known.at.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (known.at[mid]! <= from) lo = mid + 1;
    else hi = mid;
  }
  return { at: known.at, first: Math.max(0, lo - 1) };
}

/** The large names, each drawn once: their letters take longer than the rest of an image. */
const drawn = new Map<string, HTMLCanvasElement>();
const TALL = 1.25;
/** A large name as a picture, in letters `size` pixels high. */
function picture(name: string, size: number, color: string): HTMLCanvasElement {
  const key = `${name} ${size} ${color}`;
  let c = drawn.get(key);
  if (!c) {
    c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    const font = `800 ${size}px ${DISPLAY}`;
    ctx.font = font;
    c.width = Math.ceil(ctx.measureText(name).width + size * 0.1);
    c.height = Math.ceil(size * TALL);
    // Its size makes it start afresh.
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(name, 0, size * 0.92);
    if (!document.fonts.check(font)) return c;
    if (drawn.size > 24) drawn.delete(drawn.keys().next().value!);
    drawn.set(key, c);
  }
  return c;
}

/** How much a part of the calendar is spoken of on the line of time: one at a time, but for the days, whose hours leave them their place. */
const spoken = (i: number, scale: number): boolean => {
  const { unit, least } = MARKS[i]!;
  const next = MARKS[i + 1];
  return unit.length / scale >= least && (!next || unit === UNITS.day || next.unit.length / scale < next.least);
};
/** The same of the large names: from this wide on, until that of its parts. */
const LARGE = 170;
const cast = (i: number, scale: number): boolean => {
  const { unit, like } = MARKS[i]!;
  const next = MARKS.slice(i + 1).find((m) => m.like);
  return Boolean(like) && unit.length / scale >= LARGE && (!next || next.unit.length / scale < LARGE);
};
/** What a tap on the line of time is on: this year, this day… */
export function markAt(at: number, scale: number): { from: number; to: number } | null {
  const i = MARKS.findLastIndex((_, i) => spoken(i, scale));
  if (i < 0) return null;
  const from = MARKS[i]!.unit.start(at);
  return { from, to: MARKS[i]!.unit.next(from) };
}

/** How far each name has come in: one gives way to the next in a moment, wherever one stops. */
export class Names {
  private small = MARKS.map(() => 0);
  private large = MARKS.map(() => 0);
  private last = 0;
  /** True while some are on their way. */
  step(scale: number, now: number): boolean {
    const by = this.last ? Math.min(1, (now - this.last) / 220) : 1;
    let moving = false;
    const go = (all: number[], wanted: (i: number, scale: number) => boolean) =>
      all.forEach((was, i) => {
        const to = Number(wanted(i, scale));
        all[i] = to > was ? Math.min(to, was + by) : Math.max(to, was - by);
        moving ||= all[i] !== to;
      });
    go(this.small, spoken);
    go(this.large, cast);
    this.last = moving ? now : now - 16;
    return moving;
  }
  of(i: number) {
    return { small: rise(this.small[i]!, 0, 1), large: rise(this.large[i]!, 0, 1) };
  }
}

/**
 * What time itself looks like (decision 0056). The honey has flowed up to
 * today; under it, what was done runs down, more where there was more. The name
 * of the period stands behind, and turns into those of its parts as one goes
 * nearer.
 */
export function paintGround(ctx: CanvasRenderingContext2D, eye: Eye, stage: Stage, inks: Inks, names: Names, dpr: number, now: number, changes: Relief, done: Relief, stems: readonly Stem[], lit: { from: number; to: number } | null) {
  const { width, height, left, top, ground, depth } = stage;
  const { scale } = eye.sight;
  const [from, to] = [eye.when(-20), eye.when(width + 20)];
  const nowX = eye.x(now);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const floor = ground + TUBE;
  const past = Math.max(0, Math.min(width, nowX));

  // What was done runs down from the honey.
  const flow = (relief: Relief, deep: number, color: string, alpha: number) => {
    if (nowX <= 0 || relief.count(from - 60 * scale, to + 60 * scale) === 0) return;
    const fill = ctx.createLinearGradient(0, floor - 2, 0, floor + deep);
    fill.addColorStop(0, color);
    fill.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, floor - 1);
    for (let x = 0; x < past; x += 3) ctx.lineTo(x, floor + relief.at(eye.when(x), scale) * deep);
    ctx.lineTo(past, floor + relief.at(eye.when(past), scale) * deep);
    ctx.lineTo(past, floor - 1);
    ctx.fill();
  };
  flow(changes, depth, inks.honey[1], 0.62);
  flow(done, depth * 0.62, inks.copper, 0.85);
  if (lit) {
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = inks.ink;
    ctx.fillRect(eye.x(lit.from), floor, (lit.to - lit.from) / scale, depth);
  }

  // The line of time: full of honey up to now, empty after.
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = inks.ink;
  ctx.fillRect(past, ground, width - past, TUBE);
  ctx.globalAlpha = 0.16;
  ctx.fillRect(past, ground, width - past, 1);
  ctx.fillRect(past, floor - 1, width - past, 1);
  if (past > 0) {
    const honey = ctx.createLinearGradient(0, ground, 0, floor);
    honey.addColorStop(0, inks.honey[1]);
    honey.addColorStop(1, inks.honey[2]);
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = honey;
    ctx.fillRect(0, ground, past, TUBE);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = inks.honey[0];
    ctx.fillRect(0, ground, past, 1.5);
  }
  if (nowX > -10 && nowX < width + 10) {
    // Where it has got to.
    const edge = ctx.createLinearGradient(0, ground, 0, floor);
    inks.honey.forEach((c, i) => edge.addColorStop(i / 2, c));
    ctx.globalAlpha = 1;
    ctx.fillStyle = edge;
    ctx.beginPath();
    ctx.ellipse(nowX, ground + TUBE / 2, 5, TUBE / 2 + 1, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The marks of the calendar, and their names: small on the line of time, large behind.
  const sky = ctx.createLinearGradient(0, top - 20, 0, ground);
  sky.addColorStop(0, 'transparent');
  sky.addColorStop(0.35, inks.ink);
  sky.addColorStop(1, inks.ink);
  ctx.textBaseline = 'alphabetic';
  const most = Math.min(width * 0.17, (ground - top) * 0.42, 220);
  /** Where the names of the days are written, among their hours. */
  const taken: Array<[from: number, to: number]> = [];
  let written = 0;
  MARKS.forEach(({ unit, like }, i) => {
    const wide = unit.length / scale;
    if (wide < 6) return;
    const line = 0.05 * rise(wide, 6, 60) + 0.07 * rise(wide, 60, 500);
    const { small, large } = names.of(i);
    const drawnAt = Math.ceil(most * dpr);
    // As if each were as long as the longest: they do not change size from one to the next.
    const size = like && large > 0 ? Math.min(most, (wide * 0.76) / (picture(like, drawnAt, inks.name).width / drawnAt)) : 0;
    // All of its lines at once: one by one they take longer than all the rest.
    const lines = new Path2D();
    const ticks = new Path2D();
    const { at: all, first } = startsIn(unit, from, to);
    for (let k = first; k < all.length - 1 && all[k]! < to; k++) {
      const at = all[k]!;
      const end = all[k + 1]!;
      const [x, endX] = [eye.x(at), eye.x(end)];
      lines.rect(Math.round(x), top - 20, 1, ground - top + 20);
      if (large > 0) {
        const name = nameOf(unit, at, wide, true);
        const image = picture(name, drawnAt, inks.name);
        const w = (image.width / drawnAt) * size;
        // The one that is there is said louder than the one that comes.
        const there = (Math.min(endX, width) - Math.max(x, left)) / Math.min(wide, width - left);
        ctx.globalAlpha = large * (0.4 + 0.6 * rise(there, 0.2, 0.75));
        ctx.drawImage(image, Math.min(Math.max(x + size * 0.14, left), endX - w - size * 0.2), top - size * 0.06, w, size * TALL);
      }
      const name = small > 0 ? nameOf(unit, at, wide) : '';
      if (name) {
        const isNow = now >= at && now < end;
        // Only when it changes: it takes longer than writing.
        const weight = isNow ? 700 : 550;
        if (weight !== written) ctx.font = `${(written = weight)} 12.5px ${SANS}`;
        // The one under way at the edge stays named.
        const w = ctx.measureText(name).width;
        const nameX = wide > 90 ? Math.max(x + 7, Math.min(8, endX - w - 8)) : x + 7;
        ctx.globalAlpha = small;
        if (!taken.some(([a, b]) => nameX < b && nameX + w > a)) {
          if (unit === UNITS.day) taken.push([nameX - 4, nameX + w + 5]);
          // Half on the honey, half beside it: each in its colour.
          const cut = past + 4;
          const across = nameX < cut && nameX + w > cut;
          for (const [color, a, b] of [[inks.on, -100, cut], [isNow ? inks.now : inks.muted, cut, width + 100]] as const) {
            if (nameX >= b || nameX + w <= a) continue;
            if (across) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(a, ground, b - a, TUBE);
              ctx.clip();
            }
            ctx.fillStyle = color;
            ctx.fillText(name, nameX, ground + 18.5);
            if (across) ctx.restore();
          }
        }
        ticks.rect(Math.round(x), ground + 1, 1, TUBE - 2);
      }
    }
    ctx.globalAlpha = line;
    ctx.fillStyle = sky;
    ctx.fill(lines);
    ctx.globalAlpha = small * 0.3;
    ctx.fillStyle = inks.ink;
    ctx.fill(ticks);
  });

  // What stands above holds to its moment.
  for (const { x, from: high, to: low, color } of stems) {
    ctx.globalAlpha = 0.34;
    ctx.fillStyle = color;
    ctx.fillRect(x, high, 1.5, low - high);
  }

  if (nowX > -40 && nowX < width + 40) {
    const beam = ctx.createLinearGradient(0, top, 0, ground);
    beam.addColorStop(0, 'transparent');
    beam.addColorStop(1, inks.honey[1]);
    ctx.fillStyle = beam;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(nowX - 0.75, top, 1.5, ground - top);
  }
  ctx.globalAlpha = 1;
}
