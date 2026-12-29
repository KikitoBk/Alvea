/**
 * Ways of looking at an alvéole (decision 0045). Every alvéole has the same
 * ones, in the same order, wherever it is: what differs is what is in it, and
 * so which are in its bar (tabs.ts). They are not stored until one is set, or
 * things are placed in it. Pure.
 */
import { isAside } from './agenda';
import { QUIET_TYPE_KEYS } from './base-types';
import { MEDIA_KINDS } from './media';
import type { AlvObject, Id, ObjectType, PropertyValues, ViewConfig, ViewDef, ViewQuery, ViewRenderer } from './types';
import { RENDERER_LABELS } from './views';

export const WAYS: readonly ViewRenderer[] = ['notebook', 'pages', 'menu', 'gallery', 'kanban', 'list', 'calendar', 'timeline', 'map', 'table', 'canvas', 'graph', 'dashboard'];

const wayConfig = (renderer: ViewRenderer, placeId: Id | null): ViewConfig => ({ way: true, ...(placeId ? { place: placeId } : {}), ...(renderer === 'dashboard' ? { groupBy: 'status' } : {}) });

/** What a way was called when each alvéole was given nine views of its own at birth: it is the same one, with what was placed in it. */
const OLD_NAMES: Partial<Record<ViewRenderer, readonly string[]>> = {
  list: ['Liste'],
  table: ['Tous les objets'],
  kanban: ['Tableau', 'Tableau global'],
  calendar: ['Calendrier', 'Calendrier global'],
  canvas: ['Canvas', 'Canvas global'],
  graph: ['Graphe', 'Graphe global'],
  pages: ['Pages', 'Toutes les pages'],
  dashboard: ['Bilan', 'Bilan global'],
  gallery: ['Tout'],
};

const media = (kinds: string[]): ViewQuery => ({ typeKeys: ['media_item'], filters: [{ field: 'media_kind', op: 'in', value: kinds }], sort: [{ field: 'updatedAt', direction: 'desc' }] });
type Given = Pick<ViewDef, 'name' | 'renderer' | 'query' | 'config'>;
/** The views given at birth, as they were written then. Untouched, they say nothing a way and a kind do not. */
const GIVEN: readonly Given[] = [
  { name: 'Tâches', renderer: 'table', query: { typeKeys: ['task'] }, config: {} },
  { name: 'Tableau', renderer: 'kanban', query: { typeKeys: ['task'] }, config: { groupBy: 'status' } },
  { name: 'Liste', renderer: 'list', query: {}, config: { groupBy: 'status' } },
  { name: 'Bilan', renderer: 'dashboard', query: {}, config: { groupBy: 'status' } },
  { name: 'Tous les objets', renderer: 'table', query: {}, config: { columns: ['status'] } },
  { name: 'Toutes les tâches', renderer: 'table', query: { typeKeys: ['task'], sort: [{ field: 'status', direction: 'asc' }] }, config: {} },
  { name: 'Tableau global', renderer: 'kanban', query: { typeKeys: ['task'] }, config: { groupBy: 'status' } },
  { name: 'Bilan global', renderer: 'dashboard', query: {}, config: { groupBy: 'status' } },
  { name: 'Tout', renderer: 'gallery', query: { typeKeys: ['media_item', 'video'], sort: [{ field: 'updatedAt', direction: 'desc' }] }, config: {} },
  { name: 'Jeux', renderer: 'gallery', query: media(['game']), config: { groupBy: 'status' } },
  { name: 'Films et séries', renderer: 'gallery', query: media(['movie', 'series']), config: { groupBy: 'status' } },
  { name: 'Animes et mangas', renderer: 'gallery', query: media(['anime', 'manga']), config: { groupBy: 'status' } },
  { name: 'Livres', renderer: 'gallery', query: media(['book']), config: { groupBy: 'status' } },
  { name: 'Vidéos', renderer: 'gallery', query: { typeKeys: ['video'], sort: [{ field: 'createdAt', direction: 'desc' }] }, config: { groupBy: 'status' } },
  { name: 'Liens', renderer: 'list', query: { typeKeys: ['link'], sort: [{ field: 'important', direction: 'desc' }, { field: 'title', direction: 'asc' }] }, config: { columns: ['important', 'site', 'tags'] } },
  { name: 'Sorties', renderer: 'calendar', query: { typeKeys: ['media_item'] }, config: { dates: ['release'] } },
  // Its lists are alvéoles, read as such.
  { name: 'Listes', renderer: 'gallery', query: { typeKeys: ['project'], sort: [{ field: 'title', direction: 'asc' }] }, config: {} },
];
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};
const untouched = (v: ViewDef) => !v.config.way && GIVEN.some((g) => g.name === v.name && g.renderer === v.renderer && same(g.query, v.query) && same(g.config, v.config));

/** The views one made, whatever the alvéole. */
export const isOwnView = (v: ViewDef): boolean => !v.config.way && !untouched(v) && !OLD_NAMES[v.renderer]?.includes(v.name);

export interface ViewPlace {
  /** null: the Home and its doors. */
  spaceId: Id | null;
  /** The alvéole in the alvéole. */
  placeId: Id | null;
}

/**
 * The views of an alvéole: the ways every one has, then those one made there.
 * `me`: the Home belongs to someone. `asked`: one that is wanted, from a page
 * that shows it for instance, even when it is one of those given at birth.
 */
export function viewsHere(stored: readonly ViewDef[], { spaceId, placeId }: ViewPlace, me: Id, asked?: Id): ViewDef[] {
  const mine = stored.filter((v) => v.spaceId === spaceId && (v.config.place ?? null) === placeId);
  const taken = new Set<Id>();
  // What one eats is planned in an alvéole, with those who are in it (decision 0057).
  const ways = WAYS.filter((renderer) => renderer !== 'menu' || spaceId !== null).map((renderer): ViewDef => {
    const kept = mine.find((v) => v.renderer === renderer && v.config.way) ?? mine.find((v) => v.renderer === renderer && OLD_NAMES[renderer]?.includes(v.name));
    const base = { spaceId, name: RENDERER_LABELS[renderer], renderer, position: -1 };
    if (kept) taken.add(kept.id);
    const id = kept?.id ?? `${placeId ?? spaceId ?? `home:${me}`}:${renderer}`;
    const plain = !kept || untouched(kept);
    const way: ViewDef = { ...base, id, query: plain ? {} : kept.query, config: { ...wayConfig(renderer, placeId), ...(plain ? {} : kept.config), way: true } };
    // Before each had its own, things were placed for the whole alvéole: until they are moved here, they are where they were.
    if (renderer === 'canvas' && placeId) way.placedIn = viewsHere(stored, { spaceId, placeId: null }, me).find((v) => v.renderer === 'canvas')!.id;
    return way;
  });
  return [...ways, ...mine.filter((v) => v.id === asked ? !taken.has(v.id) : isOwnView(v) && !taken.has(v.id))];
}

/** As it was before one set it. Whether it has a tab is not one of its settings, nor what the alvéole is for. */
export const plainWay = ({ renderer, config: { place, tab, auto, form } }: ViewDef): Pick<ViewDef, 'query' | 'config'> => ({
  query: {},
  config: { ...wayConfig(renderer, place ?? null), ...(tab === undefined ? {} : { tab }), ...(auto ? { auto } : {}), ...(form ? { form } : {}) },
});
export const isPlainWay = (view: ViewDef): boolean => Boolean(view.config.way) && same(plainWay(view), { query: view.query, config: view.config });

// ---------------------------------------------------------------------------
// What is in it

/** A kind of thing there is in an alvéole: games, tasks, pages… */
export interface Kind {
  key: string;
  /** "Jeux". */
  label: string;
  one: string;
  type: ObjectType;
  /** For what comes from the catalogues. */
  media?: string;
  count: number;
  /** How many are one's own, when an agenda brought the others. */
  own?: number;
  /** All of them were brought by an agenda: shown when one asks for them, or in a calendar (decision 0046). */
  quiet?: boolean;
}

/** The kind a thing is of: its type, or its category for what comes from the catalogues. */
export function kindKey(typeKey: string, properties: PropertyValues): string {
  const of = typeKey === 'media_item' && MEDIA_KINDS.find((k) => k.kind === properties.media_kind);
  return of ? `media_item:${of.kind}` : typeKey;
}

/**
 * What is there, the most common first. What is only read elsewhere (commits,
 * people, parts of a drawing) is not told, nor are the alvéoles: what they hold
 * is there already. Unless one follows them: a status, a date.
 */
export function kindsIn(objects: readonly AlvObject[], typeOf: (o: AlvObject) => ObjectType | undefined): Kind[] {
  const kinds = new Map<string, Kind>();
  const own = new Map<string, number>();
  let followed = false;
  for (const o of objects) {
    const type = typeOf(o);
    if (!type || QUIET_TYPE_KEYS.has(type.key) || type.key === 'component') continue;
    if (type.key === PLACE_KEY && [o.properties.status, o.properties.due, o.properties.date].some((x) => x != null)) followed = true;
    const of = type.key === 'media_item' ? MEDIA_KINDS.find((k) => k.kind === o.properties.media_kind) : undefined;
    const key = kindKey(type.key, o.properties);
    if (!isAside(o)) own.set(key, (own.get(key) ?? 0) + 1);
    const known = kinds.get(key);
    if (known) known.count++;
    else kinds.set(key, { key, label: of?.plural ?? (type.pluralName || type.name), one: of?.label ?? type.name, type, ...(of ? { media: of.kind } : {}), count: 1 });
  }
  if (!followed) kinds.delete(PLACE_KEY);
  const mine = (k: Kind) => own.get(k.key) ?? 0;
  return [...kinds.values()].map((k) => (!mine(k) ? { ...k, quiet: true } : mine(k) < k.count ? { ...k, own: mine(k) } : k)).sort((a, b) => mine(b) - mine(a) || b.count - a.count || a.label.localeCompare(b.label, 'fr'));
}

/** "3 alvéoles", "12 jeux", "8 éléments": what a cell says of what is in it. */
export function tellInside(places: number, kinds: readonly Kind[]): string {
  const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  if (places > 0) return count(places, 'alvéole', 'alvéoles');
  if (kinds.length === 0) return 'vide';
  // The hundreds an agenda brings are only told when there is nothing else.
  const told = kinds.some((k) => !k.quiet) ? kinds.filter((k) => !k.quiet) : kinds;
  const only = told[0]!;
  // In a notebook, a page is a page.
  const [one, many] = only.type.key === 'sheet' ? ['page', 'pages'] : [only.one.toLocaleLowerCase('fr'), only.label.toLocaleLowerCase('fr')];
  if (told.length === 1) return count(only.own ?? only.count, one, many);
  return `${told.reduce((n, k) => n + (k.own ?? k.count), 0)} éléments`;
}

const choiceOf = (type: ObjectType, wanted: string | undefined) => {
  const selects = type.properties.filter((d) => d.kind === 'select' && !d.hidden);
  return selects.find((d) => d.key === (wanted || 'status')) ?? selects.find((d) => d.key !== 'media_kind');
};
/** Ways that say what they show in columns, lines or shelves: these are about what is there. The others show everything as it is. */
const ABOUT = new Set<ViewRenderer>(['list', 'gallery', 'table', 'kanban']);
const PLACE_KEY = 'project';
/** What one adds from a view of everything: what is made here, else issues, and last what only comes from elsewhere. */
const NOT_ADDED = new Set(['repository', 'pull_request', 'file', 'model3d']);
const addedLast = (key: string) => (NOT_ADDED.has(key) ? 2 : key === 'issue' ? 1 : 0);

/** Where there is a repository there are issues, even before the first one: its columns are there to fill. */
export function withIssues(there: readonly Kind[], objects: readonly AlvObject[], issue: ObjectType | undefined): Kind[] {
  if (!issue || there.some((k) => k.key === issue.key) || !objects.some((o) => o.typeId === 'type.repository' && !o.deletedAt && o.properties.repo)) return [...there];
  return [...there, { key: issue.key, label: issue.pluralName || issue.name, one: issue.name, type: issue, count: 0 }];
}

export interface Seen {
  /** The view, about what is there. */
  view: ViewDef;
  /** The kinds one can keep to, when there is a choice. */
  kinds: Kind[];
  /** The one it keeps to. */
  kind: Kind | null;
}

/**
 * A view as it is to be drawn over what is in the alvéole: its columns, its
 * groups and what it adds follow from there. A view that chose its types is
 * left as it is.
 */
export function seeThrough(view: ViewDef, there: readonly Kind[], chosen: string | null): Seen {
  if (view.query.typeKeys?.length) return { view, kinds: [], kind: null };
  const { renderer } = view;
  // Columns are those of one kind: a game is never "to review".
  const kinds = renderer === 'kanban' ? there.filter((k) => choiceOf(k.type, view.config.groupBy)) : renderer === 'pages' || renderer === 'notebook' || renderer === 'menu' ? [] : [...there];
  const kind = kinds.find((k) => k.key === chosen) ?? (renderer === 'kanban' ? (kinds[0] ?? null) : null);
  // Everything there is, but the alvéoles themselves: their own chip shows them.
  const told = kinds.filter((k) => k.type.key !== PLACE_KEY);
  const things = told.some((k) => !k.quiet) ? told.filter((k) => !k.quiet) : told;
  const about = kind ? [kind] : !ABOUT.has(renderer) ? [] : things.length === 0 ? kinds : [...things].sort((a, b) => addedLast(a.type.key) - addedLast(b.type.key));
  if (about.length === 0) return { view, kinds: kinds.length > 1 ? kinds : [], kind };
  const typeKeys = [...new Set(about.map((k) => k.type.key))];
  const media = about.length === 1 ? about[0]!.media : undefined;
  const query: ViewQuery = { ...view.query, typeKeys, ...(!kind && kinds.length > 1 ? { mixed: true } : {}), ...(media ? { filters: [...(view.query.filters ?? []), { field: 'media_kind', op: 'eq', value: media }] } : {}) };
  const config: ViewConfig = { ...view.config };
  if (renderer === 'kanban') config.groupBy = choiceOf(about[0]!.type, config.groupBy)?.key;
  // In progress, to discover, done: how one looks at things of one kind.
  else if (config.way && config.groupBy === undefined && typeKeys.length === 1 && (renderer === 'list' || renderer === 'gallery') && about[0]!.type.properties.some((d) => d.key === 'status')) config.groupBy = 'status';
  return { view: { ...view, query, config }, kinds: kinds.length > 1 ? kinds : [], kind };
}
