/**
 * A photo of a sheet of paper, made flat and clear (decision 0054): where its
 * edges are exactly, its true shape, the page straightened, its light evened.
 * Pure, on plain pixels: a worker calls it, never the first screen.
 */

export interface Spot {
  x: number;
  y: number;
}
/** Top left, then clockwise. In parts of the photo, 0 to 1. */
export type Quad = readonly [Spot, Spot, Spot, Spot];
/** RGBA. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const cross = (o: Spot, a: Spot, b: Spot) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const lightOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const spread = (v: number, from: number, to: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------
// The four corners

/** The whole photo but a little: where one starts from when nothing was found. */
export const WHOLE: Quad = [
  { x: 0.06, y: 0.06 },
  { x: 0.94, y: 0.06 },
  { x: 0.94, y: 0.94 },
  { x: 0.06, y: 0.94 },
];

/** All of the photo. */
export const ALL: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** How much of the photo it takes, 0 to 1. */
export const areaOf = (q: Quad): number => q.reduce((sum, p, i) => sum + p.x * q[(i + 1) % 4]!.y - q[(i + 1) % 4]!.x * p.y, 0) / 2;

/** A page seen from anywhere: its corners turn one way, and it is not a sliver. */
export function isPage(q: Quad): boolean {
  const turns = q.map((p, i) => cross(p, q[(i + 1) % 4]!, q[(i + 2) % 4]!));
  return turns.every((t) => t > 0.004);
}

/** A corner put elsewhere, in the photo. One that would fold the page stays where it was. */
export function withCorner(q: Quad, which: number, to: Spot): Quad {
  const next = q.map((p, i) => (i === which ? { x: clamp(to.x, 0, 1), y: clamp(to.y, 0, 1) } : p)) as unknown as Quad;
  return isPage(next) ? next : q;
}

/** A quarter turn to the right: what was on the left is on top. */
export const turnedOnce = (q: Quad): Quad => [q[3], q[0], q[1], q[2]];

/** What takes a point of the page (0 to 1 each way) to where it is in the photo. */
export function toPhoto(q: Quad): number[] {
  const [a, b, c, d] = q;
  const [dx1, dx2, dx3] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x];
  const [dy1, dy2, dy3] = [b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y];
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
}

const A_SERIES = Math.SQRT2;
/**
 * Width over height of the sheet itself, not of what is seen of it: held in
 * perspective, a page looks shorter than it is. The lens is worked out from the
 * lines that meet, within what phones have.
 */
export function pageRatio(q: Quad, width: number, height: number): number {
  const m = toPhoto(q.map((p) => ({ x: (p.x - 0.5) * width, y: (p.y - 0.5) * height })) as unknown as Quad) as [number, number, number, number, number, number, number, number, number];
  const diagonal = Math.hypot(width, height);
  const along = m[6] * m[7];
  const seen = along === 0 ? NaN : -(m[0] * m[1] + m[3] * m[4]) / along;
  // Barely in perspective, what is seen says nothing of the lens.
  const says = Math.abs(along) * diagonal * diagonal > 0.02 * Math.hypot(m[0], m[3]) * Math.hypot(m[1], m[4]) * 4;
  const f = says && seen > 0 ? clamp(Math.sqrt(seen), diagonal * 0.5, diagonal * 1.4) : diagonal * 0.62;
  const ratio = Math.hypot(m[0] / f, m[3] / f, m[6]) / Math.hypot(m[1] / f, m[4] / f, m[7]);
  // A4, A5, and two of them side by side.
  for (const usual of [A_SERIES, 1 / A_SERIES]) if (Math.abs(ratio / usual - 1) < 0.025) return usual;
  return ratio;
}

/** How large to make it: as sharp as the photo is, no more than `most`. */
export function pageSize(q: Quad, width: number, height: number, most: number): { width: number; height: number } {
  const side = (a: Spot, b: Spot) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const ratio = pageRatio(q, width, height);
  const w = Math.max(side(q[0], q[1]), side(q[3], q[2]), Math.max(side(q[0], q[3]), side(q[1], q[2])) * ratio);
  const k = Math.min(1, most / Math.max(w, w / ratio));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round((w / ratio) * k)) };
}

/** The light of each pixel. */
export function greyOf({ data, width, height }: Pixels): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = lightOf(data[j]!, data[j + 1]!, data[j + 2]!);
  return out;
}

/** Along each side, how the light changes across it, further and further out. `thick`: over how many pixels on each side of it. */
function acrossSides(grey: Float32Array, width: number, height: number, q: Quad, reach: number, thick: number) {
  const along = 64;
  const wide = 2 * reach + 1;
  const at = (x: number, y: number) => grey[clamp(Math.round(y), 0, height - 1) * width + clamp(Math.round(x), 0, width - 1)]!;
  const corners = q.map((p) => ({ x: p.x * width, y: p.y * height }));
  return corners.map((a, i) => {
    const b = corners[(i + 1) % 4]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // Outwards: the corners go clockwise.
    const n = { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };
    const steps = new Float32Array(along * wide);
    for (let s = 0; s < along; s++) {
      const t = 0.05 + (0.9 * s) / (along - 1);
      const [x, y] = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
      for (let o = -reach; o <= reach; o++) {
        let inside = 0;
        let outside = 0;
        for (let k = 1; k <= thick; k++) {
          inside += at(x + n.x * (o - k), y + n.y * (o - k));
          outside += at(x + n.x * (o + k), y + n.y * (o + k));
        }
        steps[s * wide + o + reach] = clamp((inside - outside) / thick, -28, 28);
      }
    }
    /** How clear an edge is that goes from `from` at one corner to `to` at the other. */
    const clear = (from: number, to: number) => {
      let sum = 0;
      for (let s = 0; s < along; s++) sum += steps[s * wide + Math.round(from + ((to - from) * s) / (along - 1)) + reach]!;
      return Math.abs(sum) / along;
    };
    return { a, b, n, clear };
  });
}

/** How well its sides follow edges of the photo: which of two found pages is the right one. */
export function clearness(grey: Float32Array, width: number, height: number, q: Quad): number {
  return acrossSides(grey, width, height, q, 0, 3).reduce((sum, side) => sum + side.clear(0, 0), 0) / 4;
}

/**
 * The edges found within a few pixels, brought onto the edge itself. Along each
 * side, the line where the photo changes most, the same way all along: a line
 * of text goes both ways and cancels out.
 */
export function settle(grey: Float32Array, width: number, height: number, q: Quad): Quad {
  const reach = Math.max(6, Math.round(Math.hypot(width, height) * 0.02));
  const corners = q.map((p) => ({ x: p.x * width, y: p.y * height }));
  const fine = acrossSides(grey, width, height, q, reach + 3, 1);
  const lines = acrossSides(grey, width, height, q, reach, 3).map(({ a, b, n, clear }, i) => {
    let best = { score: 0, from: 0, to: 0 };
    for (let from = -reach; from <= reach; from++)
      for (let to = -reach; to <= reach; to++) {
        // Near where it was found, at equal strength.
        const score = clear(from, to) * (1 - (0.25 * (Math.abs(from) + Math.abs(to))) / (2 * reach));
        if (score > best.score) best = { score, from, to };
      }
    let { from, to } = best.score > 5 && best.score > clear(0, 0) * 1.1 ? best : { from: 0, to: 0 };
    // Then where it is the sharpest, within the pixels that are one edge.
    if (clear(from, to) > 5) {
      const [near, end] = [from, to];
      let most = fine[i]!.clear(from, to) * 1.05;
      for (let f = near - 3; f <= near + 3; f++)
        for (let t = end - 3; t <= end + 3; t++) {
          const now = fine[i]!.clear(f, t);
          if (now > most) [most, from, to] = [now, f, t];
        }
    }
    return [
      { x: a.x + n.x * from, y: a.y + n.y * from },
      { x: b.x + n.x * to, y: b.y + n.y * to },
    ] as const;
  });
  const next = corners.map((was, i) => {
    const [p, r] = lines[(i + 3) % 4]!;
    const [u, v] = lines[i]!;
    const [d1, d2] = [
      { x: r.x - p.x, y: r.y - p.y },
      { x: v.x - u.x, y: v.y - u.y },
    ];
    const den = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(den) < 1e-6) return was;
    const t = ((u.x - p.x) * d2.y - (u.y - p.y) * d2.x) / den;
    const met = { x: p.x + d1.x * t, y: p.y + d1.y * t };
    return Math.hypot(met.x - was.x, met.y - was.y) > reach * 2 ? was : met;
  });
  const out = next.map((p) => ({ x: clamp(p.x / width, 0, 1), y: clamp(p.y / height, 0, 1) })) as unknown as Quad;
  return isPage(out) ? out : q;
}

/** One after the other: `b`, then `a`. */
export const after = (a: readonly number[], b: readonly number[]): number[] => [0, 3, 6].flatMap((r) => [0, 1, 2].map((c) => a[r]! * b[c]! + a[r + 1]! * b[c + 3]! + a[r + 2]! * b[c + 6]!));

/** How far each part of a page is from where it was thought to be, at the knots of a grid. In parts of the page. */
export interface Flow {
  cols: number;
  rows: number;
  dx: Float32Array;
  dy: Float32Array;
}

/** What it moves a point by, between its knots. */
function movedBy({ cols, rows, dx, dy }: Flow, u: number, v: number): [number, number] {
  const gx = clamp(u * cols, 0, cols - 0.001);
  const gy = clamp(v * rows, 0, rows - 0.001);
  const [col, row] = [gx | 0, gy | 0];
  const [p, q] = [gx - col, gy - row];
  const n = row * (cols + 1) + col;
  const s = n + cols + 1;
  const at = (d: Float32Array) => (d[n]! * (1 - p) + d[n + 1]! * p) * (1 - q) + (d[s]! * (1 - p) + d[s + 1]! * p) * q;
  return [at(dx), at(dy)];
}
/** One after the other, in one: `b`, then `a`. The photo is then read once, and stays as sharp. */
export function through(a: Flow | undefined, b: Flow | undefined): Flow | undefined {
  if (!a || !b) return a ?? b;
  const [cols, rows] = [Math.max(a.cols, b.cols), Math.max(a.rows, b.rows)];
  const out: Flow = { cols, rows, dx: new Float32Array((cols + 1) * (rows + 1)), dy: new Float32Array((cols + 1) * (rows + 1)) };
  for (let y = 0, n = 0; y <= rows; y++)
    for (let x = 0; x <= cols; x++, n++) {
      const [bx, by] = movedBy(b, x / cols, y / rows);
      const [ax, ay] = movedBy(a, x / cols + bx, y / rows + by);
      out.dx[n] = bx + ax;
      out.dy[n] = by + ay;
    }
  return out;
}

/** What is shown around a page to what flattens it: it has to see where the paper ends. */
const AROUND = 0.08;
/** The size it is shown at. */
export const SHOWN = { width: 488, height: 712 };
/** The page and a little of what is around it. As `toPhoto`: from a point of that to the photo. */
export const roomAround = (q: Quad): number[] => after(toPhoto(q), [1 + 2 * AROUND, 0, -AROUND, 0, 1 + 2 * AROUND, -AROUND, 0, 0, 1]);

/** The page as a network is shown it (decision 0055): red, then green, then blue, from 0 to 1. */
export function planesOf({ data, width, height }: Pixels): Float32Array {
  const n = width * height;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = data[i * 4 + c]! / 255;
  return out;
}
/**
 * What a network says of a page that is not flat: for each knot of the flat
 * one, where it is in what it was shown, across then down, from -1 to 1. Left
 * out where it makes no sense: null.
 */
export function flowOfGrid(grid: ArrayLike<number>, cols: number, rows: number): Flow | null {
  const knots = (cols + 1) * (rows + 1);
  if (grid.length !== knots * 2) return null;
  const flow: Flow = { cols, rows, dx: new Float32Array(knots), dy: new Float32Array(knots) };
  for (let y = 0, n = 0; y <= rows; y++)
    for (let x = 0; x <= cols; x++, n++) {
      flow.dx[n] = (grid[n]! + 1) / 2 - x / cols;
      flow.dy[n] = (grid[knots + n]! + 1) / 2 - y / rows;
      if (!(Math.abs(flow.dx[n]!) < 1 && Math.abs(flow.dy[n]!) < 1)) return null;
    }
  return flow;
}

/**
 * How much the lines written on it bend, in parts of the page: how far from
 * straight each one is at its worst, and of these the one in the middle, for
 * an edge or a corner that is not where it was said tells nothing of the rest.
 */
export function bentBy({ cols, rows, dy }: Flow): number {
  const lines = Array.from({ length: rows + 1 }, (_, r) => {
    const at = (c: number) => dy[r * (cols + 1) + c]!;
    let [mean, slope, own] = [0, 0, 0];
    for (let c = 0; c <= cols; c++) mean += at(c) / (cols + 1);
    for (let c = 0; c <= cols; c++) {
      slope += (c - cols / 2) * at(c);
      own += (c - cols / 2) ** 2;
    }
    let worst = 0;
    for (let c = 0; c <= cols; c++) worst = Math.max(worst, Math.abs(at(c) - mean - (slope / own) * (c - cols / 2)));
    return worst;
  });
  return lines.sort((a, b) => a - b)[lines.length >> 1]!;
}

/**
 * The page as if one looked at it from right above. `m` takes a point of the
 * page to the photo. What the photo does not show has no alpha, and less of it
 * near its edges.
 */
export function straighten(photo: Pixels, m: readonly number[], width: number, height: number, flow?: Flow): Pixels {
  const { data, width: w, height: h } = photo;
  const [a, b, c, d, e, f, g, i2, k] = m as [number, number, number, number, number, number, number, number, number];
  const out = new Uint8ClampedArray(width * height * 4);
  const edge = 1 / (0.04 * Math.min(w, h));
  for (let y = 0, o = 0; y < height; y++) {
    const v0 = (y + 0.5) / height;
    const gy = flow ? clamp(v0 * flow.rows, 0, flow.rows - 0.001) : 0;
    const row = gy | 0;
    for (let x = 0; x < width; x++, o += 4) {
      let u = (x + 0.5) / width;
      let v = v0;
      if (flow) {
        const gx = clamp(u * flow.cols, 0, flow.cols - 0.001);
        const col = gx | 0;
        const p = gx - col;
        const q = gy - row;
        const n = row * (flow.cols + 1) + col;
        const s = n + flow.cols + 1;
        u += (flow.dx[n]! * (1 - p) + flow.dx[n + 1]! * p) * (1 - q) + (flow.dx[s]! * (1 - p) + flow.dx[s + 1]! * p) * q;
        v += (flow.dy[n]! * (1 - p) + flow.dy[n + 1]! * p) * (1 - q) + (flow.dy[s]! * (1 - p) + flow.dy[s + 1]! * p) * q;
      }
      const z = g * u + i2 * v + k;
      const px = ((a * u + b * v + c) / z) * w - 0.5;
      const py = ((d * u + e * v + f) / z) * h - 0.5;
      const room = Math.min(px, py, w - 1 - px, h - 1 - py);
      const sx = clamp(px, 0, w - 1.001);
      const sy = clamp(py, 0, h - 1.001);
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i = (y0 * w + x0) * 4;
      const j = i + w * 4;
      for (let c = 0; c < 3; c++) out[o + c] = (data[i + c]! * (1 - fx) + data[i + c + 4]! * fx) * (1 - fy) + (data[j + c]! * (1 - fx) + data[j + c + 4]! * fx) * fy;
      out[o + 3] = room < -0.5 ? 0 : Math.max(1, Math.min(1, (room + 1) * edge) * 255);
    }
  }
  return { data: out, width, height };
}

// ---------------------------------------------------------------------------
// Its light

/**
 * `page`: the paper is white wherever the light fell. `photo`: a picture, only
 * its darkest and its lightest are set right.
 */
export type ScanLook = 'page' | 'photo';

interface Paper {
  /** How light the paper is in each cell, also under what is printed on it. */
  field: Float32Array;
  cols: number;
  rows: number;
  /** Its colour, the strongest at 1. */
  tint: [number, number, number];
  /** How much of the page is bare paper, 0 to 1. */
  part: number;
}

const ACROSS = 72;

/** Where the paper is, and how the light falls on it. */
export function paperOf({ data, width, height }: Pixels): Paper {
  const cell = Math.max(2, Math.max(width, height) / ACROSS);
  const cols = Math.max(2, Math.round(width / cell));
  const rows = Math.max(2, Math.round(height / cell));
  const n = cols * rows;
  const bright = new Float32Array(n);
  const colour = new Float32Array(n * 3);
  const bare = new Uint8Array(n);
  const bins = new Uint32Array(64);
  const step = Math.max(1, Math.floor(cell / 12));
  for (let r = 0, i = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++) {
      const [x0, x1] = [Math.floor((c * width) / cols), Math.max(Math.floor((c * width) / cols) + 1, Math.floor(((c + 1) * width) / cols))];
      const [y0, y1] = [Math.floor((r * height) / rows), Math.max(Math.floor((r * height) / rows) + 1, Math.floor(((r + 1) * height) / rows))];
      bins.fill(0);
      let count = 0;
      for (let y = y0; y < y1; y += step)
        for (let x = x0; x < x1; x += step) {
          const o = (y * width + x) * 4;
          bins[lightOf(data[o]!, data[o + 1]!, data[o + 2]!) >> 2]!++;
          count++;
        }
      // What is between the letters.
      let left = count * 0.25;
      let from = 63;
      while (from > 0 && (left -= bins[from]!) > 0) from--;
      const sum = [0, 0, 0, 0];
      for (let y = y0; y < y1; y += step)
        for (let x = x0; x < x1; x += step) {
          const o = (y * width + x) * 4;
          if (lightOf(data[o]!, data[o + 1]!, data[o + 2]!) >> 2 < from) continue;
          for (let k = 0; k < 3; k++) sum[k]! += data[o + k]!;
          sum[3]!++;
        }
      for (let k = 0; k < 3; k++) colour[i * 3 + k] = sum[k]! / sum[3]!;
      bright[i] = Math.max(1, lightOf(colour[i * 3]!, colour[i * 3 + 1]!, colour[i * 3 + 2]!));
      // Around letters, much of it is one same tone; in a picture, hardly.
      let even = 0;
      for (let b = Math.floor((bright[i]! * 0.93) / 4); b <= Math.min(63, Math.floor((bright[i]! * 1.05) / 4)); b++) even += bins[b]!;
      if (even > count * 0.42) bare[i] = 1;
    }

  // From the lightest places, step by step: light falls off slowly, a picture or a coloured box begins at once.
  const sorted = Float32Array.from(bright).sort();
  const top = sorted[Math.floor(n * 0.97)]!;
  const paper = new Uint8Array(n);
  const queue: number[] = [];
  const chroma = (i: number, k: number) => colour[i * 3 + k]! / bright[i]!;
  const alike = (i: number, j: number) => Math.abs(chroma(i, 0) - chroma(j, 0)) + Math.abs(chroma(i, 2) - chroma(j, 2)) < 0.045;
  for (let i = 0; i < n; i++)
    if (bright[i]! >= top * 0.93) {
      paper[i] = 1;
      queue.push(i);
    }
  const around = (i: number): number[] => {
    const c = i % cols;
    return [...(c > 0 ? [i - 1] : []), ...(c < cols - 1 ? [i + 1] : []), ...(i >= cols ? [i - cols] : []), ...(i < n - cols ? [i + cols] : [])];
  };
  for (let i = queue.pop(); i !== undefined; i = queue.pop())
    for (const j of around(i)) {
      if (paper[j] || bright[j]! < top * 0.35 || Math.abs(bright[j]! - bright[i]!) > bright[i]! * 0.07 || !alike(i, j)) continue;
      paper[j] = 1;
      queue.push(j);
    }

  // Its colour is that of most of it.
  const of = [0, 1, 2].map((k) => {
    const all: number[] = [];
    for (let i = 0; i < n; i++) if (paper[i]) all.push(chroma(i, k));
    return all.sort((a, b) => a - b)[all.length >> 1] ?? 1;
  });
  const most = Math.max(...of);
  let part = 0;
  for (let i = 0; i < n; i++) part += paper[i]! & bare[i]!;

  // Under what is printed, the light is between what it is around.
  const field = new Float32Array(n).fill(top);
  for (let i = 0; i < n; i++) if (paper[i]) field[i] = bright[i]!;
  for (let pass = 0; pass < 400; pass++)
    for (let i = 0; i < n; i++) {
      let sum = 0;
      const near = around(i);
      for (const j of near) sum += field[j]!;
      const mean = sum / near.length;
      field[i] = paper[i] ? 0.6 * bright[i]! + 0.4 * mean : field[i]! + 1.7 * (mean - field[i]!);
    }
  return { field, cols, rows, tint: of.map((v) => v / most) as [number, number, number], part: part / n };
}

/** A page is mostly paper; a cover or a print is a picture. */
export const lookOf = (paper: Pick<Paper, 'part'>): ScanLook => (paper.part > 0.55 ? 'page' : 'photo');

/** Evens the light, in place. */
export function light(p: Pixels, look: ScanLook, paper: Paper = paperOf(p)): void {
  if (look === 'page') whiten(p, paper);
  else level(p);
}

function whiten({ data, width, height }: Pixels, { field, cols, rows, tint }: Paper): void {
  // White paper under a yellow lamp is white again; kraft and coloured paper stay what they are, but for a part of the lamp.
  const strong = 1 - 0.7 * spread(1 - Math.min(...tint), 0.2, 0.45);
  const gain = tint.map((v) => 1 + strong * (1 / v - 1)) as [number, number, number];
  // Bare paper comes out as its own colour at its lightest, never beyond.
  const whole = lightOf(...tint);
  const line = new Float32Array(cols + 1);
  for (let y = 0, o = 0; y < height; y++) {
    const fy = clamp(((y + 0.5) / height) * rows - 0.5, 0, rows - 1);
    const r0 = Math.min(rows - 1, fy | 0);
    const r1 = Math.min(rows - 1, r0 + 1);
    for (let c = 0; c < cols; c++) line[c] = field[r0 * cols + c]! * (1 - fy + r0) + field[r1 * cols + c]! * (fy - r0);
    line[cols] = line[cols - 1]!;
    for (let x = 0; x < width; x++, o += 4) {
      const fx = clamp(((x + 0.5) / width) * cols - 0.5, 0, cols - 1);
      const c0 = fx | 0;
      const here = line[c0]! * (1 - fx + c0) + line[c0 + 1]! * (fx - c0);
      const k = whole / here;
      const [r, g, b] = [data[o]! * gain[0] * k, data[o + 1]! * gain[1] * k, data[o + 2]! * gain[2] * k];
      const l = Math.max(1e-3, lightOf(r, g, b) / whole);
      // Ink is a little darker than under a lamp; the grain of the paper goes, what is written in pale grey stays.
      const bare = spread(l, 0.92, 0.975);
      const s = l >= 1 ? 255 : 255 * ((1 - bare) * l ** 0.25 + bare / l);
      data[o] = r * s;
      data[o + 1] = g * s;
      data[o + 2] = b * s;
    }
  }
}

function level({ data }: Pixels): void {
  const bins = new Uint32Array(256);
  let count = 0;
  for (let o = 0; o < data.length; o += 16) {
    bins[lightOf(data[o]!, data[o + 1]!, data[o + 2]!) | 0]!++;
    count++;
  }
  const at = (part: number) => {
    let left = count * part;
    let v = 0;
    while (v < 255 && (left -= bins[v]!) > 0) v++;
    return v;
  };
  const low = Math.min(26, at(0.004));
  const gain = Math.min(1.35, 250 / Math.max(1, at(0.996) - low));
  for (let o = 0; o < data.length; o += 4) for (let c = 0; c < 3; c++) data[o + c] = (data[o + c]! - low) * gain;
}
