import type { PowerSyncDatabase, Transaction } from '@powersync/web';
import { together, type Id, type RowChange, type StoredRow } from '@alvea/model';
import { create } from 'zustand';

/**
 * What one just did, to take it back (decision 0034). Kept for the time of a
 * visit, on this device: the history of an object is elsewhere, and stays.
 */

export interface Act {
  /** As it reads after « Annulé : ». */
  label: string;
  changes: RowChange[];
  at: number;
  /** It cannot be taken back here, and this is why. */
  why?: string;
}

interface Acts {
  done: Act[];
  undone: Act[];
  /** What to say, for a moment. `offer`: the button that goes with it. */
  said: { text: string; offer: 'undo' | 'redo' | null; at: number } | null;
}
export const useActs = create<Acts>(() => ({ done: [], undone: [], said: null }));

export const say = (text: string, offer: 'undo' | 'redo' | null = null) => useActs.setState({ said: { text, offer, at: Date.now() } });

/** Another account, another device: nothing of before can be taken back. */
export const forgetActs = () => useActs.setState({ done: [], undone: [], said: null });

const MOST = 100;
/** Making something, then placing it: one action, if it follows at once. */
const AT_ONCE = 3000;
/** What `asOne` does is an action by itself, however soon it comes. */
let apart = false;

function keep(act: Act) {
  useActs.setState(({ done, said }) => {
    const last = done.at(-1);
    const near = last && !apart && !last.why && act.at - last.at < AT_ONCE;
    const [a, b] = [last?.changes[0], act.changes[0]];
    // A view being set up writes at each touch.
    const setting = near && last.changes.length === 1 && act.changes.length === 1 && a!.table === 'views' && a!.id === b!.id && a!.before && b!.after;
    const one = setting ? [{ ...a!, after: b!.after }] : near ? together(last.changes, act.changes) : null;
    return { done: one ? [...done.slice(0, -1), { ...last!, changes: one }] : [...done, act].slice(-MOST), undone: [], said: apart ? said : null };
  });
}

/** Something one cannot take back from here: better said than another action undone in its place. */
export const noteFinal = (label: string, why: string) => keep({ label, why, changes: [], at: Date.now() });

/** Tables an action is made of. History has its own lines; the rest never leaves this device, or is not a person's doing. */
const TABLES = new Set(['objects', 'relations', 'views', 'view_items', 'object_types', 'spaces']);

/** The same transaction, noticing which rows it changes. */
function watched(tx: Transaction, seen: Map<string, { table: string; id: Id; before: StoredRow | null }>): Transaction {
  const note = async (table: string, id: Id) => {
    const key = `${table} ${id}`;
    if (!seen.has(key)) seen.set(key, { table, id, before: await tx.getOptional<StoredRow>(`SELECT * FROM ${table} WHERE id = ?`, [id]) });
  };
  const execute: Transaction['execute'] = async (sql, params = []) => {
    const [, verb, table = ''] = sql.match(/^\s*(INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/i) ?? [];
    if (verb && TABLES.has(table)) {
      if (/^insert/i.test(verb) && /\(\s*id\b/.test(sql)) await note(table, String(params[0]));
      else if (/^delete/i.test(verb)) for (const { id } of await tx.getAll<{ id: Id }>(sql.replace(/^\s*DELETE/i, 'SELECT id'), params as never[])) await note(table, id);
      else if (/^update/i.test(verb) && /WHERE id = \?[^?]*$/.test(sql)) await note(table, String(params.at(-1)));
      else throw new Error(`This write cannot be taken back: ${sql}`);
    }
    return tx.execute(sql, params);
  };
  return new Proxy(tx, {
    get: (target, key) => {
      if (key === 'execute') return execute;
      const value = Reflect.get(target, key) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/**
 * One action of the person, in one transaction, that they can take back.
 * `name` says what it is; without a name, or when nothing changed, there is
 * nothing to take back.
 */
export async function act<T>(db: PowerSyncDatabase, work: (tx: Transaction, name: (label: string) => void) => Promise<T>): Promise<T> {
  const seen = new Map<string, { table: string; id: Id; before: StoredRow | null }>();
  let label = '';
  const changes: RowChange[] = [];
  const result = await db.writeTransaction(async (tx) => {
    const out = await work(watched(tx, seen), (l) => (label = l));
    for (const { table, id, before } of seen.values()) {
      const after = await tx.getOptional<StoredRow>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
      if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ table, id, before, after });
    }
    return out;
  });
  if (label && changes.length > 0) keep({ label, changes, at: Date.now() });
  return result;
}

/**
 * Several transactions made as one (a large restore). What it says stays said
 * once all is done. Returning false, it put everything back: there is nothing
 * to take back.
 */
export async function asOne<T>(label: string, work: () => Promise<T>): Promise<T> {
  const before = useActs.getState();
  apart = true;
  let nothing = false;
  try {
    const result = await work();
    nothing = result === false;
    return result;
  } finally {
    apart = false;
    const { done, said } = useActs.getState();
    const mine = done.filter((a) => !before.done.includes(a));
    // Said before this began, it offered to take back something else.
    if (mine.length > 0 && said === before.said) useActs.setState({ said: null });
    if (nothing) useActs.setState({ done: done.filter((a) => !mine.includes(a)), undone: before.undone });
    // One that cannot be taken back stands for all: half of it would be left otherwise.
    else if (mine.length > 0) useActs.setState({ done: [...done.filter((a) => !mine.includes(a)), mine.findLast((a) => a.why) ?? { label, changes: mine.flatMap((a) => a.changes), at: Date.now() }], undone: [] });
  }
}
