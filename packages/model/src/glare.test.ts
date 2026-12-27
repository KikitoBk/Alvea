import { describe, expect, it } from 'vitest';
import { LIKE, flowTo, flowsOf, sameLight, withoutGlare } from './glare';
import { straighten, type Flow, type Pixels } from './scan';

const [W, H] = [420, 300];
/** Something printed, with details everywhere. */
const print = (x: number, y: number): number => {
  const words = Math.floor(y / 14) % 2 === 0 && Math.sin(x * 1.7 + Math.floor(y / 14) * 9) + Math.sin(x * 0.61) > 0.5 ? 60 : 0;
  return 175 + 35 * Math.sin(x / 31) * Math.cos(y / 23) - words * (1 + 0.4 * Math.sin(x / 50));
};
/** The page as a photo shows it: `moved` says how far each part of it is, `spot` where the lamp is reflected. */
function photo(moved: (x: number, y: number) => [number, number], spot: [number, number] | null, exposure = 1): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0, o = 0; y < H; y++)
    for (let x = 0; x < W; x++, o += 4) {
      const [dx, dy] = moved(x, y);
      const glare = spot ? 230 * Math.exp(-((x - spot[0]) ** 2 + (y - spot[1]) ** 2) / (2 * 22 ** 2)) : 0;
      const v = print(x - dx, y - dy) * exposure + glare;
      data[o] = v;
      data[o + 1] = v * 0.95;
      data[o + 2] = v * 0.85;
      data[o + 3] = 255;
    }
  return { data, width: W, height: H };
}
const still = (): [number, number] => [0, 0];
const off = (a: Pixels, b: Pixels, x0 = 0, y0 = 0, x1 = W, y1 = H) => {
  let sum = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += Math.abs(a.data[(y * W + x) * 4]! - b.data[(y * W + x) * 4]!);
  return sum / ((x1 - x0) * (y1 - y0));
};
const SPOTS: [number, number][] = [[210, 150], [120, 140], [300, 160], [200, 70], [220, 235]];
const UNIT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

describe('several photos of a page', () => {
  it('leaves out the reflection each of them has elsewhere', () => {
    const truth = photo(still, null);
    const all = SPOTS.map((s) => photo(still, s));
    expect(off(all[0]!, truth, 180, 120, 240, 180)).toBeGreaterThan(50);
    const made = withoutGlare(all);
    expect(off(made, truth, 180, 120, 240, 180)).toBeLessThan(4);
    expect(off(made, truth)).toBeLessThan(3);
  });

  it('brings a photo to the light of the first, whatever shines in either', () => {
    const [first, other] = [photo(still, SPOTS[0]!), photo(still, SPOTS[1]!, 0.7)];
    sameLight(first, other);
    expect(off(other, photo(still, null), 300, 20, 400, 280)).toBeLessThan(6);
  });

  // The paper is never quite flat: each part of it has moved by itself.
  const wave = (k: number) => (x: number, y: number): [number, number] => [k * 5 * Math.sin(y / 60 + k), k * 4 * Math.cos(x / 80 - k)];

  it('follows how each part of the paper moved, where both show it', () => {
    const [first, other] = [photo(still, SPOTS[0]!), photo(wave(1), SPOTS[1]!)];
    const { flow, like } = flowTo(first, other);
    expect(like).toBeGreaterThan(LIKE);
    const errors: number[] = [];
    for (let r = 1; r < flow.rows; r++)
      for (let c = 1; c < flow.cols; c++) {
        const [x, y] = [(c / flow.cols) * W, (r / flow.rows) * H];
        const [dx, dy] = wave(1)(x, y);
        const n = r * (flow.cols + 1) + c;
        if (SPOTS.slice(0, 2).every((s) => Math.hypot(x - s[0], y - s[1]) > 45)) errors.push(Math.hypot(flow.dx[n]! * W - dx, flow.dy[n]! * H - dy));
      }
    errors.sort((a, b) => a - b);
    expect(errors[errors.length >> 1]).toBeLessThan(0.7);
    expect(errors[Math.floor(errors.length * 0.95)]).toBeLessThan(2);
  });

  it('lays them all on the first, sharp and without a reflection', () => {
    const moves = [still, wave(1), wave(-1), wave(0.7)];
    const all = moves.map((m, i) => photo(m, SPOTS[i]!, [1, 0.92, 1.06, 0.97][i]));
    const moved = (i: number, flow: Flow) => straighten(all[i]!, UNIT, W, H, flow);
    const flows = flowsOf(all, moved);
    const laid = [all[0]!, ...flows.map(({ flow }, i) => moved(i + 1, flow))];
    for (const p of laid.slice(1)) sameLight(laid[0]!, p);
    const [truth, made] = [photo(still, null), withoutGlare(laid)];
    const loose = withoutGlare(all);
    expect(off(made, truth, 20, 20, W - 20, H - 20)).toBeLessThan(6);
    expect(off(made, truth, 20, 20, W - 20, H - 20)).toBeLessThan(off(loose, truth, 20, 20, W - 20, H - 20) / 2);
    // A good second of work, more on a busy machine.
  }, 20_000);

  it('says when another photo is not of the same page', () => {
    const other = photo((x, y) => [x * 0.5 + 90 * Math.sin(y / 5), 40 * Math.sin(x / 3)], null);
    expect(flowTo(photo(still, null), other).like).toBeLessThan(LIKE);
  });
});
