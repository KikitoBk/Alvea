/**
 * Several photos of one page, each with its glare elsewhere, made into one
 * without (decision 0054). After what Google published for PhotoScan: they are
 * brought onto the first one, then the last small differences are followed on a
 * coarse grid, as paper is never quite flat; of what each shows at a place, the
 * darkest counts most. Pure.
 */
import { greyOf, type Flow, type Pixels } from './scan';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

interface Plane {
  data: Float32Array;
  width: number;
  height: number;
}

function half({ data, width, height }: Plane): Plane {
  const [w, h] = [width >> 1, height >> 1];
  const out = new Float32Array(w * h);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0, i = y * 2 * width; x < w; x++, i += 2) out[o++] = (data[i]! + data[i + 1]! + data[i + width]! + data[i + width + 1]!) / 4;
  return { data: out, width: w, height: h };
}

/** What is drawn, whatever the light on it: each pixel against those around it. */
function drawn({ data, width: w, height: h }: Plane): Plane {
  const r = Math.max(4, Math.round(Math.max(w, h) / 28));
  const sums = new Float64Array((w + 1) * (h + 1));
  const squares = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let s = 0;
    let q = 0;
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x]!;
      s += v;
      q += v * v;
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1]! + s;
      squares[(y + 1) * (w + 1) + x + 1] = squares[y * (w + 1) + x + 1]! + q;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const [y0, y1] = [Math.max(0, y - r) * (w + 1), Math.min(h, y + r + 1) * (w + 1)];
    for (let x = 0; x < w; x++) {
      const [x0, x1] = [Math.max(0, x - r), Math.min(w, x + r + 1)];
      const n = ((y1 - y0) / (w + 1)) * (x1 - x0);
      const mean = (sums[y1 + x1]! - sums[y0 + x1]! - sums[y1 + x0]! + sums[y0 + x0]!) / n;
      const square = (squares[y1 + x1]! - squares[y0 + x1]! - squares[y1 + x0]! + squares[y0 + x0]!) / n;
      out[y * w + x] = clamp((data[y * w + x]! - mean) / (Math.sqrt(Math.max(0, square - mean * mean)) + 5), -3, 3);
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Where each part of the first photo is in another one already brought close to
 * it. A motion at each knot, those between follow from the four around
 * (Szeliski and Coughlan, 1997); where glare hides the page, the neighbours
 * say. `like`: how much alike they are once moved, 1 at most.
 */
export function flowTo(first: Pixels, other: Pixels, from?: Flow, across = 14): { flow: Flow; like: number } {
  const { width, height } = first;
  const cell = Math.max(width, height) / across;
  const cols = Math.max(2, Math.round(width / cell));
  const rows = Math.max(2, Math.round(height / cell));
  const knots = (cols + 1) * (rows + 1);
  const flow: Flow = { cols, rows, dx: from ? Float32Array.from(from.dx) : new Float32Array(knots), dy: from ? Float32Array.from(from.dy) : new Float32Array(knots) };
  const levels: [Plane, Plane][] = [[{ data: greyOf(first), width, height }, { data: greyOf(other), width, height }]];
  while (Math.max(levels[0]![0].width, levels[0]![0].height) > 160) levels.unshift([half(levels[0]![0]), half(levels[0]![1])]);

  // Nearly right already: only the fine ones.
  if (from) levels.splice(0, levels.length - 2);

  let like = 0;
  levels.forEach(([greyA, greyB], level) => {
    const [a, b] = [drawn(greyA), drawn(greyB)];
    const { width: w, height: h } = a;
    for (let turn = 0; turn < (level === levels.length - 1 ? 3 : 6); turn++) {
      // One small system per cell: the two motions of its four corners.
      const system = new Float64Array(cols * rows * 64);
      const wanted = new Float64Array(knots * 2);
      let same = 0;
      let powerA = 0;
      let powerB = 0;
      const stride = Math.max(w, h) > 400 ? 2 : 1;
      const row8 = new Float64Array(8);
      for (let y = 1; y < h - 1; y += stride) {
        const gy = clamp(((y + 0.5) / h) * rows, 0, rows - 1e-3);
        const r = gy | 0;
        for (let x = 1; x < w - 1; x += stride) {
          const gx = clamp(((x + 0.5) / w) * cols, 0, cols - 1e-3);
          const c = gx | 0;
          const [p, q] = [gx - c, gy - r];
          const k = [r * (cols + 1) + c, r * (cols + 1) + c + 1, (r + 1) * (cols + 1) + c, (r + 1) * (cols + 1) + c + 1] as const;
          const share = [(1 - p) * (1 - q), p * (1 - q), (1 - p) * q, p * q] as const;
          let mx = 0;
          let my = 0;
          for (let i = 0; i < 4; i++) {
            mx += flow.dx[k[i]!]! * share[i]!;
            my += flow.dy[k[i]!]! * share[i]!;
          }
          const [sx, sy] = [x + mx * w, y + my * h];
          if (sx < 1 || sy < 1 || sx >= w - 2 || sy >= h - 2) continue;
          const [x0, y0] = [sx | 0, sy | 0];
          const [fx, fy] = [sx - x0, sy - y0];
          const i0 = y0 * w + x0;
          const read = (i: number) => (b.data[i]! * (1 - fx) + b.data[i + 1]! * fx) * (1 - fy) + (b.data[i + w]! * (1 - fx) + b.data[i + w + 1]! * fx) * fy;
          const there = read(i0);
          const here = a.data[y * w + x]!;
          const off = there - here;
          const ix = (read(i0 + 1) - read(i0 - 1)) / 2;
          const iy = (read(i0 + w) - read(i0 - w)) / 2;
          // What differs too much is glare in one of them, not a motion.
          const trust = 1 / (1 + (off * off) / 0.35);
          same += trust * here * there;
          powerA += trust * here * here;
          powerB += trust * there * there;
          for (let i = 0; i < 4; i++) {
            row8[i] = ix * share[i]!;
            row8[i + 4] = iy * share[i]!;
          }
          const at = (r * cols + c) * 64;
          for (let i = 0; i < 8; i++) {
            const t = trust * row8[i]!;
            wanted[k[i & 3]! + (i > 3 ? knots : 0)]! -= t * off;
            for (let j = 0; j < 8; j++) system[at + i * 8 + j]! += t * row8[j]!;
          }
        }
      }
      like = same / Math.sqrt(powerA * powerB || 1);
      // Neighbours move alike: enough to fill what says nothing, little enough to let a fold be one.
      let mass = 0;
      for (let i = 0; i < system.length; i += 9) mass += system[i]!;
      const tie = (0.12 * mass) / (knots * 2) + 1e-6;
      const now = new Float64Array(knots * 2);
      for (let i = 0; i < knots; i++) {
        now[i] = flow.dx[i]! * w;
        now[i + knots] = flow.dy[i]! * h;
      }
      const apply = (v: Float64Array, out: Float64Array, ties: boolean, data: boolean) => {
        out.fill(0);
        if (data)
          for (let r = 0; r < rows; r++)
            for (let c = 0; c < cols; c++) {
              const at = (r * cols + c) * 64;
              const n = r * (cols + 1) + c;
              const k = [n, n + 1, n + cols + 1, n + cols + 2, n + knots, n + 1 + knots, n + cols + 1 + knots, n + cols + 2 + knots];
              for (let i = 0; i < 8; i++) {
                let s = 0;
                for (let j = 0; j < 8; j++) s += system[at + i * 8 + j]! * v[k[j]!]!;
                out[k[i]!]! += s;
              }
            }
        if (ties)
          for (let d = 0; d < 2; d++)
            for (let r = 0; r <= rows; r++)
              for (let c = 0; c <= cols; c++) {
                const n = d * knots + r * (cols + 1) + c;
                for (const o of [c < cols ? n + 1 : -1, r < rows ? n + cols + 1 : -1]) {
                  if (o < 0) continue;
                  const t = tie * (v[n]! - v[o]!);
                  out[n]! += t;
                  out[o]! -= t;
                }
              }
      };
      const held = new Float64Array(knots * 2);
      apply(now, held, true, false);
      const step = conjugate((v, out) => apply(v, out, true, true), wanted.map((v, i) => v - held[i]!));
      let moved = 0;
      for (let i = 0; i < knots; i++) {
        flow.dx[i]! += clamp(step[i]!, -4, 4) / w;
        flow.dy[i]! += clamp(step[i + knots]!, -4, 4) / h;
        moved = Math.max(moved, Math.abs(step[i]!), Math.abs(step[i + knots]!));
      }
      if (moved < 0.03) break;
    }
  });
  return { flow, like };
}

/**
 * Where each of the others is, from small versions laid on the first one's
 * place. Under a reflection the first says nothing: once they are nearly
 * right, all are followed again on what they make together.
 */
export function flowsOf(photos: readonly Pixels[], move: (which: number, flow: Flow) => Pixels): { flow: Flow; like: number }[] {
  let found = photos.slice(1).map((p) => flowTo(photos[0]!, p));
  for (let pass = 0; pass < 2; pass++) {
    const moved = found.map(({ flow }, i) => move(i + 1, flow));
    for (const p of moved) sameLight(photos[0]!, p);
    // Those that did not come right would blur what the others follow.
    const good = moved.filter((_, i) => found[i]!.like > LIKE);
    if (good.length < 2) break;
    const together = withoutGlare([photos[0]!, ...good]);
    found = found.map(({ flow }, i) => flowTo(together, photos[i + 1]!, flow));
  }
  return found;
}
/** Below, it is not the same page, or too blurred to serve. */
export const LIKE = 0.75;

/** Solves a system that is its own mirror, without writing it down. */
function conjugate(apply: (v: Float64Array, out: Float64Array) => void, b: Float64Array): Float64Array {
  const n = b.length;
  const x = new Float64Array(n);
  const r = Float64Array.from(b);
  const p = Float64Array.from(b);
  const ap = new Float64Array(n);
  let rr = r.reduce((s, v) => s + v * v, 0);
  const small = rr * 1e-8;
  for (let i = 0; i < 80 && rr > small && rr > 0; i++) {
    apply(p, ap);
    let pap = 0;
    for (let j = 0; j < n; j++) pap += p[j]! * ap[j]!;
    if (pap <= 0) break;
    const alpha = rr / pap;
    let next = 0;
    for (let j = 0; j < n; j++) {
      x[j]! += alpha * p[j]!;
      r[j]! -= alpha * ap[j]!;
      next += r[j]! * r[j]!;
    }
    const beta = next / rr;
    rr = next;
    for (let j = 0; j < n; j++) p[j] = r[j]! + beta * p[j]!;
  }
  return x;
}

/** Brings a photo to the exposure of the first: a phone sets it anew each time. In place. */
export function sameLight(first: Pixels, other: Pixels): void {
  const gains = [0, 1, 2].map((c) => {
    const all: number[] = [];
    const step = 4 * Math.max(1, Math.floor((first.width * first.height) / 20000));
    for (let o = 0; o < first.data.length; o += step) {
      const [a, b] = [first.data[o + c]!, other.data[o + c]!];
      if (first.data[o + 3]! > 0 && other.data[o + 3]! > 0 && a > 12 && b > 12 && a < 235 && b < 235) all.push(a / b);
    }
    return all.length < 50 ? 1 : clamp(all.sort((p, q) => p - q)[all.length >> 1]!, 0.6, 1.7);
  }) as [number, number, number];
  for (let o = 0; o < other.data.length; o += 4) for (let c = 0; c < 3; c++) other.data[o + c]! *= gains[c]!;
}

/**
 * One page out of all: at each place, what was seen the darkest counts most.
 * Not the darkest alone, or the smallest difference between two photos would
 * draw a line (a "soft minimum").
 */
export function withoutGlare(photos: readonly Pixels[]): Pixels {
  const { width, height } = photos[0]!;
  const n = photos.length;
  const out = new Uint8ClampedArray(width * height * 4);
  // How light each is, a little around: a grain or a letter does not decide.
  const lights = photos.map((p) => blurred(greyOf(p), width, height, Math.max(1, Math.round(Math.max(width, height) / 900))));
  const weights = new Float32Array(n);
  const order = new Float32Array(n);
  const rim = 0.03 * Math.max(width, height);
  for (let i = 0, o = 0; i < width * height; i++, o += 4) {
    // At the very edge of the page, some show the table under it: darker than most do, it is not the page.
    let floor = 0;
    const x = i % width;
    const y = (i / width) | 0;
    if (n > 2 && (x < rim || y < rim || width - x < rim || height - y < rim)) {
      for (let k = 0; k < n; k++) order[k] = lights[k]![i]!;
      order.sort();
      // The first is the one whose corners were found: it shows the page, unless a reflection is there.
      const own = lights[0]![i]!;
      floor = Math.max(order[n >> 1]!, own < 225 ? own : 0) * 0.82;
    }
    let least = 1e9;
    for (let k = 0; k < n; k++) if ((photos[k]!.data[o + 3]! > 40 || k === 0) && lights[k]![i]! >= floor) least = Math.min(least, lights[k]![i]!);
    if (least === 1e9) least = lights[0]![i]!;
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const seen = photos[k]!.data[o + 3]! / 255;
      const here = lights[k]![i]!;
      sum += weights[k] = here < floor ? (k === 0 ? 1e-6 : 0) : (k === 0 ? Math.max(seen, 0.05) : seen) * Math.exp((least - here) / 7);
    }
    for (let c = 0; c < 3; c++) {
      let v = 0;
      for (let k = 0; k < n; k++) v += weights[k]! * photos[k]!.data[o + c]!;
      out[o + c] = v / sum;
    }
    out[o + 3] = 255;
  }
  return { data: out, width, height };
}

function blurred(data: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (from: Float32Array, a: number, b: number, along: number, across: number) => {
    const to = new Float32Array(from.length);
    for (let j = 0; j < b; j++) {
      let sum = 0;
      const at = (i: number) => from[j * across + clamp(i, 0, a - 1) * along]!;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < a; i++) {
        to[j * across + i * along] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    return to;
  };
  return pass(pass(data, w, h, 1, w), h, w, w, 1);
}
