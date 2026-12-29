/**
 * Pure helpers for moving a local database into an account, and for sending
 * local changes to the server in as few requests as possible.
 */

import { isTreeRow } from './trees';
import { isOwnWord, wordFor } from './voyages';

export type Row = Record<string, unknown> & { id: string };
export type TableRows = Record<string, Row[]>;

/**
 * Rewrites rows made on a signed-out device so they belong to `userId`, and
 * fills the columns that decide who may see a row once synced:
 * - the local user becomes the account (members, history, creators, owners);
 * - home views (no alvéole) are owned by the account;
 * - relations and history carry the alvéole of their object;
 * - view items carry the alvéole and owner of their view, but one's own words
 *   on the steps of a voyage, that stay one's own (decision 0059).
 * Returns new rows; the input is not modified.
 */
export function adoptRows(tables: TableRows, localUserId: string, userId: string): TableRows {
  const as = (value: unknown) => (value == null || value === localUserId ? userId : value);
  const spaceOfObject = new Map((tables.objects ?? []).map((o) => [o.id, o.space_id ?? null]));

  const views: Row[] = (tables.views ?? []).map((v) => ({
    ...v,
    owner_id: v.space_id == null ? as(v.owner_id) : null,
  }));
  const viewById = new Map(views.map((v) => [v.id, v]));

  const out: TableRows = {};
  for (const [table, rows] of Object.entries(tables)) {
    switch (table) {
      case 'spaces':
        out[table] = rows.map((r) => ({ ...r, created_by: as(r.created_by) }));
        break;
      case 'space_members':
        out[table] = rows.map((r) => ({ ...r, user_id: as(r.user_id) }));
        break;
      case 'views':
        out[table] = views;
        break;
      case 'view_items':
        out[table] = rows.map((r) => {
          // What a family tree is made of goes with the tree (decision 0037).
          if (isTreeRow(r)) return { ...r, space_id: spaceOfObject.get(String(r.object_id)) ?? r.space_id ?? null, owner_id: null };
          if (isOwnWord(r)) return { ...r, id: wordFor(r.id, localUserId, userId), object_id: wordFor(String(r.object_id), localUserId, userId), space_id: null, owner_id: userId };
          const view = viewById.get(String(r.view_id));
          return { ...r, space_id: view?.space_id ?? null, owner_id: view?.owner_id ?? null };
        });
        break;
      case 'relations':
        out[table] = rows.map((r) => ({ ...r, space_id: r.space_id ?? spaceOfObject.get(String(r.from_id)) ?? null }));
        break;
      case 'activity':
        out[table] = rows.map((r) => ({
          ...r,
          user_id: as(r.user_id),
          space_id: r.space_id ?? spaceOfObject.get(String(r.object_id)) ?? null,
        }));
        break;
      default:
        out[table] = rows.map((r) => ({ ...r }));
    }
  }
  return out;
}

export type UploadOp =
  | { kind: 'put'; table: string; rows: Row[] }
  | { kind: 'patch'; table: string; id: string; values: Record<string, unknown>; previous?: Record<string, unknown> }
  | { kind: 'delete'; table: string; ids: string[] };

export interface CrudLike {
  op: 'PUT' | 'PATCH' | 'DELETE';
  table: string;
  id: string;
  opData?: Record<string, unknown>;
  /** What the changed columns held before, where the table keeps it. */
  previousValues?: Record<string, unknown>;
}

/**
 * Turns a local transaction into server requests, in order. Consecutive
 * inserts into the same table become one request, and so do deletions; nothing is reordered, so a
 * row is never sent before the alvéole that makes it visible.
 */
export function planUpload(entries: readonly CrudLike[]): UploadOp[] {
  const plan: UploadOp[] = [];
  for (const e of entries) {
    if (e.op === 'PUT') {
      const row = { ...(e.opData ?? {}), id: e.id };
      const last = plan.at(-1);
      if (last?.kind === 'put' && last.table === e.table) last.rows.push(row);
      else plan.push({ kind: 'put', table: e.table, rows: [row] });
    } else if (e.op === 'PATCH') {
      plan.push({ kind: 'patch', table: e.table, id: e.id, values: e.opData ?? {}, ...(e.previousValues ? { previous: e.previousValues } : {}) });
    } else {
      const last = plan.at(-1);
      // An address holds only so many ids.
      if (last?.kind === 'delete' && last.table === e.table && last.ids.length < 80) last.ids.push(e.id);
      else plan.push({ kind: 'delete', table: e.table, ids: [e.id] });
    }
  }
  return plan;
}

/**
 * The properties of an object changed in two places at once: each keeps what it
 * changed. For the same one, the last to arrive wins, except in a list (tags,
 * reminders), where what either added or took out counts.
 */
export function mergeProperties(base: Record<string, unknown>, mine: Record<string, unknown>, theirs: Record<string, unknown>): Record<string, unknown> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const list = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const [b, m, t] = [base[key], mine[key], theirs[key]];
    let value = same(m, b) ? t : m;
    if (!same(m, b) && !same(t, b) && !same(m, t) && [b ?? [], m ?? [], t ?? []].every(list)) {
      const [was, here, there] = [b ?? [], m ?? [], t ?? []] as [unknown[], unknown[], unknown[]];
      value = [...there.filter((x) => here.includes(x) || !was.includes(x)), ...here.filter((x) => !there.includes(x) && !was.includes(x))];
      if ((value as unknown[]).length === 0) value = undefined;
    }
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

/**
 * Whether a change the server refused can only ever be refused: bad values
 * (22, 23) or not one's to make (42501). All the rest waits, nothing is thrown
 * away for it: a session to renew, a server asleep, or one whose schema.sql is
 * older than the app.
 */
export function isHopeless(code: string): boolean {
  return /^2[23]...$/.test(code) || code === '42501' || /^PGRST1/.test(code);
}

/** Tables in the order the server needs them: an alvéole and its members before what is in it. */
const ORDER = ['object_types', 'relation_types', 'profiles', 'spaces', 'space_members', 'space_invites', 'views', 'objects', 'relations', 'view_items', 'activity'];
export function inOrder(tables: TableRows): Array<{ table: string; rows: Row[] }> {
  // Types of one's own belong to an alvéole: they come after its members, the built-in ones first.
  const types = tables.object_types ?? [];
  return ORDER.flatMap((table) => {
    if (table === 'object_types') return [{ table, rows: types.filter((t) => t.space_id == null) }];
    const step = { table, rows: tables[table] ?? [] };
    return table === 'space_members' ? [step, { table: 'object_types', rows: types.filter((t) => t.space_id != null) }] : [step];
  });
}

export interface SyncProblem {
  /** What it means, and what to do about it. */
  text: string;
  /** The server's own words, to pass on. Null when there is nothing to add. */
  detail: string | null;
}

/** Why it does not sync, in plain words. `message` is the raw error of either server. */
export function syncProblem(message: string): SyncProblem {
  const detail = message.replace(/\s+/g, ' ').slice(0, 400);
  const is = (re: RegExp) => re.test(message);
  if (is(/PSYNC_S2302/)) return { text: 'PowerSync n’a pas encore ses règles de synchro. Dans PowerSync, Sync Streams : colle le fichier sync-config.yaml, puis Validate et Deploy.', detail };
  if (is(/PSYNC_S2105/)) return { text: 'PowerSync attend une autre sorte de session. Dans PowerSync, Client Auth : coche Use Supabase Auth, ajoute « authenticated » dans JWT Audience si le champ est là, puis Save and Deploy.', detail };
  if (is(/PSYNC_S2103/)) return { text: 'La session a expiré. Recharge Alvéa ; si ça continue, vérifie la date et l’heure de l’appareil.', detail };
  if (is(/PSYNC_S210[1246]/)) return { text: 'PowerSync ne reconnaît pas la clé qui signe ta session. Dans PowerSync, Client Auth : coche Use Supabase Auth, puis Save and Deploy.', detail };
  if (is(/PSYNC_S23/)) return { text: 'PowerSync a atteint une de ses limites.', detail };
  if (is(/PSYNC_S/)) return { text: 'PowerSync a un souci de son côté. Regarde la page Health de ton instance.', detail };
  if (is(/PGRST20[45]|42P01|42703/)) return { text: 'Supabase n’a pas la dernière version de la base : relance tout schema.sql dans le SQL Editor. Tes modifications attendent, rien n’est perdu.', detail };
  if (is(/PGRST30|session/i)) return { text: 'La session n’est pas acceptée par Supabase. Recharge Alvéa.', detail };
  if (is(/failed to fetch|networkerror|network request|load failed|ERR_/i)) return { text: 'Le serveur de synchro ne répond pas. Vérifie le réseau, ou qu’un bloqueur de publicités ne l’arrête pas.', detail };
  return { text: 'La synchro ne passe pas. Tes modifications attendent sur cet appareil.', detail };
}
