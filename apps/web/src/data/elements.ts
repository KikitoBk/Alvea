import { anchorOf, exportFileName, formatAnchor, pictureScale, thumbKey, type AlvObject, type Anchor, type DesignSelection, type ExportFormat, type Id, type ObjectType } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { putBlob } from './blobs';
import { patchLocalDesign } from './designStore';
import { addFiles, addThumb, hashOf, imageThumb, sendFiles } from './files';
import { createObject, createRelation, linkElement, replaceFile, setElementPicture } from './repo';
import { toObject } from './rows';
import type { ObjectRow } from './schema';

/**
 * Elements of a design (decision 0024): what one selects in Penpot, tied to the
 * rest of Alvéa. The drawing is asked through `Drawing`, given by the page of
 * the editor (packages/penpot/web/alvea.js).
 */
interface Found {
  shape: string;
  name: string;
  kind: string;
  width: number;
  height: number;
}
export interface Drawing {
  selection(): DesignSelection;
  find(page: string, shape: string): Found | null;
  cover(): (Found & { page: string }) | null;
  page(): string;
  openPage(page: string): unknown;
  show(page: string, shape: string): boolean;
  export(page: string, shape: string, type: ExportFormat, scale: number, done: (bytes: Uint8Array<ArrayBuffer>) => void, failed: (message: string) => void): void;
}
export type PenpotWindow = Window & { alveaUnsaved?: () => boolean; alveaDrawing?: () => Promise<Drawing> };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MIME: Record<ExportFormat, string> = { png: 'image/png', svg: 'image/svg+xml', pdf: 'application/pdf' };

function bytesOf(drawing: Drawing, page: string, shape: string, type: ExportFormat, scale: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('Penpot n’a pas répondu.')), 30_000);
    const settle = <T,>(f: (value: T) => void) => (value: T) => (clearTimeout(late), f(value));
    drawing.export(page, shape, type, scale, settle((bytes) => resolve(new Blob([bytes], { type: MIME[type] }))), settle((message) => reject(new Error(/http error/.test(message) ? 'Cet appareil ne peut pas exporter : il lui manque WebGL 2.' : message))));
  });
}

/** Goes to an element: its page, then the element itself. false when it is no longer there. */
export async function showElement(drawing: Drawing, page: string, shape: string): Promise<boolean> {
  if (!drawing.find(page, shape)) return false;
  await drawing.openPage(page);
  for (let i = 0; i < 40; i++) {
    if (drawing.show(page, shape)) return true;
    await wait(150);
  }
  return false;
}

export const selectedAnchor = (design: Id, s: DesignSelection | null): Anchor | null => (s?.shape ? { design, page: s.page, shape: s.shape } : null);

/** Draws the small picture of a linked element. Extra: without it, the icon stays. */
export async function drawPicture(db: PowerSyncDatabase, drawing: Drawing, id: Id, page: string, shape: string): Promise<void> {
  const found = drawing.find(page, shape);
  if (!found) return;
  const png = await bytesOf(drawing, page, shape, 'png', pictureScale(found.width, found.height));
  const picture = await imageThumb(png, 'element.png');
  const hash = await hashOf(picture);
  await putBlob(hash, picture);
  await putBlob(thumbKey(hash), picture);
  await setElementPicture(db, id, hash);
  void sendFiles(db);
}

/**
 * The picture that stands for the design: its first board. The renderer that
 * exports by itself makes none, so it is drawn when leaving. The key is always
 * the same for a design: a new picture takes the place of the last.
 */
export async function drawCover(drawing: Drawing, design: Id): Promise<void> {
  const cover = drawing.cover();
  if (!cover) return;
  if (drawing.page() !== cover.page) {
    await drawing.openPage(cover.page);
    for (let i = 0; i < 40 && drawing.page() !== cover.page; i++) await wait(100);
    await wait(500); // its shapes come a moment after it
  }
  const key = `cover:${design}`;
  await putBlob(key, await bytesOf(drawing, cover.page, cover.shape, 'png', pictureScale(cover.width, cover.height, 960)));
  await patchLocalDesign(design, { preview: key });
}

/** Pictures of the linked elements of the page being drawn, after it changed. */
export async function refreshPictures(db: PowerSyncDatabase, drawing: Drawing, design: Id): Promise<void> {
  const page = drawing.page();
  const rows = await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE deleted_at IS NULL AND type_id = 'type.component'");
  const here = rows.map((r) => ({ id: r.id, anchor: anchorOf(toObject(r)) })).filter((e) => e.anchor?.design === design && e.anchor.page === page);
  for (const { id, anchor } of here.slice(0, 40)) await drawPicture(db, drawing, id, anchor!.page, anchor!.shape).catch(() => undefined);
}

/** Ties the selected element to an object, or to a task made for it. Returns the element's object. */
export async function relateElement(
  db: PowerSyncDatabase,
  drawing: Drawing | null,
  design: AlvObject,
  selection: DesignSelection,
  to: { object: Id; relation: Id } | { task: string; type: ObjectType },
): Promise<Id> {
  const anchor = selectedAnchor(design.id, selection)!;
  const element = await linkElement(db, design.spaceId, anchor, selection.name ?? '');
  if ('object' in to) await createRelation(db, element, to.object, to.relation);
  else {
    const task = await createObject(db, { spaceId: design.spaceId, type: to.type, title: to.task, properties: { status: 'todo' } });
    await createRelation(db, task, element, 'relation.implements');
  }
  if (drawing) void drawPicture(db, drawing, element, anchor.page, anchor.shape).catch(() => undefined);
  return element;
}

/** Keeps an export in Alvéa, attached to the element (or to the design). The same export again takes the place of the first. */
export async function keepExport(
  db: PowerSyncDatabase,
  drawing: Drawing,
  design: AlvObject,
  selection: DesignSelection,
  format: ExportFormat,
  { attachTo, types }: { attachTo: Id; types: ReadonlyMap<string, ObjectType> },
): Promise<{ name: string; replaced: boolean }> {
  const anchor = selectedAnchor(design.id, selection)!;
  const blob = await bytesOf(drawing, anchor.page, anchor.shape, format, format === 'png' ? 2 : 1);
  const name = exportFileName(selection.name, format);
  const from = formatAnchor(anchor);
  const before = await db.getOptional<{ id: string; title: string }>(
    "SELECT id, title FROM objects WHERE deleted_at IS NULL AND type_id = 'type.file' AND json_extract(properties, '$.anchor') = ? AND lower(json_extract(properties, '$.format')) = ?",
    [from, format],
  );
  if (before) {
    const hash = await hashOf(blob);
    await putBlob(hash, blob);
    await addThumb(blob, name, hash);
    await replaceFile(db, before.id, { hash, size: blob.size, name });
    void sendFiles(db);
    return { name: before.title, replaced: true };
  }
  const [id] = await addFiles(db, [new File([blob], name, { type: MIME[format] })], { spaceId: design.spaceId, types, attachTo, extra: { anchor: from } });
  if (!id) throw new Error('L’export n’a pas pu être rangé.');
  return { name, replaced: false };
}
