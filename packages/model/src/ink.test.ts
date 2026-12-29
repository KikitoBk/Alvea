import { describe, expect, it } from 'vitest';
import { NO_MOVE, PICTURE, ahead, boxOf, copied, drawing, drawnIn, inkRowId, isEven, isInkRowId, isWithin, linePath, movedBy, onPicture, outlinePath, pictureUnder, placed, readInkRow, readStroke, redrawn, reversed, rowsWith, rubbingOut, seenOnPicture, simplified, steady, strokeText, followedBy, touches, undone, type InkPoint, type InkRow, type Stroke, type Touch, cardUnder, drawingFor, onCanvas, together, type InkChange } from './ink';
import type { SheetElement } from './sheets';

/** The same numbers at each run. */
function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Letters joined together, 6 mm wide and 4 high, as a pen would give them: 240 times a second, with the grid of a screen. */
function written({ seed = 1, letters = 5, hz = 240, at = { x: 20, y: 40 }, pressure = true }: { seed?: number; letters?: number; hz?: number; at?: { x: number; y: number }; pressure?: boolean } = {}): Touch[] {
  const d = dice(seed);
  const shapes = Array.from({ length: letters }, () => ({ h: 1.4 + d() * 2.4, w: 2.2 + d() * 1.6, lean: d() * 0.8 }));
  const each = 0.24;
  const out: Touch[] = [];
  for (let i = 0; i < letters * each * hz; i++) {
    const t = i / hz;
    const n = Math.min(letters - 1, Math.floor(t / each));
    const u = t / each - n;
    const s = shapes[n]!;
    const before = shapes.slice(0, n).reduce((x, c) => x + c.w, 0);
    const x = at.x + before + s.w * u + 0.7 * Math.sin(2 * Math.PI * u) + s.lean * Math.sin(Math.PI * u) ** 2;
    const y = at.y - s.h * Math.sin(Math.PI * u) ** 2;
    const grid = (v: number) => Math.round(v * 16) / 16;
    out.push({ x: grid(x + (d() - 0.5) * 0.05), y: grid(y + (d() - 0.5) * 0.05), pressure: pressure ? 0.35 + 0.25 * Math.sin(Math.PI * u) + (d() - 0.5) * 0.04 : null, at: t * 1000 });
  }
  return out;
}
const line = (touches: readonly Touch[], width = 0.8): InkPoint[] => touches.map(steady(width));
const stroke = (points: InkPoint[], more: Partial<Stroke> = {}): Stroke => ({ tool: 'pen', color: 'auto', points, ...more });
const off = (p: { x: number; y: number }, points: readonly { x: number; y: number }[]) => {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1] ?? points[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = dx * dx + dy * dy;
    const t = long ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
};

describe('from the hand to a line', () => {
  it('stays with the pen: never more than a quarter of a millimetre behind, however fast', () => {
    for (const speed of [5, 40, 150, 400]) {
      const hz = 240;
      const touches: Touch[] = Array.from({ length: 60 }, (_, i) => ({ x: (speed * i) / hz, y: 0, pressure: 0.5, at: (i * 1000) / hz }));
      const points = line(touches);
      expect(touches.at(-1)!.x - points.at(-1)!.x, `${speed} mm/s`).toBeLessThan(0.25);
    }
  });
  it('takes away the trembling of a slow hand', () => {
    const d = dice(4);
    const touches: Touch[] = Array.from({ length: 240 }, (_, i) => ({ x: i / 24, y: 10 + (d() - 0.5) * 0.2, pressure: null, at: (i * 1000) / 240 }));
    const spread = (ys: number[]) => Math.sqrt(ys.reduce((s, y) => s + (y - 10) ** 2, 0) / ys.length);
    expect(spread(line(touches).map((p) => p.y))).toBeLessThan(0.45 * spread(touches.map((t) => t.y)));
  });
  it('keeps the shape of what is written', () => {
    const touches = written({ seed: 3 });
    const points = line(touches);
    for (const t of touches) expect(off(t, points)).toBeLessThan(0.3);
  });
  it('draws thicker when one presses, and the same all along without pressure', () => {
    const at = (pressure: number | null) => line(Array.from({ length: 30 }, (_, i) => ({ x: i, y: 0, pressure, at: i * 4 }))).at(-1)!.r;
    expect(at(0.9)).toBeGreaterThan(at(0.4) * 1.4);
    expect(at(null)).toBe(0.4);
    expect(isEven(stroke(line(written({ pressure: false }))))).toBe(true);
  });
  it('is not stopped by two points at the same moment', () => {
    const next = steady(0.8);
    next({ x: 0, y: 0, pressure: 0.5, at: 10 });
    const p = next({ x: 1, y: 1, pressure: 0.5, at: 10 });
    expect(Number.isFinite(p.x) && Number.isFinite(p.r)).toBe(true);
  });
});

describe('what comes next', () => {
  const straight = (n: number, speed = 80): Touch[] => Array.from({ length: n }, (_, i) => ({ x: (speed * i) / 240, y: 0, pressure: 0.5, at: (i * 1000) / 240 }));
  it('goes on straight, as far as the pen would', () => {
    const p = ahead(straight(20), 12)!;
    expect(p.x - straight(20).at(-1)!.x).toBeCloseTo(80 * 0.012, 2);
  });
  it('says nothing at the start, nor when the pen stops', () => {
    expect(ahead(straight(3), 12)).toBeNull();
    const still = [...straight(20)];
    const last = still.at(-1)!;
    for (let i = 1; i < 12; i++) still.push({ ...last, at: last.at + i * 4 });
    expect(ahead(still, 12)).toBeNull();
  });
  it('is nearer where the pen will be than where it is, on writing', () => {
    let [with_, without] = [0, 0];
    for (let seed = 1; seed < 9; seed++) {
      const t = written({ seed });
      for (let i = 12; i + 3 < t.length; i++) {
        const to = t[i + 3]!; // 12.5 ms later
        const p = ahead(t.slice(0, i + 1), 12.5) ?? t[i]!;
        with_ += Math.hypot(p.x - to.x, p.y - to.y);
        without += Math.hypot(t[i]!.x - to.x, t[i]!.y - to.y);
      }
    }
    expect(with_).toBeLessThan(0.6 * without);
  });
});

describe('only the points it needs', () => {
  it('a straight line is its two ends', () => {
    expect(simplified(Array.from({ length: 50 }, (_, i) => ({ x: i, y: 2 * i, r: 0.4 })))).toHaveLength(2);
  });
  it('keeps a change of thickness on a straight line', () => {
    const points = Array.from({ length: 51 }, (_, i) => ({ x: i, y: 0, r: 0.3 + 0.4 * Math.sin((Math.PI * i) / 50) }));
    expect(simplified(points).length).toBeGreaterThan(4);
  });
  it('is nowhere further from the line than one could see, and a lot shorter', () => {
    for (let seed = 1; seed < 12; seed++) {
      const all = line(written({ seed }));
      const some = simplified(all);
      for (const p of all) expect(off(p, some)).toBeLessThan(0.05);
      expect(some.length).toBeLessThan(all.length / 3);
      expect(some[0]).toEqual(all[0]);
      expect(some.at(-1)).toEqual(all.at(-1));
    }
  });
  it('leaves a dot, or nothing, as it is', () => {
    expect(simplified([{ x: 1, y: 1, r: 0.4 }])).toHaveLength(1);
    expect(simplified([])).toHaveLength(0);
  });
});

describe('in a text', () => {
  it('gives back the same line, to a fiftieth of a millimetre', () => {
    const d = dice(9);
    for (let n = 0; n < 300; n++) {
      const reach = [0.5, 5, 60, 400][n % 4]!;
      const points = Array.from({ length: 1 + Math.floor(d() * 40) }, () => ({ x: (d() - 0.3) * reach, y: (d() - 0.3) * reach, r: d() * 5 }));
      const s = stroke(points, { tool: n % 2 ? 'pen' : 'marker', color: n % 3 ? 'copper' : 'auto' });
      const back = readStroke(strokeText(s))!;
      expect([back.tool, back.color, back.points.length]).toEqual([s.tool, s.color, points.length]);
      for (const [i, p] of points.entries()) {
        expect(Math.abs(back.points[i]!.x - p.x)).toBeLessThan(0.0101);
        expect(Math.abs(back.points[i]!.y - p.y)).toBeLessThan(0.0101);
        expect(Math.abs(back.points[i]!.r - p.r)).toBeLessThan(0.0051);
      }
    }
  });
  it('writes nothing that a JSON has to write in two', () => {
    const text = strokeText(stroke(simplified(line(written({ seed: 5, letters: 30 })))));
    expect(JSON.stringify(text)).toHaveLength(text.length + 2);
    // Letters of one byte each.
    expect(/^[ -~]*$/.test(text)).toBe(true);
  });
  it('a line as thick all along says it once', () => {
    const even = strokeText(stroke(line(written({ pressure: false }))));
    const uneven = strokeText(stroke(line(written())));
    expect(even.length).toBeLessThan(uneven.length * 0.75);
  });
  it('is not stopped by what it does not know', () => {
    for (const bad of [null, 3, '', ' ', '  "', '}', 'é', '  ~']) expect(readStroke(bad)).toBeNull();
  });
  it('a page full of writing weighs little', () => {
    // 22 lines of 9 words of 5 letters: more than a page of a school notebook holds.
    let bytes = 0;
    let points = 0;
    const rows: string[][] = [];
    for (let l = 0; l < 22; l++)
      for (let w = 0; w < 9; w++) {
        const s = simplified(line(written({ seed: 1 + l * 9 + w, letters: 5, at: { x: 10 + w * 14, y: 15 + l * 8.5 } })));
        points += s.length;
        const text = strokeText(stroke(s));
        if ((l * 9 + w) % 3 === 0) rows.push([]);
        rows.at(-1)!.push(text);
      }
    for (const s of rows) bytes += 260 + JSON.stringify({ ink: 1, s }).length;
    expect(points / 198).toBeLessThan(70);
    expect(bytes).toBeLessThan(65_000);
    expect(bytes).toBeGreaterThan(10_000);
  });
});

const corners = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
describe('drawn', () => {
  const some = simplified(line(written({ seed: 2 })));
  it('goes through its points', () => {
    const d = linePath(stroke(some));
    expect(d.startsWith('M')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(some.length - 1);
    expect(d).not.toMatch(/NaN|Infinity|e-/);
  });
  it('its outline is closed, without a hole in its numbers', () => {
    for (let seed = 1; seed < 20; seed++) {
      const d = outlinePath(stroke(simplified(line(written({ seed, letters: 3 })))));
      expect(d.endsWith('z')).toBe(true);
      expect(d).not.toMatch(/NaN|Infinity|e-/);
    }
  });
  it('a dot is a disc', () => {
    const d = outlinePath(stroke([{ x: 5, y: 5, r: 1 }]));
    for (const p of corners(d)) expect(Math.hypot(p.x - 5, p.y - 5)).toBeCloseTo(1, 1);
    expect(linePath(stroke([{ x: 5, y: 5, r: 1 }]))).toBe('M5 5h.01');
  });
  it('two points at the same place do not break it', () => {
    const d = outlinePath(stroke([{ x: 1, y: 1, r: 1 }, { x: 1, y: 1, r: 1 }, { x: 4, y: 1, r: 1 }, { x: 1, y: 1, r: 1 }]));
    expect(d).not.toMatch(/NaN|Infinity/);
  });
  it('a sharp corner stays sharp, and full', () => {
    const d = outlinePath(stroke([{ x: 0, y: 0, r: 0.5 }, { x: 10, y: 0, r: 0.5 }, { x: 0, y: 1, r: 0.5 }]));
    // The two sides are joined by a disc at the corner.
    expect(d).toContain('zM10.5 0L');
  });
  it('its ends are round, on the right side', () => {
    const points = corners(outlinePath(stroke([{ x: 0, y: 0, r: 1 }, { x: 10, y: 0, r: 1 }])));
    expect(Math.min(...points.map((p) => p.x))).toBeCloseTo(-1, 1);
    expect(Math.max(...points.map((p) => p.x))).toBeCloseTo(11, 1);
    for (const p of points) expect(Math.abs(p.y)).toBeLessThan(1.01);
    // Never twice over the same side: all it covers is its own surface.
    let twice = 0;
    for (const [i, p] of points.entries()) {
      const q = points[(i + 1) % points.length]!;
      twice += p.x * q.y - q.x * p.y;
    }
    expect(Math.abs(twice) / 2).toBeCloseTo(20 + Math.PI, 0);
  });
});

describe('where it is', () => {
  const s = stroke([{ x: 10, y: 10, r: 0.5 }, { x: 30, y: 10, r: 1 }]);
  it('takes its thickness into account', () => {
    expect(boxOf([s])).toEqual({ left: 9.5, right: 31, top: 9, bottom: 11 });
    expect(boxOf([])).toBeNull();
  });
  it('a rubber that crosses it touches it, even between two of its points and two of its own', () => {
    expect(touches(s, { x: 20, y: 0 }, { x: 20, y: 20 }, 1)).toBe(true);
    expect(touches(s, { x: 20, y: 12.5 }, { x: 22, y: 12.5 }, 1)).toBe(false);
    expect(touches(s, { x: 20, y: 11.9 }, { x: 20, y: 11.9 }, 1)).toBe(true);
    expect(touches(stroke([{ x: 5, y: 5, r: 0.5 }]), { x: 6.2, y: 5 }, { x: 6.2, y: 5 }, 1)).toBe(true);
  });
  it('is in what one draws around it', () => {
    const around = [{ x: 5, y: 5 }, { x: 35, y: 5 }, { x: 35, y: 15 }, { x: 5, y: 15 }];
    expect(isWithin(s, around)).toBe(true);
    expect(isWithin(s, around.map((p) => ({ ...p, x: p.x + 20 })))).toBe(false);
    // Its two ends are out, its middle in: long lines are not only their ends.
    expect(isWithin(s, [{ x: 12, y: 5 }, { x: 28, y: 5 }, { x: 28, y: 15 }, { x: 12, y: 15 }])).toBe(true);
    expect(isWithin(s, [{ x: 0, y: 0 }])).toBe(false);
  });
  it('moves and comes back', () => {
    const d = dice(3);
    for (let i = 0; i < 100; i++) {
      const at = { x: d() * 100, y: d() * 100, k: 0.2 + d() * 4, turn: d() * 360 };
      const p = { x: d() * 100, y: d() * 100 };
      const back = placed(placed(p, at), undone(at));
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
      const other = { x: d() * 10, y: d() * 10, k: 0.5 + d(), turn: d() * 90 };
      const [a, b] = [placed(placed(p, at), other), placed(p, followedBy(other, at))];
      expect(a.x).toBeCloseTo(b.x, 6);
      expect(a.y).toBeCloseTo(b.y, 6);
    }
    expect(movedBy(s, NO_MOVE)).toEqual(s);
  });
  it('on a picture, follows what it shows', () => {
    // An eye at a third of the picture, wherever the frame is, however close it is seen.
    const eye = { x: PICTURE / 3, y: PICTURE / 5 };
    const e = { x: 10, y: 10, w: 60, h: 40, ratio: 1.5 };
    const on = (at: Partial<Parameters<typeof onPicture>[0]>) => placed(eye, onPicture({ ...e, ...at }));
    const near = (p: { x: number; y: number }, x: number, y: number) => (expect(p.x).toBeCloseTo(x, 6), expect(p.y).toBeCloseTo(y, 6));
    near(on({}), 10 + 20, 10 + 12);
    near(on({ x: 50 }), 70, 22);
    // Twice as close on its middle: twice as far from it.
    near(on({ zoom: 2 }), 40 - 2 * 10, 30 - 2 * 8);
    near(on({ turn: 90 }), 10 - 12, 10 + 20);
  });
  it('is on a picture when most of it is, and on the one over the others', () => {
    const at = (id: string, more: Partial<SheetElement>): SheetElement => ({ id, kind: 'picture', x: 0, y: 0, w: 20, h: 20, z: id, hash: 'h', ratio: 1, ...more });
    const s = stroke(Array.from({ length: 11 }, (_, i) => ({ x: 8 + i, y: 10, r: 0.4 })));
    expect(pictureUnder(s, [at('a', {}), at('b', {})])!.id).toBe('b');
    expect(pictureUnder(s, [at('a', {}), at('b', { x: 15 })])!.id).toBe('a');
    expect(pictureUnder(s, [at('a', { x: 40 })])).toBeNull();
    // An empty frame, or a word, holds nothing.
    expect(pictureUnder(s, [at('a', { hash: undefined }), at('b', { kind: 'note' })])).toBeNull();
    // Seen closer on another corner, the picture no longer shows it.
    const e = at('a', { zoom: 4, cx: 0, cy: 0 });
    const there = movedBy(s, undone(onPicture(at('a', {}))));
    expect(seenOnPicture(there, at('a', {}))).toBe(true);
    expect(seenOnPicture(there, e)).toBe(false);
  });
});

describe('several changes at once', () => {
  const row = (n: number): InkRow => ({ id: `o.ink.${n}`, layout: { ink: 1, s: [`! ${n}`] } });
  const names = (rows: readonly InkRow[]) => rows.map((r) => r.id).sort();
  it('drawn, taken back, put back: only drawn', () => {
    const drawn: InkChange = { put: [row(1)], drop: [] };
    expect(together([drawn, reversed(drawn), drawn])).toEqual(drawn);
    expect(together([drawn, reversed(drawn)])).toEqual({ put: [], drop: [] });
    // There before: taken out and put back is nothing to write.
    expect(together([reversed(drawn), drawn])).toEqual({ put: [], drop: [] });
  });
  it('ends as one by one, whatever they are', () => {
    const random = dice(41);
    for (let i = 0; i < 300; i++) {
      const base = [1, 2, 3, 4].filter(() => random() < 0.5).map(row);
      let rows = base;
      const changes = Array.from({ length: 1 + Math.floor(random() * 6) }, (): InkChange => {
        const there = new Set(rows.map((r) => r.id));
        const some = [1, 2, 3, 4, 5, 6].map(row).filter(() => random() < 0.4);
        const change = { put: some.filter((r) => !there.has(r.id)), drop: some.filter((r) => there.has(r.id)) };
        rows = rowsWith(rows, change);
        return change;
      });
      const one = together(changes);
      expect(names(rowsWith(base, one))).toEqual(names(rows));
      // Nothing written that is there, nor taken out that is not.
      expect(one.put.every((r) => !base.some((b) => b.id === r.id)) && one.drop.every((r) => base.some((b) => b.id === r.id))).toBe(true);
    }
  });
});

describe('two people on the same drawing', () => {
  let n = 0;
  const id = () => inkRowId('page', 1_700_000_000_000 + n, `r${(n++).toString(36)}`);
  const s = (x: number) => stroke([{ x, y: 0, r: 0.4 }, { x: x + 5, y: 5, r: 0.4 }]);
  const xs = (rows: readonly InkRow[]) => drawnIn(rows).map((d) => d.points[0]!.x);

  it('keeps every stroke, in the order they were drawn', () => {
    const base = rowsWith([], drawing([{ stroke: s(1), on: null }, { stroke: s(2), on: null }], id));
    const mine = drawing([{ stroke: s(3), on: null }], id);
    const theirs = drawing([{ stroke: s(4), on: null }], id);
    const [a, b] = [rowsWith(rowsWith(base, mine), theirs), rowsWith(rowsWith(base, theirs), mine)];
    expect(xs(a)).toEqual([1, 2, 3, 4]);
    expect(xs(b)).toEqual(xs(a));
  });
  it('rubs out one stroke of several, and takes it back', () => {
    const base = rowsWith([], drawing([{ stroke: s(1), on: null }, { stroke: s(2), on: null }], id));
    const change = rubbingOut(base, new Set([drawnIn(base)[0]!.id]), id);
    const after = rowsWith(base, change);
    expect(xs(after)).toEqual([2]);
    expect(xs(rowsWith(after, reversed(change)))).toEqual([1, 2]);
  });
  it('a row with nothing left goes, with what was said of it', () => {
    const base = rowsWith([], drawing([{ stroke: s(1), on: null }, { stroke: s(2), on: null }], id));
    const one = rowsWith(base, rubbingOut(base, new Set([drawnIn(base)[0]!.id]), id));
    expect(one).toHaveLength(2);
    const change = rubbingOut(one, new Set([drawnIn(one)[0]!.id]), id);
    expect(rowsWith(one, change)).toEqual([]);
    expect(xs(rowsWith(rowsWith(one, change), reversed(change)))).toEqual([2]);
  });
  it('what one rubs out while the other draws stays rubbed out, and what they drew stays', () => {
    const base = rowsWith([], drawing([{ stroke: s(1), on: null }, { stroke: s(2), on: null }], id));
    const mine = rubbingOut(base, new Set([drawnIn(base)[1]!.id]), id);
    const theirs = drawing([{ stroke: s(9), on: null }], id);
    const both = rubbingOut(base, new Set([drawnIn(base)[0]!.id]), id);
    expect(xs(rowsWith(rowsWith(rowsWith(base, mine), theirs), both))).toEqual([9]);
    expect(xs(rowsWith(rowsWith(rowsWith(base, both), theirs), mine))).toEqual([9]);
  });
  it('moved or recoloured, a stroke takes its place again when one goes back', () => {
    const base = rowsWith([], drawing([{ stroke: s(1), on: null }, { stroke: s(2), on: 'e1' }], id));
    const [a, b] = drawnIn(base);
    const change = redrawn(base, [{ was: a!.id, now: movedBy(a!, { ...NO_MOVE, x: 40 }), on: null }, { was: b!.id, now: { ...b!, color: 'rose' }, on: 'e1' }], id);
    const after = drawnIn(rowsWith(base, change));
    expect(after.map((d) => [d.points[0]!.x, d.color, d.on])).toEqual([[41, 'auto', null], [2, 'rose', 'e1']]);
    expect(xs(rowsWith(rowsWith(base, change), reversed(change)))).toEqual([1, 2]);
  });
  it('a copy is another drawing', () => {
    const base = rowsWith([], drawing([{ stroke: s(1), on: 'e1' }, { stroke: s(2), on: null }], id));
    const copy = drawnIn(rowsWith([], copied(drawnIn(base), (on) => (on ? 'e2' : null), id)));
    expect(copy.map((d) => d.on)).toEqual(['e2', null]);
    expect(copy.some((d) => drawnIn(base).some((b) => b.id === d.id))).toBe(false);
  });
  it('any order, any number of times: the same drawing', () => {
    const d = dice(12);
    for (let round = 0; round < 40; round++) {
      let truth: InkRow[] = [];
      const log: Array<ReturnType<typeof drawing>> = [];
      for (let i = 0; i < 14; i++) {
        const now = drawnIn(truth);
        const some = now.filter(() => d() < 0.3);
        // Whoever only adds never takes away a row someone else may still say something of.
        const change = some.length > 0 && d() < 0.5 ? { put: rubbingOut(truth, new Set(some.map((x) => x.id)), id).put, drop: [] } : drawing([{ stroke: s(Math.round(d() * 100)), on: null }, { stroke: s(Math.round(d() * 100)), on: null }], id);
        truth = rowsWith(truth, change);
        log.push(change);
      }
      const shuffled = [...log, ...log.slice(0, 5)].map((c) => ({ c, k: d() })).sort((a, b) => a.k - b.k);
      const other = shuffled.reduce<InkRow[]>((rows, { c }) => rowsWith(rows, c), []);
      expect(drawnIn(other).map((x) => x.id)).toEqual(drawnIn(truth).map((x) => x.id));
    }
  });
  it('reads its rows, and only those', () => {
    const row = drawing([{ stroke: s(1), on: 'e' }], id).put[0]!;
    expect(isInkRowId(row.id)).toBe(true);
    expect(isInkRowId('tree.3f2a')).toBe(false);
    expect(readInkRow(row.id, JSON.stringify(row.layout))).toEqual(row);
    for (const bad of [null, '', '{}', '{"ink":2,"s":[]}', '{"kind":"person"}']) expect(readInkRow('x', bad)).toBeNull();
  });
});

describe('on a canvas', () => {
  const at = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  const cards = [{ id: 'card', box: at(0, 0, 60, 30) }, { id: 'over', box: at(40, 0, 100, 30) }];

  it('is measured from its own origin, wherever it is and however large', () => {
    const p = placed({ x: 2, y: 3 }, onCanvas({ x: 400, y: 80, k: 2 }));
    expect(p).toEqual({ x: 104, y: 26 });
  });
  it('belongs to the card it is mostly on, the one over the others', () => {
    expect(cardUnder(at(5, 5, 20, 10), cards)).toBe('card');
    expect(cardUnder(at(45, 5, 55, 10), cards)).toBe('over');
    expect(cardUnder(at(-40, 5, 10, 10), cards)).toBeNull();
    // A line under a title has no height at all.
    expect(cardUnder(at(5, 12, 30, 12), cards)).toBe('card');
    expect(cardUnder(at(5, 40, 30, 40), cards)).toBeNull();
  });
  it('goes on with the drawing beside it, the last one first', () => {
    const drawings = [{ id: 'a', box: at(200, 0, 220, 20), on: null }, { id: 'b', box: at(200, 30, 220, 50), on: null }, { id: 'empty', box: null, on: null }];
    expect(drawingFor(at(225, 22, 235, 28), drawings, cards, 10)).toEqual({ id: 'b' });
    expect(drawingFor(at(225, 22, 235, 28), drawings, cards, 10, 'a')).toEqual({ id: 'a' });
    expect(drawingFor(at(300, 22, 310, 28), drawings, cards, 10, 'a')).toEqual({ on: null });
  });
  it('does not mix what is on a card with what is beside it', () => {
    const drawings = [{ id: 'free', box: at(62, 0, 90, 60), on: null }, { id: 'mine', box: at(5, 5, 10, 10), on: 'card' }];
    expect(drawingFor(at(20, 5, 30, 10), drawings, cards, 60)).toEqual({ id: 'mine' });
    expect(drawingFor(at(60, 5, 95, 10), drawings, cards, 60)).toEqual({ on: 'over' });
    // An arrow that leaves the card goes on with what is on it.
    expect(drawingFor(at(-60, 8, 8, 12), [drawings[1]!], cards, 5)).toEqual({ id: 'mine' });
  });
});
