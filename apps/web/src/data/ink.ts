import { drawing, drawnIn, inkRowId, readInkRow, reversed, rowsWith, strokeText, together, type Drawn, type InkChange, type InkRow, type Stroke } from '@alvea/model/ink';
import type { Id } from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useCallback, useEffect, useMemo, useReducer, useSyncExternalStore } from 'react';
import { useDb } from './hooks';
import { saveInk } from './repo';

/**
 * What is drawn by hand on an object (decision 0058). Each drawing on the
 * screen is held here once: what one draws shows at once, and is written a
 * moment later, some strokes at a time.
 */

const NONE: readonly Drawn[] = [];
/** One stops drawing for this long: what one drew is written. */
const REST_MS = 700;
/** A row is written once, and never touched again: it does not wait to be long. */
const MOST = 24;
const random = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');

export class Drawing {
  readonly id: Id;
  private readonly db: PowerSyncDatabase;
  private readonly again: () => Promise<void>;
  /** As in the database, then what is on its way there, then what one is drawing. */
  base: readonly InkRow[] = [];
  private waiting: InkChange[] = [];
  private open: { id: string; on: string | null; s: string[] } | null = null;
  private timer: number | undefined;
  private saving: Promise<void> = Promise.resolve();
  private hidden: ReadonlySet<string> | null = null;
  readonly seen = new Set<() => void>();
  /** Nothing is known of it until it is read once. */
  read = false;
  strokes: readonly Drawn[] = NONE;
  /** The same, less what one is moving or rubbing out. */
  shown: readonly Drawn[] = NONE;

  constructor(db: PowerSyncDatabase, id: Id, again: () => Promise<void>) {
    this.db = db;
    this.id = id;
    this.again = again;
  }

  private readonly newRow = () => inkRowId(this.id, Date.now(), random());
  private rows(): InkRow[] {
    let rows = [...this.base];
    for (const change of this.waiting) rows = rowsWith(rows, change);
    return this.open ? [...rows, this.opened()] : rows;
  }
  private opened(): InkRow {
    const { id, on, s } = this.open!;
    return { id, layout: { ink: 1, ...(on ? { on } : {}), s: [...s] } };
  }
  /** Something of it changed: whoever shows it draws it again. */
  tell() {
    this.strokes = drawnIn(this.rows());
    this.show();
  }
  private show() {
    const { hidden } = this;
    this.shown = hidden?.size ? this.strokes.filter((s) => !hidden.has(s.id)) : this.strokes;
    for (const f of this.seen) f();
  }
  /** What is being moved or rubbed out is not shown where it was. */
  hide(ids: ReadonlySet<string> | null) {
    this.hidden = ids;
    this.show();
  }

  /** What is drawn on it is written once this is done: it is still being made. */
  after(making: Promise<unknown>) {
    this.saving = this.saving.then(() => making).then(() => undefined);
    this.read = true;
  }
  /** One more stroke; returns its name. */
  add(stroke: Stroke, on: string | null): string {
    if (this.open && (this.open.on !== on || this.open.s.length >= MOST)) this.settle();
    this.open ??= { id: this.newRow(), on, s: [] };
    this.open.s.push(strokeText(stroke));
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.settle(), REST_MS);
    this.tell();
    return `${this.open.id.slice(this.open.id.lastIndexOf('.') + 1)}/${this.open.s.length - 1}`;
  }
  /** Writes what is drawn so far. */
  settle() {
    window.clearTimeout(this.timer);
    if (!this.open) return;
    const change = { put: [this.opened()], drop: [] };
    this.open = null;
    this.write(change);
  }
  /** Any other change, worked out from the rows as they are; returns what takes it back. */
  change(how: (rows: readonly InkRow[], id: () => string) => InkChange): InkChange | null {
    this.settle();
    const change = how(this.rows(), this.newRow);
    if (change.put.length + change.drop.length === 0) return null;
    this.hidden = null;
    this.write(change);
    this.tell();
    return reversed(change);
  }
  /** Some strokes at once, on their own. */
  paste(strokes: Parameters<typeof drawing>[0]): InkChange | null {
    return strokes.length > 0 ? this.change((_, id) => drawing(strokes, id)) : null;
  }
  private write(change: InkChange) {
    this.waiting.push(change);
    this.saving = this.saving.then(() => this.flush()).catch((e: unknown) => console.error('A drawing could not be written', e));
  }
  /** All that waits is written at once: closed in the middle of it, the app would keep a line taken back but not yet put back. */
  private async flush() {
    const now = [...this.waiting];
    const change = together(now);
    if (change.put.length + change.drop.length > 0) await saveInk(this.db, this.id, change);
    if (now.length === 0) return;
    await this.again();
    // Read again with it: only then is it no longer on its way.
    this.waiting = this.waiting.filter((c) => !now.includes(c));
    this.tell();
  }
  /** Once all of it is in the database. */
  done = (): Promise<void> => {
    this.settle();
    return this.saving;
  };
}

/** The drawings on the screen, read together: one question for all of them. */
class Shelf {
  private readonly drawings = new Map<Id, Drawing>();
  private readonly db: PowerSyncDatabase;
  private stop: (() => void) | null = null;
  private due = new Set<Id>();
  private reading: Promise<void> | null = null;
  constructor(db: PowerSyncDatabase) {
    this.db = db;
    // Put away, or closed: on a tablet the first is all one is told.
    const settle = () => this.drawings.forEach((d) => d.settle());
    window.addEventListener('pagehide', settle);
    document.addEventListener('visibilitychange', () => document.hidden && settle());
  }
  of(id: Id): Drawing {
    let d = this.drawings.get(id);
    if (!d) this.drawings.set(id, (d = new Drawing(this.db, id, () => this.look([id]))));
    return d;
  }
  watch(id: Id, f: () => void): () => void {
    const d = this.of(id);
    d.seen.add(f);
    void this.look([id]);
    this.stop ??= this.db.onChangeWithCallback({ onChange: () => void this.look([...this.drawings.values()].flatMap((x) => (x.seen.size > 0 ? [x.id] : []))) }, { tables: ['view_items'], throttleMs: 150 });
    return () => {
      d.seen.delete(f);
      if (d.seen.size === 0) d.settle();
    };
  }
  look(ids: readonly Id[]): Promise<void> {
    for (const id of ids) this.due.add(id);
    // Those asked for in the same moment are read in one go.
    this.reading ??= Promise.resolve().then(async () => {
      const now = [...this.due];
      this.due = new Set();
      this.reading = null;
      if (now.length > 0) await this.fetch(now);
    });
    return this.reading;
  }
  /** Rows never change: only those one does not have yet are read whole. */
  private async fetch(ids: Id[]) {
    const rows = await this.db.getAll<{ id: string; view_id: string }>("SELECT id, view_id FROM view_items WHERE view_id IN (SELECT value FROM json_each(?)) AND id LIKE '%.ink.%'", [JSON.stringify(ids)]);
    const known = new Map(ids.flatMap((id) => this.of(id).base.map((r) => [r.id, r] as const)));
    const missing = rows.filter((r) => !known.has(r.id)).map((r) => r.id);
    if (missing.length > 0)
      for (const r of await this.db.getAll<{ id: string; layout: string | null }>('SELECT id, layout FROM view_items WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(missing)])) {
        const row = readInkRow(r.id, r.layout);
        if (row) known.set(r.id, row);
      }
    for (const id of ids) {
      const d = this.of(id);
      const next = rows.filter((r) => r.view_id === id).flatMap((r) => known.get(r.id) ?? []);
      const same = d.read && next.length === d.base.length && next.every((r) => d.base.includes(r));
      d.read = true;
      if (same) continue;
      d.base = next;
      d.tell();
    }
  }
}
const shelves = new WeakMap<PowerSyncDatabase, Shelf>();
const shelfOf = (db: PowerSyncDatabase): Shelf => {
  let s = shelves.get(db);
  if (!s) shelves.set(db, (s = new Shelf(db)));
  return s;
};

/** What is drawn on an object, as it is now. `all`: with what one is moving or rubbing out. */
export function useInk(id: Id, all = false): readonly Drawn[] {
  const shelf = shelfOf(useDb());
  const watch = useCallback((f: () => void) => shelf.watch(id, f), [shelf, id]);
  return useSyncExternalStore(watch, () => (all ? shelf.of(id).strokes : shelf.of(id).shown));
}
/** What is drawn on several: all of it, and what of it shows. */
export function useInks(ids: readonly Id[]): ReadonlyMap<Id, Drawing> {
  const db = useDb();
  const shelf = shelfOf(db);
  const key = ids.join(' ');
  const [, tell] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const stops = key.split(' ').filter(Boolean).map((id) => shelf.watch(id, tell));
    return () => stops.forEach((stop) => stop());
  }, [shelf, key]);
  return useMemo(() => new Map(ids.map((id) => [id, shelf.of(id)])), [shelf, key]);
}
/** The drawing itself, to change it. */
export function useDrawing(id: Id): Drawing {
  const db = useDb();
  return useMemo(() => shelfOf(db).of(id), [db, id]);
}
export const drawingOf = (db: PowerSyncDatabase, id: Id): Drawing => shelfOf(db).of(id);

/** Out of the screen, for a PDF. */
export async function inkOf(db: PowerSyncDatabase, id: Id): Promise<readonly Drawn[]> {
  await drawingOf(db, id).done();
  const rows = await db.getAll<{ id: string; layout: string | null }>("SELECT id, layout FROM view_items WHERE view_id = ? AND id LIKE '%.ink.%'", [id]);
  return drawnIn(rows.flatMap((r) => readInkRow(r.id, r.layout) ?? []));
}
