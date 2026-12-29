import { SHEET_TYPE, inTheirOrder, ranksToMove, sheetFiles, thumbKey, type AlvObject, type Id, type ViewDef } from '@alvea/model';
import { absorbSheet, patchElement, readSheet, sheetOf, sheetRoots, writeSheet } from '@alvea/model/sheet-doc';
import type { PowerSyncDatabase } from '@powersync/web';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { useUi } from '../state/ui';
import { putBlob } from './blobs';
import { hashOf, imageThumb, sendFiles, typed } from './files';
import { useDb, useViewLayouts, useViews } from './hooks';
import { useHere } from './places';
import { savePictureText, saveSheet, titleSheet, setViewLayouts } from './repo';
import { objectsAt } from './tabs';

/** Notebooks (decision 0048): the pages of an alvéole in the order one gave them, and a page being changed. */

/** The place of a page in a notebook is of that notebook: the same page can be the first of one and the last of another. */
interface PageLayout {
  rank: string;
}

const EMPTY: ReadonlyMap<Id, PageLayout> = new Map();
/** The pages among `objects`, in the order of this notebook; the new ones last. null until it is known. */
export function useNotebook(view: ViewDef | undefined, objects: readonly AlvObject[]): AlvObject[] | null {
  const layouts = useViewLayouts<PageLayout>(view?.id ?? '');
  return useMemo(() => {
    if (view && !layouts) return null;
    const pages = objects.filter((o) => o.typeId === SHEET_TYPE).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
    return inTheirOrder(pages.map((o) => ({ id: o.id, o, rank: (layouts ?? EMPTY).get(o.id)?.rank ?? null }))).map((p) => p.o);
  }, [view, layouts, objects]);
}

/** The pages one kept to by their tags, when one of them was opened: null for all of them. */
export const shelf: { ids: ReadonlySet<Id> | null } = { ids: null };

/** The notebook of where one is: to turn the pages from one of them. */
export function useNotebookHere(): AlvObject[] {
  const { spaceId, insideId, door } = useUi();
  const { places, spaces } = useHere();
  const view = useViews(spaceId, insideId).find((v) => v.renderer === 'notebook');
  const here = useMemo(() => objectsAt({ places, spaces }, { spaceId, insideId, door }), [places, spaces, spaceId, insideId, door]);
  return useNotebook(view, here) ?? [];
}

export async function movePage(db: PowerSyncDatabase, view: ViewDef, layouts: ReadonlyMap<Id, PageLayout>, pages: readonly AlvObject[], moved: Id, after: Id | null): Promise<void> {
  const wrote = ranksToMove(pages.map((p) => ({ id: p.id, rank: layouts.get(p.id)?.rank ?? null })), moved, after);
  // The page one carried gives its name to the action, not those that only got a place meanwhile.
  wrote.sort((a, b) => Number(b.id === moved) - Number(a.id === moved));
  await setViewLayouts(db, view, wrote.map(({ id, rank }) => ({ objectId: id, layout: { rank } })));
}
export const usePageLayouts = (view: ViewDef) => useViewLayouts<PageLayout>(view.id) ?? EMPTY;

const SAVE_DELAY_MS = 500;
const ME = Symbol('me');
const SAVED = Symbol('saved');
/** Pages on the screen. From reading to changing, the same one goes on: what was just done to it is not written yet. */
const living = new Map<Id, Y.Doc>();

/** What was read in a picture of a page, on the screen or not. Nobody did it: one does not go back on it. */
export async function noteReading(db: PowerSyncDatabase, pageId: Id, { id, hash, text, title }: { id: string; hash: string; text: string; title: string }): Promise<void> {
  const note = (doc: Y.Doc) => {
    // Another picture took its place meanwhile.
    if (sheetOf(doc).elements.find((e) => e.id === id)?.hash === hash) patchElement(doc, id, { unread: undefined, reading: text ? { of: hash, text } : undefined });
  };
  const doc = living.get(pageId);
  if (doc) doc.transact(() => note(doc));
  else await savePictureText(db, pageId, note);
  if (title) await titleSheet(db, pageId, title);
}

/** A page being read or changed: what is on it, a way to change it, and to go back. */
export function useSheet(object: AlvObject) {
  const db = useDb();
  const { id } = object;
  const [doc] = useState(() => living.get(id) ?? readSheet(object.content, id));
  const [undo] = useState(() => new Y.UndoManager(sheetRoots(doc), { trackedOrigins: new Set([ME]), captureTimeout: 700 }));
  const [sheet, setSheet] = useState(() => sheetOf(doc));
  const [, tell] = useState(0);
  const known = useRef(object.content);
  const timer = useRef<number | undefined>(undefined);
  const dirty = useRef(false);
  const pictures = useRef(sheetFiles(object.content).join());

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const content = writeSheet(doc);
    const now = sheetFiles(content).join();
    const some = now !== pictures.current;
    pictures.current = now;
    // A picture leaves once a page says that it has it.
    void saveSheet(db, id, content, known.current).then(() => (some ? sendFiles(db) : undefined));
  }, [db, id, doc]);

  useEffect(() => {
    const onUpdate = (_: Uint8Array, origin: unknown) => {
      setSheet(sheetOf(doc));
      if (origin === SAVED) return;
      dirty.current = true;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
    };
    const onStack = () => tell((n) => n + 1);
    living.set(id, doc);
    doc.on('update', onUpdate);
    undo.on('stack-item-added', onStack);
    undo.on('stack-item-popped', onStack);
    window.addEventListener('pagehide', flush);
    return () => {
      if (living.get(id) === doc) living.delete(id);
      doc.off('update', onUpdate);
      undo.off('stack-item-added', onStack);
      undo.off('stack-item-popped', onStack);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [id, doc, undo, flush]);

  // Someone else changed it, or this is what one just saved: it knows then all it says.
  useEffect(() => {
    known.current = object.content;
    absorbSheet(doc, object.content, id, SAVED);
  }, [doc, id, object.content]);

  const edit = useCallback(
    /** `apart`: going back stops here, however quickly it follows. */
    (how: (doc: Y.Doc) => void, apart = true) => {
      if (apart) undo.stopCapturing();
      doc.transact(() => how(doc), ME);
    },
    [doc, undo],
  );
  return { sheet, edit, undo: () => void undo.undo(), redo: () => void undo.redo(), canUndo: undo.undoStack.length > 0, canRedo: undo.redoStack.length > 0, history: undo };
}

/** A5 at 300 dots an inch: a photo from a phone holds four times that, for nothing one would see. */
const SHARP = 2480;
/** A picture for a page: brought to the size it is useful at, kept like any file (decision 0016). */
export async function addPicture(file: File): Promise<{ hash: string; ratio: number }> {
  const url = URL.createObjectURL(typed(file, file.name));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const [w, h] = [img.naturalWidth || 1200, img.naturalHeight || 1200];
    let kept: Blob = file;
    const k = SHARP / Math.max(w, h);
    if (k < 1 && file.type !== 'image/svg+xml') {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * k);
      canvas.height = Math.round(h * k);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const see = file.type === 'image/png' || file.type === 'image/webp';
      kept = (await new Promise<Blob | null>((done) => canvas.toBlob(done, see ? 'image/webp' : 'image/jpeg', 0.9))) ?? file;
    }
    const hash = await hashOf(kept);
    await putBlob(hash, kept);
    await putBlob(thumbKey(hash), await imageThumb(kept, file.name));
    return { hash, ratio: w / h };
  } finally {
    URL.revokeObjectURL(url);
  }
}
