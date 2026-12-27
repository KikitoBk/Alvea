import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { SHEET_TEMPLATES, rankBetween, readSheetBlocks, sheetContent, sheetFrom, type Sheet, type SheetElement } from './index';
import { addElement, mergeSheets, patchElement, patchItem, readSheet, removeElement, setPaper, setSheet, sheetOf, sheetRoots, writeSheet } from './sheet-doc';

let n = 0;
const id = () => `e${++n}`;
const recipe = () => sheetContent(sheetFrom(SHEET_TEMPLATES[1]!, id));
/** What a device does to a page, and what it saves then. */
const change = (content: unknown, how: (doc: Y.Doc, sheet: Sheet) => void) => {
  const doc = readSheet(content, 'page');
  doc.transact(() => how(doc, sheetOf(doc)));
  return JSON.parse(JSON.stringify(writeSheet(doc))) as unknown;
};
const read = (content: unknown) => readSheetBlocks(content);
const find = (sheet: Sheet, wanted: (e: SheetElement) => boolean) => sheet.elements.find(wanted)!;

describe('a composed page, changed by two people', () => {
  it('says in its state what it says in its blocks', () => {
    const page = recipe();
    expect(sheetOf(readSheet(page, 'page'))).toEqual(read(page));
    // Two devices that read it alone write the very same thing.
    expect(writeSheet(readSheet(page, 'page'))).toEqual(writeSheet(readSheet(page, 'page')));
  });

  it('keeps what each did', () => {
    const page = recipe();
    const { elements } = read(page);
    const [photo, , fact] = elements;
    const box = find({ paper: 'white', elements }, (e) => e.marks === 'box');
    const mine = change(page, (doc) => {
      patchElement(doc, photo!.id, { x: 5, y: 6 });
      patchElement(doc, fact!.id, { text: 'Préparation 25 min' });
      patchItem(doc, box.id, box.items![0]!.id, { text: '3 citrons' });
      setPaper(doc, 'kraft');
    });
    const theirs = change(page, (doc) => {
      patchElement(doc, photo!.id, { round: 4 });
      patchElement(doc, fact!.id, { text: 'Préparation 20 min, repos 1 h' });
      patchItem(doc, box.id, box.items![0]!.id, { done: true });
      patchItem(doc, box.id, box.items![1]!.id, { text: '4 œufs' });
      addElement(doc, { id: 'note', kind: 'note', x: 90, y: 170, w: 40, h: 30, z: rankBetween(elements.at(-1)!.z, null), text: 'Zeste !' });
    });
    for (const merged of [read(mergeSheets(mine, theirs, 'page')), read(mergeSheets(theirs, mine, 'page'))]) {
      expect(merged.paper).toBe('kraft');
      expect(find(merged, (e) => e.id === photo!.id)).toMatchObject({ x: 5, y: 6, round: 4 });
      expect(find(merged, (e) => e.id === fact!.id).text).toBe('Préparation 25 min, repos 1 h');
      expect(find(merged, (e) => e.id === box.id).items!.slice(0, 2)).toMatchObject([{ text: '3 citrons', done: true }, { text: '4 œufs', done: false }]);
      expect(find(merged, (e) => e.id === 'note').text).toBe('Zeste !');
    }
  });

  it('of two who move the same thing, one wins whole', () => {
    const page = recipe();
    const photo = read(page).elements[0]!;
    const mine = change(page, (doc) => patchElement(doc, photo.id, { x: 1, y: 1 }));
    const theirs = change(page, (doc) => patchElement(doc, photo.id, { x: 9, y: 9, w: 50 }));
    const { x, y, w } = read(mergeSheets(mine, theirs, 'page')).elements.find((e) => e.id === photo.id)!;
    expect([[1, 1, photo.w], [9, 9, 50]]).toContainEqual([x, y, w]);
  });

  it('whatever they do, in any order, all end with the same page', () => {
    let seed = 5;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const some = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const act = (doc: Y.Doc) => {
      const { elements } = sheetOf(doc);
      const what = next();
      const e = elements.length > 0 ? some(elements) : null;
      if (!e || what < 0.2) addElement(doc, { id: `n${++n}`, kind: 'text', x: next() * 100, y: next() * 100, w: 30, z: rankBetween(elements.at(-1)?.z ?? null, null), text: `t${n}` });
      else if (what < 0.3) removeElement(doc, e.id);
      else if (what < 0.5) patchElement(doc, e.id, { x: Math.round(next() * 100), turn: Math.round(next() * 360) });
      else if (what < 0.6) patchElement(doc, e.id, { size: Math.round(next() * 30), bold: next() < 0.5 ? true : undefined });
      else if (e.items && e.items.length > 0) patchItem(doc, e.id, some(e.items).id, { done: next() < 0.5, text: `i${++n}` });
      else if (e.text !== undefined) patchElement(doc, e.id, { text: `${e.text.slice(0, Math.floor(next() * 6))}·${n}${e.text.slice(-2)}` });
    };
    for (let run = 0; run < 60; run++) {
      const page = JSON.parse(JSON.stringify(writeSheet(readSheet(recipe(), 'page')))) as unknown;
      const devices = [page, page, page].map((c) => ({ content: c as unknown }));
      for (let step = 0; step < 6; step++) {
        const d = some(devices);
        d.content = change(d.content, (doc) => { act(doc); act(doc); });
        if (next() < 0.4) d.content = mergeSheets(d.content, some(devices).content, 'page');
      }
      const [a, b, c] = devices.map((d) => d.content);
      const one = read(mergeSheets(mergeSheets(a, b, 'page'), c, 'page'));
      expect(read(mergeSheets(c, mergeSheets(b, a, 'page'), 'page'))).toEqual(one);
      expect(read(mergeSheets(mergeSheets(b, c, 'page'), mergeSheets(a, c, 'page'), 'page'))).toEqual(one);
    }
  }, 30_000);

  it('survives an app that does not know these pages', () => {
    const page = change(recipe(), (doc) => patchElement(doc, sheetOf(doc).elements[0]!.id, { x: 3 }));
    const [first] = page as [{ shared: unknown }];
    const spoiled = [{ id: 'p', type: 'paragraph', content: [{ type: 'text', text: 'oups' }], shared: first.shared }];
    expect(sheetOf(readSheet(spoiled, 'page'))).toEqual(read(page));
  });

  it('goes back on one’s own changes only', () => {
    const doc = readSheet(recipe(), 'page');
    const me = {};
    const undo = new Y.UndoManager(sheetRoots(doc), { trackedOrigins: new Set([me]), captureTimeout: 0 });
    const [photo, title] = sheetOf(doc).elements;
    doc.transact(() => patchElement(doc, photo!.id, { x: 12 }), me);
    doc.transact(() => patchElement(doc, title!.id, { size: 40 }), 'someone else');
    undo.undo();
    expect(sheetOf(doc).elements[0]!.x).toBe(photo!.x);
    expect(sheetOf(doc).elements[1]!.size).toBe(40);
  });

  it('keeps what was read in a picture apart from what one does, and never for another picture', () => {
    const doc = readSheet(recipe(), 'page');
    const me = {};
    const undo = new Y.UndoManager(sheetRoots(doc), { trackedOrigins: new Set([me]), captureTimeout: 0 });
    const photo = sheetOf(doc).elements.find((e) => e.kind === 'picture')!;
    const said = () => sheetOf(readSheet(JSON.parse(JSON.stringify(writeSheet(doc))), 'page')).elements.find((e) => e.id === photo.id)!.reading?.text;
    doc.transact(() => patchElement(doc, photo.id, { hash: 'one' }), me);
    doc.transact(() => patchElement(doc, photo.id, { reading: { of: 'one', text: 'Tarte' } }));
    expect(said()).toBe('Tarte');
    doc.transact(() => patchElement(doc, photo.id, { hash: 'two' }), me);
    expect(said()).toBeUndefined();
    // Read late: that picture is not there any more.
    doc.transact(() => patchElement(doc, photo.id, { reading: { of: 'one', text: 'Tarte' } }));
    expect(said()).toBeUndefined();
    undo.undo();
    expect(said()).toBe('Tarte');
    undo.undo();
    expect([sheetOf(doc).elements.find((e) => e.id === photo.id)!.hash, said()]).toEqual([photo.hash, undefined]);
  });

  it('writes only what differs', () => {
    const doc = readSheet(recipe(), 'page');
    const before = Y.encodeStateVector(doc);
    setSheet(doc, sheetOf(doc));
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });
});
