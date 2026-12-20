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
} from '@alvea/model';
import type {
  ActivityRow,
  ObjectRow,
  ObjectTypeRow,
  RelationRow,
  RelationTypeRow,
  SpaceRow,
  ViewRow,
} from './schema';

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

export const toObjectType = (r: WithId<ObjectTypeRow>): ObjectType => ({
  id: r.id,
  key: r.key ?? '',
  name: r.name ?? '',
  pluralName: r.plural_name ?? r.name ?? '',
  icon: r.icon ?? 'box',
  spaceId: r.space_id,
  properties: parseJson(r.properties, []),
  renderer: (r.renderer as ObjectRenderer) ?? 'default',
});

export const toObject = (r: WithId<ObjectRow>): AlvObject => ({
  id: r.id,
  spaceId: r.space_id ?? '',
  typeId: r.type_id ?? '',
  title: r.title ?? '',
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

export const toView = (r: WithId<ViewRow>): ViewDef => ({
  id: r.id,
  spaceId: r.space_id,
  name: r.name ?? '',
  renderer: (r.renderer as ViewRenderer) ?? 'table',
  query: parseJson(r.query, {}),
  config: parseJson(r.config, {}),
  position: r.position ?? 0,
});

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
