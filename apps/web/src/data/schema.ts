import { Schema, Table, column } from '@powersync/web';

/**
 * Local SQLite schema. PowerSync adds the text `id` column itself.
 * JSON values (properties, queries…) are stored as text and parsed in rows.ts.
 * Column names match the Postgres tables (backend/supabase/schema.sql), so
 * sync needs no mapping. Some rows carry a copy of their alvéole (space_id)
 * or owner (owner_id): that is what decides who may see them once synced.
 */

const spaces = new Table({
  kind: column.text,
  name: column.text,
  icon: column.text,
  parent_id: column.text,
  created_by: column.text,
  created_at: column.text,
  updated_at: column.text,
});

const space_members = new Table(
  {
    space_id: column.text,
    user_id: column.text,
    role: column.text,
  },
  { indexes: { space: ['space_id'], user: ['user_id'] } },
);

const object_types = new Table({
  key: column.text,
  name: column.text,
  plural_name: column.text,
  icon: column.text,
  space_id: column.text,
  properties: column.text,
  renderer: column.text,
});

const objects = new Table(
  {
    space_id: column.text,
    type_id: column.text,
    title: column.text,
    properties: column.text,
    content: column.text,
    created_at: column.text,
    updated_at: column.text,
    deleted_at: column.text,
  },
  {
    indexes: { space: ['space_id'], type: ['type_id'] },
    // What they held before goes with a change: that is how two changes made apart are put together (decision 0033).
    trackPrevious: { columns: ['properties', 'content', 'updated_at'], onlyWhenChanged: true },
  },
);

const relation_types = new Table({
  key: column.text,
  label: column.text,
  inverse_label: column.text,
});

const relations = new Table(
  {
    /** Alvéole of the "from" object. */
    space_id: column.text,
    from_id: column.text,
    to_id: column.text,
    type_id: column.text,
    created_at: column.text,
  },
  { indexes: { from: ['from_id'], to: ['to_id'] } },
);

const views = new Table(
  {
    space_id: column.text,
    /** Home views (space_id null) belong to one user. */
    owner_id: column.text,
    name: column.text,
    renderer: column.text,
    query: column.text,
    config: column.text,
    position: column.integer,
  },
  { indexes: { space: ['space_id'] } },
);

const view_items = new Table(
  {
    view_id: column.text,
    /** Copied from the view. */
    space_id: column.text,
    owner_id: column.text,
    object_id: column.text,
    layout: column.text,
  },
  { indexes: { view: ['view_id'] } },
);

const activity = new Table(
  {
    space_id: column.text,
    object_id: column.text,
    user_id: column.text,
    action: column.text,
    diff: column.text,
    at: column.text,
  },
  { indexes: { object: ['object_id'] } },
);

/** Display names of the people you share an alvéole with. Row id = account id. */
const profiles = new Table({
  name: column.text,
  updated_at: column.text,
});

/** Invitations to an alvéole. The row id is the code shared in the link. */
const space_invites = new Table(
  {
    space_id: column.text,
    role: column.text,
    created_by: column.text,
    created_at: column.text,
  },
  { indexes: { space: ['space_id'] } },
);

/**
 * Changes waiting to reach GitHub (decision 0011). Local only, never synced:
 * the device that made a change is the one holding the token to send it.
 */
const github_outbox = new Table(
  {
    space_id: column.text,
    /** The issue or pull request; for a new issue, the object it comes from. */
    object_id: column.text,
    repository_id: column.text,
    /** owner/name */
    repo: column.text,
    number: column.integer,
    item_kind: column.text,
    change: column.text,
    /** The value the change replaced, to put back if it is cancelled. */
    before: column.text,
    created_at: column.text,
    error: column.text,
  },
  { localOnly: true, indexes: { object: ['object_id'] } },
);

/**
 * Conversations and diffs read from GitHub (decision 0013), kept to read again
 * at once or offline. A cache: local only, rebuilt by reading GitHub again.
 */
const github_cache = new Table({ body: column.text, at: column.text }, { localOnly: true });

/**
 * What this device has told its user (decision 0030): reminders that rang and
 * things that came out. Local only: worked out again from the objects.
 */
const notices = new Table({ object_id: column.text, kind: column.text, title: column.text, body: column.text, at: column.text, read_at: column.text }, { localOnly: true, indexes: { at: ['at'] } });

export const AppSchema = new Schema({
  spaces,
  space_members,
  object_types,
  objects,
  relation_types,
  relations,
  views,
  view_items,
  activity,
  profiles,
  space_invites,
  github_outbox,
  github_cache,
  notices,
});

export type Database = (typeof AppSchema)['types'];
export type SpaceRow = Database['spaces'];
export type ObjectTypeRow = Database['object_types'];
export type ObjectRow = Database['objects'];
export type RelationTypeRow = Database['relation_types'];
export type RelationRow = Database['relations'];
export type ViewRow = Database['views'];
export type ActivityRow = Database['activity'];
export type NoticeRow = Database['notices'];
export type OutboxRow = Database['github_outbox'];
