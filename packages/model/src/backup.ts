import type { Id } from './types';
import type { Row, TableRows } from './sync';
import { isShopRow } from './meals';
import { isTreeRow, treeRowId } from './trees';
import { isOwnWord, isVoyageRow, wordFor } from './voyages';
import { pageBlocks, pageContent, pagePrint, templateLink } from './templates';

/**
 * A backup (decision 0034): the rows of some alvéoles, as they are in the
 * database, in one JSON. Pure: reading the rows, the files and the archive is
 * the app's job. What is read back may come from anywhere: it is checked.
 */

const COLUMNS: Record<string, readonly string[]> = {
  spaces: ['kind', 'name', 'icon', 'parent_id', 'created_by', 'created_at', 'updated_at'],
  object_types: ['key', 'name', 'plural_name', 'icon', 'space_id', 'properties', 'renderer'],
  views: ['space_id', 'owner_id', 'name', 'renderer', 'query', 'config', 'position'],
  objects: ['space_id', 'type_id', 'title', 'properties', 'content', 'created_at', 'updated_at', 'deleted_at'],
  relations: ['space_id', 'from_id', 'to_id', 'type_id', 'created_at'],
  view_items: ['view_id', 'space_id', 'owner_id', 'object_id', 'layout'],
  activity: ['space_id', 'object_id', 'user_id', 'action', 'diff', 'at'],
};
export const BACKUP_TABLES = Object.keys(COLUMNS);
const JSON_COLUMNS = ['properties', 'content', 'query', 'config', 'layout', 'diff'];

export interface Backup {
  format: 'alvea';
  version: 1;
  at: string;
  /** Whose it is: their lines of history become those of who restores it. */
  me: string;
  tables: TableRows;
}

const list = (t: TableRows, table: string): Row[] => t[table] ?? [];
const parse = (json: unknown): unknown => {
  try {
    return typeof json === 'string' && json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
};
const props = (row: Row) => (parse(row.properties) ?? {}) as Record<string, unknown>;

/** Everything of these alvéoles, and the views of the Home. An erased object is not in it. */
export function makeBackup(rows: TableRows, spaces: ReadonlySet<Id>, me: string, at: string): Backup {
  const inside = (r: Row) => spaces.has(String(r.space_id));
  const views = list(rows, 'views').filter((v) => inside(v) || v.space_id == null);
  const kept = new Set(views.map((v) => v.id));
  const objects = list(rows, 'objects').filter((o) => inside(o) && !props(o).erased);
  const ids = new Set(objects.map((o) => o.id));
  const only = (table: string, some: Row[]) => some.map((r) => Object.fromEntries(['id', ...COLUMNS[table]!].map((c) => [c, r[c] ?? null])) as Row);
  return {
    format: 'alvea',
    version: 1,
    at,
    me,
    tables: {
      spaces: only('spaces', list(rows, 'spaces').filter((s) => spaces.has(s.id))),
      object_types: only('object_types', list(rows, 'object_types').filter(inside)),
      views: only('views', views),
      objects: only('objects', objects),
      relations: only('relations', list(rows, 'relations').filter(inside)),
      view_items: only('view_items', list(rows, 'view_items').filter((i) => (isTreeRow(i) ? ids.has(String(i.object_id)) : kept.has(String(i.view_id))))),
      activity: only('activity', list(rows, 'activity').filter((a) => ids.has(String(a.object_id)))),
    },
  };
}

/** Reads a backup, or says what is wrong with it. Nothing passes that the database would not have written. */
export function readBackup(raw: unknown): Backup {
  const b = (raw ?? {}) as Partial<Backup>;
  if (b.format !== 'alvea' || typeof b.tables !== 'object' || b.tables === null) throw new Error('Ce fichier n’est pas une sauvegarde d’Alvéa.');
  if (b.version !== 1) throw new Error('Cette sauvegarde vient d’une version plus récente d’Alvéa. Recharge l’app pour la mettre à jour, puis réessaie.');
  const tables: TableRows = {};
  for (const table of BACKUP_TABLES) {
    const seen = new Set<string>();
    tables[table] = [];
    for (const r of Array.isArray(b.tables[table]) ? (b.tables[table] as unknown[]) : []) {
      if (typeof r !== 'object' || r === null) continue;
      const from = r as Record<string, unknown>;
      if (typeof from.id !== 'string' || !from.id || from.id.length > 400 || seen.has(from.id)) continue;
      const row: Row = { id: from.id };
      for (const c of COLUMNS[table]!) {
        const v = from[c];
        row[c] = typeof v === 'string' || (c === 'position' && typeof v === 'number') ? v : null;
        if (JSON_COLUMNS.includes(c) && row[c] !== null && parse(row[c]) === null) row[c] = null;
      }
      seen.add(row.id);
      tables[table].push(row);
    }
  }
  const spaces = new Set(tables.spaces!.map((s) => s.id));
  const inside = (r: Row) => spaces.has(String(r.space_id));
  // The built-in types are the app's: a file does not change them.
  tables.object_types = tables.object_types!.filter(inside);
  tables.objects = tables.objects!.filter(inside);
  tables.relations = tables.relations!.filter(inside);
  tables.views = tables.views!.filter((v) => inside(v) || v.space_id === null);
  return { format: 'alvea', version: 1, at: typeof b.at === 'string' ? b.at : '', me: typeof b.me === 'string' ? b.me : '', tables };
}

/** What moves by itself, or says where this device is: not a change of the object. */
const OWN = ['position', 'agreed', 'synced_at'];

/** The object as the backup has it, with what only the present knows. Null: it is the same. */
function wayBack(then: Row, now: Row): Row | null {
  const [was, is] = [props(then), props(now)];
  const properties = { ...was };
  for (const key of OWN) {
    delete properties[key];
    if (is[key] !== undefined) properties[key] = is[key];
  }
  const same = (a: Record<string, unknown>, b: Record<string, unknown>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));
  const page = pagePrint(pageBlocks(parse(then.content))) !== pagePrint(pageBlocks(parse(now.content)));
  if (!page && then.title === now.title && then.type_id === now.type_id && same(properties, is)) return null;
  return { id: now.id, title: then.title, type_id: then.type_id, properties: JSON.stringify(properties), ...(page ? { content: then.content } : {}) };
}

export interface SpaceDiff {
  id: Id;
  name: string;
  icon: string | null;
  /** Whether this alvéole is on this device. */
  here: boolean;
  total: number;
  /** Not here at all any more. */
  missing: number;
  /** In the trash. */
  trashed: number;
  /** Not as they were. */
  changed: number;
  /** Views that are gone. */
  views: number;
}

/** What a backup would bring back, alvéole by alvéole. */
export function compareBackup({ tables }: Backup, here: TableRows): SpaceDiff[] {
  const spaces = new Set(list(here, 'spaces').map((s) => s.id));
  const objects = new Map(list(here, 'objects').map((o) => [o.id, o]));
  const views = new Set(list(here, 'views').map((v) => v.id));
  // A tree changes by its rows.
  const rows = new Map(list(here, 'view_items').map((i) => [i.id, i.layout]));
  const trees = new Set(list(tables, 'view_items').filter((i) => isTreeRow(i) && rows.get(i.id) !== i.layout).map((i) => String(i.object_id)));
  return list(tables, 'spaces').map((space) => {
    const d: SpaceDiff = { id: space.id, name: String(space.name ?? 'Sans nom'), icon: space.icon as string | null, here: spaces.has(space.id), total: 0, missing: 0, trashed: 0, changed: 0, views: 0 };
    for (const o of list(tables, 'objects')) {
      if (o.space_id !== space.id || o.deleted_at) continue;
      const now = objects.get(o.id);
      d.total++;
      if (!now || props(now).erased) d.missing++;
      else if (now.deleted_at) d.trashed++;
      else if (wayBack(o, now) || trees.has(o.id)) d.changed++;
    }
    d.views = list(tables, 'views').filter((v) => v.space_id === space.id && !views.has(v.id)).length;
    return d;
  });
}

export interface RestoreOptions {
  spaces: ReadonlySet<Id>;
  /** Also put back as they were the objects that changed since. Without it, only what is gone comes back. */
  back: boolean;
  me: string;
  /** An alvéole that is not here comes back as a new one: on a server, the old one can be someone else's. */
  copies: boolean;
  newId(): Id;
}

export interface RestorePlan {
  insert: TableRows;
  /** Rows to change, with the columns that do. */
  update: { objects: Row[]; views: Row[]; view_items: Row[]; object_types: Row[] };
  /** Copies: the old id of everything, and its new one. */
  renamed: Map<Id, Id>;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** What to write to restore. Nothing is ever removed: what was made since stays. */
export function planRestore(backup: Backup, here: TableRows, { spaces, back, me, copies, newId }: RestoreOptions): RestorePlan {
  const insert: TableRows = { spaces: [], space_members: [], object_types: [], views: [], objects: [], relations: [], view_items: [], activity: [] };
  const update: RestorePlan['update'] = { objects: [], views: [], view_items: [], object_types: [] };
  const present = new Set(list(here, 'spaces').map((s) => s.id));
  const absent = new Set([...spaces].filter((id) => !present.has(id)));
  let from = backup.tables;

  // Every id of a copied alvéole is a new one, wherever it is written: ids made of others follow.
  const renamed = new Map<Id, Id>();
  if (copies && absent.size > 0) {
    for (const id of absent) renamed.set(id, newId());
    for (const table of BACKUP_TABLES) for (const r of list(from, table)) if (table !== 'spaces' && absent.has(String(r.space_id)) && r.id.match(UUID)?.[0] === r.id) renamed.set(r.id, newId());
    const text = JSON.stringify(from).replace(UUID, (id) => renamed.get(id) ?? id);
    from = JSON.parse(text) as TableRows;
    for (const o of list(from, 'objects')) {
      const content = parse(o.content);
      // Its state still has the old ids in it: it is made again from the text.
      if (content && [...renamed.values()].includes(String(o.space_id))) o.content = JSON.stringify(pageContent(pageBlocks(content), templateLink(content)));
    }
  }
  const chosen = new Set([...spaces].map((id) => renamed.get(id) ?? id));
  const fresh = new Set([...absent].map((id) => renamed.get(id) ?? id));
  const inside = (r: Row) => chosen.has(String(r.space_id));

  for (const s of list(from, 'spaces'))
    if (fresh.has(s.id)) {
      insert.spaces!.push({ ...s, created_by: me });
      insert.space_members!.push({ id: newId(), space_id: s.id, user_id: me, role: 'owner' });
    }

  const typesHere = new Map(list(here, 'object_types').map((t) => [t.id, t]));
  for (const t of list(from, 'object_types').filter(inside)) {
    const now = typesHere.get(t.id);
    if (!now) insert.object_types!.push(t);
    else if (back && ['name', 'plural_name', 'icon', 'properties'].some((c) => (t[c] ?? null) !== (now[c] ?? null))) update.object_types.push({ id: t.id, name: t.name, plural_name: t.plural_name, icon: t.icon, properties: t.properties });
  }

  const now = new Map(list(here, 'objects').map((o) => [o.id, o]));
  /** What comes back from nothing or from the trash: its links and places with it. */
  const returned = new Set<Id>();
  for (const o of list(from, 'objects').filter(inside)) {
    const is = now.get(o.id);
    if (!is) {
      if (o.deleted_at && !fresh.has(String(o.space_id))) continue;
      insert.objects!.push(o);
      returned.add(o.id);
    } else if (o.deleted_at) continue;
    else if (is.deleted_at) {
      returned.add(o.id);
      const erased = props(is).erased;
      update.objects.push({ ...(back || erased ? { ...wayBack(o, is), ...(erased ? { properties: o.properties, content: o.content } : {}) } : {}), id: o.id, deleted_at: null });
    } else {
      const row = back ? wayBack(o, is) : null;
      if (row) update.objects.push(row);
    }
  }
  const exists = (id: unknown) => now.has(String(id)) || returned.has(String(id));

  const linked = new Set(list(here, 'relations').flatMap((r) => [r.id, `${String(r.from_id)} ${String(r.to_id)} ${String(r.type_id)}`]));
  for (const r of list(from, 'relations').filter(inside)) {
    if (linked.has(r.id) || linked.has(`${String(r.from_id)} ${String(r.to_id)} ${String(r.type_id)}`) || !exists(r.from_id) || !exists(r.to_id)) continue;
    if (back || returned.has(String(r.from_id)) || returned.has(String(r.to_id))) insert.relations!.push(r);
  }

  const viewsHere = new Map(list(here, 'views').map((v) => [v.id, v]));
  const homes = new Set(list(here, 'views').filter((v) => v.space_id == null).map((v) => `${String(v.renderer)} ${String(v.name)}`));
  /** Views to look at for their places, with their id here. */
  const placed = new Map<Id, { id: Id; made: boolean; space: unknown; owner: unknown }>();
  for (const v of list(from, 'views')) {
    const home = v.space_id === null;
    if (!home && !inside(v)) continue;
    const is = viewsHere.get(v.id);
    if (is) {
      placed.set(v.id, { id: v.id, made: false, space: is.space_id ?? null, owner: is.owner_id ?? null });
      if (back && ['name', 'renderer', 'query', 'config'].some((c) => (v[c] ?? null) !== (is[c] ?? null))) update.views.push({ id: v.id, name: v.name, renderer: v.renderer, query: v.query, config: v.config });
      continue;
    }
    // The Home has its views already, on this account: only one of one's own comes back.
    if (home && homes.has(`${String(v.renderer)} ${String(v.name)}`)) continue;
    const id = home ? newId() : v.id;
    insert.views!.push({ ...v, id, owner_id: home ? me : null });
    placed.set(v.id, { id, made: true, space: v.space_id, owner: home ? me : null });
  }
  const items = new Map(list(here, 'view_items').map((i) => [i.id, i]));
  const spaceOf = new Map([...list(here, 'objects'), ...list(from, 'objects').filter((o) => returned.has(o.id) && !now.has(o.id))].map((o) => [o.id, o.space_id]));
  for (const i of list(from, 'view_items')) {
    if (isTreeRow(i)) {
      // Of the alvéoles chosen, like the tree itself.
      const tree = String(i.object_id);
      if (!inside(i) || !exists(tree) || i.id !== treeRowId(tree, i.id.slice(tree.length + 1))) continue;
      const is = items.get(i.id);
      if (!is && (back || returned.has(tree))) insert.view_items!.push({ ...i, space_id: spaceOf.get(tree) ?? i.space_id, owner_id: null });
      else if (is && back && is.layout !== i.layout) update.view_items.push({ id: i.id, layout: i.layout });
      continue;
    }
    const view = placed.get(String(i.view_id));
    if (!view || !(exists(i.object_id) || isShopRow(i as { object_id?: unknown }) || isVoyageRow(i))) continue;
    // One's own words on a voyage come back to oneself, whatever one is called now.
    const own = isOwnWord(i);
    if (own && i.owner_id !== backup.me) continue;
    const about = own ? wordFor(String(i.object_id), backup.me, me) : String(i.object_id);
    const id = `${view.id}.${about}`;
    const is = items.get(id);
    if (is) {
      if (back && is.layout !== i.layout) update.view_items.push({ id, layout: i.layout });
    } else if (back || view.made || returned.has(String(i.object_id))) insert.view_items!.push({ id, view_id: view.id, space_id: own ? null : view.space, owner_id: own ? me : view.owner, object_id: about, layout: i.layout });
  }

  // One writes one's own history only: the server refuses that of others.
  const told = new Set(list(here, 'activity').map((a) => a.id));
  for (const a of list(from, 'activity')) if (returned.has(String(a.object_id)) && !told.has(a.id) && (a.user_id === backup.me || a.user_id === me)) insert.activity!.push({ ...a, user_id: me });
  return { insert, update, renamed };
}

/** « il y a 3 jours », for the last backup. */
export function sinceBackup(at: string | null, now: Date): string {
  if (!at) return 'jamais';
  const days = Math.floor((now.getTime() - Date.parse(at)) / 86_400_000);
  if (!Number.isFinite(days)) return 'jamais';
  return days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : days < 60 ? `il y a ${days} jours` : `il y a ${Math.floor(days / 30)} mois`;
}
