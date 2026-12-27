import { describe, expect, it } from 'vitest';
import { WHOLE, areaOf, bentBy, clearness, flowOfGrid, greyOf, isPage, light, lookOf, pageRatio, pageSize, paperOf, planesOf, roomAround, settle, straighten, through, toPhoto, turnedOnce, withCorner, type Pixels, type Quad } from './scan';

type Rgb = readonly [number, number, number];
function draw(width: number, height: number, at: (x: number, y: number) => Rgb): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, o = 0; y < height; y++)
    for (let x = 0; x < width; x++, o += 4) {
      data.set(at(x, y), o);
      data[o + 3] = 255;
    }
  return { data, width, height };
}
const seen = (p: Pixels, x: number, y: number): Rgb => {
  const o = (Math.round(y) * p.width + Math.round(x)) * 4;
  return [p.data[o]!, p.data[o + 1]!, p.data[o + 2]!];
};
const corners = (...at: [number, number][]) => at.map(([x, y]) => ({ x, y })) as unknown as Quad;
/** In the page, or on the table. */
const within = (q: Quad, x: number, y: number) => q.every((a, i) => {
  const b = q[(i + 1) % 4]!;
  return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
});
const far = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));

/** A page as a phone sees it, whose lens is a 26 mm: `w` × `h`, turned and leaning. */
function held(w: number, h: number, lean: number, turn: number, width: number, height: number): Quad {
  const f = Math.hypot(width, height) * 0.6;
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => {
    const [a, b] = [(x! / 2) * Math.cos(turn) - (y! / 2) * Math.sin(turn), (x! / 2) * Math.sin(turn) + (y! / 2) * Math.cos(turn)];
    const [v, z] = [b * Math.cos(lean), 420 + b * Math.sin(lean)];
    return { x: 0.5 + (f * a) / z / width, y: 0.5 + (f * v) / z / height };
  }) as unknown as Quad;
}

describe('the corners of a page', () => {
  it('does not fold when one of them is pulled too far', () => {
    expect(withCorner(WHOLE, 0, { x: 0.2, y: 0.1 })[0]).toEqual({ x: 0.2, y: 0.1 });
    expect(withCorner(WHOLE, 0, { x: -3, y: 0.1 })[0]).toEqual({ x: 0, y: 0.1 });
    expect(withCorner(WHOLE, 0, { x: 0.99, y: 0.99 })).toBe(WHOLE);
    expect(isPage(corners([0, 0], [1, 1], [1, 0], [0, 1]))).toBe(false);
    expect(areaOf(corners([0, 0], [1, 0], [1, 1], [0, 1]))).toBeCloseTo(1);
  });

  it('gives the page the shape of the sheet, not of what is seen of it', () => {
    for (const [lean, turn] of [[0.5, 0.05], [0.7, 0.3], [-0.4, -0.2]] as const) expect(pageRatio(held(210, 297, lean, turn, 3000, 4000), 3000, 4000)).toBeCloseTo(1 / Math.SQRT2, 2);
    expect(pageRatio(held(150, 150, 0.6, 0.2, 3000, 4000), 3000, 4000)).toBeCloseTo(1, 1);
    // A quarter turn: as high as it was wide.
    const q = held(210, 297, 0.5, 0.1, 3000, 4000);
    const [was, now] = [pageSize(q, 3000, 4000, 2480), pageSize(turnedOnce(q), 3000, 4000, 2480)];
    expect(now.width / now.height).toBeCloseTo(was.height / was.width, 1);
    expect(Math.max(was.width, was.height)).toBeLessThanOrEqual(2480);
  });

  const page = corners([0.2, 0.14], [0.83, 0.18], [0.88, 0.86], [0.13, 0.9]);
  const photo = draw(400, 300, (x, y) => (within(page, x / 400, y / 300) ? (y % 20 < 5 && x % 9 < 6 ? [60, 60, 70] : [205, 200, 190]) : [70, 50, 40]));

  it('is brought onto the edges it is near', () => {
    const near = corners([0.215, 0.155], [0.82, 0.17], [0.87, 0.88], [0.14, 0.885]);
    const found = settle(greyOf(photo), 400, 300, near);
    expect(far(found, page)).toBeLessThan(0.008);
    expect(far(near, page)).toBeGreaterThan(0.015);
    // And of two, one tells which follows the edges.
    expect(clearness(greyOf(photo), 400, 300, found)).toBeGreaterThan(3 * clearness(greyOf(photo), 400, 300, corners([0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7])));
  });

  it('does not move where there is no edge', () => {
    const plain = draw(200, 200, () => [120, 120, 120]);
    expect(settle(greyOf(plain), 200, 200, WHOLE)).toEqual(WHOLE);
  });
});

describe('the page seen from right above', () => {
  it('has each of its parts where it is on paper', () => {
    const q = corners([0.25, 0.1], [0.8, 0.2], [0.95, 0.9], [0.05, 0.8]);
    const m = toPhoto(q);
    const at = (u: number, v: number) => {
      const z = m[6]! * u + m[7]! * v + 1;
      return { x: (m[0]! * u + m[1]! * v + m[2]!) / z, y: (m[3]! * u + m[4]! * v + m[5]!) / z };
    };
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
      expect(at(u!, v!).x).toBeCloseTo(q[i]!.x, 6);
      expect(at(u!, v!).y).toBeCloseTo(q[i]!.y, 6);
    });
    // The four quarters of the page, each its colour.
    const middle = at(0.5, 0.5);
    const [up, side] = [at(0.5, 0), at(0, 0.5)];
    const right = (x: number, y: number) => (up.x - middle.x) * (y - middle.y) - (up.y - middle.y) * (x - middle.x) > 0;
    const below = (x: number, y: number) => (side.x - middle.x) * (y - middle.y) - (side.y - middle.y) * (x - middle.x) < 0;
    const flat = straighten(draw(320, 320, (x, y) => [right((x + 0.5) / 320, (y + 0.5) / 320) ? 220 : 20, below((x + 0.5) / 320, (y + 0.5) / 320) ? 220 : 20, 100]), m, 200, 100);
    expect(seen(flat, 50, 25)).toEqual([20, 20, 100]);
    expect(seen(flat, 150, 25)).toEqual([220, 20, 100]);
    expect(seen(flat, 150, 75)).toEqual([220, 220, 100]);
    expect(seen(flat, 50, 75)).toEqual([20, 220, 100]);
  });

  it('is told what the photo does not show', () => {
    const flat = straighten(draw(100, 100, () => [200, 200, 200]), toPhoto(corners([-0.5, 0], [1, 0], [1, 1], [-0.5, 1])), 90, 60);
    expect(flat.data[(30 * 90 + 5) * 4 + 3]).toBe(0);
    expect(flat.data[(30 * 90 + 60) * 4 + 3]).toBe(255);
  });
});

describe('a page that is not flat', () => {
  // The paper rises near its left side: what is written there is higher in the photo.
  const bend = (u: number) => -0.05 * Math.exp(-u * 4);
  const [cols, rows] = [30, 44];
  /** Three lines written on it, as the photo shows them. */
  const lines = [0.25, 0.5, 0.75];
  const page: Quad = corners([0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]);
  const photo = draw(600, 800, (x, y) => {
    const [u, v] = [(x / 600 - 0.2) / 0.6, (y / 800 - 0.2) / 0.6];
    return lines.some((l) => Math.abs(v - bend(u) - l) < 0.012) ? [20, 20, 20] : [235, 230, 220];
  });
  /** What a network that knows says: for each knot of the flat page, where it is in what it is shown. */
  const grid = (() => {
    const out = new Float32Array((cols + 1) * (rows + 1) * 2);
    for (let y = 0, n = 0; y <= rows; y++)
      for (let x = 0; x <= cols; x++, n++) {
        // The page has 8 % of what is around it on each side.
        const [u, v] = [(x / cols + 0.08) / 1.16, (y / rows + bend(x / cols) + 0.08) / 1.16];
        out[n] = u * 2 - 1;
        out[n + (cols + 1) * (rows + 1)] = v * 2 - 1;
      }
    return out;
  })();
  const written = (p: Pixels) => {
    const grey = greyOf(p);
    return [0.02, 0.2, 0.6, 0.97].map((u) => lines.every((l) => grey[Math.floor(l * p.height) * p.width + Math.floor(u * p.width)]! < 60));
  };

  it('is shown with a little of what is around it', () => {
    const m = roomAround(page);
    const at = (u: number, v: number) => [(m[0]! * u + m[1]! * v + m[2]!) / (m[6]! * u + m[7]! * v + m[8]!), (m[3]! * u + m[4]! * v + m[5]!) / (m[6]! * u + m[7]! * v + m[8]!)];
    expect(at(0, 0)[0]).toBeCloseTo(0.2 - 0.6 * 0.08);
    expect(at(1, 1)[1]).toBeCloseTo(0.8 + 0.6 * 0.08);
    const planes = planesOf(draw(3, 2, (x, y) => [x * 100, y * 255, 51]));
    expect([...planes].map((v) => Math.round(v * 255))).toEqual([0, 100, 200, 0, 100, 200, 0, 0, 0, 255, 255, 255, 51, 51, 51, 51, 51, 51]);
  });
  it('is told from one that lies flat, or whose corner was put wrong', () => {
    const flow = flowOfGrid(grid, cols, rows)!;
    expect(bentBy(flow)).toBeGreaterThan(0.01);
    // Flat, shown with what is around it, a little turned.
    const flat = (more = 0) => ({ cols, rows, dx: flow.dx.map((_, n) => 0.07 - 0.14 * ((n % (cols + 1)) / cols)), dy: flow.dy.map((_, n) => 0.05 + 0.03 * ((n % (cols + 1)) / cols) + (n > flow.dy.length * 0.9 ? more * ((n % (cols + 1)) / cols) ** 2 : 0)) });
    expect(bentBy(flat())).toBeLessThan(1e-6);
    expect(bentBy(flat(0.1))).toBeLessThan(1e-6);
  });
  it('has its lines straight once it is told how it bends', () => {
    expect(written(straighten(photo, toPhoto(page), 300, 400))).toContain(false);
    const flow = flowOfGrid(grid, cols, rows)!;
    expect(written(straighten(photo, roomAround(page), 300, 400, flow))).toEqual([true, true, true, true]);
  });
  it('is not bent by an answer that makes no sense', () => {
    expect(flowOfGrid(new Float32Array(10), cols, rows)).toBeNull();
    expect(flowOfGrid(grid.map((v, i) => (i === 40 ? NaN : v)), cols, rows)).toBeNull();
    expect(flowOfGrid(grid.map((v, i) => (i === 40 ? 7 : v)), cols, rows)).toBeNull();
  });
  it('is moved twice in one go', () => {
    const flow = flowOfGrid(grid, cols, rows)!;
    const small = { cols: 4, rows: 6, dx: new Float32Array(35).fill(0.03), dy: new Float32Array(35).fill(-0.02) };
    const both = through(flow, small)!;
    expect([both.cols, both.rows]).toEqual([cols, rows]);
    // Where a knot goes: first by the one, then by the other from there.
    const n = 20 * (cols + 1) + 12;
    expect(both.dx[n]).toBeCloseTo(0.03 + ((12 / cols + 0.03 + 0.08) / 1.16 - 12 / cols - 0.03), 3);
    expect(both.dy[n]).toBeCloseTo(-0.02 + ((20 / rows - 0.02 + bend(12 / cols + 0.03) + 0.08) / 1.16 - 20 / rows + 0.02), 3);
    expect(through(flow, undefined)).toBe(flow);
    expect(through(undefined, undefined)).toBeUndefined();
  });
});

describe('its light', () => {
  const text = (x: number, y: number) => y % 24 > 14 && x % 11 < 5 && x > 40 && x < 560;
  /** Lit from the left, by a yellow lamp. */
  const lamp = (x: number, [r, g, b]: Rgb): Rgb => {
    const k = 0.95 - (0.45 * x) / 600;
    return [r * k, g * k * 0.95, b * k * 0.82];
  };

  it('is the same all over the paper, and what is written keeps its colour', () => {
    const p = draw(600, 800, (x, y) => lamp(x, x > 200 && x < 420 && y > 300 && y < 360 ? [205, 40, 45] : text(x, y) ? [50, 50, 60] : [240, 240, 240]));
    const paper = paperOf(p);
    expect(lookOf(paper)).toBe('page');
    light(p, 'page', paper);
    for (const [x, y] of [[20, 20], [580, 20], [300, 420], [20, 780], [580, 780]] as const) for (const c of seen(p, x, y)) expect(c).toBeGreaterThan(240);
    const [r, g, b] = seen(p, 310, 330);
    expect(r).toBeGreaterThan(150);
    expect(Math.max(g, b)).toBeLessThan(80);
    expect(Math.max(...seen(p, 45 - (45 % 11) + 11, 20))).toBeLessThan(110);
  });

  it('keeps what is written in pale grey', () => {
    const p = draw(600, 800, (x, y) => lamp(x, text(x, y) ? [222, 222, 222] : [240, 240, 240]));
    light(p, 'page');
    // The paper loses its grain, this is not taken for some.
    for (const x of [45, 243, 551]) expect(Math.min(...seen(p, 20, 400)) - Math.max(...seen(p, x, 20))).toBeGreaterThan(8);
    expect(Math.min(...seen(p, 20, 400))).toBeGreaterThan(250);
  });

  it('leaves paper of a colour its colour', () => {
    const p = draw(600, 800, (x, y) => (text(x, y) ? [60, 45, 30] : [215, 165, 95]));
    light(p, 'page');
    const [r, g, b] = seen(p, 20, 20);
    expect(r).toBeGreaterThan(225);
    expect(b).toBeLessThan(170);
    expect(g).toBeGreaterThan(b + 30);
  });

  it('does not take a picture for a page', () => {
    const p = draw(600, 800, (x, y) => [90 + 60 * Math.sin(x / 7) + 50 * Math.cos(y / 11), 90 + 70 * Math.sin((x + y) / 13), 80 + 60 * Math.cos(x / 9 - y / 17)]);
    expect(lookOf(paperOf(p))).toBe('photo');
  });
});
