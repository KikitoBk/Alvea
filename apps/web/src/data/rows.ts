import type {
  Activity,
  ActivityAction,
  AlvObject,
  ObjectRenderer,
  ObjectType,
  Relation,
  RelationType,
  Space,
  SpaceKind,
  ViewDef,
  ViewRenderer,
  GitHubChange,
  RepoRef,
} from '@alvea/model';
import type {
  ActivityRow,
  OutboxRow,
  ObjectRow,
  ObjectTypeRow,
  RelationRow,
  RelationTypeRow,
  SpaceRow,
  ViewRow,
} from './schema';
import { parseIcon, readTypeId, readTypeKeys, type ViewQuery } from '@alvea/model';

const EXTENDS = 'extends:';
/** What `renderer` holds for a row that adds properties to a built-in type. */
export const extendsRenderer = (typeId: string) => `${EXTENDS}${typeId}`;

/** Row ↔ model conversion. The only place that knows about JSON columns. */

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

type WithId<R> = R & { id: string };

export const toSpace = (r: WithId<SpaceRow>): Space => ({
  id: r.id,
  kind: (r.kind as SpaceKind) ?? 'personal',
  name: r.name ?? '',
  icon: r.icon,
  parentId: r.parent_id,
  createdAt: r.created_at ?? '',
  updatedAt: r.updated_at ?? '',
});

/**
 * A row as it is. An extension (decision 0026) has its built-in type in
 * `renderer`, as "extends:type.task": the columns already on the server are enough.
 */
export const toObjectType = (r: WithId<ObjectTypeRow>): ObjectType => {
  const extended = r.renderer?.startsWith(EXTENDS) ? readTypeId(r.renderer.slice(EXTENDS.length)) : null;
  return {
    id: r.id,
    key: r.key ?? '',
    name: r.name ?? '',
    pluralName: r.plural_name ?? r.name ?? '',
    ...parseIcon(r.icon),
    spaceId: r.space_id,
    properties: parseJson(r.properties, []),
    renderer: extended ? 'default' : ((r.renderer as ObjectRenderer) ?? 'default'),
    ...(extended ? { extends: extended } : {}),
  };
};

/**
 * The name of a meal that has none of its own is that of its recipe (decision
 * 0057), read where it is written; of one that cannot be read, the name it had.
 */
export const dish = (o = 'objects') => `CASE WHEN ${o}.type_id = 'type.meal' AND coalesce(${o}.title, '') = '' THEN coalesce(
  (SELECT r.title FROM relations l JOIN objects r ON r.id = l.to_id WHERE l.from_id = ${o}.id AND l.type_id = 'relation.cooks' AND coalesce(r.title, '') <> '' ORDER BY l.created_at LIMIT 1),
  json_extract(${o}.properties, '$.dish')) END`;

export const toObject = (r: WithId<ObjectRow> & { dish?: string | null }): AlvObject => ({
  id: r.id,
  spaceId: r.space_id ?? '',
  typeId: readTypeId(r.type_id ?? ''),
  title: r.dish || (r.title ?? ''),
  properties: parseJson(r.properties, {}),
  content: parseJson(r.content, null),
  createdAt: r.created_at ?? '',
  updatedAt: r.updated_at ?? '',
  deletedAt: r.deleted_at,
});

export const toRelationType = (r: WithId<RelationTypeRow>): RelationType => ({
  id: r.id,
  key: r.key ?? '',
  label: r.label ?? '',
  inverseLabel: r.inverse_label ?? r.label ?? '',
});

export const toRelation = (r: WithId<RelationRow>): Relation => ({
  id: r.id,
  fromId: r.from_id ?? '',
  toId: r.to_id ?? '',
  typeId: r.type_id ?? '',
  createdAt: r.created_at ?? '',
});

export const toView = (r: WithId<ViewRow>): ViewDef => {
  const query = parseJson<ViewQuery>(r.query, {});
  return {
    id: r.id,
    spaceId: r.space_id,
    name: r.name ?? '',
    renderer: (r.renderer as ViewRenderer) ?? 'table',
    query: query.typeKeys ? { ...query, typeKeys: readTypeKeys(query.typeKeys) } : query,
    config: parseJson(r.config, {}),
    position: r.position ?? 0,
  };
};

export const toActivity = (r: WithId<ActivityRow>): Activity => ({
  id: r.id,
  objectId: r.object_id ?? '',
  userId: r.user_id ?? '',
  action: (r.action as ActivityAction) ?? 'update',
  diff: parseJson(r.diff, {}),
  at: r.at ?? '',
});

/** View-owned data of one object (canvas position…). null when missing or broken. */
export function toViewLayout<T>(layout: string | null): T | null {
  return parseJson<T | null>(layout, null);
}

/** The GitHub name held by a person's properties. */
export function toGitHubName(properties: string | null): string | null {
  const { github } = parseJson<{ github?: unknown }>(properties, {});
  return typeof github === 'string' && github ? github : null;
}

/** A page read from GitHub, as kept on this device. */
export function toCached<T>(row: { body: string | null } | undefined): T | null {
  return row ? parseJson<T | null>(row.body, null) : null;
}

/** A change waiting to reach GitHub. */
export interface OutboxEntry {
  id: string;
  spaceId: string;
  objectId: string;
  repositoryId: string | null;
  repo: RepoRef;
  number: number | null;
  itemKind: 'issue' | 'pull_request';
  change: GitHubChange;
  before: unknown;
  createdAt: string;
  error: string | null;
}

export function toOutboxEntry(row: OutboxRow & { id: string }): OutboxEntry {
  const [owner = '', name = ''] = (row.repo ?? '').split('/');
  return {
    id: row.id,
    spaceId: row.space_id ?? '',
    objectId: row.object_id ?? '',
    repositoryId: row.repository_id ?? null,
    repo: { owner, name },
    number: row.number ?? null,
    itemKind: row.item_kind === 'pull_request' ? 'pull_request' : 'issue',
    change: parseJson<GitHubChange>(row.change, { kind: 'comment', body: '' }),
    before: parseJson<unknown>(row.before, null),
    createdAt: row.created_at ?? '',
    error: row.error ?? null,
  };
}
