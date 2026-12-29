/**
 * Core entities of the Alvéa data model.
 *
 * Principle: data is independent from its representation. Every view
 * (table, kanban, canvas…) reads these same entities; no view owns a copy.
 */

export type Id = string;
/** ISO 8601 timestamp, e.g. "2026-12-20T18:30:00.000Z". */
export type Timestamp = string;

// ---------------------------------------------------------------------------
// Spaces (alvéoles) — the permission boundary
// ---------------------------------------------------------------------------

export type SpaceKind = 'personal' | 'group';

export interface Space {
  id: Id;
  kind: SpaceKind;
  name: string;
  /** Short glyph shown in the hexagon (one or two characters). */
  icon: string | null;
  parentId: Id | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type Role = 'owner' | 'editor' | 'viewer';

export interface SpaceMember {
  id: Id;
  spaceId: Id;
  userId: Id;
  role: Role;
}

// ---------------------------------------------------------------------------
// Object types — types are data, adding one needs no migration
// ---------------------------------------------------------------------------

export type PropertyKind =
  | 'text'
  | 'number'
  | 'checkbox'
  | 'date'
  | 'select'
  | 'multiSelect'
  | 'url'
  | 'rating'
  /** Where it is (decision 0060): a name and a point of the map, as one text (`where.ts`). */
  | 'place';

/** Semantic colour of a select option; the UI maps it to a theme token. */
export type OptionTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

export interface SelectOption {
  value: string;
  label: string;
  tone?: OptionTone;
}

export interface PropertyDef {
  key: string;
  label: string;
  kind: PropertyKind;
  /** For select / multiSelect. */
  options?: SelectOption[];
  /** For rating: maximum value (default 5). For number: optional bounds. */
  min?: number;
  max?: number;
  /**
   * Set when the value is a copy of an outside service's data (GitHub…):
   * read-only in the app, rewritten by each import. Kept in properties so
   * views can filter, sort and group on it like on anything else.
   */
  source?: 'github' | 'file' | 'steam' | 'catalog' | 'google';
  /** Text on several lines. */
  multiline?: boolean;
  /** How a number reads: "2,4 Mo", "12 h". */
  unit?: 'bytes' | 'minutes';
  /** Written after a number: "€", "PV". */
  suffix?: string;
  /** Kept for the app itself: never a column, a filter or a line in the panel. */
  hidden?: boolean;
  /** The date and the place every type has without asking for them (decisions 0029, 0060): a column only for those who choose them. */
  implied?: boolean;
  /** Removed from its type by someone. The objects keep their values, for when it comes back. */
  archived?: boolean;
  /** The `object_types` row it is written in, when an alvéole made it. Worked out by `typesIn`, never stored. */
  owner?: Id;
}

/** Which specialised editor opens the object. */
export type ObjectRenderer = 'default' | 'document' | 'design' | 'model3d' | 'diagram' | 'family_tree' | 'sheet';

export interface ObjectType {
  id: Id;
  key: string;
  name: string;
  /** Plural label used in view titles ("Tâches"). */
  pluralName: string;
  /** Lucide icon name. */
  icon: string;
  /** null = available in every space. */
  spaceId: Id | null;
  properties: PropertyDef[];
  renderer: ObjectRenderer;
  /** Chosen for a type of one's own; the built-in ones have theirs in the themes. */
  color?: string;
  /** Set on an extension: the built-in type this row adds properties to (decision 0026). */
  extends?: Id;
  /** The properties that were removed, to read the history and bring them back. */
  archived?: PropertyDef[];
}

// ---------------------------------------------------------------------------
// Objects
// ---------------------------------------------------------------------------

export type PropertyValue = string | number | boolean | string[] | null;
export type PropertyValues = Record<string, PropertyValue>;

export interface AlvObject {
  id: Id;
  /** Home space: decides who can see the object. */
  spaceId: Id;
  typeId: Id;
  title: string;
  /** Values the user typed, plus read-only copies of outside data (properties with a `source`). */
  properties: PropertyValues;
  /** Rich body (block editor document), null when the type has none. */
  content: unknown;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** Soft delete: needed for the trash and for sync. */
  deletedAt: Timestamp | null;
}

// ---------------------------------------------------------------------------
// Relations — first-class, directed
// ---------------------------------------------------------------------------

export interface RelationType {
  id: Id;
  key: string;
  /** Read from the source: "Task implements Feature". */
  label: string;
  /** Read from the target: "Feature implemented by Task". */
  inverseLabel: string;
}

export interface Relation {
  id: Id;
  fromId: Id;
  toId: Id;
  typeId: Id;
  createdAt: Timestamp;
}

// ---------------------------------------------------------------------------
// Views — a projection of the data, never a copy
// ---------------------------------------------------------------------------

export type ViewRenderer = 'table' | 'list' | 'kanban' | 'canvas' | 'graph' | 'dashboard' | 'gallery' | 'calendar' | 'timeline' | 'map' | 'pages' | 'notebook' | 'menu';

export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'in'
  | 'contains'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'gt'
  | 'lt'
  /** Of a date, without saying which: late, today, in the week, later (decision 0053). */
  | 'when';

export interface Filter {
  /** "title" or a property key. */
  field: string;
  op: FilterOperator;
  value?: PropertyValue;
}

export interface Sort {
  field: string;
  direction: 'asc' | 'desc';
}

export interface ViewQuery {
  /** Only what belongs to this object, all the way down: an alvéole, a page. */
  within?: Id;
  /** Restrict to these object types (keys). Empty or missing = all types. */
  typeKeys?: string[];
  filters?: Filter[];
  sort?: Sort[];
  /** Worked out by `seeThrough`, never stored: all kinds of things together, so what an agenda brings by the hundred stays out (decision 0046). */
  mixed?: boolean;
}

export interface ViewConfig {
  /** Calendar: keys of the dates it shows. Missing = all of them. */
  dates?: string[];
  /** Kanban: property used for columns. Empty: no groups, chosen as such. */
  groupBy?: string;
  /** Table: visible property keys, in order. Missing = all properties of the type, or with several types those they share. */
  columns?: string[];
  /** One of the ways of looking every alvéole has (decision 0045). */
  way?: boolean;
  /** The alvéole it is a view of, when that one is in another. Missing: that of `spaceId` itself. */
  place?: Id;
  /** Among the tabs because one put it there, or not because one took it away. Missing: as what is there decides (decision 0049). */
  tab?: boolean;
  /** Canvas: laid out by the app when it was first looked at, and nothing moved since. */
  auto?: boolean;
  /** What the alvéole is for, when one said so (decision 0052, forms.ts). Kept with the way that shows everything. */
  form?: string;
  /** Map (decision 0060): the points joined in the order of time, and the places of the family trees under them. */
  map?: { route?: boolean; trees?: boolean };
  /** Frise: its tracks, when they are not all shown one under the other as they come (decision 0056). */
  tracks?: TrackSettings;
}
/** By alvéole: its id, or `HERE` for what is in the alvéole itself (tracks.ts). */
export interface TrackSettings {
  /** From the top. Those that are not in it come after. */
  order?: string[];
  folded?: string[];
  hidden?: string[];
  /** All on one track. */
  together?: boolean;
}

export interface ViewDef {
  id: Id;
  /** null = a view of the root space (Home), spanning every accessible space. */
  spaceId: Id | null;
  name: string;
  renderer: ViewRenderer;
  query: ViewQuery;
  config: ViewConfig;
  /** Order among the views of the same space. */
  position: number;
  /** Canvas: where things are until they are placed in this one. Never stored. */
  placedIn?: Id;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export type ActivityAction = 'create' | 'update' | 'delete' | 'restore' | 'relate' | 'unrelate';

export interface Activity {
  id: Id;
  objectId: Id;
  userId: Id;
  action: ActivityAction;
  /** What changed: field → [before, after]. */
  diff: Record<string, [unknown, unknown]>;
  at: Timestamp;
}
