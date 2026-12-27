import { describe, expect, it } from 'vitest';
import {
  SHEET,
  pictureSheet,
  SHEET_TEMPLATES,
  aligned,
  angleTo,
  blockTexts,
  boundsOf,
  centreOf,
  fileNameOf,
  inTheirOrder,
  inkOn,
  frameFor, placeFor,
  isSheetContent,
  pageBlocks,
  pictureIn,
  rankBetween,
  ranks,
  ranksToMove,
  readSheetBlocks,
  resized,
  rotate,
  sheetAgrees,
  sheetContent,
  sheetFiles,
  sheetFrom,
  snap,
  turned,
  withTags,
  type Ranked,
  type Sheet,
} from './index';

let n = 0;
const id = () => `e${++n}`;
const random = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const recipe = () => sheetFrom(SHEET_TEMPLATES.find((t) => t.key === 'recipe')!, id);

describe('a page composed freely', () => {
  it('is stored as blocks, and read back the same', () => {
    for (const t of SHEET_TEMPLATES) {
      const sheet = sheetFrom(t, id);
      const content = JSON.parse(JSON.stringify(sheetContent(sheet, 'state'))) as unknown;
      expect(isSheetContent(content)).toBe(true);
      expect(readSheetBlocks(content)).toEqual(sheet);
      expect(sheetAgrees(content)).toBe(true);
    }
    expect(isSheetContent([])).toBe(false);
    expect(isSheetContent(null)).toBe(false);
  });

  it('carries what was read in a picture, as long as it shows that one', () => {
    const picture = { id: 'p', kind: 'picture' as const, x: 1, y: 2, w: 30, h: 40, z: 'V', hash: 'one', ratio: 0.7, reading: { of: 'one', text: 'Tarte aux mirabelles\n250 g de farine' } };
    const sheet: Sheet = { paper: 'white', elements: [picture] };
    const content = JSON.parse(JSON.stringify(sheetContent(sheet))) as unknown;
    expect(readSheetBlocks(content)).toEqual(sheet);
    // The search reads it there, without knowing of pictures.
    expect(blockTexts(content, () => undefined)).toEqual([{ id: 'p', text: 'Tarte aux mirabelles 250 g de farine' }]);
    // Another picture was put in its place, and nobody read that one.
    const other = sheetContent({ ...sheet, elements: [{ ...picture, hash: 'two' }] });
    expect(blockTexts(other, () => undefined)).toEqual([]);
    expect(readSheetBlocks(other).elements[0]!.reading).toBeUndefined();
  });

  it('keeps its state on the first block, that stays there when nothing is on the page', () => {
    const content = sheetContent({ paper: 'kraft', elements: [] }, 'state');
    expect(content).toHaveLength(1);
    expect(pageBlocks(content)[0]).toEqual({ id: 'paper', type: 'sheet:paper', props: { color: 'kraft' } });
    const changed = sheetContent({ paper: 'kraft', elements: [] }, 'state');
    changed.push({ id: 'x', type: 'sheet:text', props: { x: 1, y: 2, w: 3, z: 'V' }, content: [] });
    expect(sheetAgrees(changed)).toBe(false);
  });

  it('is read by the search as it is: each element, each line to tick', () => {
    const sheet = recipe();
    const [box] = sheet.elements.filter((e) => e.kind === 'checklist');
    box!.items![0]!.text = '3 citrons';
    const found = blockTexts(sheetContent(sheet), () => undefined);
    expect(found.map((b) => b.text)).toEqual(['Préparation 20 min', 'Cuisson 35 min', '4 personnes', 'Ingrédients', '3 citrons', 'Étapes']);
    expect(found[4]!.id).toBe(box!.items![0]!.id);
  });

  it('a title is written once, on the object', () => {
    const sheet: Sheet = { paper: 'white', elements: [{ id: 'a', kind: 'text', bind: 'title', text: 'copied', x: 0, y: 0, w: 10, z: 'V' }] };
    expect(JSON.stringify(sheetContent(sheet))).not.toContain('copied');
  });

  it('something it does not know is left out, and nothing breaks', () => {
    const content = [{ id: 'paper', type: 'sheet:paper', props: { color: 'plaid' } }, { id: 'v', type: 'sheet:video', props: {} }, { id: 'p', type: 'paragraph', content: 'x' }, { id: 't', type: 'sheet:text', props: {} }];
    expect(readSheetBlocks(content)).toEqual({ paper: 'white', elements: [{ id: 't', kind: 'text', x: 0, y: 0, w: 40, z: '', text: '' }] });
    expect(readSheetBlocks('nonsense').elements).toEqual([]);
  });

  it('knows its pictures', () => {
    const sheet = recipe();
    sheet.elements[0]!.hash = 'a'.repeat(64);
    expect(sheetFiles(sheetContent(sheet))).toEqual(['a'.repeat(64)]);
    expect(sheetFiles([{ id: 'x', type: 'paragraph' }])).toEqual([]);
  });

  it('writes in what reads on what is behind', () => {
    expect(inkOn('#ffffff')).toBe('#2b1a0f');
    expect(inkOn('#241a13')).toBe('#fdf3e3');
  });

  it('templates stay on the page', () => {
    for (const t of SHEET_TEMPLATES) for (const p of t.parts) {
      const b = boundsOf({ ...p, h: p.h ?? 5 });
      expect([b.left >= 0, b.top >= 0, b.right <= SHEET.width, b.bottom <= SHEET.height]).toEqual([true, true, true, true]);
    }
  });
});

describe('places between others', () => {
  it('there is always one more', () => {
    const next = random(7);
    const all = ranks(3);
    for (let i = 0; i < 3000; i++) {
      const at = Math.floor(next() * (all.length + 1));
      const made = rankBetween(all[at - 1] ?? null, all[at] ?? null);
      if (at > 0) expect(made > all[at - 1]!).toBe(true);
      if (at < all.length) expect(made < all[at]!).toBe(true);
      all.splice(at, 0, made);
    }
    expect(Math.max(...ranks(200).map((r) => r.length))).toBeLessThan(40);
  });

  it('moving a page puts it there, and writes little', () => {
    const next = random(11);
    for (let run = 0; run < 300; run++) {
      // Some never had a place, some have the very same.
      let pages: Ranked[] = Array.from({ length: 2 + Math.floor(next() * 7) }, (_, i) => ({ id: `p${i}`, rank: next() < 0.3 ? null : ['A', 'G', 'G', 'V', 'k'][Math.floor(next() * 5)]! }));
      for (let i = 0; i < 6; i++) {
        const before = inTheirOrder(pages).map((p) => p.id);
        const moved = before[Math.floor(next() * before.length)]!;
        const rest = before.filter((x) => x !== moved);
        const at = Math.floor(next() * (rest.length + 1));
        const wrote = new Map(ranksToMove(pages, moved, rest[at - 1] ?? null).map((r) => [r.id, r.rank]));
        pages = pages.map((p) => ({ ...p, rank: wrote.get(p.id) ?? p.rank }));
        expect(inTheirOrder(pages).map((p) => p.id)).toEqual([...rest.slice(0, at), moved, ...rest.slice(at)]);
      }
      const settled = pages.every((p) => p.rank !== null) && new Set(pages.map((p) => p.rank)).size === pages.length;
      if (settled) expect(ranksToMove(pages, pages[0]!.id, null).length).toBe(1);
    }
  });

  it('a new page comes last until one places it', () => {
    expect(inTheirOrder([{ id: 'new', rank: null }, { id: 'b', rank: 'V' }, { id: 'a', rank: 'G' }]).map((p) => p.id)).toEqual(['a', 'b', 'new']);
  });
});

it('tags narrow the pages, and only those that lead somewhere are offered', () => {
  const page = (...tags: string[]) => ({ properties: { tags } });
  const pages = [page('Dessert', 'Rapide'), page('Dessert'), page('Plat', 'Rapide'), { properties: {} }];
  expect(withTags(pages, []).tags).toEqual([{ tag: 'Dessert', count: 2 }, { tag: 'Rapide', count: 2 }, { tag: 'Plat', count: 1 }]);
  expect(withTags(pages, ['Dessert'])).toEqual({ shown: pages.slice(0, 2), tags: [{ tag: 'Dessert', count: 2 }, { tag: 'Rapide', count: 1 }] });
  expect(withTags(pages, ['Plat', 'Dessert']).shown).toEqual([]);
});

describe('moving things on a page', () => {
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  };

  it('turns around its middle', () => {
    const f = { x: 20, y: 30, w: 40, h: 10 };
    const t = turned(f, 90);
    near(centreOf(t), centreOf(f));
    expect(boundsOf(t).bottom - boundsOf(t).top).toBeCloseTo(40);
    expect(turned(f, -10).turn).toBe(350);
    // The hand is held under it: straight down is no turn at all.
    expect(angleTo(f, { x: 40, y: 90 })).toBe(0);
    expect(angleTo(f, { x: 38, y: 90 })).toBe(0);
    expect(angleTo(f, { x: 38, y: 90 }, true)).toBeCloseTo(2.08, 1);
  });

  it('pulled by a side, the other stays, however it is turned', () => {
    const next = random(3);
    for (let i = 0; i < 200; i++) {
      const f = { x: next() * 100, y: next() * 100, w: 10 + next() * 60, h: 10 + next() * 60, turn: next() * 360 };
      const grip = { u: ([-1, 0, 1] as const)[Math.floor(next() * 3)]!, v: ([-1, 0, 1] as const)[Math.floor(next() * 3)]! };
      const by = { x: next() * 40 - 20, y: next() * 40 - 20 };
      const point = (g: typeof f) => {
        const p = rotate({ x: g.w * (grip.u === 0 ? 0.5 : (1 - grip.u) / 2), y: g.h * (grip.v === 0 ? 0.5 : (1 - grip.v) / 2) }, g.turn);
        return { x: g.x + p.x, y: g.y + p.y };
      };
      const out = resized(f, grip, by) as typeof f;
      near(point(out), point(f));
      expect(Math.min(out.w, out.h)).toBeGreaterThanOrEqual(4);
      const kept = resized(f, grip, by, { ratio: true });
      if (grip.u || grip.v) expect(kept.w / kept.h).toBeCloseTo(f.w / f.h, 6);
    }
  });

  it('aligns with the page and the others, and says with what', () => {
    const box = boundsOf({ x: 53.4, y: 100, w: 40, h: 10 });
    const middle = snap(box, [], 1.5);
    expect(middle.dx).toBeCloseTo(0.6);
    expect(middle.guides).toContainEqual({ axis: 'x', at: 74, from: 0, to: SHEET.height });
    const other = boundsOf({ x: 100, y: 40, w: 30, h: 20 });
    const side = snap(boundsOf({ x: 101, y: 90, w: 12, h: 7 }), [other], 1.5);
    expect(side.dx).toBe(-1);
    expect(side.guides).toEqual([{ axis: 'x', at: 100, from: 40, to: 97 }]);
    expect(snap(boundsOf({ x: 31, y: 61, w: 9, h: 9 }), [other], 0.5)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('something new covers nothing while there is room, and is always seen', () => {
    const size = { w: 44, h: 40 };
    const there: ReturnType<typeof boundsOf>[] = [];
    for (let i = 0; i < 30; i++) {
      const p = placeFor(size, there);
      const b = boundsOf({ ...p, ...size });
      if (i < 4) for (const o of there) expect(b.right <= o.left || b.left >= o.right || b.bottom <= o.top || b.top >= o.bottom).toBe(true);
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.top).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(SHEET.width);
      expect(p.y).toBeLessThan(SHEET.height);
      // Never exactly on another, where one would not see there are two.
      if (i < 12) expect(there.some((o) => o.left === b.left && o.top === b.top)).toBe(false);
      there.push(b);
    }
    // Alone, a little over the middle.
    expect(placeFor(size, [])).toEqual({ x: 52, y: 65 });
  });

  it('goes against a side of the page', () => {
    const f = { x: 50, y: 50, w: 20, h: 10, turn: 90 };
    expect(boundsOf(aligned(f, 'right')).right).toBeCloseTo(138);
    expect(centreOf(aligned(f, 'middle')).y).toBeCloseTo(105);
  });
});

describe('a page drawn', () => {
  it('fills the frame of a picture, whatever its shape', () => {
    // Twice as wide as its frame: as high as it, and its sides are out.
    expect(pictureIn({ w: 50, h: 50, ratio: 2 })).toEqual({ left: -0.5, top: 0, w: 2, h: 1 });
    expect(pictureIn({ w: 50, h: 50, ratio: 2, cx: 0 }).left).toBeCloseTo(0);
    const next = random(7);
    for (let i = 0; i < 300; i++) {
      const p = pictureIn({ w: 5 + 100 * next(), h: 5 + 100 * next(), ratio: 0.2 + 4 * next(), cx: next(), cy: next(), zoom: 1 + 3 * next() });
      expect(p.left).toBeLessThanOrEqual(1e-9);
      expect(p.top).toBeLessThanOrEqual(1e-9);
      expect(p.left + p.w).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(p.top + p.h).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  });

  it('gives a file a name every device takes', () => {
    expect(fileNameOf('Cuisine, été / hiver', 'Carnet')).toBe('Cuisine, été - hiver');
    expect(fileNameOf('Voyage : Lisbonne ?\n', 'Carnet')).toBe('Voyage - Lisbonne -');
    expect(fileNameOf('  ', 'Carnet')).toBe('Carnet');
    expect(fileNameOf('a'.repeat(300), 'Carnet')).toHaveLength(80);
  });

  it('gives an empty frame the shape of what goes in it, on the page', () => {
    // As wide as it was, around the same middle.
    expect(frameFor({ x: 34, y: 75, w: 80, h: 60, turn: 0 }, 1 / Math.SQRT2)).toMatchObject({ x: 34, y: 48.5, w: 80, h: 113.1 });
    // Too high for the page: smaller, and none of it outside.
    const tall = frameFor({ x: 60, y: 10, w: 80, h: 60, turn: 0 }, 0.3);
    expect(tall.w / tall.h).toBeCloseTo(0.3, 1);
    expect(tall.y).toBeGreaterThan(0);
    expect(tall.y + tall.h).toBeLessThan(SHEET.height);
  });
});

describe('a paper page that was scanned', () => {
  const of = (ratio: number) => pictureSheet('p', { hash: 'one', ratio, unread: 'title' }).elements[0]!;
  it('is the whole page when it has its shape, and never cut else', () => {
    expect(of(0.707)).toMatchObject({ x: 0, y: 0, w: SHEET.width, h: SHEET.height });
    const wide = of(1.4);
    expect([wide.w, wide.w / wide.h!]).toEqual([SHEET.width, expect.closeTo(1.4)]);
    expect(wide.y * 2 + wide.h!).toBeCloseTo(SHEET.height);
    const ticket = of(0.4);
    expect([ticket.h, ticket.w / ticket.h!]).toEqual([SHEET.height, expect.closeTo(0.4)]);
  });
  it('says until it is read that it was not', () => {
    const sheet = pictureSheet('p', { hash: 'one', ratio: 0.7, unread: 'title' });
    expect(readSheetBlocks(sheetContent(sheet)).elements[0]!.unread).toBe('title');
  });
});
