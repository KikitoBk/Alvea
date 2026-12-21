/**
 * Pure helpers for moving a local database into an account, and for sending
 * local changes to the server in as few requests as possible.
 */

export type Row = Record<string, unknown> & { id: string };
export type TableRows = Record<string, Row[]>;

/**
 * Rewrites rows made on a signed-out device so they belong to `userId`, and
 * fills the columns that decide who may see a row once synced:
 * - the local user becomes the account (members, history, creators, owners);
 * - home views (no alvéole) are owned by the account;
 * - relations and history carry the alvéole of their object;
 * - view items carry the alvéole and owner of their view.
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
  | { kind: 'patch'; table: string; id: string; values: Record<string, unknown> }
  | { kind: 'delete'; table: string; id: string };

export interface CrudLike {
  op: 'PUT' | 'PATCH' | 'DELETE';
  table: string;
  id: string;
  opData?: Record<string, unknown>;
}

/**
 * Turns a local transaction into server requests, in order. Consecutive
 * inserts into the same table become one request; nothing is reordered, so a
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
      plan.push({ kind: 'patch', table: e.table, id: e.id, values: e.opData ?? {} });
    } else {
      plan.push({ kind: 'delete', table: e.table, id: e.id });
    }
  }
  return plan;
}
