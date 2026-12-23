import {
  BASE_OBJECT_TYPES,
  BASE_RELATION_TYPES,
  baseRelationTypeId,
  baseTypeId,
  newId,
  type ViewConfig,
  type ViewQuery,
  type ViewRenderer,
} from '@alvea/model';
import type { PowerSyncDatabase, Transaction } from '@powersync/web';
import { currentUserId } from './user';

/**
 * Built-in types are refreshed on every start (their ids are fixed), so a new
 * app version can add a property to "Tâche" without a migration. Signed out,
 * the starter content is created once, on an empty database.
 */
export async function seedIfEmpty(db: PowerSyncDatabase): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await upsertBaseTypes(tx);
    const anySpace = await tx.getOptional('SELECT id FROM spaces LIMIT 1');
    if (!anySpace) await createStarterContent(tx);
    else await addMissingViews(tx);
  });
}

/** Signed in, before the first sync: only the built-in types, never the demo. */
export async function refreshBuiltins(db: PowerSyncDatabase): Promise<void> {
  await db.writeTransaction((tx) => upsertBaseTypes(tx));
}

/**
 * Signed in, once the account's data has arrived: a new account gets a
 * personal alvéole and home views, an existing one only what is missing.
 * Runs after the first sync so a new device never duplicates them.
 */
export async function ensureAccountBasics(db: PowerSyncDatabase, email: string | null): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const me = currentUserId();
    const profile = await tx.getOptional('SELECT id FROM profiles WHERE id = ?', [me]);
    if (!profile) {
      await tx.execute('INSERT INTO profiles (id, name, updated_at) VALUES (?, ?, ?)', [me, nameFromEmail(email), new Date().toISOString()]);
    }
    const anySpace = await tx.getOptional('SELECT id FROM spaces LIMIT 1');
    if (!anySpace) await createSpace(tx, 'personal', 'Personnel', 'P', new Date().toISOString());
    await addMissingViews(tx);
  });
}

/**
 * Databases created by an earlier version get the views added since then.
 * A view is matched by renderer: a space that already has a graph keeps its own.
 */
/**
 * Home and every alvéole need at least one view. Views are the user's to
 * delete, rename or add, so only an empty set is refilled: never one view
 * at a time, which would bring back a view on every start (and on every
 * synced device).
 */
async function addMissingViews(tx: Transaction) {
  const spaces = await tx.getAll<{ id: string }>('SELECT id FROM spaces');
  for (const spaceId of [null, ...spaces.map((s) => s.id)]) {
    const where = spaceId === null ? 'space_id IS NULL' : 'space_id = ?';
    const any = await tx.getOptional(`SELECT id FROM views WHERE ${where} LIMIT 1`, spaceId === null ? [] : [spaceId]);
    if (!any) await insertViews(tx, spaceId, spaceId === null ? HOME_VIEWS : DEFAULT_VIEWS);
  }
}

/** "kilian.dupont@…" → "Kilian": a first name to start with, changed in the account dialog. */
function nameFromEmail(email: string | null): string {
  const local = email?.split('@')[0]?.split(/[._+-]/)[0] ?? '';
  return local ? local.charAt(0).toLocaleUpperCase('fr') + local.slice(1) : 'Moi';
}

/** Writes only what differs: once synced, every write is an upload. */
async function upsertBaseTypes(tx: Transaction) {
  for (const t of BASE_OBJECT_TYPES) {
    const values = [t.key, t.name, t.pluralName, t.icon, t.spaceId, JSON.stringify(t.properties), t.renderer];
    const exists = await tx.getOptional<Record<string, unknown>>(
      'SELECT key, name, plural_name, icon, space_id, properties, renderer FROM object_types WHERE id = ?',
      [t.id],
    );
    if (exists && Object.values(exists).every((v, i) => (v ?? null) === (values[i] ?? null))) continue;
    if (exists) {
      await tx.execute(
        'UPDATE object_types SET key = ?, name = ?, plural_name = ?, icon = ?, space_id = ?, properties = ?, renderer = ? WHERE id = ?',
        [...values, t.id],
      );
    } else {
      await tx.execute(
        'INSERT INTO object_types (key, name, plural_name, icon, space_id, properties, renderer, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [...values, t.id],
      );
    }
  }
  for (const r of BASE_RELATION_TYPES) {
    const exists = await tx.getOptional<{ key: string; label: string; inverse_label: string }>(
      'SELECT key, label, inverse_label FROM relation_types WHERE id = ?',
      [r.id],
    );
    if (exists && exists.key === r.key && exists.label === r.label && exists.inverse_label === r.inverseLabel) continue;
    if (exists) {
      await tx.execute('UPDATE relation_types SET key = ?, label = ?, inverse_label = ? WHERE id = ?', [r.key, r.label, r.inverseLabel, r.id]);
    } else {
      await tx.execute('INSERT INTO relation_types (id, key, label, inverse_label) VALUES (?, ?, ?, ?)', [r.id, r.key, r.label, r.inverseLabel]);
    }
  }
}

interface ViewSeed {
  name: string;
  renderer: ViewRenderer;
  query: ViewQuery;
  config?: ViewConfig;
}

const DEFAULT_VIEWS: ViewSeed[] = [
  { name: 'Tâches', renderer: 'table', query: { typeKeys: ['task'] } },
  { name: 'Tableau', renderer: 'kanban', query: { typeKeys: ['task'] }, config: { groupBy: 'status' } },
  { name: 'Pages', renderer: 'pages', query: {} },
  { name: 'Calendrier', renderer: 'calendar', query: {} },
  { name: 'Canvas', renderer: 'canvas', query: {} },
  { name: 'Graphe', renderer: 'graph', query: {} },
  { name: 'Liste', renderer: 'list', query: {}, config: { groupBy: 'status' } },
  { name: 'Bilan', renderer: 'dashboard', query: {}, config: { groupBy: 'status' } },
  { name: 'Tous les objets', renderer: 'table', query: {}, config: { columns: ['status'] } },
];

/** Home opens on the graph of everything: the whole environment at a glance. */
const HOME_VIEWS: ViewSeed[] = [
  { name: 'Graphe global', renderer: 'graph', query: {} },
  { name: 'Toutes les tâches', renderer: 'table', query: { typeKeys: ['task'], sort: [{ field: 'status', direction: 'asc' }] } },
  { name: 'Tableau global', renderer: 'kanban', query: { typeKeys: ['task'] }, config: { groupBy: 'status' } },
  { name: 'Toutes les pages', renderer: 'pages', query: {} },
  { name: 'Calendrier global', renderer: 'calendar', query: {} },
  { name: 'Canvas global', renderer: 'canvas', query: {} },
  { name: 'Bilan global', renderer: 'dashboard', query: {}, config: { groupBy: 'status' } },
];

/** For an alvéole about games, films, books… (decision 0018). */
const media = (kinds: string[]): ViewQuery => ({ typeKeys: ['media_item'], filters: [{ field: 'media_kind', op: 'in', value: kinds }], sort: [{ field: 'updatedAt', direction: 'desc' }] });
const LIBRARY_VIEWS: ViewSeed[] = [
  { name: 'Tout', renderer: 'gallery', query: { typeKeys: ['media_item', 'video'], sort: [{ field: 'updatedAt', direction: 'desc' }] } },
  { name: 'Jeux', renderer: 'gallery', query: media(['game']), config: { groupBy: 'status' } },
  { name: 'Films et séries', renderer: 'gallery', query: media(['movie', 'series']), config: { groupBy: 'status' } },
  { name: 'Animes et mangas', renderer: 'gallery', query: media(['anime', 'manga']), config: { groupBy: 'status' } },
  { name: 'Livres', renderer: 'gallery', query: media(['book']), config: { groupBy: 'status' } },
  { name: 'Vidéos', renderer: 'gallery', query: { typeKeys: ['video'], sort: [{ field: 'createdAt', direction: 'desc' }] }, config: { groupBy: 'status' } },
  { name: 'Liens', renderer: 'list', query: { typeKeys: ['link'], sort: [{ field: 'important', direction: 'desc' }, { field: 'title', direction: 'asc' }] }, config: { columns: ['important', 'site', 'tags'] } },
  { name: 'Sorties', renderer: 'calendar', query: { typeKeys: ['media_item'] }, config: { dates: ['release'] } },
  { name: 'Listes', renderer: 'gallery', query: { typeKeys: ['collection'], sort: [{ field: 'title', direction: 'asc' }] } },
];

/** Returns the first one's id. */
export async function insertLibraryViews(tx: Transaction, spaceId: string): Promise<string> {
  const last = await tx.getOptional<{ p: number | null }>('SELECT max(position) AS p FROM views WHERE space_id = ?', [spaceId]);
  const [first] = await insertViews(tx, spaceId, LIBRARY_VIEWS, (last?.p ?? -1) + 1);
  return first!;
}

/** Views of an alvéole belong to it; home views (no alvéole) to the current user. */
async function insertViews(tx: Transaction, spaceId: string | null, seeds: ViewSeed[], firstPosition = 0): Promise<string[]> {
  const ids = seeds.map(() => newId());
  for (const [i, v] of seeds.entries()) {
    await tx.execute(
      'INSERT INTO views (id, space_id, owner_id, name, renderer, query, config, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        ids[i]!,
        spaceId,
        spaceId === null ? currentUserId() : null,
        v.name,
        v.renderer,
        JSON.stringify(v.query),
        JSON.stringify(v.config ?? {}),
        firstPosition + i,
      ],
    );
  }
  return ids;
}

/** A new alvéole with its default views, owned by the current user. */
export async function createSpace(tx: Transaction, kind: 'personal' | 'group', name: string, icon: string, at: string, library = false) {
  const id = newId();
  await tx.execute(
    'INSERT INTO spaces (id, kind, name, icon, parent_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
    [id, kind, name, icon, currentUserId(), at, at],
  );
  await tx.execute('INSERT INTO space_members (id, space_id, user_id, role) VALUES (?, ?, ?, ?)', [newId(), id, currentUserId(), 'owner']);
  if (library) await insertLibraryViews(tx, id);
  else await insertViews(tx, id, DEFAULT_VIEWS);
  return id;
}

async function createStarterContent(tx: Transaction) {
  const at = new Date().toISOString();

  // Home: views across every space.
  await insertViews(tx, null, HOME_VIEWS);

  const personal = await createSpace(tx, 'personal', 'Personnel', 'P', at);
  const alvea = await createSpace(tx, 'group', 'Alvéa', 'A', at);

  // Staggered timestamps keep the creation order (the roadmap order) stable.
  const base = Date.parse(at);
  let tick = 0;
  const spaceOf = new Map<string, string>();
  const insert = async (typeKey: string, title: string, properties: Record<string, unknown> = {}, spaceId = alvea) => {
    const id = newId();
    const created = new Date(base + tick++).toISOString();
    await tx.execute(
      `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      [id, spaceId, baseTypeId(typeKey), title, JSON.stringify(properties), created, created],
    );
    await tx.execute(
      'INSERT INTO activity (id, space_id, object_id, user_id, action, diff, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newId(), spaceId, id, currentUserId(), 'create', JSON.stringify({ title: [null, title] }), created],
    );
    spaceOf.set(id, spaceId);
    return id;
  };
  const relate = (fromId: string, toId: string, key: string) =>
    tx.execute('INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      newId(),
      spaceOf.get(fromId) ?? null,
      fromId,
      toId,
      baseRelationTypeId(key),
      at,
    ]);

  // The v1 roadmap of the spec, as real tasks of the Alvéa project.
  const project = await insert('project', 'Projet Alvéa', { status: 'active' });
  const decision = await insert('decision', 'Stack v1 : PWA + SQLite locale + Supabase/PowerSync', { status: 'accepted' });
  await relate(decision, project, 'belongs_to');

  const spec = await insert('document', 'Spécification v2', { tags: ['spec'] });
  await relate(project, spec, 'documented_by');
  await relate(decision, spec, 'documented_by');

  const milestones = {
    v1: await insert('milestone', 'v1 — noyau complet', { status: 'in_progress' }),
    v2: await insert('milestone', 'v2 — Penpot', { status: 'todo' }),
    v3: await insert('milestone', 'v3 — collaboration', { status: 'todo' }),
  };
  for (const m of Object.values(milestones)) await relate(m, project, 'belongs_to');
  await relate(milestones.v1, milestones.v2, 'blocks');
  await relate(milestones.v2, milestones.v3, 'blocks');

  const features = {
    views: await insert('feature', 'Une donnée, plusieurs vues', { status: 'in_progress', priority: 'high' }),
    graph: await insert('feature', 'Graphe des relations', { status: 'in_progress', priority: 'high' }),
    offline: await insert('feature', 'Hors ligne et synchronisation', { status: 'todo', priority: 'high' }),
    penpot: await insert('feature', 'Mode Création UI (Penpot)', { status: 'todo', priority: 'medium' }),
    realtime: await insert('feature', 'Édition simultanée', { status: 'todo', priority: 'low' }),
  };
  for (const f of Object.values(features)) await relate(f, spec, 'documented_by');
  await relate(features.penpot, milestones.v2, 'belongs_to');
  await relate(features.realtime, milestones.v3, 'belongs_to');
  await relate(features.offline, decision, 'uses');

  // The v1 roadmap of the spec, as real tasks of the Alvéa project.
  const roadmap: Array<[string, string, string, keyof typeof features | null]> = [
    ['Socle : monorepo, Supabase, connexion GitHub, base locale', 'in_progress', 'high', 'offline'],
    ['Modèle : types, objets, relations, espaces, historique', 'in_progress', 'high', 'views'],
    ['Interface de base : alvéoles, Home, Ctrl+K, panneau de contexte', 'review', 'high', 'views'],
    ['Vues : table, liste, Kanban, canvas, graphe, dashboard', 'in_progress', 'high', 'graph'],
    ['Documentation : éditeur par blocs, pages, mentions', 'todo', 'medium', null],
    ['Projets : tâches, jalons, décisions, dépendances', 'todo', 'medium', null],
    ['Fichiers et 3D', 'todo', 'low', null],
    ['Collections perso et intégrations médias', 'todo', 'low', null],
    ['Intégration GitHub', 'todo', 'medium', null],
    ['Finitions PWA : installation, hors ligne complet, mobile', 'todo', 'low', 'offline'],
  ];
  let previous: string | null = null;
  for (const [title, status, priority, feature] of roadmap) {
    const task = await insert('task', title, { status, priority });
    await relate(task, milestones.v1, 'belongs_to');
    if (feature) await relate(task, features[feature], 'implements');
    if (previous) await relate(previous, task, 'blocks');
    previous = task;
  }

  // Personal space: a few objects, one of them linked across spaces.
  const ideas = await insert('document', 'Idées pour Alvéa', {}, personal);
  await relate(ideas, project, 'linked_to');
  const games = await insert('collection', 'Jeux vidéo', {}, personal);
  const reading = await insert('collection', 'Lectures', {}, personal);
  const errands = await insert('task', 'Trier les notes de la semaine', { status: 'todo', priority: 'low' }, personal);
  await relate(errands, ideas, 'uses');
  await relate(games, reading, 'linked_to');
}
