/**
 * A composed page two people can change at once (decision 0048), the way a
 * written page is (decision 0033): beside its blocks goes a Yjs state, element
 * by element and letter by letter. Two versions can always be put together, in
 * any order, any number of times, and give the same page.
 *
 * Apart from the rest of the model (`@alvea/model/sheet-doc`): it brings Yjs,
 * which nothing needs before a page is opened.
 */
import * as Y from 'yjs';
import { isSheetContent, readSheetBlocks, sheetAgrees, sheetContent, type Paper, type Sheet, type SheetElement, type SheetItem } from './sheets';
import { pageBlocks, sharedState } from './templates';

type Entry = Y.Map<unknown>;
const elementsIn = (doc: Y.Doc) => doc.getMap<Entry>('sheet');
const paperIn = (doc: Y.Doc) => doc.getMap<Paper>('sheet-paper');
/** What an undo goes back on. */
export const sheetRoots = (doc: Y.Doc): Y.AbstractType<unknown>[] => [elementsIn(doc), paperIn(doc)] as unknown as Y.AbstractType<unknown>[];

/**
 * Where it is and how large goes as one: of two people who move the same thing,
 * one wins, rather than one giving its height on the page and the other its side.
 */
const FRAME = ['x', 'y', 'w', 'h', 'turn'] as const;
/** So does what a picture shows. */
const VIEW = ['hash', 'object', 'ratio', 'cx', 'cy', 'zoom'] as const;
const GROUPS = { frame: FRAME, view: VIEW } as const;
const grouped = new Set<string>([...FRAME, ...VIEW]);

function setText(text: Y.Text, to: string): void {
  const from = text.toString();
  if (from === to) return;
  let a = 0;
  while (a < from.length && a < to.length && from[a] === to[a]) a++;
  let b = 0;
  while (b < from.length - a && b < to.length - a && from[from.length - 1 - b] === to[to.length - 1 - b]) b++;
  if (from.length - a - b > 0) text.delete(a, from.length - a - b);
  if (to.length - a - b > 0) text.insert(a, to.slice(a, to.length - b));
}
const put = (map: Entry, key: string, value: unknown): void => {
  if (value === undefined) {
    if (map.has(key)) map.delete(key);
  } else if (JSON.stringify(map.get(key)) !== JSON.stringify(value)) map.set(key, value);
};
const putText = (map: Entry, to: string | undefined) => {
  const text = map.get('text');
  if (to === undefined) return void (text !== undefined && map.delete('text'));
  if (text instanceof Y.Text) setText(text, to);
  else map.set('text', new Y.Text(to));
};

function putItems(map: Entry, items: readonly SheetItem[] | undefined): void {
  if (!items) return void (map.has('items') && map.delete('items'));
  let there = map.get('items') as Y.Map<Entry> | undefined;
  if (!there) map.set('items', (there = new Y.Map<Entry>()));
  const kept = new Set(items.map((i) => i.id));
  for (const id of [...there.keys()]) if (!kept.has(id)) there.delete(id);
  for (const { id, text, ...rest } of items) {
    let item = there.get(id);
    if (!item) there.set(id, (item = new Y.Map<unknown>()));
    for (const [k, v] of Object.entries(rest)) put(item, k, v);
    putText(item, text);
  }
}

/** Changes what is given of an element, and nothing else: that is what lets two people work on the same one. */
export function patchElement(doc: Y.Doc, id: string, patch: Partial<Omit<SheetElement, 'id'>>): void {
  const map = elementsIn(doc).get(id);
  if (!map) return;
  const now = elementOf(id, map) as unknown as Record<string, unknown>;
  for (const [name, keys] of Object.entries(GROUPS))
    if (keys.some((k) => k in patch)) {
      const next = Object.fromEntries((keys as readonly string[]).map((k) => [k, k in patch ? (patch as Record<string, unknown>)[k] : now[k]]).filter(([, v]) => v !== undefined));
      put(map, name, Object.keys(next).length > 0 ? next : undefined);
    }
  for (const [k, v] of Object.entries(patch)) {
    if (grouped.has(k)) continue;
    if (k === 'text') putText(map, v as string | undefined);
    else if (k === 'items') putItems(map, v as SheetItem[] | undefined);
    else put(map, k, v);
  }
}
export function addElement(doc: Y.Doc, { id, ...rest }: SheetElement): void {
  elementsIn(doc).set(id, new Y.Map<unknown>());
  patchElement(doc, id, rest);
}
export const removeElement = (doc: Y.Doc, id: string): void => elementsIn(doc).delete(id);
export const setPaper = (doc: Y.Doc, paper: Paper): void => void (paperIn(doc).get('color') !== paper && paperIn(doc).set('color', paper));
/** One line of a checklist: what it says, whether it is done. */
export function patchItem(doc: Y.Doc, id: string, itemId: string, patch: Partial<Omit<SheetItem, 'id'>>): void {
  const item = (elementsIn(doc).get(id)?.get('items') as Y.Map<Entry> | undefined)?.get(itemId);
  if (!item) return;
  const { text, ...rest } = patch;
  for (const [k, v] of Object.entries(rest)) put(item, k, v);
  if (text !== undefined) putText(item, text);
}

function elementOf(id: string, map: Entry): SheetElement {
  const out: Record<string, unknown> = { id };
  for (const [k, v] of map.entries()) {
    if (k in GROUPS) Object.assign(out, v);
    else if (k === 'text') out.text = String(v);
    else if (k === 'items') out.items = [...(v as Y.Map<Entry>).entries()].map(([itemId, i]) => ({ id: itemId, text: String(i.get('text') ?? ''), done: i.get('done') === true, z: String(i.get('z') ?? '') }));
    else out[k] = v;
  }
  return out as unknown as SheetElement;
}

/** The page a document says. */
export function sheetOf(doc: Y.Doc): Sheet {
  const elements = [...elementsIn(doc).entries()].map(([id, map]) => elementOf(id, map));
  // Through the blocks: the same order, the same missing parts, wherever it is read.
  return readSheetBlocks(sheetContent({ paper: paperIn(doc).get('color') ?? 'white', elements }));
}

/** Brings a document to a page: only what differs is written. */
export function setSheet(doc: Y.Doc, { paper, elements }: Sheet): void {
  setPaper(doc, paper);
  const kept = new Set(elements.map((e) => e.id));
  const there = elementsIn(doc);
  for (const id of [...there.keys()]) if (!kept.has(id)) there.delete(id);
  for (const e of elements) {
    if (!there.has(e.id)) there.set(e.id, new Y.Map<unknown>());
    const gone = Object.fromEntries(Object.keys(elementOf(e.id, there.get(e.id)!)).map((k) => [k, undefined]));
    const { id, ...rest } = { ...gone, ...e } as SheetElement;
    patchElement(doc, id, rest);
  }
}

const toText = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
const toBytes = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** A number for a text, the same everywhere. */
function numberOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * The document of a page, from its `content`. When its blocks say something the
 * state does not (a page made from a template, an import), the difference is
 * written as if by one same author wherever it is worked out: two devices doing
 * it alone write the very same thing.
 */
export function readSheet(content: unknown, pageId: string): Y.Doc {
  const doc = new Y.Doc();
  const shared = sharedState(content);
  if (shared) Y.applyUpdate(doc, toBytes(shared.state));
  // Written over by what does not know these pages: the state still has them.
  if (sheetAgrees(content) || (shared && !isSheetContent(content))) return doc;
  const blocks = pageBlocks(content);
  doc.clientID = numberOf(`${pageId} ${toText(Y.encodeStateVector(doc))} ${JSON.stringify(blocks)}`);
  doc.transact(() => setSheet(doc, readSheetBlocks(blocks)));
  // Whoever writes next is someone else.
  const out = new Y.Doc();
  Y.applyUpdate(out, Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return out;
}

/** What to save of a document. */
export const writeSheet = (doc: Y.Doc): unknown => sheetContent(sheetOf(doc), toText(Y.encodeStateAsUpdate(doc)));

/** Brings to a document what another version of the page says. */
export function absorbSheet(doc: Y.Doc, content: unknown, pageId: string, origin: unknown = null): void {
  const other = readSheet(content, pageId);
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(other, Y.encodeStateVector(doc)), origin);
  other.destroy();
}

/** Two versions of a page in one, whichever comes first. */
export function mergeSheets(mine: unknown, theirs: unknown, pageId: string): unknown {
  const doc = readSheet(theirs, pageId);
  absorbSheet(doc, mine, pageId);
  const merged = writeSheet(doc);
  doc.destroy();
  return merged;
}
