import {
  applyPatch,
  coercePropertyValue,
  newId,
  type ActivityAction,
  type Id,
  type ObjectPatch,
  type ObjectType,
  type PropertyValues,
} from '@alvea/model';
import type { PowerSyncDatabase, Transaction } from '@powersync/web';
import { currentUserId } from './user';
import { toObject } from './rows';
import type { ObjectRow } from './schema';

/**
 * Every write goes through here: one transaction per user action, always
 * paired with an activity row, so history is never skipped.
 */

const nowIso = () => new Date().toISOString();

async function logActivity(
  tx: Transaction,
  objectId: Id,
  action: ActivityAction,
  diff: Record<string, [unknown, unknown]>,
  at: string,
) {
  const space = await tx.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [objectId]);
  await tx.execute(
    'INSERT INTO activity (id, space_id, object_id, user_id, action, diff, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [newId(), space?.space_id ?? null, objectId, currentUserId(), action, JSON.stringify(diff), at],
  );
}

export interface NewObject {
  spaceId: Id;
  type: ObjectType;
  title: string;
  properties?: PropertyValues;
}

export async function createObject(db: PowerSyncDatabase, input: NewObject): Promise<Id> {
  const id = newId();
  const at = nowIso();
  const defs = new Map(input.type.properties.map((d) => [d.key, d]));
  const properties: PropertyValues = {};
  for (const [key, raw] of Object.entries(input.properties ?? {})) {
    const def = defs.get(key);
    const value = def ? coercePropertyValue(def, raw) : raw;
    if (value !== null) properties[key] = value;
  }

  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      [id, input.spaceId, input.type.id, input.title.trim(), JSON.stringify(properties), at, at],
    );
    await logActivity(tx, id, 'create', { title: [null, input.title.trim()] }, at);
  });
  return id;
}

export async function patchObject(
  db: PowerSyncDatabase,
  id: Id,
  patch: ObjectPatch,
  type: ObjectType | undefined,
): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    if (!row) return;
    const at = nowIso();
    const { object, diff } = applyPatch(toObject(row), patch, type, at);
    if (Object.keys(diff).length === 0) return;

    await tx.execute(
      'UPDATE objects SET title = ?, properties = ?, content = ?, updated_at = ? WHERE id = ?',
      [object.title, JSON.stringify(object.properties), object.content == null ? null : JSON.stringify(object.content), at, id],
    );
    await logActivity(tx, id, 'update', diff, at);
  });
}

export async function deleteObject(db: PowerSyncDatabase, id: Id): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE objects SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [at, at, id]);
    await logActivity(tx, id, 'delete', { deletedAt: [null, at] }, at);
  });
}

export async function restoreObject(db: PowerSyncDatabase, id: Id): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE objects SET deleted_at = NULL, updated_at = ? WHERE id = ?', [at, id]);
    await logActivity(tx, id, 'restore', { deletedAt: ['set', null] }, at);
  });
}

/**
 * Saves view-owned data, such as positions on a canvas. This is not object
 * history, so no activity row. The id is derived from (view, object) so two
 * devices placing the same object end up updating one row, not two.
 */
export async function setViewLayouts(
  db: PowerSyncDatabase,
  viewId: Id,
  layouts: ReadonlyArray<{ objectId: Id; layout: unknown }>,
): Promise<void> {
  if (layouts.length === 0) return;
  await db.writeTransaction(async (tx) => {
    const view = await tx.getOptional<{ space_id: string | null; owner_id: string | null }>(
      'SELECT space_id, owner_id FROM views WHERE id = ?',
      [viewId],
    );
    for (const { objectId, layout } of layouts) {
      const id = `${viewId}.${objectId}`;
      const json = JSON.stringify(layout);
      const exists = await tx.getOptional('SELECT id FROM view_items WHERE id = ?', [id]);
      if (exists) await tx.execute('UPDATE view_items SET layout = ? WHERE id = ?', [json, id]);
      else
        await tx.execute(
          'INSERT INTO view_items (id, view_id, space_id, owner_id, object_id, layout) VALUES (?, ?, ?, ?, ?, ?)',
          [id, viewId, view?.space_id ?? null, view?.owner_id ?? null, objectId, json],
        );
    }
  });
}

export async function createRelation(db: PowerSyncDatabase, fromId: Id, toId: Id, typeId: Id): Promise<void> {
  if (fromId === toId) return;
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const existing = await tx.getOptional(
      'SELECT id FROM relations WHERE from_id = ? AND to_id = ? AND type_id = ?',
      [fromId, toId, typeId],
    );
    if (existing) return;
    const from = await tx.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [fromId]);
    await tx.execute(
      'INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [newId(), from?.space_id ?? null, fromId, toId, typeId, at],
    );
    await logActivity(tx, fromId, 'relate', { [`relation.${typeId}`]: [null, toId] }, at);
  });
}

export async function deleteRelation(db: PowerSyncDatabase, relationId: Id): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ from_id: string; to_id: string; type_id: string }>(
      'SELECT from_id, to_id, type_id FROM relations WHERE id = ?',
      [relationId],
    );
    if (!row) return;
    await tx.execute('DELETE FROM relations WHERE id = ?', [relationId]);
    await logActivity(tx, row.from_id, 'unrelate', { [`relation.${row.type_id}`]: [row.to_id, null] }, at);
  });
}
