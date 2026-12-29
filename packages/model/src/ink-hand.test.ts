import { describe, expect, it } from 'vitest';
import { InkHand, type Contact } from './ink-hand';

const touch = (id: number, x: number, y: number, at: number, more: Partial<Contact> = {}): Contact => ({ id, kind: 'touch', x, y, at, ...more });
const pen = (id: number, x: number, y: number, at: number, more: Partial<Contact> = {}): Contact => ({ id, kind: 'pen', x, y, at, ...more });

describe('without a pen', () => {
  it('a finger draws', () => {
    const h = new InkHand(false);
    expect(h.down(touch(1, 0, 0, 0))).toEqual([{ do: 'draw', id: 1, rub: false }]);
    expect(h.move(touch(1, 40, 0, 50))).toEqual([]);
    expect(h.up(1, 80)).toEqual([{ do: 'end' }]);
  });
  it('two fingers move and come closer; what the first had begun is nothing', () => {
    const h = new InkHand(false);
    h.down(touch(1, 0, 0, 0));
    expect(h.down(touch(2, 100, 0, 60))).toEqual([{ do: 'drop' }]);
    expect(h.move(touch(2, 100, 0, 70))).toEqual([{ do: 'look', at: { x: 50, y: 0 }, by: { x: 0, y: 0 }, ratio: 1, began: true }]);
    expect(h.move(touch(2, 200, 0, 90))).toEqual([{ do: 'look', at: { x: 100, y: 0 }, by: { x: 50, y: 0 }, ratio: 2, began: false }]);
    // The one that stays neither draws nor moves, until all are up.
    expect(h.up(2, 120)).toEqual([]);
    expect(h.move(touch(1, 80, 80, 140))).toEqual([]);
    expect(h.up(1, 160)).toEqual([]);
    expect(h.down(touch(3, 0, 0, 200))).toEqual([{ do: 'draw', id: 3, rub: false }]);
  });
  it('a long line is not lost for a second finger that slips', () => {
    const h = new InkHand(false);
    h.down(touch(1, 0, 0, 0));
    h.move(touch(1, 300, 0, 600));
    expect(h.down(touch(2, 100, 300, 620))).toEqual([]);
    expect(h.move(touch(2, 120, 300, 640))).toEqual([]);
    expect(h.up(2, 650)).toEqual([]);
    expect(h.up(1, 700)).toEqual([{ do: 'end' }]);
  });
  it('a finger the system takes back has drawn nothing', () => {
    const h = new InkHand(false);
    h.down(touch(1, 0, 0, 0));
    expect(h.up(1, 30, true)).toEqual([{ do: 'drop' }]);
  });
  it('something as wide as a palm does not draw', () => {
    const h = new InkHand(false);
    expect(h.down(touch(1, 0, 0, 0, { size: 90 }))).toEqual([]);
    expect(h.down(touch(2, 50, 50, 20))).toEqual([{ do: 'draw', id: 2, rub: false }]);
  });
});

describe('with a pen', () => {
  it('it draws, and a finger moves', () => {
    const h = new InkHand(false);
    expect(h.down(pen(7, 10, 10, 0))).toEqual([{ do: 'draw', id: 7, rub: false }]);
    expect(h.pen).toBe(true);
    expect(h.up(7, 100)).toEqual([{ do: 'end' }]);
    expect(h.down(touch(1, 0, 0, 2000))).toEqual([]);
    expect(h.move(touch(1, 3, 0, 2010))).toEqual([]);
    expect(h.move(touch(1, 20, 0, 2020))).toEqual([{ do: 'look', at: { x: 20, y: 0 }, by: { x: 0, y: 0 }, ratio: 1, began: true }]);
    expect(h.move(touch(1, 30, 5, 2030))).toEqual([{ do: 'look', at: { x: 30, y: 5 }, by: { x: 10, y: 5 }, ratio: 1, began: false }]);
    expect(h.up(1, 2040)).toEqual([]);
  });
  it('the palm is nothing: before the pen, with it, and right after', () => {
    const h = new InkHand(true);
    expect(h.down(touch(1, 300, 300, 0))).toEqual([]);
    h.down(pen(7, 10, 10, 50));
    expect(h.move(touch(1, 360, 300, 80))).toEqual([]);
    expect(h.down(touch(2, 320, 340, 90))).toEqual([]);
    expect(h.move(touch(2, 420, 340, 120))).toEqual([]);
    expect(h.up(7, 200)).toEqual([{ do: 'end' }]);
    expect(h.move(touch(2, 520, 340, 220))).toEqual([]);
    expect(h.down(touch(3, 320, 340, 400))).toEqual([]);
    expect(h.move(touch(3, 420, 340, 420))).toEqual([]);
    for (const id of [1, 2, 3]) h.up(id, 430);
    h.down(touch(4, 0, 0, 1200));
    expect(h.move(touch(4, 50, 0, 1220))).toHaveLength(1);
  });
  it('near the glass, it already keeps the hand from moving the page', () => {
    const h = new InkHand(false);
    expect(h.hover(100)).toBe(true);
    expect(h.hover(120)).toBe(false);
    h.down(touch(1, 0, 0, 200));
    expect(h.move(touch(1, 80, 0, 220))).toEqual([]);
  });
  it('landing while a finger draws, it takes over', () => {
    const h = new InkHand(false);
    h.down(touch(1, 0, 0, 0));
    expect(h.down(pen(7, 50, 50, 100))).toEqual([{ do: 'drop' }, { do: 'draw', id: 7, rub: false }]);
    expect(h.up(1, 150)).toEqual([]);
    expect(h.up(7, 200)).toEqual([{ do: 'end' }]);
  });
  it('its other end rubs out', () => {
    expect(new InkHand(true).down(pen(7, 0, 0, 0, { rub: true }))).toEqual([{ do: 'draw', id: 7, rub: true }]);
  });
  it('a line the system cuts short stays', () => {
    const h = new InkHand(true);
    h.down(pen(7, 0, 0, 0));
    expect(h.up(7, 60, true)).toEqual([{ do: 'end' }]);
  });
  it('two fingers look closer', () => {
    const h = new InkHand(true);
    h.down(touch(1, 0, 0, 5000));
    h.down(touch(2, 0, 100, 5010));
    h.move(touch(1, 0, 0, 5020));
    expect(h.move(touch(2, 0, 150, 5030))).toEqual([{ do: 'look', at: { x: 0, y: 75 }, by: { x: 0, y: 25 }, ratio: 1.5, began: false }]);
    // One leaves: the other goes on moving, from where it is.
    h.up(1, 5040);
    expect(h.move(touch(2, 0, 170, 5050))).toEqual([{ do: 'look', at: { x: 0, y: 170 }, by: { x: 0, y: 0 }, ratio: 1, began: true }]);
  });
});
describe('with a mouse', () => {
  it('draws', () => {
    const h = new InkHand(true);
    expect(h.down({ id: 1, kind: 'mouse', x: 0, y: 0, at: 0 })).toEqual([{ do: 'draw', id: 1, rub: false }]);
    expect(h.up(1, 10)).toEqual([{ do: 'end' }]);
  });
});
