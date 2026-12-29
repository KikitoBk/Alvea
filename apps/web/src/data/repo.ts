import {
  ACCOUNT_KEYS,
  applyPatch,
  baseRelationTypeId,
  branchNameFor,
  coercePropertyValue,
  draftIssueId,
  githubObjectId,
  githubProperties,
  issueStatus,
  parseDraftIssueId,
  diffMentions,
  elementObjectId,
  extractMentions,
  followingPage,
  followsInCircle,
  formatAnchor,
  isBrought,
  MEDIA_KINDS,
  mediaObjectId,
  newId,
  pageBlocks,
  pageContent,
  spaceGlyph,
  startFollowing,
  takesKind,
  sharedState,
  sheetContent,
  templateLink,
  writeAgreed,
  type AccountPlan,
  type MediaKind,
  type Anchor,
  type ActivityAction,
  type TrackState,
  type FollowingPage,
  type PageBlock,
  type SharedState,
  type Sheet,
  type TemplateLink,
  type Id,
  type ObjectPatch,
  type ObjectType,
  type PropertyValues,
  type ViewConfig,
  type ViewQuery,
  type ViewRenderer,
  type GitHubImportPlan,
  type GitHubChange,
  type GitHubItem,
  type RepoRef,
  type Found,
  type KindChange,
  type Notice,
  releasePatch,
  type PropertyDef,
  type PropertyKind,
  changeKind,
  changedField,
  extensionId,
  formatIcon,
  pluralOf,
  withOption,
  convertObject,
  personObjectId,
  isGitHubCommitId,
  parseGitHubObjectId,
  parseRepo,
  splitList,
  retag,
  reversal,
  subpagesUnder,
  typesIn,
  typeThere,
  type AlvObject,
  idThere,
  GONE_KEY,
  FILES_IN,
  hasOwn,
  isFromGoogle,
  type AgendaPlan,
  inOrder,
  type RestorePlan,
  type RowChange,
  type StoredRow, treeMedia, treeRowId, withMedia, LIST_TYPE, PLACE_TYPE, plainWay, type ViewDef, KEPT_AT, withPlace, type GitHubPlace, FORM_WAY, formOf, viewsHere, type FormKey, type ViewPlace, RECIPE_LINK } from '@alvea/model';
import type { InkChange } from '@alvea/model/ink';
import type { ShopWrite } from '@alvea/model/kitchen';
import { withoutCard, rowAfter, type Spot, type Step, type VoyageWrite } from '@alvea/model';
import { mergeContents, settleContent } from '../pages/merge';
import type { Doc } from 'yjs';
import type { PowerSyncDatabase, Transaction } from '@powersync/web';
import { act, asOne, noteFinal, rowsOf, say, settleActs } from './acts';
import { currentUserId } from './user';
import { createSpace as insertSpace } from './seed';
import { dish, extendsRenderer, toObject, toObjectType, toOutboxEntry, toRelation, toView, toViewLayout, type OutboxEntry } from './rows';
import type { ObjectRow, ObjectTypeRow, OutboxRow, RelationRow, ViewRow } from './schema';

/**
 * Every write goes through here: one transaction per user action, always
 * paired with an activity row, so history is never skipped.
 */

const nowIso = () => new Date().toISOString();

/** « Son titre », to name it in a sentence. */
const quoted = (title: string | null | undefined) => {
  const t = title?.trim();
  return t ? `«\u00a0${t.length > 40 ? `${t.slice(0, 39)}…` : t}\u00a0»` : 'un élément sans titre';
};
const titleIn = async (tx: Transaction, id: Id) => quoted((await tx.getOptional<{ title: string | null }>(`SELECT coalesce(${dish()}, title) AS title FROM objects WHERE id = ?`, [id]))?.title);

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
  /** What it belongs to, from the start: nothing ever sees it anywhere else. */
  within?: Id;
  /** Chosen already, for what shows before it is written. */
  id?: Id;
}

export async function createObject(db: PowerSyncDatabase, input: NewObject): Promise<Id> {
  const id = input.id ?? newId();
  const at = nowIso();
  const defs = new Map(input.type.properties.map((d) => [d.key, d]));
  const properties: PropertyValues = {};
  for (const [key, raw] of Object.entries(input.properties ?? {})) {
    const def = defs.get(key);
    const value = def ? coercePropertyValue(def, raw) : raw;
    if (value !== null) properties[key] = value;
  }

  await act(db, async (tx, name) => {
    name(input.title.trim() ? `création de ${quoted(input.title)}` : `création (${input.type.name})`);
    await tx.execute(
      `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      [id, input.spaceId, input.type.id, input.title.trim(), JSON.stringify(properties), at, at],
    );
    await logActivity(tx, id, 'create', { title: [null, input.title.trim()] }, at);
    if (!input.within) return;
    const within = nowId(input.within);
    await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), input.spaceId, id, within, 'relation.belongs_to', at]);
    await logActivity(tx, id, 'relate', { 'relation.relation.belongs_to': [null, within] }, at);
  });
  return id;
}

/** Issues that got their number since the app opened: what was being written in them still finds them. */
const became = new Map<Id, Id>();
export const nowId = (id: Id): Id => became.get(id) ?? id;

export async function patchObject(
  db: PowerSyncDatabase,
  given: Id,
  patch: ObjectPatch,
  type: ObjectType | undefined,
): Promise<void> {
  const id = nowId(given);
  await act(db, async (tx, name) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    if (!row) return;
    const at = nowIso();
    // A commit's title is its message, that of an event of Google's is Google's: they cannot change.
    const { title, ...rest } = patch;
    const { object, diff } = applyPatch(toObject(row), title === undefined || isGitHubCommitId(id) || isFromGoogle(toObject(row)) ? rest : patch, type, at);
    if (Object.keys(diff).length === 0) return;
    const [key = '', ...others] = Object.keys(diff);
    const def = type?.properties.find((d) => `properties.${d.key}` === key);
    name(others.length > 0 || (key !== 'title' && !def) ? `modification de ${quoted(object.title)}` : key === 'title' ? `titre de ${quoted(object.title)}` : `${def!.label} de ${quoted(object.title)}`);

    await tx.execute(
      'UPDATE objects SET title = ?, properties = ?, content = ?, updated_at = ? WHERE id = ?',
      [object.title, JSON.stringify(object.properties), object.content == null ? null : JSON.stringify(object.content), at, id],
    );
    await logActivity(tx, id, 'update', diff, at);
    await renameOnGitHub(tx, row, object.title, at);
  });
}

/** A GitHub issue renamed here is renamed on GitHub too; one not there yet will be made with its new name. */
async function renameOnGitHub(tx: Transaction, row: ObjectRow & { id: string }, title: string, at: string): Promise<void> {
  const github = parseGitHubObjectId(row.id);
  if (parseDraftIssueId(row.id) && title.trim()) await tx.execute("UPDATE github_outbox SET change = json_set(change, '$.title', ?) WHERE object_id = ? AND json_extract(change, '$.kind') = 'create_issue' AND json_extract(change, '$.sent') IS NULL", [title.trim(), row.id]);
  if (!github || title === (row.title ?? '')) return;
  const type = await typeOf(tx, row.type_id ?? '');
  if (type?.key === 'issue' || type?.key === 'pull_request')
    await enqueueGitHub(tx, { spaceId: row.space_id ?? '', objectId: row.id, repositoryId: null, repo: github.repo, number: github.number, itemKind: type.key, change: { kind: 'title', title }, before: row.title ?? '' }, at);
}

/**
 * Sends an object to another alvéole, with what it holds (decision 0035). Its
 * links stay, its places in the views of the one it leaves go. Its files are
 * for the caller (`moveTo`).
 */
export async function moveObjects(db: PowerSyncDatabase, ids: readonly Id[], to: Id): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    const nameOf = async (id: Id) => (await tx.getOptional<{ name: string | null }>('SELECT name FROM spaces WHERE id = ?', [id]))?.name ?? '';
    const objects: AlvObject[] = [];
    for (const id of ids) {
      const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
      if (row && row.space_id !== to) objects.push(toObject(row));
    }
    const first = objects[0];
    const target = await nameOf(to);
    if (!first || !target) return;
    // GitHub writes in its rows on its own: taken back a minute later, a repository would be half here, half there. It is moved again instead.
    if (!objects.some((o) => idThere(o.id, to) !== o.id)) name(`déplacement de ${quoted(first.title)} vers ${quoted(target)}`);
    const rows = (await tx.getAll<ObjectTypeRow & { id: string }>('SELECT * FROM object_types')).map(toObjectType);
    const typeIds = new Map<Id, Id>();
    for (const typeId of new Set(objects.map((o) => o.typeId))) {
      const type = typesIn(rows, first.spaceId).find((t) => t.id === typeId);
      if (!type) continue;
      const there = typesIn(rows, to);
      const move = typeThere(type, objects.filter((o) => o.typeId === typeId), there);
      if (move.typeId === null) {
        const id = newId();
        const row = await tx.get<ObjectTypeRow & { id: string }>('SELECT * FROM object_types WHERE id = ?', [typeId]);
        await tx.execute('INSERT INTO object_types (id, key, name, plural_name, icon, space_id, properties, renderer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, `own.${id}`, row.name, row.plural_name, row.icon, to, row.properties, row.renderer]);
        typeIds.set(typeId, id);
      } else {
        typeIds.set(typeId, move.typeId);
        if (move.missing.length > 0) await editDefs(tx, to, there.find((t) => t.id === move.typeId)!, (defs) => [...defs, ...move.missing.map((d) => ({ ...d, owner: undefined }))]);
      }
    }
    // An alvéole goes with its own views, and what is placed in them.
    const going = new Set(objects.map((o) => o.id));
    for (const view of await tx.getAll<{ id: string; config: string | null }>("SELECT id, config FROM views WHERE config LIKE '%\"place\"%'")) {
      const config = JSON.parse(view.config ?? '{}') as ViewConfig;
      if (!config.place || !going.has(config.place)) continue;
      await tx.execute('UPDATE views SET space_id = ?, config = ? WHERE id = ?', [to, JSON.stringify({ ...config, place: idThere(config.place, to) }), view.id]);
      for (const { id } of await tx.getAll<{ id: string }>("SELECT id FROM view_items WHERE view_id = ? AND object_id NOT LIKE 'mot:%'", [view.id])) await tx.execute('UPDATE view_items SET space_id = ? WHERE id = ?', [to, id]);
    }
    const places = new Map<Id, string>();
    for (const o of objects) {
      if (!places.has(o.spaceId)) places.set(o.spaceId, await nameOf(o.spaceId));
      // That it keeps the files was said of the alvéole it leaves, not of the one it goes to.
      const { stores_files: keeps, ...properties } = o.properties;
      if (keeps) await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify(properties), o.id]);
      const id = idThere(o.id, to);
      if (id !== o.id) {
        // The id says the alvéole: written anew there, then its links, and only then is the old one taken away (the server forgets the links of what goes).
        const { id: _, ...row } = await tx.get<Record<string, unknown> & { id: string }>('SELECT * FROM objects WHERE id = ?', [o.id]);
        const next = { ...row, space_id: to, type_id: typeIds.get(o.typeId) ?? o.typeId, updated_at: at };
        await tx.execute('DELETE FROM objects WHERE id = ?', [id]);
        await tx.execute(`INSERT INTO objects (id, ${Object.keys(next).join(', ')}) VALUES (?${', ?'.repeat(Object.keys(next).length)})`, [id, ...Object.values(next)] as never[]);
        for (const r of await tx.getAll<{ id: string }>('SELECT id FROM relations WHERE from_id = ?', [o.id])) await tx.execute('UPDATE relations SET from_id = ?, space_id = ? WHERE id = ?', [id, to, r.id]);
        for (const r of await tx.getAll<{ id: string }>('SELECT id FROM relations WHERE to_id = ?', [o.id])) await tx.execute('UPDATE relations SET to_id = ? WHERE id = ?', [id, r.id]);
        await tx.execute('DELETE FROM view_items WHERE object_id = ?', [o.id]);
        await tx.execute('DELETE FROM objects WHERE id = ?', [o.id]);
        await logActivity(tx, id, 'update', { space: [places.get(o.spaceId), target] }, at);
        continue;
      }
      await tx.execute('UPDATE objects SET space_id = ?, type_id = ?, updated_at = ? WHERE id = ?', [to, typeIds.get(o.typeId) ?? o.typeId, at, o.id]);
      // What a tree is made of goes along (decision 0037), and what is drawn on it (decision 0058); places in the views left behind do not.
      for (const { id } of await tx.getAll<{ id: string }>('SELECT id FROM view_items WHERE view_id = ?', [o.id])) await tx.execute('UPDATE view_items SET space_id = ? WHERE id = ?', [to, id]);
      await tx.execute('DELETE FROM view_items WHERE object_id = ? AND space_id = ?', [o.id, o.spaceId]);
      // A link is of the alvéole of what it starts from.
      for (const { id } of await tx.getAll<{ id: string }>('SELECT id FROM relations WHERE from_id = ?', [o.id])) await tx.execute('UPDATE relations SET space_id = ? WHERE id = ?', [to, id]);
      await logActivity(tx, o.id, 'update', { space: [places.get(o.spaceId), target] }, at);
    }
  });
}

/** The written pages under one (decision 0036), as they are in the database now. */
async function pagesBelow(tx: Transaction, id: Id, wanted: (deletedAt: string | null) => boolean): Promise<Id[]> {
  const rows = await tx.getAll<{ id: string; type_id: string; deleted_at: string | null }>("SELECT id, type_id, deleted_at FROM objects WHERE type_id IN ('type.document', 'type.decision', 'type.diagram')");
  const objects = new Map(rows.filter((r) => r.id === id || wanted(r.deleted_at)).map((r) => [r.id, { id: r.id, typeId: r.type_id, deletedAt: null }]));
  if (!objects.has(id)) return [];
  return subpagesUnder(id, objects, (await tx.getAll<RelationRow & { id: string }>("SELECT * FROM relations WHERE type_id = 'relation.belongs_to'")).map(toRelation));
}

/**
 * To the trash: what it holds and what it is linked to stay as they are. A page
 * takes its sub-pages along; returns how many. Gone at the same instant, they
 * come back together.
 */
export async function deleteObject(db: PowerSyncDatabase, given: Id): Promise<number> {
  const at = nowIso();
  const id = nowId(given);
  return act(db, async (tx, name) => {
    name(`mise à la corbeille de ${await titleIn(tx, id)}`);
    const along = await pagesBelow(tx, id, (deleted) => deleted === null);
    // Not on GitHub yet: it does not go there.
    if (parseDraftIssueId(id)) await tx.execute('DELETE FROM github_outbox WHERE object_id = ?', [id]);
    for (const one of [id, ...along]) {
      await tx.execute('UPDATE objects SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [at, at, one]);
      await logActivity(tx, one, 'delete', { deletedAt: [null, at] }, at);
    }
    return along.length;
  });
}

export async function restoreObjects(db: PowerSyncDatabase, ids: readonly Id[]): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(ids.length === 1 ? `retour de ${await titleIn(tx, ids[0]!)}` : `retour de ${ids.length} éléments`);
    const all = new Set(ids);
    for (const id of ids) {
      const gone = (await tx.getOptional<{ deleted_at: string | null }>('SELECT deleted_at FROM objects WHERE id = ?', [id]))?.deleted_at;
      if (gone) for (const page of await pagesBelow(tx, id, (deleted) => deleted === gone)) all.add(page);
    }
    for (const id of all) {
      await tx.execute('UPDATE objects SET deleted_at = NULL, updated_at = ? WHERE id = ?', [at, id]);
      await logActivity(tx, id, 'restore', { deletedAt: ['set', null] }, at);
    }
  });
}

/** Puts a page in another one, or at the top (null). `from`: the one it leaves. */
export async function setParent(db: PowerSyncDatabase, id: Id, from: Id | null, to: Id | null): Promise<void> {
  if (from === to) return;
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(to ? `rangement de ${await titleIn(tx, id)} dans ${await titleIn(tx, to)}` : `sortie de ${await titleIn(tx, id)}`);
    if (from)
      for (const { id: relation } of await tx.getAll<{ id: string }>("SELECT id FROM relations WHERE from_id = ? AND to_id = ? AND type_id = 'relation.belongs_to'", [id, from])) {
        await tx.execute('DELETE FROM relations WHERE id = ?', [relation]);
        await logActivity(tx, id, 'unrelate', { 'relation.relation.belongs_to': [from, null] }, at);
      }
    if (!to || (await tx.getOptional("SELECT id FROM relations WHERE from_id = ? AND to_id = ? AND type_id = 'relation.belongs_to'", [id, to]))) return;
    const space = await tx.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [id]);
    await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), space?.space_id ?? null, id, to, 'relation.belongs_to', at]);
    await logActivity(tx, id, 'relate', { 'relation.relation.belongs_to': [null, to] }, at);
  });
}

/**
 * Whether GitHub, Google or a linked account would bring it back: its line stays, empty,
 * so that they do not (decision 0034).
 */
const comesFromElsewhere = (o: { id: Id; properties: PropertyValues }) =>
  parseGitHubObjectId(o.id) !== null || isGitHubCommitId(o.id) || isFromGoogle(o) || Object.values(ACCOUNT_KEYS).some((k) => o.properties[k] != null) || o.properties.steam_id != null;

/** For good, with its links and its places. Not to be taken back; its files are for the caller (`forgetFiles`). */
export async function eraseObjects(db: PowerSyncDatabase, ids: readonly Id[]): Promise<void> {
  const at = nowIso();
  for (let i = 0; i < ids.length; i += 100)
    await db.writeTransaction(async (tx) => {
      for (const id of ids.slice(i, i + 100)) {
        const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
        if (!row) continue;
        for (const { id: relation } of await tx.getAll<{ id: string }>('SELECT id FROM relations WHERE from_id = ?1 OR to_id = ?1', [id])) await tx.execute('DELETE FROM relations WHERE id = ?', [relation]);
        await leaveSteps(tx, id);
        await tx.execute('DELETE FROM view_items WHERE object_id = ?', [id]);
        // An alvéole's views go with it.
        for (const { id: view } of await tx.getAll<{ id: string }>("SELECT id FROM views WHERE json_extract(config, '$.place') = ?", [id])) {
          await tx.execute('DELETE FROM view_items WHERE view_id = ?', [view]);
          await tx.execute('DELETE FROM views WHERE id = ?', [view]);
        }
        if (comesFromElsewhere(toObject(row))) await tx.execute("UPDATE objects SET title = '', properties = ?, content = NULL, deleted_at = coalesce(deleted_at, ?), updated_at = ? WHERE id = ?", [JSON.stringify({ erased: true }), at, at, id]);
        else await tx.execute('DELETE FROM objects WHERE id = ?', [id]);
      }
    });
}

/**
 * Undoes an action (or does it again, with `inverse`), in one transaction with
 * its history lines. Tells whether something changed, and whether something
 * was left as it is because it was changed again since.
 */
export async function revertChanges(db: PowerSyncDatabase, changes: readonly RowChange[]): Promise<{ changed: boolean; kept: boolean }> {
  const at = nowIso();
  let changed = false;
  let kept = false;
  await db.writeTransaction(async (tx) => {
    for (const some of inRuns([...changes].reverse())) {
      const rows = await rowsOf(tx, some[0]!.table, some.map((c) => c.id));
      const cut: StoredRow[] = [];
      const put: StoredRow[] = [];
      for (const change of some) {
        const { table, id } = change;
        const now = rows.get(id) ?? null;
        const back = reversal(change, now);
        if (back.kind === 'none' || back.kind === 'update') kept ||= back.kept;
        if (back.kind === 'none') continue;
        changed = true;
        if (back.kind === 'delete') {
          if (table === 'relations') cut.push(now!);
          else await tx.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
        } else if (back.kind === 'insert') {
          if (table === 'relations') put.push(back.row);
          else await insertRow(tx, table, back.row);
        } else if (table === 'objects') await revertObject(tx, now as ObjectRow & { id: string }, back.values, at);
        else {
          const values: Record<string, unknown> = table === 'spaces' ? { ...back.values, updated_at: at } : back.values;
          const columns = Object.keys(values);
          await tx.execute(`UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...columns.map((c) => values[c]), id]);
        }
      }
      await linkMany(tx, put, true, at);
      await linkMany(tx, cut, false, at);
    }
  });
  return { changed, kept };
}

/** Links that follow each other are read and written together: a large library put in an alvéole is a thousand of them. */
function inRuns(changes: readonly RowChange[]): RowChange[][] {
  const runs: RowChange[][] = [];
  let ids = new Set<Id>();
  for (const c of changes) {
    if (c.table === 'relations' && runs.at(-1)?.[0]!.table === 'relations' && !ids.has(c.id)) runs.at(-1)!.push(c);
    else {
      runs.push([c]);
      ids = new Set();
    }
    ids.add(c.id);
  }
  return runs;
}

/** Writes links, or takes them out, all at once and each with its history line. */
async function linkMany(tx: Transaction, links: readonly StoredRow[], on: boolean, at: string): Promise<void> {
  if (links.length === 0) return;
  const columns = ['space_id', 'from_id', 'to_id', 'type_id', 'created_at'];
  const each = (names: readonly string[]) => names.map((c) => `value ->> '${c}'`).join(', ');
  if (on) await tx.execute(`INSERT INTO relations (id, ${columns.join(', ')}) SELECT value ->> 'id', ${each(columns)} FROM json_each(?)`, [JSON.stringify(links)]);
  else await tx.execute('DELETE FROM relations WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(links.map((l) => l.id))]);
  const lines = links.map((l) => ({ id: newId(), object_id: l.from_id, user_id: currentUserId(), action: on ? 'relate' : 'unrelate', diff: JSON.stringify({ [`relation.${String(l.type_id)}`]: on ? [null, l.to_id] : [l.to_id, null] }), at }));
  await tx.execute(
    `INSERT INTO activity (id, space_id, object_id, user_id, action, diff, at)
     SELECT value ->> 'id', (SELECT space_id FROM objects WHERE objects.id = value ->> 'object_id'), ${each(['object_id', 'user_id', 'action', 'diff', 'at'])} FROM json_each(?)`,
    [JSON.stringify(lines)],
  );
}

async function insertRow(tx: Transaction, table: string, row: StoredRow): Promise<void> {
  const columns = Object.keys(row).filter((c) => row[c] != null);
  await tx.execute(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, columns.map((c) => row[c]));
}

async function revertObject(tx: Transaction, row: ObjectRow & { id: string }, values: Record<string, unknown>, at: string): Promise<void> {
  const { content, ...rest } = values;
  const now = toObject(row);
  if (rest.deleted_at === true) rest.deleted_at = at;
  const columns = Object.keys(rest);
  if (columns.length > 0) await tx.execute(`UPDATE objects SET ${columns.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...columns.map((c) => rest[c]), at, row.id]);
  if ('content' in values) {
    // Without the state it had: going back is one more change, that the others receive (decision 0033).
    const before = typeof content === 'string' ? (JSON.parse(content) as unknown) : null;
    await writePage(tx, row.id, pageContent(pageBlocks(before), templateLink(before)), at);
  }
  if ('deleted_at' in rest) await logActivity(tx, row.id, rest.deleted_at ? 'delete' : 'restore', { deletedAt: rest.deleted_at ? [null, at] : ['set', null] }, at);
  const diff: Record<string, [unknown, unknown]> = {};
  if ('title' in rest) diff.title = [now.title, rest.title];
  if ('space_id' in rest) {
    const name = async (id: unknown) => (await tx.getOptional<{ name: string | null }>('SELECT name FROM spaces WHERE id = ?', [id]))?.name ?? null;
    diff.space = [await name(now.spaceId), await name(rest.space_id)];
  }
  if ('type_id' in rest) diff.type = [row.type_id, rest.type_id];
  if ('content' in values) diff.content = [null, null];
  if (typeof rest.properties === 'string') {
    const next = JSON.parse(rest.properties) as PropertyValues;
    for (const key of new Set([...Object.keys(now.properties), ...Object.keys(next)])) if (JSON.stringify(now.properties[key] ?? null) !== JSON.stringify(next[key] ?? null)) diff[`properties.${key}`] = [now.properties[key] ?? null, next[key] ?? null];
  }
  if (Object.keys(diff).length > 0) await logActivity(tx, row.id, 'update', diff, at);
  if (typeof rest.title === 'string') await renameOnGitHub(tx, row, rest.title, at);
}

/**
 * Saves view-owned data, such as positions on a canvas. This is not object
 * history, so no activity row. The id is derived from (view, object) so two
 * devices placing the same object end up updating one row, not two.
 */
export async function setViewLayouts(
  db: PowerSyncDatabase,
  view: ViewDef,
  layouts: ReadonlyArray<{ objectId: Id; layout: unknown }>,
  /** Placed by the app, not by someone. */
  { auto = false } = {},
): Promise<void> {
  if (layouts.length === 0) return;
  await act(db, async (tx, name) => {
    if (!auto) name(layouts.length === 1 ? `déplacement de ${await titleIn(tx, layouts[0]!.objectId)}` : `déplacement de ${layouts.length} éléments`);
    if (view.config.way) await keepWay(tx, view);
    const row = await tx.getOptional<{ space_id: string | null; owner_id: string | null; config: string | null }>(
      'SELECT space_id, owner_id, config FROM views WHERE id = ?',
      [view.id],
    );
    // A canvas one only went through has things in it too: it is not one where someone placed them (decision 0049).
    if (row && view.config.way) {
      const { auto: before = false, ...config } = JSON.parse(row.config ?? '{}') as ViewConfig;
      const after = auto && (before || !(await tx.getOptional("SELECT id FROM view_items WHERE view_id = ? AND object_id NOT LIKE 'voyage:%' AND object_id NOT LIKE 'etape:%' AND object_id NOT LIKE 'mot:%' LIMIT 1", [view.id])));
      if (after !== before) await tx.execute('UPDATE views SET config = ? WHERE id = ?', [JSON.stringify(after ? { ...config, auto: true } : config), view.id]);
    }
    for (const { objectId, layout } of layouts) {
      const id = `${view.id}.${objectId}`;
      const json = JSON.stringify(layout);
      const exists = await tx.getOptional('SELECT id FROM view_items WHERE id = ?', [id]);
      if (exists) await tx.execute('UPDATE view_items SET layout = ? WHERE id = ?', [json, id]);
      else
        await tx.execute(
          'INSERT INTO view_items (id, view_id, space_id, owner_id, object_id, layout) VALUES (?, ?, ?, ?, ?, ?)',
          [id, view.id, row?.space_id ?? null, row?.owner_id ?? null, objectId, json],
        );
    }
  });
}

export async function createRelation(db: PowerSyncDatabase, from: Id, to: Id, typeId: Id): Promise<void> {
  const [fromId, toId] = [nowId(from), nowId(to)];
  if (fromId === toId) return;
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(`lien entre ${await titleIn(tx, fromId)} et ${await titleIn(tx, toId)}`);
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

// ---------------------------------------------------------------------------
// Meals (decision 0057)
// ---------------------------------------------------------------------------

type RecipePage = Pick<AlvObject, 'id' | 'title'>;
export interface NewMeal {
  /** One's own words; empty with a recipe, which gives it its name. */
  title: string;
  properties: PropertyValues;
  recipe?: RecipePage;
}

async function linkRecipe(tx: Transaction, mealId: Id, spaceId: Id, recipe: RecipePage, at: string) {
  await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), spaceId, mealId, recipe.id, RECIPE_LINK, at]);
  await logActivity(tx, mealId, 'relate', { [`relation.${RECIPE_LINK}`]: [null, recipe.id] }, at);
}

/** Meals put on the menu, all at once: one, or a week. `what`: how one takes it back, when it is not about a single one. */
export async function addMeals(db: PowerSyncDatabase, { spaceId, placeId, type }: { spaceId: Id; placeId: Id | null; type: ObjectType }, meals: readonly NewMeal[], what?: string): Promise<Id[]> {
  const ids = meals.map(() => newId());
  await act(db, async (tx, name) => {
    name(what ?? `ajout de ${quoted(meals[0]?.title || meals[0]?.recipe?.title)} au menu`);
    for (const [i, { title, properties, recipe }] of meals.entries()) {
      // One after the other, as they are to be read.
      const at = new Date(Date.now() + i).toISOString();
      const id = ids[i]!;
      await tx.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)', [id, spaceId, type.id, title.trim(), JSON.stringify(recipe ? { ...properties, dish: recipe.title } : properties), at, at]);
      await logActivity(tx, id, 'create', { title: [null, title.trim() || (recipe?.title ?? '')] }, at);
      if (placeId) {
        await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), spaceId, id, placeId, 'relation.belongs_to', at]);
        await logActivity(tx, id, 'relate', { 'relation.relation.belongs_to': [null, placeId] }, at);
      }
      if (recipe) await linkRecipe(tx, id, spaceId, recipe, at);
    }
  });
  return ids;
}

/** Another recipe for a meal, or only a name: when, and for how many, stay as they are. */
export async function setMealRecipe(db: PowerSyncDatabase, id: Id, to: { recipe: RecipePage } | { title: string }): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    if (!row) return;
    const before = await titleIn(tx, id);
    const recipe = 'recipe' in to ? to.recipe : null;
    const title = 'title' in to ? to.title.trim() : '';
    name(`remplacement de ${before} par ${quoted(recipe?.title ?? title)}`);
    for (const l of await tx.getAll<{ id: string; to_id: string }>('SELECT id, to_id FROM relations WHERE from_id = ? AND type_id = ?', [id, RECIPE_LINK])) {
      await tx.execute('DELETE FROM relations WHERE id = ?', [l.id]);
      await logActivity(tx, id, 'unrelate', { [`relation.${RECIPE_LINK}`]: [l.to_id, null] }, at);
    }
    const { dish: _, ...properties } = toObject(row).properties;
    await tx.execute('UPDATE objects SET title = ?, properties = ?, updated_at = ? WHERE id = ?', [title, JSON.stringify(recipe ? { ...properties, dish: recipe.title } : properties), at, id]);
    if (recipe) await linkRecipe(tx, id, row.space_id ?? '', recipe, at);
    if ((row.title ?? '') !== title) await logActivity(tx, id, 'update', { title: [row.title ?? '', title] }, at);
  });
}

/** What a view keeps besides where things are, a row for each: nothing of it is in the history of an object. `own`: for oneself only, whoever shares the alvéole. */
async function writeBeside(db: PowerSyncDatabase, view: ViewDef, writes: ReadonlyArray<ShopWrite & Pick<VoyageWrite, 'own' | 'part'>>, label: string): Promise<void> {
  if (writes.length === 0) return;
  await act(db, async (tx, name) => {
    name(label);
    await keepWay(tx, view);
    const row = await tx.getOptional<{ space_id: string | null; owner_id: string | null }>('SELECT space_id, owner_id FROM views WHERE id = ?', [view.id]);
    for (const write of writes) {
      const { id: about, own } = write;
      const id = `${view.id}.${about}`;
      const exists = await tx.getOptional<{ layout: string | null }>('SELECT layout FROM view_items WHERE id = ?', [id]);
      const value = rowAfter(exists?.layout ?? null, write);
      if (value === null) {
        if (exists) await tx.execute('DELETE FROM view_items WHERE id = ?', [id]);
      } else if (exists) await tx.execute('UPDATE view_items SET layout = ? WHERE id = ?', [JSON.stringify(value), id]);
      else await tx.execute('INSERT INTO view_items (id, view_id, space_id, owner_id, object_id, layout) VALUES (?, ?, ?, ?, ?, ?)', [id, view.id, own ? null : (row?.space_id ?? null), own ? currentUserId() : (row?.owner_id ?? null), about, JSON.stringify(value)]);
    }
  });
}
/** What one does to a shopping list (decision 0057). */
export const writeShop: (db: PowerSyncDatabase, view: ViewDef, writes: readonly ShopWrite[], label: string) => Promise<void> = writeBeside;
/** The voyages of a canvas, their steps, and one's own words on them (decision 0059). */
export const writeVoyages: (db: PowerSyncDatabase, view: ViewDef, writes: readonly VoyageWrite[], label: string) => Promise<void> = writeBeside;

/** Cards that go for good: the steps that followed them stay where they were last. */
async function leaveSteps(tx: Transaction, card: Id) {
  for (const row of await tx.getAll<{ id: string; view_id: string; layout: string }>("SELECT id, view_id, layout FROM view_items WHERE object_id LIKE 'etape:%' AND json_extract(layout, '$.card') = ?", [card])) {
    const at = await tx.getOptional<{ layout: string | null }>('SELECT layout FROM view_items WHERE id = ?', [`${row.view_id}.${card}`]);
    const step = JSON.parse(row.layout) as Step & { voyage: string };
    await tx.execute('UPDATE view_items SET layout = ? WHERE id = ?', [JSON.stringify(withoutCard(step, at ? (toViewLayout<Spot>(at.layout) ?? undefined) : undefined)), row.id]);
  }
}

export async function deleteRelation(db: PowerSyncDatabase, relationId: Id): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    const row = await tx.getOptional<{ from_id: string; to_id: string; type_id: string }>(
      'SELECT from_id, to_id, type_id FROM relations WHERE id = ?',
      [relationId],
    );
    if (!row) return;
    name(`retrait du lien entre ${await titleIn(tx, row.from_id)} et ${await titleIn(tx, row.to_id)}`);
    await tx.execute('DELETE FROM relations WHERE id = ?', [relationId]);
    // The link to a template lives in the page too: they go together.
    if (row.type_id === FOLLOWS) await stopFollowingIn(tx, row.from_id, at);
    await logActivity(tx, row.from_id, 'unrelate', { [`relation.${row.type_id}`]: [row.to_id, null] }, at);
  });
}

// ---------------------------------------------------------------------------
// Alvéoles and people. Not objects: no activity lines.
// ---------------------------------------------------------------------------

export async function createSpace(db: PowerSyncDatabase, name: string, kind: 'personal' | 'group', form?: FormKey): Promise<Id> {
  return db.writeTransaction(async (tx) => {
    const id = await insertSpace(tx, kind, name.trim(), spaceGlyph(name), new Date().toISOString());
    if (form) await writeForm(tx, { spaceId: id, placeId: null }, form);
    return id;
  });
}

export async function renameSpace(db: PowerSyncDatabase, spaceId: Id, name: string): Promise<void> {
  await act(db, async (tx, label) => {
    label(`nom de l’alvéole ${quoted(name)}`);
    await tx.execute('UPDATE spaces SET name = ?, icon = ?, updated_at = ? WHERE id = ?', [name.trim(), spaceGlyph(name), nowIso(), spaceId]);
  });
}

export async function setSpaceKind(db: PowerSyncDatabase, spaceId: Id, kind: 'personal' | 'group'): Promise<void> {
  await act(db, async (tx, name) => {
    const space = await tx.getOptional<{ name: string | null; kind: string | null }>('SELECT name, kind FROM spaces WHERE id = ?', [spaceId]);
    if (!space || space.kind === kind) return;
    name(`${quoted(space.name ?? '')} dans ${kind === 'group' ? 'Partagé' : 'Personnel'}`);
    await tx.execute('UPDATE spaces SET kind = ?, updated_at = ? WHERE id = ?', [kind, nowIso(), spaceId]);
  });
}

/** The views of an alvéole that went in another one, with what is placed in them, or of one that came out of it (decision 0045). */
export async function giveViews(db: PowerSyncDatabase, from: { spaceId: Id; placeId: Id | null }, to: { spaceId: Id; placeId: Id | null }): Promise<void> {
  await db.writeTransaction(async (tx) => {
    for (const row of await tx.getAll<{ id: string; config: string | null }>('SELECT id, config FROM views WHERE space_id = ?', [from.spaceId])) {
      const { place, ...config } = JSON.parse(row.config ?? '{}') as ViewConfig;
      if ((place ?? null) !== from.placeId) continue;
      await tx.execute('UPDATE views SET space_id = ?, config = ? WHERE id = ?', [to.spaceId, JSON.stringify(to.placeId ? { ...config, place: to.placeId } : config), row.id]);
      if (to.spaceId !== from.spaceId) for (const { id } of await tx.getAll<{ id: string }>("SELECT id FROM view_items WHERE view_id = ? AND object_id NOT LIKE 'mot:%'", [row.id])) await tx.execute('UPDATE view_items SET space_id = ? WHERE id = ?', [to.spaceId, id]);
    }
  });
}

/** One that holds all there is in an alvéole, before it goes in another one (decision 0039). Not an action by itself. */
export async function wrapSpace(db: PowerSyncDatabase, spaceId: Id, title: string, loose: readonly Id[]): Promise<Id> {
  const at = nowIso();
  const id = newId();
  await db.writeTransaction(async (tx) => {
    await tx.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)', [id, spaceId, PLACE_TYPE, title, '{}', at, at]);
    await logActivity(tx, id, 'create', { title: [null, title] }, at);
    for (const child of loose) {
      await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), spaceId, child, id, 'relation.belongs_to', at]);
      await logActivity(tx, child, 'relate', { 'relation.relation.belongs_to': [null, id] }, at);
    }
  });
  return id;
}

/** The alvéole did not go after all: it is as it was. */
export async function dropWrapper(db: PowerSyncDatabase, id: Id): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM relations WHERE to_id = ? OR from_id = ?', [id, id]);
    await tx.execute('DELETE FROM objects WHERE id = ?', [id]);
  });
}

/**
 * One that now stands by itself: what it held is right in it, and its views
 * are its own. What was written on it stays, as a page; without that it goes
 * to the trash there.
 */
export async function unwrapPlace(db: PowerSyncDatabase, spaceId: Id, id: Id, written: boolean): Promise<void> {
  const at = nowIso();
  await giveViews(db, { spaceId, placeId: id }, { spaceId, placeId: null });
  await db.writeTransaction(async (tx) => {
    for (const r of await tx.getAll<{ id: string; from_id: string }>("SELECT id, from_id FROM relations WHERE to_id = ? AND type_id = 'relation.belongs_to'", [id])) {
      await tx.execute('DELETE FROM relations WHERE id = ?', [r.id]);
      await logActivity(tx, r.from_id, 'unrelate', { 'relation.relation.belongs_to': [id, null] }, at);
    }
    if (written) {
      const { type_id: before } = await tx.get<{ type_id: string }>('SELECT type_id FROM objects WHERE id = ?', [id]);
      await tx.execute("UPDATE objects SET type_id = 'type.document', updated_at = ? WHERE id = ?", [at, id]);
      await logActivity(tx, id, 'update', { type: [before, 'type.document'] }, at);
    }
    else {
      await tx.execute('UPDATE objects SET deleted_at = ?, updated_at = ? WHERE id = ?', [at, at, id]);
      await logActivity(tx, id, 'delete', { deletedAt: [null, at] }, at);
    }
  });
}

/**
 * Removes an alvéole and all that is in it, for good. History is left to the
 * server, which alone may erase it (schema.sql); without one, it is only unseen.
 */
export async function deleteSpace(db: PowerSyncDatabase, spaceId: Id): Promise<void> {
  await db.writeTransaction(async (tx) => {
    for (const { id } of await tx.getAll<{ id: string }>('SELECT id FROM relations WHERE space_id = ?1 OR to_id IN (SELECT id FROM objects WHERE space_id = ?1)', [spaceId])) await tx.execute('DELETE FROM relations WHERE id = ?', [id]);
    await tx.execute('DELETE FROM view_items WHERE space_id = ? OR object_id IN (SELECT id FROM objects WHERE space_id = ?)', [spaceId, spaceId]);
    for (const table of ['views', 'objects', 'object_types', 'space_invites']) await tx.execute(`DELETE FROM ${table} WHERE space_id = ?`, [spaceId]);
    // One is a member until the end: the server asks who removes all this.
    await tx.execute('DELETE FROM spaces WHERE id = ?', [spaceId]);
    await tx.execute('DELETE FROM space_members WHERE space_id = ?', [spaceId]);
  });
}

/** A new invitation code for the alvéole (its row id). */
export async function createInvite(db: PowerSyncDatabase, spaceId: Id): Promise<Id> {
  const id = newId();
  await db.execute('INSERT INTO space_invites (id, space_id, role, created_by, created_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    spaceId,
    'member',
    currentUserId(),
    new Date().toISOString(),
  ]);
  return id;
}

export async function revokeInvite(db: PowerSyncDatabase, inviteId: Id): Promise<void> {
  await db.execute('DELETE FROM space_invites WHERE id = ?', [inviteId]);
}

/** Takes someone out of an alvéole; for the current user, that is leaving it. */
export async function removeMember(db: PowerSyncDatabase, memberId: Id): Promise<void> {
  await db.execute('DELETE FROM space_members WHERE id = ?', [memberId]);
}

export async function setMyName(db: PowerSyncDatabase, name: string): Promise<void> {
  const me = currentUserId();
  const at = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    const exists = await tx.getOptional('SELECT id FROM profiles WHERE id = ?', [me]);
    if (exists) await tx.execute('UPDATE profiles SET name = ?, updated_at = ? WHERE id = ?', [name.trim(), at, me]);
    else await tx.execute('INSERT INTO profiles (id, name, updated_at) VALUES (?, ?, ?)', [me, name.trim(), at]);
  });
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** One history line per writing session, not per keystroke. */
const PAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

/** The same wherever it is written: two people in one page would else make two links of one mention. */
const mentionId = (from: Id, to: Id): Id => `mention:${from}:${to}`;

/**
 * Writes a page and keeps its "mentions" relations in step with its @mentions.
 * Mentions added or removed appear in the history like any link. Returns
 * whether something changed.
 */
async function writePage(tx: Transaction, objectId: Id, content: unknown, at: string): Promise<boolean> {
  const mentionsType = baseRelationTypeId('mentions');
  const current = await tx.getOptional<{ content: string | null; space_id: string }>('SELECT content, space_id FROM objects WHERE id = ?', [objectId]);
  if (!current) return false;
  // Written without its state (a template, a way back): the change joins the state there was, at once. Left for
  // later, going back to an earlier text would look like that earlier state, which who has this page open knows already.
  const old = current.content ? sharedState(JSON.parse(current.content)) : null;
  let whole = content;
  if (old && content != null && !sharedState(content)) {
    whole = pageContent(pageBlocks(content), templateLink(content), old);
    if (JSON.stringify(whole) !== current.content) whole = await settleContent(whole, old, objectId);
  }
  const json = JSON.stringify(whole);
  if (current.content === json) return false;
  await tx.execute('UPDATE objects SET content = ?, updated_at = ? WHERE id = ?', [json, at, objectId]);

  const existing = await tx.getAll<{ id: string; toId: string }>('SELECT id, to_id AS toId FROM relations WHERE from_id = ? AND type_id = ?', [objectId, mentionsType]);
  const { add, remove } = diffMentions(objectId, extractMentions(content), existing);
  for (const toId of add) {
    await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [mentionId(objectId, toId), current.space_id, objectId, toId, mentionsType, at]);
    await logActivity(tx, objectId, 'relate', { [`relation.${mentionsType}`]: [null, toId] }, at);
  }
  for (const relationId of remove) {
    const row = existing.find((r) => r.id === relationId)!;
    await tx.execute('DELETE FROM relations WHERE id = ?', [relationId]);
    await logActivity(tx, objectId, 'unrelate', { [`relation.${mentionsType}`]: [row.toId, null] }, at);
  }
  return true;
}

/**
 * Saves a page, in one transaction with its mentions; the text itself is noted
 * once per writing session. `known`: the last saved version the editor took in.
 * If another came since (a sync, a template, a second window), the two are put
 * together rather than one written over the other (decision 0033).
 */
export async function savePage(db: PowerSyncDatabase, given: Id, { blocks, link, shared, known }: { blocks: unknown; link: TemplateLink | null; shared: SharedState; known: unknown }, { quiet = false } = {}): Promise<void> {
  const at = nowIso();
  const objectId = nowId(given);
  await saveContent(db, objectId, pageContent(blocks, link, shared), known, at, quiet);
}

async function saveContent(db: PowerSyncDatabase, objectId: Id, given: unknown, known: unknown, at: string, quiet: boolean): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const now = await tx.getOptional<{ content: string | null }>('SELECT content FROM objects WHERE id = ?', [objectId]);
    let content = given;
    if (now?.content && now.content !== JSON.stringify(known)) content = await mergeContents(content, JSON.parse(now.content), objectId, known);
    // `quiet`: someone else wrote it, their own device tells the history.
    if ((await writePage(tx, objectId, content, at)) && !quiet) await logContentEdit(tx, objectId, at);
  });
}

/** A composed page (decision 0048), as `savePage` does a written one. */
export const saveSheet = (db: PowerSyncDatabase, id: Id, content: unknown, known: unknown): Promise<void> => saveContent(db, id, content, known, nowIso(), false);

/** What was read in a picture (decision 0055), once its page is closed. The app does it by itself: nothing to undo, no line in the history. */
export async function savePictureText(db: PowerSyncDatabase, id: Id, note: (doc: Doc) => void): Promise<void> {
  const row = await db.getOptional<{ content: string | null }>('SELECT content FROM objects WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!row?.content) return;
  const known: unknown = JSON.parse(row.content);
  const { readSheet, writeSheet } = await import('@alvea/model/sheet-doc');
  const doc = readSheet(known, id);
  note(doc);
  await saveContent(db, id, writeSheet(doc), known, nowIso(), true);
  doc.destroy();
}
/** A scanned page takes its name from what is written on it, as long as it has none. */
export const titleSheet = (db: PowerSyncDatabase, id: Id, title: string) => db.execute("UPDATE objects SET title = ?, updated_at = ? WHERE id = ? AND title = '' AND deleted_at IS NULL", [title, nowIso(), id]);

/** A page of a notebook, made from a template, in the alvéole one is in. */
export async function createSheet(db: PowerSyncDatabase, input: { spaceId: Id; placeId?: Id | null; type: ObjectType; title: string; sheet: Sheet; tags?: readonly string[] }): Promise<Id> {
  const id = newId();
  const at = nowIso();
  const { readSheet, writeSheet } = await import('@alvea/model/sheet-doc');
  const content = JSON.stringify(writeSheet(readSheet(sheetContent(input.sheet), id)));
  const title = input.title.trim();
  await act(db, async (tx, name) => {
    name(title ? `création de ${quoted(title)}` : `création (${input.type.name})`);
    await tx.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)', [id, input.spaceId, input.type.id, title, JSON.stringify(input.tags?.length ? { tags: input.tags } : {}), content, at, at]);
    await logActivity(tx, id, 'create', { title: [null, title] }, at);
    if (!input.placeId) return;
    const typeId = baseRelationTypeId('belongs_to');
    await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), input.spaceId, id, input.placeId, typeId, at]);
    await logActivity(tx, id, 'relate', { [`relation.${typeId}`]: [null, input.placeId] }, at);
  });
  return id;
}

/** The text of a diagram (decision 0027). Like a page: one line in the history per writing session, not the text itself. */
export async function saveDiagram(db: PowerSyncDatabase, objectId: Id, source: string): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [objectId]);
    if (!row) return;
    const properties = { ...toObject(row).properties };
    if ((properties.source ?? '') === source) return;
    if (source) properties.source = source;
    else delete properties.source;
    await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(properties), at, objectId]);
    await logContentEdit(tx, objectId, at);
  });
}

// ---------------------------------------------------------------------------
// Templates (decision 0025)

const FOLLOWS = baseRelationTypeId('follows');
const contentOf = async (tx: Transaction, id: Id): Promise<unknown> => {
  const row = await tx.getOptional<{ content: string | null }>('SELECT content FROM objects WHERE id = ? AND deleted_at IS NULL', [id]);
  return row?.content ? (JSON.parse(row.content) as unknown) : null;
};

/** Makes a page follow a template; what it holds already stays. */
export async function followPageTemplate(db: PowerSyncDatabase, id: Id, templateId: Id): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(`suivi d’un modèle par ${await titleIn(tx, id)}`);
    const links = new Map<Id, TemplateLink | null>();
    for (let at: Id | undefined = templateId; at && !links.has(at); at = links.get(at)?.id) links.set(at, templateLink(await contentOf(tx, at)));
    if (followsInCircle(id, templateId, (x) => links.get(x) ?? null)) throw new Error('Ce modèle suit lui-même cette page.');
    const page = startFollowing(templateId, await contentOf(tx, templateId), pageBlocks(await contentOf(tx, id)));
    if (await writePage(tx, id, pageContent(page.blocks, page.template), at)) await logContentEdit(tx, id, at);
    await tx.execute('DELETE FROM relations WHERE from_id = ? AND type_id = ?', [id, FOLLOWS]);
    const row = await tx.getOptional<{ space_id: string }>('SELECT space_id FROM objects WHERE id = ?', [id]);
    await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), row?.space_id ?? null, id, templateId, FOLLOWS, at]);
    await logActivity(tx, id, 'relate', { [`relation.${FOLLOWS}`]: [null, templateId] }, at);
  });
}

/** The page keeps its text, and lives its own life. */
async function stopFollowingIn(tx: Transaction, id: Id, at: string): Promise<void> {
  await writePage(tx, id, pageBlocks(await contentOf(tx, id)), at);
}
export async function stopFollowing(db: PowerSyncDatabase, id: Id): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(`séparation du modèle de ${await titleIn(tx, id)}`);
    await stopFollowingIn(tx, id, at);
    for (const r of await tx.getAll<{ id: string; to_id: string }>('SELECT id, to_id FROM relations WHERE from_id = ? AND type_id = ?', [id, FOLLOWS])) {
      await tx.execute('DELETE FROM relations WHERE id = ?', [r.id]);
      await logActivity(tx, id, 'unrelate', { [`relation.${FOLLOWS}`]: [r.to_id, null] }, at);
    }
  });
}

/**
 * Changes a page with its template at hand: takes what is new in it, settles
 * a part both changed… `change` is one of the model's functions. Returns
 * whether the page changed.
 */
export async function changeFollowing(db: PowerSyncDatabase, id: Id, change: (page: FollowingPage, templateContent: unknown) => FollowingPage): Promise<boolean> {
  const at = nowIso();
  return db.writeTransaction(async (tx) => {
    const page = followingPage(await contentOf(tx, id));
    const template = page && (await contentOf(tx, page.template.id));
    if (!page || !template) return false;
    const next = change(page, template);
    if (next === page || !(await writePage(tx, id, pageContent(next.blocks, next.template), at))) return false;
    // Nothing one reads changed: only what the page knows of its template.
    if (JSON.stringify(next.blocks) !== JSON.stringify(page.blocks)) await logActivity(tx, id, 'update', { template: [null, page.template.id] }, at);
    return true;
  });
}

/** A new document that follows a template, in an alvéole in the alvéole if one is given. */
export async function createFromTemplate(db: PowerSyncDatabase, input: { templateId: Id; type: ObjectType; title: string; spaceId: Id; placeId?: Id }): Promise<Id> {
  const id = await createObject(db, { spaceId: input.spaceId, type: input.type, title: input.title, properties: {} });
  await followPageTemplate(db, id, input.templateId);
  if (input.placeId) await createRelation(db, id, input.placeId, 'relation.belongs_to');
  return id;
}

/** A document others can follow, with its first blocks. */
export async function createTemplate(db: PowerSyncDatabase, input: { type: ObjectType; title: string; spaceId: Id; blocks: PageBlock[] }): Promise<Id> {
  const id = await createObject(db, { spaceId: input.spaceId, type: input.type, title: input.title, properties: { template: true } });
  const at = nowIso();
  await db.writeTransaction(async (tx) => void (await writePage(tx, id, input.blocks, at)));
  return id;
}

async function logContentEdit(tx: Transaction, objectId: Id, at: string): Promise<void> {
  const last = await tx.getOptional<{ action: string; diff: string; at: string }>(
    'SELECT action, diff, at FROM activity WHERE object_id = ? AND user_id = ? ORDER BY at DESC LIMIT 1',
    [objectId, currentUserId()],
  );
  const sameSession = last?.action === 'update' && last.diff.includes('"content"') && Date.parse(at) - Date.parse(last.at) < PAGE_EDIT_WINDOW_MS;
  if (!sameSession) await logActivity(tx, objectId, 'update', { content: [null, null] }, at);
}

/** The state of a design as just kept (decision 0022): the object says which it is, the bytes are elsewhere. */
export async function saveDesign(db: PowerSyncDatabase, id: Id, { hash, media, boards }: { hash: string; media: readonly string[]; boards: number }): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (!row) return;
    // `stored` goes: this state is not in the repository yet.
    const { stored: _, ...rest } = JSON.parse(row.properties ?? '{}') as PropertyValues;
    await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...rest, hash, media: media.join(' '), boards }), at, id]);
    await logContentEdit(tx, id, at);
  });
}

/**
 * A step made in a family tree (decision 0037). Hestia undoes its own steps, so
 * this is not an action of Alvéa's. A large one (an import) goes in several
 * transactions: each is sent whole.
 */
export async function saveTree(db: PowerSyncDatabase, id: Id, changes: ReadonlyArray<{ id: Id; text: string | null }>, now: { people: number; files: readonly string[] }): Promise<{ files: boolean }> {
  const at = nowIso();
  let files = false;
  for (let i = 0; i === 0 || i < changes.length; i += 400)
    await db.writeTransaction(async (tx) => {
      const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
      if (!row) throw new Error('Cet arbre n’existe plus.');
      const object = toObject(row);
      if (i === 0) {
        // With the first ones, the files: a picture is never shown before one knows it has to be kept.
        const media = withMedia(treeMedia(object), now.files);
        files = media !== null;
        const properties = { ...object.properties, people: now.people, ...(media ? { media: media.join(' ') } : {}) };
        await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(properties), at, id]);
        await logContentEdit(tx, id, at);
      }
      for (const { id: record, text } of changes.slice(i, i + 400)) {
        const rowId = treeRowId(id, record);
        if (text === null) await tx.execute('DELETE FROM view_items WHERE id = ?', [rowId]);
        else if (await tx.getOptional('SELECT id FROM view_items WHERE id = ?', [rowId])) await tx.execute('UPDATE view_items SET layout = ? WHERE id = ?', [text, rowId]);
        else await tx.execute('INSERT INTO view_items (id, view_id, space_id, owner_id, object_id, layout) VALUES (?, ?, ?, NULL, ?, ?)', [rowId, id, object.spaceId, id, text]);
      }
    });
  return { files };
}

/**
 * What was just drawn by hand on an object, or rubbed out (decision 0058): rows
 * that stand for themselves, like those of a tree. Each is written once and
 * never changed, so that two people who draw at once lose nothing.
 */
export async function saveInk(db: PowerSyncDatabase, id: Id, { put, drop }: InkChange): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    const object = await tx.getOptional<{ space_id: string | null; type_id: string }>('SELECT space_id, type_id FROM objects WHERE id = ?', [id]);
    if (!object) return;
    // On a page, one goes back from the page itself, with the rest of what is on it.
    if (object.type_id === 'type.drawing') name('dessin');
    for (const r of drop) await tx.execute('DELETE FROM view_items WHERE id = ?', [r.id]);
    for (const r of put) if (!(await tx.getOptional('SELECT id FROM view_items WHERE id = ?', [r.id]))) await tx.execute('INSERT INTO view_items (id, view_id, space_id, owner_id, object_id, layout) VALUES (?, ?, ?, NULL, ?, ?)', [r.id, id, object.space_id, id, JSON.stringify(r.layout)]);
    await tx.execute('UPDATE objects SET updated_at = ? WHERE id = ?', [at, id]);
    await logContentEdit(tx, id, at);
  });
}

// ---------------------------------------------------------------------------
// Views: settings of how to look, not data. No history lines.
// ---------------------------------------------------------------------------

/**
 * The object of an element of a design (decision 0024): made the first time
 * something is linked to it, found again after. Brought back from the trash.
 */
export async function linkElement(db: PowerSyncDatabase, spaceId: Id, anchor: Anchor, name: string): Promise<Id> {
  const id = elementObjectId(anchor.design, anchor.shape);
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ deleted_at: string | null }>('SELECT deleted_at FROM objects WHERE id = ?', [id]);
    if (!row) await insertWithId(tx, id, spaceId, 'type.component', name.trim() || 'Élément', { anchor: formatAnchor(anchor) }, at);
    else if (row.deleted_at) {
      await tx.execute('UPDATE objects SET deleted_at = NULL, updated_at = ? WHERE id = ?', [at, id]);
      await logActivity(tx, id, 'restore', {}, at);
    }
    await relateIn(tx, spaceId, id, anchor.design, at);
  });
  return id;
}

/** The small picture of an element, drawn again when the design changes. Not a change of the object: no history. */
export async function setElementPicture(db: PowerSyncDatabase, id: Id, hash: string): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (!row) return;
    const { stored: _, ...rest } = JSON.parse(row.properties ?? '{}') as PropertyValues;
    if (rest.hash === hash) return;
    await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify({ ...rest, hash, format: 'webp' }), id]);
  });
}

/** Puts new content in a file that exists: what is linked to it stays linked. */
export async function replaceFile(db: PowerSyncDatabase, id: Id, { hash, size, name }: { hash: string; size: number; name: string }): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (!row) return;
    // `stored` goes: this content is not in the repository yet.
    const { stored: _, ...rest } = JSON.parse(row.properties ?? '{}') as PropertyValues;
    if (rest.hash === hash) return;
    await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...rest, hash, size }), at, id]);
    await logActivity(tx, id, 'update', { file: [null, name] }, at);
  });
}

export interface ViewInput {
  name: string;
  renderer: ViewRenderer;
  query: ViewQuery;
  config: ViewConfig;
}

/** A way of looking every alvéole has is written once it is set, or things are placed in it (decision 0045). */
async function keepWay(tx: Transaction, view: ViewDef) {
  if (await tx.getOptional('SELECT id FROM views WHERE id = ?', [view.id])) return;
  await tx.execute('INSERT INTO views (id, space_id, owner_id, name, renderer, query, config, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    view.id,
    view.spaceId,
    view.spaceId === null ? currentUserId() : null,
    view.name,
    view.renderer,
    // As it is by itself: what is on the screen may be about one kind of things only.
    JSON.stringify(plainWay(view).query),
    JSON.stringify(plainWay(view).config),
    view.position,
  ]);
}

/** A new view at the end of the alvéole's views (or of Home's, owned by the current user). */
export async function createView(db: PowerSyncDatabase, spaceId: Id | null, input: ViewInput): Promise<Id> {
  const id = newId();
  await act(db, async (tx, name) => {
    name(`création de la vue ${quoted(input.name)}`);
    const last = await tx.getOptional<{ p: number | null }>(
      spaceId === null ? 'SELECT max(position) AS p FROM views WHERE space_id IS NULL' : 'SELECT max(position) AS p FROM views WHERE space_id = ?',
      spaceId === null ? [] : [spaceId],
    );
    await tx.execute(
      'INSERT INTO views (id, space_id, owner_id, name, renderer, query, config, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        id,
        spaceId,
        spaceId === null ? currentUserId() : null,
        input.name.trim() || 'Nouvelle vue',
        input.renderer,
        JSON.stringify(input.query),
        JSON.stringify(input.config),
        (last?.p ?? -1) + 1,
      ],
    );
  });
  return id;
}

const viewIn = async (tx: Transaction, id: Id) => quoted((await tx.getOptional<{ name: string | null }>('SELECT name FROM views WHERE id = ?', [id]))?.name);

export async function updateView(db: PowerSyncDatabase, view: ViewDef, given: Partial<ViewInput>): Promise<void> {
  const { id } = view;
  // One of the ways every alvéole has is written whole: what is stored of it may be from before they were that.
  const input = view.config.way ? { name: view.name, query: view.query, config: view.config, ...given } : given;
  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.name !== undefined) sets.push('name = ?') && values.push(input.name.trim() || 'Sans nom');
  if (input.renderer !== undefined) sets.push('renderer = ?') && values.push(input.renderer);
  if (input.query !== undefined) sets.push('query = ?') && values.push(JSON.stringify(input.query));
  if (input.config !== undefined) sets.push('config = ?') && values.push(JSON.stringify(input.config));
  if (sets.length === 0) return;
  await act(db, async (tx, name) => {
    name(`réglages de la vue ${view.config.way ? quoted(view.name) : await viewIn(tx, id)}`);
    if (view.config.way) await keepWay(tx, view);
    await tx.execute(`UPDATE views SET ${sets.join(', ')} WHERE id = ?`, [...values, id]);
  });
}

/** Puts one of the ways of looking among the tabs of an alvéole, or takes it away. `tab`: what to keep of it (`tabOf`). */
export async function setTab(db: PowerSyncDatabase, view: ViewDef, on: boolean, tab: boolean | undefined): Promise<void> {
  await act(db, async (tx, name) => {
    name(`${on ? 'ajout' : 'retrait'} de l’onglet ${quoted(view.name)}`);
    await keepWay(tx, view);
    const { tab: _, ...config } = view.config;
    // Whole, as when one sets it: what is stored of it may be from before it was one of them.
    await tx.execute('UPDATE views SET name = ?, query = ?, config = ? WHERE id = ?', [view.name, JSON.stringify(view.query), JSON.stringify(tab === undefined ? config : { ...config, tab }), view.id]);
  });
}

/** What an alvéole is for (decision 0052), kept with the way of looking that shows everything in it. */
async function writeForm(tx: Transaction, place: ViewPlace, form: FormKey) {
  const stored = (await tx.getAll<ViewRow & { id: string }>('SELECT * FROM views WHERE space_id = ?', [place.spaceId])).map(toView);
  const view = viewsHere(stored, place, currentUserId()).find((v) => v.renderer === FORM_WAY)!;
  await keepWay(tx, view);
  await tx.execute('UPDATE views SET name = ?, query = ?, config = ? WHERE id = ?', [view.name, JSON.stringify(view.query), JSON.stringify({ ...view.config, form }), view.id]);
}
export async function setForm(db: PowerSyncDatabase, place: ViewPlace, form: FormKey): Promise<void> {
  await act(db, async (tx, name) => {
    name(`type d’alvéole ${quoted(formOf(form)!.name)}`);
    await writeForm(tx, place, form);
  });
}

/** Removes a view and what only it held (canvas positions). Objects are untouched. */
export async function deleteView(db: PowerSyncDatabase, id: Id): Promise<void> {
  await act(db, async (tx, name) => {
    name(`suppression de la vue ${await viewIn(tx, id)}`);
    await tx.execute('DELETE FROM view_items WHERE view_id = ?', [id]);
    await tx.execute('DELETE FROM views WHERE id = ?', [id]);
  });
}

// ---------------------------------------------------------------------------
// GitHub imports
// ---------------------------------------------------------------------------

/**
 * Writes an import plan in one transaction, each change with its history
 * line, like any other write. Ids come from the plan (stable per issue).
 */
export async function applyGitHubImport(
  db: PowerSyncDatabase,
  spaceId: Id,
  plan: GitHubImportPlan,
  types: ReadonlyMap<string, ObjectType>,
  /** The outbox entry this import completes (a new issue), removed in the same transaction. */
  doneOutboxId?: string,
): Promise<void> {
  const at = nowIso();
  /** Issues and pull requests whose column may have changed. */
  const moved = new Set<Id>();
  await db.writeTransaction(async (tx) => {
    for (const c of plan.create) {
      const type = types.get(c.typeKey);
      if (!type) continue;
      const exists = await tx.getOptional('SELECT id FROM objects WHERE id = ?', [c.id]);
      if (exists) continue;
      const properties = Object.fromEntries(Object.entries(c.properties).filter(([, v]) => v !== null));
      await tx.execute(
        `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
        [c.id, spaceId, type.id, c.title, JSON.stringify(properties), at, at],
      );
      await logActivity(tx, c.id, 'create', { title: [null, c.title] }, at);
      if (c.typeKey !== 'commit') moved.add(c.id);
    }
    for (const u of plan.update) {
      moved.add(u.id);
      const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [u.id]);
      if (!row) continue;
      const current = toObject(row);
      const { object, diff } = applyPatch(current, { ...(u.title !== undefined ? { title: u.title } : {}), properties: u.properties }, [...types.values()].find((t) => t.id === current.typeId), at);
      if (Object.keys(diff).length === 0) continue;
      await tx.execute('UPDATE objects SET title = ?, properties = ?, updated_at = ? WHERE id = ?', [
        object.title,
        JSON.stringify(object.properties),
        at,
        u.id,
      ]);
      // The day it was closed says when: nothing was done to it now.
      delete diff['properties.closed_at'];
      if (Object.keys(diff).length > 0) await logActivity(tx, u.id, 'update', diff, at);
    }
    if (doneOutboxId) await tx.execute('DELETE FROM github_outbox WHERE id = ?', [doneOutboxId]);
    for (const l of plan.links) {
      const typeId = baseRelationTypeId(l.key);
      const exists = await tx.getOptional('SELECT id FROM relations WHERE from_id = ? AND to_id = ? AND type_id = ?', [l.fromId, l.toId, typeId]);
      if (exists) continue;
      await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        newId(),
        spaceId,
        l.fromId,
        l.toId,
        typeId,
        at,
      ]);
      await logActivity(tx, l.fromId, 'relate', { [`relation.${typeId}`]: [null, l.toId] }, at);
      if (l.key === 'implements') moved.add(l.toId);
    }
    await tellStatus(tx, [...moved], at);
  });
}

/**
 * GitHub's own fields on a repository object (address, description, time of
 * the last import). A changed address or description gets its history line;
 * the import time alone does not, or every refresh would fill the history.
 */
export async function setGitHubFields(db: PowerSyncDatabase, id: Id, fields: PropertyValues): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (!row) return;
    const before = JSON.parse(row.properties ?? '{}') as PropertyValues;
    const properties = { ...before, ...fields };
    const diff: Record<string, [unknown, unknown]> = {};
    for (const [k, v] of Object.entries(fields)) if (k !== 'synced_at' && (before[k] ?? null) !== v) diff[`properties.${k}`] = [before[k] ?? null, v];
    await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(properties), at, id]);
    if (Object.keys(diff).length > 0) await logActivity(tx, id, 'update', diff, at);
  });
}

// ---------------------------------------------------------------------------
// Changes for GitHub (decision 0011). Alvéa shows them at once, and keeps them
// in a local outbox until GitHub has taken them (see data/github.ts).

interface OutboxInput {
  spaceId: Id;
  objectId: Id;
  repositoryId: Id | null;
  repo: RepoRef;
  number: number | null;
  itemKind: 'issue' | 'pull_request';
  change: GitHubChange;
  before: unknown;
}

/**
 * A newer state or title for the same item replaces the one still waiting,
 * and keeps its "before". One that puts back that "before" cancels both.
 */
async function enqueueGitHub(tx: Transaction, e: OutboxInput, at: string) {
  let before = e.before;
  const set = changedField(e.change);
  // Asked once: again after a refusal, it is the same one that goes.
  if (!set && ONCE.has(e.change.kind)) await tx.execute("DELETE FROM github_outbox WHERE object_id = ? AND json_extract(change, '$.kind') = ?", [e.objectId, e.change.kind]);
  if (set) {
    const waiting = await tx.getOptional<{ id: string; before: string | null }>(
      "SELECT id, before FROM github_outbox WHERE object_id = ? AND json_extract(change, '$.kind') = ?",
      [e.objectId, e.change.kind],
    );
    if (waiting) {
      before = JSON.parse(waiting.before ?? 'null');
      await tx.execute('DELETE FROM github_outbox WHERE id = ?', [waiting.id]);
      if (set.value === before) return;
    }
  }
  await tx.execute(
    `INSERT INTO github_outbox (id, space_id, object_id, repository_id, repo, number, item_kind, change, before, created_at, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [newId(), e.spaceId, e.objectId, e.repositoryId, `${e.repo.owner}/${e.repo.name}`, e.number, e.itemKind, JSON.stringify(e.change), JSON.stringify(before), at],
  );
}

const ONCE = new Set<GitHubChange['kind']>(['create_issue', 'create_branch', 'create_pull']);

/**
 * The column of these issues, and of those these pull requests settle, from
 * what GitHub holds and what was asked of it (decision 0047). Worked out, not
 * chosen: it has no line of its own in the history.
 */
async function tellStatus(tx: Transaction, ids: readonly Id[], at: string): Promise<void> {
  if (ids.length === 0) return;
  const some = JSON.stringify(ids);
  const issues = await tx.getAll<{ id: string; properties: string | null }>(
    `SELECT id, properties FROM objects WHERE type_id = 'type.issue' AND deleted_at IS NULL AND id IN (
       SELECT value FROM json_each(?1) UNION SELECT to_id FROM relations WHERE type_id = 'relation.implements' AND from_id IN (SELECT value FROM json_each(?1)))`,
    [some],
  );
  if (issues.length === 0) return;
  const pulls = await tx.getAll<{ issue: string; id: string; state: string | null }>(
    `SELECT r.to_id AS issue, p.id AS id, json_extract(p.properties, '$.state') AS state FROM relations r JOIN objects p ON p.id = r.from_id
     WHERE r.type_id = 'relation.implements' AND p.type_id = 'type.pull_request' AND p.deleted_at IS NULL AND r.to_id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(issues.map((i) => i.id))],
  );
  const asked = new Map<string, OutboxEntry[]>();
  for (const e of (await tx.getAll<OutboxRow & { id: string }>('SELECT * FROM github_outbox')).map(toOutboxEntry)) asked.set(e.objectId, [...(asked.get(e.objectId) ?? []), e]);
  const states = new Map<string, unknown[]>();
  // Being merged, it is not yet: GitHub closes the issue with it.
  for (const p of pulls) states.set(p.issue, [...(states.get(p.issue) ?? []), asked.get(p.id)?.some((e) => e.change.kind === 'merge') ? 'open' : p.state]);
  for (const { id, properties } of issues) {
    const now = JSON.parse(properties ?? '{}') as PropertyValues;
    const mine = asked.get(id) ?? [];
    const branch = mine.find((e) => e.change.kind === 'create_branch');
    const status = issueStatus({
      state: now.state,
      // Refused, there is none, whatever it was going to be called.
      branch: branch ? !branch.error : Boolean(now.branch),
      pulls: [...(states.get(id) ?? []), ...(mine.some((e) => e.change.kind === 'create_pull' && !e.error) ? ['open'] : [])],
    });
    if (now.status !== status) await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...now, status }), at, id]);
  }
}

/** Issues imported before they had columns, here or by an app not up to date. */
export async function tellMissingStatus(db: PowerSyncDatabase, ids: readonly Id[]): Promise<void> {
  await db.writeTransaction((tx) => tellStatus(tx, ids, nowIso()));
}

/** Read from the database, not taken from the screen: a click can come before the screen has loaded its types. */
async function typeOf(tx: Transaction, typeId: Id): Promise<ObjectType | undefined> {
  const row = await tx.getOptional<ObjectTypeRow & { id: string }>('SELECT * FROM object_types WHERE id = ?', [typeId]);
  return row ? toObjectType(row) : undefined;
}

/**
 * Closes, reopens or comments an issue or pull request, gives an issue its
 * branch or its pull request, or opens a new issue from an object (new items
 * join the repository `repositoryId`). The change shows here at
 * once and waits in the outbox for GitHub.
 */
export async function requestGitHubChange(
  db: PowerSyncDatabase,
  given: Id,
  change: GitHubChange,
  repositoryId?: Id,
): Promise<void> {
  const at = nowIso();
  const objectId = nowId(given);
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [objectId]);
    if (!row) return;
    const object = toObject(row);

    if (change.kind === 'create_issue') {
      const repoRow = repositoryId ? await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [repositoryId]) : null;
      const repo = repoRow ? parseRepo(String(toObject(repoRow).properties.repo ?? '')) : null;
      if (!repo) throw new Error('Ce dépôt n’a pas d’adresse GitHub.');
      await enqueueGitHub(tx, { spaceId: object.spaceId, objectId, repositoryId: repositoryId!, repo, number: null, itemKind: 'issue', change, before: null }, at);
      return;
    }

    // Without a number yet, only its branch can be asked for: it goes once the issue is there.
    const draft = change.kind === 'create_branch' ? parseDraftIssueId(objectId) : null;
    const github = parseGitHubObjectId(objectId) ?? (draft && { ...draft, number: null });
    const type = await typeOf(tx, object.typeId);
    if (!github || !type || (type.key !== 'issue' && type.key !== 'pull_request')) return;
    const item = { spaceId: object.spaceId, objectId, repositoryId: repositoryId ?? null, repo: github.repo, number: github.number, itemKind: type.key } as const;

    const set = changedField(change);
    if (change.kind === 'title') {
      // Renaming goes through patchObject, which queues the title itself.
    } else if (set) {
      // State, labels, people: shown here at once, like any property change.
      const { object: next, diff } = applyPatch(object, { properties: { [set.field]: set.value } }, type, at);
      if (Object.keys(diff).length > 0) {
        await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(next.properties), at, objectId]);
        await logActivity(tx, objectId, 'update', diff, at);
      }
      await enqueueGitHub(tx, { ...item, change, before: object.properties[set.field] ?? null }, at);
      noteFinal(`changement sur GitHub de ${quoted(object.title)}`, 'Ce changement part sur GitHub : change-le de nouveau depuis sa fiche.');
    } else {
      await enqueueGitHub(tx, { ...item, change, before: null }, at);
      if (ONCE.has(change.kind)) noteFinal(`${change.kind === 'create_pull' ? 'pull request' : 'branche'} pour ${quoted(object.title)}`, 'C’est parti sur GitHub : reviens en arrière depuis la fiche de l’issue.');
    }
    await tellStatus(tx, [objectId], at);
  });
}

/**
 * Issues written here, in the order they are given: they are there at once, to
 * do, and each is made on GitHub as soon as it can be. `inside`: the alvéole
 * one is in, when the repository is not in it.
 */
export async function createIssues(db: PowerSyncDatabase, { repositoryId, titles, inside, labels = [], properties = {} }: { repositoryId: Id; titles: readonly string[]; inside?: Id; /** Put on each of them. */ labels?: readonly string[]; properties?: PropertyValues }): Promise<Id[]> {
  const start = Date.now();
  const ids: Id[] = [];
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [repositoryId]);
    const repo = row ? parseRepo(String(toObject(row).properties.repo ?? '')) : null;
    if (!row || !repo) throw new Error('Ce dépôt n’a pas d’adresse GitHub.');
    const spaceId = row.space_id ?? '';
    for (const [i, title] of titles.entries()) {
      // GitHub numbers them as they come: each a moment after the one before.
      const at = new Date(start + i).toISOString();
      const id = draftIssueId(spaceId, repo, newId());
      ids.push(id);
      await tx.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)', [id, spaceId, 'type.issue', title, JSON.stringify({ ...properties, ...(labels.length > 0 ? { labels: labels.join(', ') } : {}), status: 'todo', state: 'open' }), at, at]);
      await logActivity(tx, id, 'create', { title: [null, title] }, at);
      for (const holder of new Set([repositoryId, ...(inside ? [inside] : [])])) {
        await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), spaceId, id, holder, 'relation.belongs_to', at]);
        await logActivity(tx, id, 'relate', { 'relation.relation.belongs_to': [null, holder] }, at);
      }
      await enqueueGitHub(tx, { spaceId, objectId: id, repositoryId, repo, number: null, itemKind: 'issue', change: { kind: 'create_issue', title, body: '', ...(labels.length > 0 ? { labels: [...labels] } : {}) }, before: null }, at);
    }
  });
  if (ids.length > 0) noteFinal(ids.length === 1 ? `création de l’issue ${quoted(titles[0]!)}` : `création de ${ids.length} issues`, 'Elles partent sur GitHub, où une issue ne s’efface pas : ferme-les plutôt.');
  return ids;
}

/** One that waits nowhere (written on a device that lost it, back from the trash): sent from here. */
export async function sendDraftIssue(db: PowerSyncDatabase, id: Id): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const draft = parseDraftIssueId(id);
    const row = await tx.getOptional<{ title: string | null; labels: string | null }>("SELECT title, json_extract(properties, '$.labels') AS labels FROM objects WHERE id = ?", [id]);
    if (!draft || !row?.title?.trim()) return;
    const labels = splitList(row.labels);
    const held = await tx.getOptional<{ id: string }>("SELECT o.id FROM relations r JOIN objects o ON o.id = r.to_id WHERE r.from_id = ? AND r.type_id = 'relation.belongs_to' AND o.type_id = 'type.repository'", [id]);
    await enqueueGitHub(tx, { ...draft, objectId: id, repositoryId: held?.id ?? null, number: null, itemKind: 'issue', change: { kind: 'create_issue', title: row.title.trim(), body: '', ...(labels.length > 0 ? { labels } : {}) }, before: null }, nowIso());
  });
}

/** Noted before it goes: if no answer comes back, it is looked for on GitHub before it is made again. */
export async function noteSent(db: PowerSyncDatabase, entryId: string): Promise<void> {
  await db.execute("UPDATE github_outbox SET change = json_set(change, '$.sent', ?) WHERE id = ?", [nowIso(), entryId]);
}

/**
 * GitHub made the issue: it takes its number, and so the id every device gives
 * it. All that was put in it meanwhile comes along, and what was asked for it
 * can go. Returns its id.
 */
export async function numberIssue(db: PowerSyncDatabase, entry: OutboxEntry, item: GitHubItem): Promise<Id> {
  const at = nowIso();
  const from = entry.objectId;
  const id = githubObjectId(entry.spaceId, entry.repo, item.number);
  await db.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM github_outbox WHERE id = ?', [entry.id]);
    const draft = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [from]);
    // An import can have brought it in between.
    const there = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    const mine = draft ? toObject(draft).properties : {};
    const properties: PropertyValues = Object.fromEntries(Object.entries({ ...mine, ...githubProperties(item), ...(there ? toObject(there).properties : {}) }).filter(([, v]) => v != null));
    const title = draft?.title?.trim() || item.title;
    if (there) await tx.execute('UPDATE objects SET title = ?, properties = ?, content = ?, updated_at = ? WHERE id = ?', [title, JSON.stringify(properties), there.content ?? draft?.content ?? null, at, id]);
    else {
      await tx.execute('INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, entry.spaceId, 'type.issue', title, JSON.stringify(properties), draft?.content ?? null, draft?.created_at ?? at, at, draft?.deleted_at ?? null]);
      await logActivity(tx, id, 'create', { title: [null, title] }, at);
    }
    // Links first, then its places, and only then the old line goes (the server forgets the links of what goes).
    for (const [mineIs, otherIs] of [['from_id', 'to_id'], ['to_id', 'from_id']] as const)
      for (const r of await tx.getAll<{ id: string; other: string; type_id: string }>(`SELECT id, ${otherIs} AS other, type_id FROM relations WHERE ${mineIs} = ?`, [from])) {
        const twice = await tx.getOptional(`SELECT id FROM relations WHERE ${mineIs} = ? AND ${otherIs} = ? AND type_id = ?`, [id, r.other, r.type_id]);
        if (twice) await tx.execute('DELETE FROM relations WHERE id = ?', [r.id]);
        else await tx.execute(`UPDATE relations SET ${mineIs} = ? WHERE id = ?`, [id, r.id]);
      }
    if (!draft && entry.repositoryId && !(await tx.getOptional("SELECT id FROM relations WHERE from_id = ? AND to_id = ? AND type_id = 'relation.belongs_to'", [id, entry.repositoryId])))
      await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), entry.spaceId, id, entry.repositoryId, 'relation.belongs_to', at]);
    for (const { id: old, ...place } of await tx.getAll<Record<string, unknown> & { id: string; view_id: string }>('SELECT * FROM view_items WHERE object_id = ?', [from])) {
      await tx.execute('DELETE FROM view_items WHERE id = ?', [old]);
      if (!(await tx.getOptional('SELECT id FROM view_items WHERE id = ?', [`${place.view_id}.${id}`]))) await insertRow(tx, 'view_items', { ...place, id: `${place.view_id}.${id}`, object_id: id });
    }
    for (const { id: step, layout } of await tx.getAll<{ id: string; layout: string }>("SELECT id, layout FROM view_items WHERE object_id LIKE 'etape:%' AND json_extract(layout, '$.card') = ?", [from]))
      await tx.execute('UPDATE view_items SET layout = ? WHERE id = ?', [JSON.stringify({ ...(JSON.parse(layout) as object), card: id }), step]);
    await tx.execute('DELETE FROM objects WHERE id = ?', [from]);

    // What was asked of it meanwhile, now that it can be said to GitHub.
    await tx.execute('UPDATE github_outbox SET object_id = ?, number = ? WHERE object_id = ?', [id, item.number, from]);
    const branch = await tx.getOptional<{ id: string }>("SELECT id FROM github_outbox WHERE object_id = ? AND json_extract(change, '$.kind') = 'create_branch' AND json_extract(change, '$.name') = ''", [id]);
    if (branch) {
      const name = branchNameFor(item.number, title);
      await tx.execute("UPDATE github_outbox SET change = json_set(change, '$.name', ?) WHERE id = ?", [name, branch.id]);
      await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify({ ...properties, branch: name }), id]);
      await logActivity(tx, id, 'update', { 'properties.branch': [null, name] }, at);
    }
    if (title !== item.title) await enqueueGitHub(tx, { spaceId: entry.spaceId, objectId: id, repositoryId: null, repo: entry.repo, number: item.number, itemKind: 'issue', change: { kind: 'title', title }, before: item.title }, at);
    await tellStatus(tx, [id], at);
  });
  became.set(from, id);
  settleActs(from, 'L’issue est partie sur GitHub entre-temps : change-la depuis sa fiche.');
  return id;
}

/** Gives up a waiting change, and puts back what it had replaced here (unless that was changed since). */
export async function cancelGitHubChange(db: PowerSyncDatabase, entryId: string): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<OutboxRow & { id: string }>('SELECT * FROM github_outbox WHERE id = ?', [entryId]);
    if (!row) return;
    const entry = toOutboxEntry(row);
    await tx.execute('DELETE FROM github_outbox WHERE id = ?', [entryId]);
    // An issue that will not be made is nothing: to the trash, with what was asked of it.
    if (entry.change.kind === 'create_issue' && parseDraftIssueId(entry.objectId)) {
      await tx.execute('DELETE FROM github_outbox WHERE object_id = ?', [entry.objectId]);
      await tx.execute('UPDATE objects SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [at, at, entry.objectId]);
      await logActivity(tx, entry.objectId, 'delete', { deletedAt: [null, at] }, at);
      return;
    }
    await putBack(tx, entry, at);
    await tellStatus(tx, [entry.objectId], at);
  });
}

async function putBack(tx: Transaction, entry: OutboxEntry, at: string): Promise<void> {
  const objectRow = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [entry.objectId]);
  const set = changedField(entry.change);
  if (!objectRow || !set) return;
  const object = toObject(objectRow);
  const now = set.field === 'title' ? object.title : (object.properties[set.field] ?? null);
  if (now !== set.value) return; // changed again since: that newer value stays
  const patch = set.field === 'title' ? { title: String(entry.before ?? '') } : { properties: { [set.field]: (entry.before ?? null) as string | null } };
  const { object: next, diff } = applyPatch(object, patch, await typeOf(tx, object.typeId), at);
  if (Object.keys(diff).length === 0) return;
  await tx.execute('UPDATE objects SET title = ?, properties = ?, updated_at = ? WHERE id = ?', [next.title, JSON.stringify(next.properties), at, object.id]);
  await logActivity(tx, object.id, 'update', diff, at);
}

/** What GitHub refused, or not any more: an issue goes back to its column, or forward again. */
async function setGitHubError(db: PowerSyncDatabase, entryId: string, error: string | null): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE github_outbox SET error = ? WHERE id = ?', [error, entryId]);
    const row = await tx.getOptional<{ object_id: string }>('SELECT object_id FROM github_outbox WHERE id = ?', [entryId]);
    if (row) await tellStatus(tx, [row.object_id], nowIso());
  });
}

/** GitHub refused the change: it waits for the user (retry or cancel). */
export const failGitHubChange = (db: PowerSyncDatabase, entryId: string, message: string): Promise<void> => setGitHubError(db, entryId, message);

export const retryGitHubChange = (db: PowerSyncDatabase, entryId: string): Promise<void> => setGitHubError(db, entryId, null);

/** GitHub took the change. A comment joins the history of the issue. */
export async function completeGitHubChange(db: PowerSyncDatabase, entryId: string): Promise<void> {
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<OutboxRow & { id: string }>('SELECT * FROM github_outbox WHERE id = ?', [entryId]);
    if (!row) return;
    const entry = toOutboxEntry(row);
    await tx.execute('DELETE FROM github_outbox WHERE id = ?', [entryId]);
    if (entry.change.kind === 'comment') await logActivity(tx, entry.objectId, 'update', { 'github.comment': [null, entry.change.body] }, at);
    // Merged here, its issue is closed there: the import that follows tells it.
    if (entry.change.kind !== 'merge') await tellStatus(tx, [entry.objectId], at);
  });
}

const CACHE_DAYS = 30;

/** Keeps something read from GitHub on this device, and forgets what is old. Not data of ours: no history. */
export async function saveGitHubCache(db: PowerSyncDatabase, key: string, value: unknown): Promise<void> {
  const old = new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString();
  await db.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM github_cache WHERE id = ? OR at < ?', [key, old]);
    await tx.execute('INSERT INTO github_cache (id, body, at) VALUES (?, ?, ?)', [key, JSON.stringify(value), nowIso()]);
  });
}

// ---------------------------------------------------------------------------
// People (decision 0014): each member of a shared alvéole as an object there,
// holding the GitHub name that lets the others invite them.

async function writePerson(tx: Transaction, spaceId: Id, userId: string, title: string, github: string, at: string) {
  const id = personObjectId(spaceId, userId);
  const type = await typeOf(tx, 'type.person');
  if (!type) return;
  const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
  if (!row) {
    await tx.execute(
      `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      [id, spaceId, type.id, title, JSON.stringify({ github }), at, at],
    );
    await logActivity(tx, id, 'create', { title: [null, title] }, at);
    return;
  }
  const { object, diff } = applyPatch(toObject(row), { title, properties: { github } }, type, at);
  if (Object.keys(diff).length === 0) return;
  await tx.execute('UPDATE objects SET title = ?, properties = ?, updated_at = ? WHERE id = ?', [object.title, JSON.stringify(object.properties), at, id]);
  await logActivity(tx, id, 'update', diff, at);
}

/** Tells the other members of my shared alvéoles my GitHub name. Writes nothing when they know it already. */
export async function shareMyGitHub(db: PowerSyncDatabase, login: string): Promise<void> {
  const me = currentUserId();
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const profile = await tx.getOptional<{ name: string | null }>('SELECT name FROM profiles WHERE id = ?', [me]);
    const spaces = await tx.getAll<{ space_id: string }>(
      'SELECT space_id FROM space_members WHERE space_id IN (SELECT space_id FROM space_members WHERE user_id = ?) GROUP BY space_id HAVING count(*) > 1',
      [me],
    );
    for (const { space_id } of spaces) await writePerson(tx, space_id, me, profile?.name || login, login, at);
  });
}

/** Someone else gives a member's GitHub name; the member's own connection has the last word. */
export async function setMemberGitHub(db: PowerSyncDatabase, spaceId: Id, userId: string, name: string, login: string): Promise<void> {
  await db.writeTransaction((tx) => writePerson(tx, spaceId, userId, name, login, nowIso()));
}

/** Who was let in or out of a repository joins its history. */
export async function logRepositoryAccess(db: PowerSyncDatabase, repositoryId: Id, what: 'invited' | 'removed', login: string): Promise<void> {
  await db.writeTransaction((tx) => logActivity(tx, repositoryId, 'update', { [`github.${what}`]: what === 'invited' ? [null, login] : [login, null] }, nowIso()));
}

/** Turns an object into another type: a note into a task. Same object, same links, same place. */
export async function changeObjectType(db: PowerSyncDatabase, id: Id, to: ObjectType, keepAll = false): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    if (!row || row.type_id === to.id) return;
    name(`type de ${quoted(row.title)}`);
    const { properties, content } = convertObject(toObject(row), to, keepAll);
    await tx.execute('UPDATE objects SET type_id = ?, properties = ?, content = ?, updated_at = ? WHERE id = ?', [
      to.id,
      JSON.stringify(properties),
      content == null ? null : JSON.stringify(content),
      at,
      id,
    ]);
    await logActivity(tx, id, 'update', { type: [row.type_id, to.id] }, at);
  });
}

// ---------------------------------------------------------------------------
// Types and properties of one's own (decision 0026). Like alvéoles and views,
// they are not objects: only what they do to objects joins the history.

export interface TypeLook {
  name: string;
  pluralName: string;
  icon: string;
  color: string;
}

export async function createType(db: PowerSyncDatabase, spaceId: Id, look: TypeLook, properties: readonly PropertyDef[]): Promise<Id> {
  const id = newId();
  await act(db, async (tx, name) => {
    name(`création du type ${quoted(look.name)}`);
    await tx.execute('INSERT INTO object_types (id, key, name, plural_name, icon, space_id, properties, renderer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      id,
      `own.${id}`,
      look.name.trim(),
      look.pluralName.trim() || pluralOf(look.name),
      formatIcon(look.icon, look.color),
      spaceId,
      JSON.stringify(properties),
      'default',
    ]);
  });
  return id;
}

export async function updateType(db: PowerSyncDatabase, id: Id, look: TypeLook): Promise<void> {
  await act(db, async (tx, name) => {
    name(`type ${quoted(look.name)}`);
    await tx.execute('UPDATE object_types SET name = ?, plural_name = ?, icon = ? WHERE id = ? AND space_id IS NOT NULL', [look.name.trim(), look.pluralName.trim() || pluralOf(look.name), formatIcon(look.icon, look.color), id]);
  });
}

/** The properties an alvéole wrote for a type: its own type's, or those it adds to a built-in one. */
async function editDefs(tx: Transaction, spaceId: Id, type: Pick<ObjectType, 'id' | 'spaceId' | 'name' | 'pluralName' | 'icon'>, edit: (defs: PropertyDef[]) => PropertyDef[]): Promise<void> {
  const id = type.spaceId === null ? extensionId(spaceId, type.id) : type.id;
  const row = await tx.getOptional<ObjectTypeRow & { id: string }>('SELECT * FROM object_types WHERE id = ?', [id]);
  const own = row ? toObjectType(row).properties : [];
  // What one had put in it is the alvéole's now: kept in one place.
  const old = type.id === PLACE_TYPE ? await tx.getOptional<ObjectTypeRow & { id: string }>('SELECT * FROM object_types WHERE id = ?', [extensionId(spaceId, LIST_TYPE)]) : null;
  const more = old ? toObjectType(old).properties.filter((d) => !own.some((x) => x.key === d.key)) : [];
  if (more.length > 0) await tx.execute('UPDATE object_types SET properties = ? WHERE id = ?', ['[]', old!.id]);
  const before = [...own, ...more];
  const after = JSON.stringify(edit(before));
  if (row) {
    if (after !== row.properties) await tx.execute('UPDATE object_types SET properties = ? WHERE id = ?', [after, id]);
  } else if (type.spaceId === null)
    await tx.execute('INSERT INTO object_types (id, key, name, plural_name, icon, space_id, properties, renderer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, id, type.name, type.pluralName, type.icon, spaceId, after, extendsRenderer(type.id)]);
}

export async function editTypeProperties(db: PowerSyncDatabase, spaceId: Id, type: ObjectType, edit: (defs: PropertyDef[]) => PropertyDef[]): Promise<void> {
  await act(db, async (tx, name) => {
    name(`propriétés du type ${quoted(type.name)}`);
    await editDefs(tx, spaceId, type, edit);
  });
}

const objectsOf = async (tx: Pick<Transaction, 'getAll'>, spaceId: Id, typeId: Id) =>
  (await tx.getAll<ObjectRow & { id: string }>('SELECT * FROM objects WHERE space_id = ? AND type_id IN (?, ?)', [spaceId, typeId, typeId === PLACE_TYPE ? LIST_TYPE : typeId])).map(toObject);

/** What another kind would do to the values there are, before doing it. */
export async function previewKind(db: PowerSyncDatabase, spaceId: Id, type: ObjectType, def: PropertyDef, kind: PropertyKind): Promise<KindChange> {
  return changeKind(def, kind, await objectsOf(db, spaceId, type.id));
}

/** Gives a property another kind, and its values the shape that goes with it, together. */
export async function setPropertyKind(db: PowerSyncDatabase, spaceId: Id, type: ObjectType, def: PropertyDef, kind: PropertyKind): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(`genre de la propriété ${quoted(def.label)}`);
    const objects = await objectsOf(tx, spaceId, type.id);
    const change = changeKind(def, kind, objects);
    await editDefs(tx, spaceId, type, (defs) => defs.map((d) => (d.key === def.key ? { ...change.def, owner: undefined } : d)));
    for (const object of objects) {
      if (!change.values.has(object.id)) continue;
      const before = object.properties[def.key] ?? null;
      const after = change.values.get(object.id) ?? null;
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      const properties = { ...object.properties };
      if (after === null) delete properties[def.key];
      else properties[def.key] = after;
      await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(properties), at, object.id]);
      await logActivity(tx, object.id, 'update', { [`properties.${def.key}`]: [before, after] }, at);
    }
  });
}

/** A choice typed on an object that did not exist yet: made for the type, and given to the object. */
export async function addChoice(db: PowerSyncDatabase, objectId: Id, type: ObjectType, key: string, label: string): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [objectId]);
    if (!row) return;
    name(`choix ${quoted(label)} de ${quoted(row.title)}`);
    const object = toObject(row);
    let next: PropertyDef | undefined;
    let value = '';
    await editDefs(tx, object.spaceId, type, (defs) =>
      defs.map((d) => {
        if (d.key !== key) return d;
        const { options, option } = withOption(d.options ?? [], label);
        value = option.value;
        next = { ...d, options };
        return next;
      }),
    );
    if (!next) return;
    const held = object.properties[key];
    const patched = applyPatch(object, { properties: { [key]: next.kind === 'multiSelect' ? [...(Array.isArray(held) ? held : []), value] : value } }, { ...type, properties: [next] }, at);
    await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(patched.object.properties), at, objectId]);
    if (Object.keys(patched.diff).length > 0) await logActivity(tx, objectId, 'update', patched.diff, at);
  });
}

/** Another word for a tag, on everything that has it in the alvéole; `null` takes it off (decision 0053). */
export async function renameTag(db: PowerSyncDatabase, spaceId: Id, key: string, from: string, to: string | null): Promise<void> {
  const at = nowIso();
  let count = 0;
  await act(db, async (tx, name) => {
    name(to ? `tag ${quoted(from)} renommé ${quoted(to)}` : `tag ${quoted(from)} retiré partout`);
    // Those in the trash too: they would bring it back with them.
    for (const row of await tx.getAll<ObjectRow & { id: string }>('SELECT * FROM objects WHERE space_id = ? AND properties LIKE ?', [spaceId, `%${JSON.stringify(from).slice(1, -1).replace(/[%_]/g, '_')}%`])) {
      const object = toObject(row);
      const before = object.properties[key];
      if (!Array.isArray(before) || !before.includes(from)) continue;
      const after = retag(before, from, to);
      if (!object.deletedAt) count++;
      await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...object.properties, [key]: after }), at, row.id]);
      await logActivity(tx, row.id, 'update', { [`properties.${key}`]: [before, after] }, at);
    }
  });
  if (!to && count > 0) say(`Tag ${quoted(from)} retiré de ${count} élément${count > 1 ? 's' : ''}`, 'undo');
}

/**
 * Removes a type of one's own. Its objects become `to`, with everything they
 * hold; the views about it follow, or go when nothing is left for them to show.
 */
export async function deleteType(db: PowerSyncDatabase, type: ObjectType, to: ObjectType | null): Promise<void> {
  if (type.spaceId === null) return;
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(`suppression du type ${quoted(type.name)}`);
    const objects = await objectsOf(tx, type.spaceId!, type.id);
    if (objects.length > 0 && !to) throw new Error('Des objets ont encore ce type.');
    for (const object of objects) {
      const { properties, content } = convertObject(object, to!, true);
      await tx.execute('UPDATE objects SET type_id = ?, properties = ?, content = ?, updated_at = ? WHERE id = ?', [to!.id, JSON.stringify(properties), content == null ? null : JSON.stringify(content), at, object.id]);
      await logActivity(tx, object.id, 'update', { type: [type.id, to!.id] }, at);
    }
    for (const view of await tx.getAll<{ id: string; query: string | null }>('SELECT id, query FROM views WHERE query LIKE ?', [`%${type.key}%`])) {
      const query = JSON.parse(view.query ?? '{}') as ViewQuery;
      if (!query.typeKeys?.includes(type.key)) continue;
      const typeKeys = [...new Set(query.typeKeys.flatMap((k) => (k !== type.key ? [k] : to ? [to.key] : [])))];
      if (typeKeys.length > 0) await tx.execute('UPDATE views SET query = ? WHERE id = ?', [JSON.stringify({ ...query, typeKeys }), view.id]);
      else {
        await tx.execute('DELETE FROM view_items WHERE view_id = ?', [view.id]);
        await tx.execute('DELETE FROM views WHERE id = ?', [view.id]);
      }
    }
    await tx.execute('DELETE FROM object_types WHERE id = ?', [type.id]);
  });
}

/** Copies what the catalogues announce (decision 0031). Nobody did anything: no history, and no "modified" date. */
export async function applyReleases(db: PowerSyncDatabase, found: ReadonlyMap<Id, Found>, now: Date): Promise<void> {
  if (found.size === 0) return;
  await db.writeTransaction(async (tx) => {
    for (const [id, answer] of found) {
      const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ? AND deleted_at IS NULL', [id]);
      if (!row) continue;
      const { properties } = toObject(row);
      const patch = releasePatch(properties, answer, now);
      if (!patch) continue;
      const next = Object.fromEntries(Object.entries({ ...properties, ...patch }).filter(([, v]) => v !== null));
      await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify(next), id]);
    }
  });
}

/** Writes down what is to be told, and returns what this device had not told yet. Of several tabs, one gets it. */
export async function addNotices(db: PowerSyncDatabase, notices: readonly Notice[]): Promise<Notice[]> {
  if (notices.length === 0) return [];
  return db.writeTransaction(async (tx) => {
    const fresh: Notice[] = [];
    for (const n of notices) {
      if (await tx.getOptional('SELECT id FROM notices WHERE id = ?', [n.id])) continue;
      await tx.execute('INSERT INTO notices (id, object_id, kind, title, body, at, read_at) VALUES (?, ?, ?, ?, ?, ?, NULL)', [n.id, n.objectId, n.kind, n.title, n.body, n.at.toISOString()]);
      fresh.push(n);
    }
    return fresh;
  });
}
export async function readNotices(db: PowerSyncDatabase): Promise<void> {
  await db.execute('UPDATE notices SET read_at = ? WHERE read_at IS NULL', [nowIso()]);
}

/** Notes where a file's bytes went. The file itself did not change: no history. */
export async function setFilePlace(db: PowerSyncDatabase, id: Id, place: string): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (row) await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify({ ...(JSON.parse(row.properties ?? '{}') as PropertyValues), stored: place }), id]);
  });
}

/** The same for a file that is not an object: a picture of a page, a photo of a tree. */
export async function setKeptPlace(db: PowerSyncDatabase, id: Id, hash: string, place: GitHubPlace): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (!row) return;
    const properties = JSON.parse(row.properties ?? '{}') as PropertyValues;
    await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify({ ...properties, [KEPT_AT]: withPlace(properties[KEPT_AT], hash, place) }), id]);
  });
}

const STORING = 'rangement des images et des fichiers';

/** Which repository keeps the files of an alvéole. null: none, they go to the usual storage. Returns whether that repository is there. */
export async function setFileRepository(db: PowerSyncDatabase, spaceId: Id, repositoryId: Id | null): Promise<boolean> {
  const at = nowIso();
  return act(db, async (tx, name) => {
    name(STORING);
    const type = await typeOf(tx, 'type.repository');
    let found = false;
    for (const row of await tx.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE space_id = ? AND type_id = 'type.repository'", [spaceId])) {
      const { object, diff } = applyPatch(toObject(row), { properties: { stores_files: row.id === repositoryId ? true : null } }, type, at);
      found ||= row.id === repositoryId;
      if (Object.keys(diff).length === 0) continue;
      await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(object.properties), at, row.id]);
      await logActivity(tx, row.id, 'update', diff, at);
    }
    return found;
  });
}

/** The same for one that is in another: `owner/name`, `ON_ACCOUNT`, or null for wherever those around it go. */
export async function setPlaceFiles(db: PowerSyncDatabase, placeId: Id, where: string | null): Promise<void> {
  const at = nowIso();
  await act(db, async (tx, name) => {
    name(STORING);
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [placeId]);
    if (!row) return;
    const { object, diff } = applyPatch(toObject(row), { properties: { [FILES_IN]: where } }, await typeOf(tx, toObject(row).typeId), at);
    if (Object.keys(diff).length === 0) return;
    await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(object.properties), at, placeId]);
    await logActivity(tx, placeId, 'update', diff, at);
  });
}

// ---------------------------------------------------------------------------
// Media library (decisions 0018 and 0020)

async function relateIn(tx: Transaction, spaceId: Id, fromId: Id, toId: Id, at: string): Promise<void> {
  const typeId = 'relation.belongs_to';
  if (fromId === toId || (await tx.getOptional('SELECT id FROM relations WHERE from_id = ? AND to_id = ? AND type_id = ?', [fromId, toId, typeId]))) return;
  await tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [newId(), spaceId, fromId, toId, typeId, at]);
  await logActivity(tx, fromId, 'relate', { [`relation.${typeId}`]: [null, toId] }, at);
}

/** Things put in an alvéole, or taken out of it, all at once. Those already so are left. Returns how many moved. */
async function listMany(tx: Transaction, spaceId: Id, ids: readonly Id[], listId: Id, on: boolean, at: string): Promise<number> {
  const type_id = 'relation.belongs_to';
  const held = new Map((await tx.getAll<StoredRow>('SELECT * FROM relations WHERE to_id = ? AND type_id = ?', [listId, type_id])).map((r) => [String(r.from_id), r]));
  const moved = ids.filter((id) => held.has(id) !== on);
  // Two devices bring the same account up to date: with this id, a thing is in the list once all the same.
  const links = on ? moved.map((id) => ({ id: `listed:${id}:${listId}`, space_id: spaceId, from_id: id, to_id: listId, type_id, created_at: at })) : moved.map((id) => held.get(id)!);
  await linkMany(tx, links, on, at);
  return moved.length;
}

async function insertWithId(tx: Transaction, id: Id, spaceId: Id, typeId: Id, title: string, properties: PropertyValues, at: string): Promise<void> {
  await tx.execute(
    `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
    [id, spaceId, typeId, title, JSON.stringify(properties), at, at],
  );
  await logActivity(tx, id, 'create', { title: [null, title] }, at);
}

export interface NewEntry {
  spaceId: Id;
  typeId: 'type.media_item' | 'type.video' | 'type.link';
  title: string;
  /** With its `ref`: the same entry added twice stays one object. */
  properties: PropertyValues;
  /** Lists it goes in. */
  lists?: readonly Id[];
}

/** Adds an entry of a catalogue, a video or a link; one already there is only put in the alvéoles, and taken out of the trash. */
export async function addEntry(db: PowerSyncDatabase, { spaceId, typeId, title, properties, lists = [] }: NewEntry): Promise<{ id: Id; existed: boolean }> {
  const at = nowIso();
  let id = mediaObjectId(spaceId, String(properties.ref ?? newId()));
  let existed = false;
  await act(db, async (tx, name) => {
    name(`ajout de ${quoted(title)}`);
    let row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
    // Its id says where it was added first: it can have been moved from there, or to here.
    if (row && row.space_id !== spaceId) {
      row = null;
      id = newId();
    }
    row ??= await tx.getOptional<ObjectRow & { id: string }>("SELECT * FROM objects WHERE space_id = ? AND deleted_at IS NULL AND json_extract(properties, '$.ref') = ?", [spaceId, String(properties.ref ?? '')]);
    // The same work can have come from another catalogue.
    for (const key of Object.values(ACCOUNT_KEYS))
      if (!row && properties[key])
        row = await tx.getOptional<ObjectRow & { id: string }>(
          `SELECT * FROM objects WHERE space_id = ? AND deleted_at IS NULL AND json_extract(properties, '$.${key}') = ? AND json_extract(properties, '$.media_kind') = ?`,
          [spaceId, properties[key] as number, String(properties.media_kind)],
        );
    if (row) {
      id = row.id;
      existed = !row.deleted_at;
      if (row.deleted_at) {
        // Erased for good, then wanted again: its line was kept, empty.
        if (toObject(row).properties.erased) await tx.execute('UPDATE objects SET title = ?, properties = ?, updated_at = ? WHERE id = ?', [title.trim() || 'Sans titre', JSON.stringify(properties), at, id]);
        await tx.execute('UPDATE objects SET deleted_at = NULL, updated_at = ? WHERE id = ?', [at, id]);
        await logActivity(tx, id, 'restore', {}, at);
      }
    } else await insertWithId(tx, id, spaceId, typeId, title.trim() || 'Sans titre', properties, at);
    for (const list of lists) await relateIn(tx, spaceId, id, list, at);
  });
  return { id, existed };
}

/** Writes what an outside account brought, each change with its history line. What is new goes in the alvéoles that take it (decision 0044). */
export async function applyAccountPlan(db: PowerSyncDatabase, spaceId: Id, plan: Pick<AccountPlan, 'create' | 'update'>): Promise<void> {
  if (plan.create.length + plan.update.length === 0) return;
  const at = nowIso();
  await db.writeTransaction(async (tx) => {
    const type = await typeOf(tx, 'type.media_item');
    const lists = (await tx.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE space_id = ? AND type_id IN ('type.project', 'type.collection') AND deleted_at IS NULL", [spaceId])).map(toObject).filter((l) => l.properties.takes);
    const fresh: Array<{ id: Id; kind: unknown }> = [];
    for (const c of plan.create) {
      const row = await tx.getOptional<{ deleted_at: string | null }>('SELECT deleted_at FROM objects WHERE id = ?', [c.id]);
      // In the trash: the person took it out of Alvéa, the account does not bring it back.
      if (row) continue;
      await insertWithId(tx, c.id, spaceId, 'type.media_item', c.title, c.properties, at);
      fresh.push({ id: c.id, kind: c.properties.media_kind });
    }
    for (const u of plan.update) {
      const row = lists.length > 0 ? await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [u.id]) : null;
      const before = JSON.parse(row?.properties ?? '{}') as PropertyValues;
      await patchQuietly(tx, u.id, u.properties, type, at);
      // Added by hand, and now in the account too. Later on, where it is put is the person's.
      if (row && !isBrought(before) && isBrought({ ...before, ...u.properties })) fresh.push({ id: u.id, kind: before.media_kind });
    }
    for (const l of lists) await listMany(tx, spaceId, fresh.flatMap((f) => (takesKind(l.properties, f.kind) ? [f.id] : [])), l.id, true, at);
  });
}

/**
 * An alvéole starts or stops taking what the accounts bring of one kind. What is
 * already here goes in, or out, at once. Returns how many did.
 */
export async function setPlaceTakes(db: PowerSyncDatabase, listId: Id, kind: MediaKind, on: boolean): Promise<number> {
  const at = nowIso();
  return act(db, async (tx, name) => {
    const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [listId]);
    if (!row) return 0;
    const list = toObject(row);
    const words = MEDIA_KINDS.find((k) => k.kind === kind)!.plural.toLocaleLowerCase('fr');
    name(on ? `${words} rangés dans ${quoted(list.title)}` : `${words} retirés de ${quoted(list.title)}`);
    const kinds = (Array.isArray(list.properties.takes) ? (list.properties.takes as string[]) : []).filter((k) => k !== kind);
    const { object, diff } = applyPatch(list, { properties: { takes: on ? [...kinds, kind] : kinds } }, await typeOf(tx, PLACE_TYPE), at);
    if (Object.keys(diff).length > 0) {
      await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(object.properties), at, listId]);
      await logActivity(tx, listId, 'update', diff, at);
    }

    const items = (await tx.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE space_id = ? AND type_id = 'type.media_item' AND deleted_at IS NULL", [list.spaceId])).map(toObject);
    return listMany(tx, list.spaceId, items.flatMap((o) => (o.properties.media_kind === kind && isBrought(o.properties) ? [o.id] : [])), listId, on, at);
  });
}

/** Properties and history, but `agreed` alone says nothing to a person: it leaves no line. */
async function patchQuietly(tx: Transaction, id: Id, properties: PropertyValues, type: ObjectType | undefined, at: string): Promise<void> {
  const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
  if (!row) return;
  const { object, diff } = applyPatch(toObject(row), { properties }, type, at);
  if (Object.keys(diff).length === 0) return;
  delete diff['properties.agreed'];
  const told = Object.keys(diff).length > 0;
  await tx.execute('UPDATE objects SET properties = ?, updated_at = ? WHERE id = ?', [JSON.stringify(object.properties), told ? at : (row.updated_at ?? at), id]);
  if (told) await logActivity(tx, id, 'update', diff, at);
}

// ---------------------------------------------------------------------------
// Google Agenda (decision 0046). What Google changes is not an action of the
// person: it cannot be undone, and leaves no line in the history.

interface AgendaPlace {
  spaceId: Id;
  placeId: Id | null;
}
const HOLDS = 'relation.belongs_to';

async function putEventsIn(tx: Transaction, ids: readonly Id[], { spaceId, placeId }: AgendaPlace, at: string): Promise<void> {
  if (!placeId || ids.length === 0) return;
  // The same id on every device: an event is in its alvéole once.
  const links = ids.map((id) => ({ id: `listed:${id}:${placeId}`, from_id: id }));
  await tx.execute(
    `INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at)
     SELECT value ->> 'id', ?, value ->> 'from_id', ?, ?, ? FROM json_each(?)
     WHERE NOT EXISTS (SELECT 1 FROM relations r WHERE r.from_id = value ->> 'from_id' AND r.to_id = ? AND r.type_id = ?)`,
    [spaceId, placeId, HOLDS, at, JSON.stringify(links), placeId, HOLDS],
  );
}

/** What Google answered, written down. A few at a time: an agenda holds hundreds, and the app goes on meanwhile. */
export async function applyAgendaPlan(db: PowerSyncDatabase, to: AgendaPlace, plan: AgendaPlan): Promise<void> {
  const at = nowIso();
  for (const { some } of pieces(plan.create))
    await db.writeTransaction(async (tx) => {
      const there = new Set((await tx.getAll<{ id: string }>('SELECT id FROM objects WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(some.map((c) => c.id))])).map((r) => r.id));
      const rows = some.filter((c) => !there.has(c.id)).map((c) => ({ id: c.id, title: c.title, properties: JSON.stringify(c.properties) }));
      await tx.execute(
        `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
         SELECT value ->> 'id', ?, 'type.event', value ->> 'title', value ->> 'properties', NULL, ?, ?, NULL FROM json_each(?)`,
        [to.spaceId, at, at, JSON.stringify(rows)],
      );
      await putEventsIn(tx, rows.map((r) => r.id), to, at);
    });
  for (const { some } of pieces(plan.update, 100))
    await db.writeTransaction(async (tx) => {
      for (const u of some) {
        const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [u.id]);
        if (!row) continue;
        const properties = Object.fromEntries(Object.entries({ ...toObject(row).properties, ...u.properties }).filter(([, v]) => v !== null));
        await tx.execute('UPDATE objects SET title = ?, properties = ?, deleted_at = ?, updated_at = ? WHERE id = ?', [u.title ?? row.title, JSON.stringify(properties), u.back ? null : row.deleted_at, at, u.id]);
      }
      await putEventsIn(tx, some.flatMap((u) => (u.back ? [u.id] : [])), to, at);
    });
  await removeAgendaEvents(db, plan.remove, to.placeId);
}

/**
 * Google has them no more, or their agenda is not followed any longer. They
 * go for good, as Google can give them again; but one that someone added to (a
 * page, tags, a link) waits in the trash.
 */
export async function removeAgendaEvents(db: PowerSyncDatabase, ids: readonly Id[], placeId: Id | null): Promise<{ removed: number; kept: number }> {
  const at = nowIso();
  const done = { removed: 0, kept: 0 };
  // Few at a time: the server is told of each by its id, in an address.
  for (const { some } of pieces(ids, 25))
    await db.writeTransaction(async (tx) => {
      const bare: Id[] = [];
      for (const id of some) {
        const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
        if (!row) continue;
        const o = toObject(row);
        if (o.properties.erased) bare.push(id);
        // Someone put it in the trash: it is where they left it.
        else if (o.deletedAt) continue;
        else if (await addedTo(tx, o, placeId)) {
          await tx.execute('UPDATE objects SET properties = ?, deleted_at = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...o.properties, [GONE_KEY]: true }), at, at, id]);
          done.kept++;
        } else {
          bare.push(id);
          done.removed++;
        }
      }
      const list = JSON.stringify(bare);
      for (const one of ['from_id', 'to_id']) await tx.execute(`DELETE FROM relations WHERE id IN (SELECT id FROM relations WHERE ${one} IN (SELECT value FROM json_each(?)))`, [list]);
      await tx.execute('DELETE FROM view_items WHERE object_id IN (SELECT value FROM json_each(?))', [list]);
      await tx.execute('DELETE FROM objects WHERE id IN (SELECT value FROM json_each(?))', [list]);
    });
  return done;
}
/** Something of someone's: in the event itself, or a link other than to the alvéole its agenda goes in. */
async function addedTo(tx: Transaction, o: AlvObject, placeId: Id | null): Promise<boolean> {
  return hasOwn(o) || (await tx.getOptional('SELECT id FROM relations WHERE to_id = ?1 OR (from_id = ?1 AND NOT (type_id = ?2 AND to_id = ?3)) LIMIT 1', [o.id, HOLDS, placeId ?? ''])) !== null;
}

/**
 * The events of an agenda go to another alvéole. In the same one, they are only
 * put in another place of it; else those someone added to are carried, and the
 * others go: the next reading brings them there.
 */
export async function moveAgendaEvents(db: PowerSyncDatabase, ids: readonly Id[], from: AgendaPlace, to: AgendaPlace): Promise<void> {
  const at = nowIso();
  const leave = (tx: Transaction, some: readonly Id[]) => (from.placeId ? tx.execute('DELETE FROM relations WHERE id IN (SELECT id FROM relations WHERE to_id = ? AND type_id = ? AND from_id IN (SELECT value FROM json_each(?)))', [from.placeId, HOLDS, JSON.stringify(some)]) : null);
  if (from.spaceId === to.spaceId) {
    for (const { some } of pieces(ids))
      await db.writeTransaction(async (tx) => {
        await leave(tx, some);
        await putEventsIn(tx, some, to, at);
      });
    return;
  }
  const own = await db.readTransaction(async (tx) => {
    const kept: Id[] = [];
    for (const id of ids) {
      const row = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
      if (row && (await addedTo(tx, toObject(row), from.placeId))) kept.push(id);
    }
    return kept;
  });
  if (own.length > 0) {
    await db.writeTransaction(async (tx) => void (await leave(tx, own)));
    await moveObjects(db, own, to.spaceId);
    await db.writeTransaction((tx) => putEventsIn(tx, own.map((id) => idThere(id, to.spaceId)), to, at));
  }
  const carried = new Set(own);
  await removeAgendaEvents(db, ids.filter((id) => !carried.has(id)), from.placeId);
}

/** The account took the change: both sides agree again. */
export async function setAgreed(db: PowerSyncDatabase, id: Id, state: TrackState): Promise<void> {
  await db.writeTransaction(async (tx) => patchQuietly(tx, id, { agreed: writeAgreed(state) }, await typeOf(tx, 'type.media_item'), nowIso()));
}

/** Where one is in a book. Changes at each page turned: no history. */
export async function setReadingPosition(db: PowerSyncDatabase, id: Id, position: string): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ properties: string | null }>('SELECT properties FROM objects WHERE id = ?', [id]);
    if (row) await tx.execute('UPDATE objects SET properties = ? WHERE id = ?', [JSON.stringify({ ...(JSON.parse(row.properties ?? '{}') as PropertyValues), position }), id]);
  });
}

// ---------------------------------------------------------------------------
// Restoring a backup (decision 0034)

/** Writes a restore plan. Large ones take several transactions, that are undone as one. */
export async function applyRestore(db: PowerSyncDatabase, plan: RestorePlan, progress: (done: number, of: number) => void): Promise<void> {
  const at = nowIso();
  const inserts = inOrder(plan.insert).flatMap(({ table, rows }) => rows.map((row) => ({ table, row })));
  const updates = (['object_types', 'views', 'view_items', 'objects'] as const).flatMap((table) => plan.update[table].map((row) => ({ table, row })));
  const total = inserts.length + updates.length;
  let done = 0;
  // History apart: if the server refuses a line of it, the rest is not dropped with it.
  const fresh = new Set((plan.insert.spaces ?? []).map((s) => s.id));
  const isNew = ({ table, row }: (typeof inserts)[number]) => fresh.has(table === 'spaces' ? row.id : String(row.space_id));
  const groups = [true, false].flatMap((whole) => [false, true].map((history) => ({ back: !whole, rows: inserts.filter((i) => isNew(i) === whole && (i.table === 'activity') === history) })));
  await asOne('restauration de la sauvegarde', async () => {
    for (const { some } of pieces(updates))
      await act(db, async (tx, name) => {
        name('restauration');
        for (const { table, row } of some) {
          const { id, ...values } = row;
          if (table === 'objects') {
            const now = await tx.getOptional<ObjectRow & { id: string }>('SELECT * FROM objects WHERE id = ?', [id]);
            if (now) await revertObject(tx, now, values, at);
          } else {
            const columns = Object.keys(values);
            await tx.execute(`UPDATE ${table} SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...columns.map((c) => values[c]), id]);
          }
        }
        progress((done += some.length), total);
      });
    for (const { rows, back } of groups)
      for (const { some } of pieces(rows))
        await act(db, async (tx, name) => {
          // An alvéole that comes back whole is not taken away by Ctrl+Z.
          if (back) name('restauration');
          for (const { table, row } of some) await insertRow(tx, table, row);
          progress((done += some.length), total);
        });
  });
}

function* pieces<T>(all: readonly T[], size = 200): Generator<{ some: T[] }> {
  for (let i = 0; i < all.length; i += size) yield { some: all.slice(i, i + size) };
}
