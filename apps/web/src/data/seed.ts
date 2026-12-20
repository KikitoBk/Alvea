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
import { LOCAL_USER_ID } from './user';

/**
 * Built-in types are refreshed on every start (their ids are fixed), so a new
 * app version can add a property to "Tâche" without a migration. The starter
 * content is created only once, on an empty database.
 */
export async function seedIfEmpty(db: PowerSyncDatabase): Promise<void> {
  await db.writeTransaction(async (tx) => {
    await upsertBaseTypes(tx);
    const anySpace = await tx.getOptional('SELECT id FROM spaces LIMIT 1');
    if (!anySpace) await createStarterContent(tx);
  });
}

async function upsertBaseTypes(tx: Transaction) {
  for (const t of BASE_OBJECT_TYPES) {
    const values = [t.key, t.name, t.pluralName, t.icon, t.spaceId, JSON.stringify(t.properties), t.renderer];
    const exists = await tx.getOptional('SELECT id FROM object_types WHERE id = ?', [t.id]);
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
    const exists = await tx.getOptional('SELECT id FROM relation_types WHERE id = ?', [r.id]);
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
  { name: 'Tous les objets', renderer: 'table', query: {}, config: { columns: ['status'] } },
];

async function insertViews(tx: Transaction, spaceId: string | null, seeds: ViewSeed[]) {
  for (const [position, v] of seeds.entries()) {
    await tx.execute(
      'INSERT INTO views (id, space_id, name, renderer, query, config, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newId(), spaceId, v.name, v.renderer, JSON.stringify(v.query), JSON.stringify(v.config ?? {}), position],
    );
  }
}

async function createSpace(tx: Transaction, kind: 'personal' | 'group', name: string, icon: string, at: string) {
  const id = newId();
  await tx.execute(
    'INSERT INTO spaces (id, kind, name, icon, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
    [id, kind, name, icon, at, at],
  );
  await tx.execute('INSERT INTO space_members (id, space_id, user_id, role) VALUES (?, ?, ?, ?)', [newId(), id, LOCAL_USER_ID, 'owner']);
  await insertViews(tx, id, DEFAULT_VIEWS);
  return id;
}

async function createStarterContent(tx: Transaction) {
  const at = new Date().toISOString();

  // Home: views across every space.
  await insertViews(tx, null, [
    { name: 'Toutes les tâches', renderer: 'table', query: { typeKeys: ['task'], sort: [{ field: 'status', direction: 'asc' }] } },
    { name: 'Tableau global', renderer: 'kanban', query: { typeKeys: ['task'] }, config: { groupBy: 'status' } },
  ]);

  await createSpace(tx, 'personal', 'Personnel', 'P', at);
  const alvea = await createSpace(tx, 'group', 'Alvéa', 'A', at);

  // Staggered timestamps keep the creation order (the roadmap order) stable.
  const base = Date.parse(at);
  let tick = 0;
  const insert = async (typeKey: string, title: string, properties: Record<string, unknown> = {}) => {
    const id = newId();
    const created = new Date(base + tick++).toISOString();
    await tx.execute(
      `INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      [id, alvea, baseTypeId(typeKey), title, JSON.stringify(properties), created, created],
    );
    await tx.execute(
      'INSERT INTO activity (id, object_id, user_id, action, diff, at) VALUES (?, ?, ?, ?, ?, ?)',
      [newId(), id, LOCAL_USER_ID, 'create', JSON.stringify({ title: [null, title] }), created],
    );
    return id;
  };
  const relate = (fromId: string, toId: string, key: string) =>
    tx.execute('INSERT INTO relations (id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, ?)', [
      newId(),
      fromId,
      toId,
      baseRelationTypeId(key),
      at,
    ]);

  // The v1 roadmap of the spec, as real tasks of the Alvéa project.
  const project = await insert('project', 'Alvéa v1 — noyau complet', { status: 'active' });
  const decision = await insert('decision', 'Stack v1 : PWA + SQLite locale + Supabase/PowerSync', { status: 'accepted' });
  await relate(decision, project, 'belongs_to');

  const roadmap: Array<[string, string, string?]> = [
    ['Socle : monorepo, Supabase, connexion GitHub, base locale', 'in_progress', 'high'],
    ['Modèle : types, objets, relations, espaces, historique', 'in_progress', 'high'],
    ['Interface de base : alvéoles, Home, Ctrl+K, panneau de contexte', 'review', 'high'],
    ['Vues : table, liste, Kanban, canvas, graphe, dashboard', 'todo', 'medium'],
    ['Documentation : éditeur par blocs, pages, mentions', 'todo', 'medium'],
    ['Projets : tâches, jalons, décisions, dépendances', 'todo', 'medium'],
    ['Fichiers et 3D', 'todo', 'low'],
    ['Collections perso et intégrations médias', 'todo', 'low'],
    ['Intégration GitHub', 'todo', 'medium'],
    ['Finitions PWA : installation, hors ligne complet, mobile', 'todo', 'low'],
  ];
  let previous: string | null = null;
  for (const [title, status, priority] of roadmap) {
    const task = await insert('task', title, { status, ...(priority ? { priority } : {}) });
    await relate(task, project, 'belongs_to');
    if (previous) await relate(previous, task, 'blocks');
    previous = task;
  }
}
