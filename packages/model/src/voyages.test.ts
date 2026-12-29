import { describe, expect, it } from 'vitest';
import { around, changeStep, rowAfter, framed, cameraFor, flick, cameraWay, frameNow, frameOf, isInFrame, isOwnWord, isVoyageRow, rankAt, readVoyages, removeVoyage, stepName, withoutCard, writeStep, writeVoyage, writeWord, type Camera, type Area, type Step, type VoyageWrite } from './voyages';

const step = (over: Partial<Step> = {}): Step => ({ id: 's', name: '', rank: 'm', frame: { x: 0, y: 0, w: 400, h: 300 }, ...over });
const rows = (writes: readonly VoyageWrite[]) => writes.flatMap((w) => (w.value ? [{ object_id: w.id, layout: JSON.stringify(w.value) }] : []));
const tablet = { w: 1280, h: 800 };
const phone = { w: 390, h: 844 };

describe('what is kept of a voyage', () => {
  it('changes one thing at a time: two changes in a row never undo each other', () => {
    const before = JSON.stringify(writeStep('v', step({ id: 'a', rank: 'b', card: 'k', from: { x: 1, y: 2 } })).value);
    const named = JSON.stringify(rowAfter(before, changeStep('a', { name: 'Le port' })));
    const moved = rowAfter(named, changeStep('a', { rank: 'c', card: null, from: null }));
    expect(moved).toEqual({ voyage: 'v', name: 'Le port', rank: 'c', frame: step().frame });
    // Taken away meanwhile, it does not come back.
    expect(rowAfter(null, changeStep('a', { name: 'x' }))).toBeNull();
    expect(rowAfter(null, writeStep('v', step()))).toMatchObject({ voyage: 'v' });
    expect(rowAfter(before, { value: null })).toBeNull();
  });
  it('is read as it was written, in order', () => {
    const linked = step({ id: 'b', rank: 'c', card: 'k', from: { x: 10, y: 20 } });
    const all = rows([writeStep('v', linked), writeVoyage({ id: 'v', name: 'Visite', rank: 'b' }), writeStep('v', step({ id: 'a', rank: 'b' })), writeVoyage({ id: 'u', name: 'Autre', rank: 'a' }), writeWord('a', 'me', ' parler du port '), writeWord('b', 'someone', 'pas à moi')]);
    const { voyages, words } = readVoyages([...all, { object_id: 'k', layout: '{"x":1,"y":2}' }], 'me');
    expect(voyages.map((v) => v.name)).toEqual(['Autre', 'Visite']);
    expect(voyages[1]!.steps).toEqual([step({ id: 'a', rank: 'b' }), linked]);
    expect([...words]).toEqual([['a', 'parler du port']]);
    expect(all.every(isVoyageRow)).toBe(true);
    expect(all.filter(isOwnWord)).toHaveLength(2);
    expect(isVoyageRow({ object_id: 'k' })).toBe(false);
  });
  it('leaves out what it cannot read, and steps of a voyage that is gone', () => {
    const bad = [{ object_id: 'etape:x', layout: '{' }, { object_id: 'etape:y', layout: '{"voyage":"v","frame":{"x":1}}' }, { object_id: 'etape:z', layout: null }];
    expect(readVoyages([...bad, ...rows([writeStep('gone', step())])], 'me').voyages).toEqual([]);
    expect(readVoyages([...bad, ...rows([writeVoyage({ id: 'v', name: 'A', rank: 'a' })])], 'me').voyages[0]!.steps).toEqual([]);
  });
  it('goes whole, one’s own words too', () => {
    expect(removeVoyage({ id: 'v', name: '', rank: 'a', steps: [step()] }, 'me').map((w) => [w.id, w.value])).toEqual([['voyage:v', null], ['etape:s', null], ['mot:s:me', null]]);
  });
  it('puts a step anywhere among the others', () => {
    const others = [{ rank: 'b' }, { rank: 'd' }];
    expect(rankAt(others, 0) < 'b').toBe(true);
    expect(rankAt(others, 1) > 'b' && rankAt(others, 1) < 'd').toBe(true);
    expect(rankAt(others, 2) > 'd').toBe(true);
    expect(rankAt([], 0)).toBeTruthy();
  });
  it('is named after its card, or by its number', () => {
    const titles = new Map([['k', 'Le port']]);
    expect(stepName(step({ card: 'k', from: { x: 0, y: 0 } }), 0, titles)).toBe('Le port');
    expect(stepName(step({ name: 'Arrivée', card: 'k', from: { x: 0, y: 0 } }), 0, titles)).toBe('Arrivée');
    expect(stepName(step(), 2, titles)).toBe('Étape 3');
  });
});

describe('what a step shows', () => {
  const linked = step({ card: 'k', from: { x: 100, y: 100 } });
  it('follows its card, and stays where it was last once the card is gone', () => {
    expect(frameNow(linked, new Map([['k', { x: 150, y: 80 }]]))).toEqual({ x: 50, y: -20, w: 400, h: 300 });
    expect(frameNow(linked, new Map())).toEqual(linked.frame);
    const left = withoutCard(linked, { x: 150, y: 80 });
    expect(left.card).toBeUndefined();
    expect(frameNow(left, new Map([['k', { x: 999, y: 999 }]]))).toEqual({ x: 50, y: -20, w: 400, h: 300 });
  });
  it('is exactly as framed on a screen of the same shape', () => {
    const camera: Camera = { x: 300, y: -40, zoom: 0.8 };
    const back = cameraFor(frameOf(camera, tablet), [{ x: 250, y: -80, w: 100, h: 60 }], tablet);
    expect(back.x).toBeCloseTo(300);
    expect(back.y).toBeCloseTo(-40);
    expect(back.zoom).toBeCloseTo(0.8);
  });
  it('shows all that is in it on any screen, as large as it can', () => {
    const frame: Area = { x: 0, y: 0, w: 1280, h: 800 };
    const card: Area = { x: 700, y: 300, w: 250, h: 100 };
    const seen = frameOf(cameraFor(frame, [card], phone), phone);
    expect(seen.x <= card.x && seen.x + seen.w >= card.x + card.w && seen.y <= card.y && seen.y + seen.h >= card.y + card.h).toBe(true);
    // Whole, the frame would be at 0.3: here one reads.
    expect(cameraFor(frame, [card], phone).zoom).toBeGreaterThan(1);
    // Cards at both ends: all of them, so from further.
    const both = [{ x: 0, y: 300, w: 250, h: 100 }, { x: 1030, y: 300, w: 250, h: 100 }];
    expect(cameraFor(frame, both, phone).zoom).toBeCloseTo(phone.w / 1280);
  });
  it('never shows less than its frame allows, for any frame, cards and screen', () => {
    let seed = 7;
    const r = (n: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * n;
    for (let i = 0; i < 400; i++) {
      const frame = { x: r(2000) - 1000, y: r(2000) - 1000, w: 80 + r(3000), h: 80 + r(3000) };
      const cards = Array.from({ length: Math.floor(r(5)) }, () => ({ x: frame.x + r(frame.w), y: frame.y + r(frame.h), w: 40 + r(400), h: 40 + r(300) })).filter((c) => isInFrame(c, frame));
      const screen = { w: 320 + r(1600), h: 320 + r(1200) };
      const camera = cameraFor(frame, cards, screen);
      const seen = frameOf(camera, screen);
      const whole = Math.min(screen.w / frame.w, screen.h / frame.h);
      expect(camera.zoom).toBeGreaterThanOrEqual(Math.min(3, whole) - 1e-9);
      for (const c of cards) {
        const part = { x: Math.max(c.x, frame.x), y: Math.max(c.y, frame.y), right: Math.min(c.x + c.w, frame.x + frame.w), bottom: Math.min(c.y + c.h, frame.y + frame.h) };
        expect(part.x).toBeGreaterThanOrEqual(seen.x - 1e-6);
        expect(part.y).toBeGreaterThanOrEqual(seen.y - 1e-6);
        expect(part.right).toBeLessThanOrEqual(seen.x + seen.w + 1e-6);
        expect(part.bottom).toBeLessThanOrEqual(seen.y + seen.h + 1e-6);
      }
    }
  });
  it('holds what is mostly in it, and what is larger than it', () => {
    const frame = { x: 0, y: 0, w: 100, h: 100 };
    expect(isInFrame({ x: 80, y: 0, w: 30, h: 30 }, frame)).toBe(true);
    expect(isInFrame({ x: 90, y: 0, w: 30, h: 30 }, frame)).toBe(false);
    expect(isInFrame({ x: -500, y: -500, w: 2000, h: 2000 }, frame)).toBe(true);
    expect(around([])).toBeNull();
    expect(framed([])).toBeNull();
    // One card has air around it; many are held as they are.
    expect(framed([{ x: 0, y: 0, w: 248, h: 100 }])).toEqual({ x: -156, y: -125, w: 560, h: 350 });
    expect(framed([{ x: 0, y: 0, w: 1000, h: 900 }])).toEqual({ x: -40, y: -40, w: 1080, h: 980 });
    expect(around([{ x: 0, y: 0, w: 10, h: 10 }, { x: 90, y: 40, w: 10, h: 10 }], 5)).toEqual({ x: -5, y: -5, w: 110, h: 60 });
  });
});

describe('the flight', () => {
  const at = (x: number, y: number, zoom = 1): Camera => ({ x, y, zoom });
  it('leaves from one and lands on the other', () => {
    const f = cameraWay(at(0, 0, 1.2), at(3000, -500, 0.7), tablet);
    expect(f.at(0)).toEqual(at(0, 0, 1.2));
    expect(f.at(1)).toEqual(at(3000, -500, 0.7));
    const [near, end] = [f.at(0.0001), f.at(0.9999)];
    expect(near.zoom).toBeCloseTo(1.2, 2);
    expect(end.x).toBeCloseTo(3000, 0);
    expect(end.zoom).toBeCloseTo(0.7, 2);
  });
  it('draws back for a long way, hardly for a short one', () => {
    const lowest = (f: ReturnType<typeof cameraWay>) => Math.min(...Array.from({ length: 101 }, (_, i) => f.at(i / 100).zoom));
    expect(lowest(cameraWay(at(0, 0), at(6000, 0), tablet))).toBeLessThan(0.45);
    expect(lowest(cameraWay(at(0, 0), at(200, 0), tablet))).toBeGreaterThan(0.95);
  });
  it('takes longer for a longer way, never too long', () => {
    const ms = [0, 100, 1000, 5000, 100000].map((x) => cameraWay(at(0, 0), at(x, 0), tablet).ms);
    expect(ms[0]).toBe(0);
    expect([...ms].sort((a, b) => a - b)).toEqual(ms);
    expect(ms[4]).toBeLessThanOrEqual(2400);
  });
  it('only comes closer when it is there already', () => {
    const f = cameraWay(at(5, 5, 0.5), at(5, 5, 2), tablet);
    const zooms = Array.from({ length: 21 }, (_, i) => f.at(i / 20).zoom);
    expect([...zooms].sort((a, b) => a - b)).toEqual(zooms);
    expect(f.at(0.5).x).toBeCloseTo(5);
  });
  it('never jumps', () => {
    for (const [a, b] of [[at(0, 0, 0.2), at(4000, 2000, 3)], [at(0, 0, 3), at(20, 0, 0.15)], [at(0, 0), at(0.5, 0, 1.001)]] as const) {
      const f = cameraWay(a, b, phone);
      for (let i = 1; i <= 200; i++) {
        const [p, q] = [f.at((i - 1) / 200), f.at(i / 200)];
        expect(Number.isFinite(q.x + q.y + q.zoom)).toBe(true);
        // In widths of the screen: what one sees move from one image to the next.
        expect((Math.hypot(q.x - p.x, q.y - p.y) * q.zoom) / phone.w).toBeLessThan(0.25);
      }
    }
  });
  it('tells a flick from a look around', () => {
    expect(flick({ x: -120, y: 10 }, 180)).toBe('next');
    expect(flick({ x: 120, y: 10 }, 180)).toBe('back');
    expect(flick({ x: -120, y: 10 }, 600)).toBeNull();
    expect(flick({ x: -120, y: 100 }, 180)).toBeNull();
    expect(flick({ x: -20, y: 0 }, 80)).toBeNull();
  });
});
