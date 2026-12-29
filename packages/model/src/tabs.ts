/**
 * Which ways of looking are in the bar of an alvéole, and the one it opens on
 * (decision 0049). They follow from what is in it, each time it is drawn. The
 * others that would show something are one click away; a way with nothing to
 * show is not offered. Only what one added or took away is stored. Pure.
 */
import { PLACE_TYPE } from './base-types';
import { dateFields } from './calendar';
import { fileKind } from './files';
import { coverOf } from './media';
import { isPlace } from './places';
import type { PageBlock } from './templates';
import { TREE_TYPE } from './trees';
import type { AlvObject, Id, ObjectType, ViewDef, ViewRenderer } from './types';
import { isPlainWay, type Kind } from './ways';
import { lastDay } from './when';
import { whereIs } from './where';

/** What is in an alvéole, as far as its tabs go. */
export interface Holds {
  kinds: readonly Kind[];
  /** There are alvéoles in it, a repository or a family tree included. */
  cells: boolean;
  /** These are what one comes for. A repository alone is not: its issues are seen from here. */
  through: boolean;
  /** Something has a date a calendar shows. */
  dated: boolean;
  /** Something is on the map (decision 0060). */
  located?: boolean;
  /** How many have a picture. */
  pictures: number;
  /** Of these, files: one keeps photos as covers, and papers as lines. */
  photos: number;
  /** A page of a notebook reads like a recipe: one can plan meals with it (decision 0057). */
  recipes?: boolean;
}

/** At a glance, a page that asks for things to cook: reading them well is for the menu (recipes.ts). */
const COOKED = /\d\s*(?:g|gr|kg|cl|dl|ml|l|personnes?|parts?)(?![\p{L}\p{N}])|\bc(?:\.|uill\S*) ?à ?(?:s|c)|\bpincée/iu;
const glanced = new WeakMap<object, boolean>();
function looksCooked({ content }: AlvObject): boolean {
  if (!Array.isArray(content)) return false;
  let seen = glanced.get(content);
  if (seen === undefined) glanced.set(content, (seen = content.some((b: PageBlock) => (b.type === 'sheet:checklist' || b.type === 'sheet:shape' || b.type === 'sheet:text') && COOKED.test(JSON.stringify([b.content, b.children ?? []])))));
  return seen;
}

const DRAWN = new Set(['media_item', 'video', 'design', 'model3d']);

export function holdsIn(objects: readonly AlvObject[], kinds: readonly Kind[], typeOf: (o: AlvObject) => ObjectType | undefined, { today, home = false }: { today: string; /** The Home and its doors: there are only alvéoles there. */ home?: boolean }): Holds {
  let dated = false;
  let located = false;
  let pictures = 0;
  let photos = 0;
  let recipes = false;
  for (const o of objects) {
    const type = typeOf(o);
    if (!type) continue;
    // Every film came out one day: only what is still to come makes a calendar.
    dated ||= dateFields(type).some((d) => {
      const value = o.properties[d.key];
      return typeof value === 'string' && value !== '' && (d.source !== 'catalog' || (lastDay(value) ?? '') >= today);
    });
    located ||= Boolean(whereIs(o)?.at);
    const photo = type.key === 'file' && fileKind(o.title, typeof o.properties.mime === 'string' ? o.properties.mime : '') === 'image';
    if (type.key === 'sheet') recipes ||= looksCooked(o);
    if (photo) photos++;
    if (photo || DRAWN.has(type.key) || coverOf(o)) pictures++;
  }
  const trees = objects.some((o) => o.typeId === TREE_TYPE);
  return { kinds, cells: home || trees || objects.some(isPlace), through: home || trees || objects.some((o) => isPlace(o) && o.typeId === PLACE_TYPE), dated, pictures, photos, ...(located ? { located } : {}), ...(recipes ? { recipes } : {}) };
}

/** How one looks at things of a kind, when there is nothing else. */
const OF_KIND: Record<string, ViewRenderer> = {
  sheet: 'notebook',
  document: 'pages',
  decision: 'pages',
  diagram: 'pages',
  media_item: 'gallery',
  video: 'gallery',
  design: 'gallery',
  model3d: 'gallery',
  note: 'canvas',
  drawing: 'canvas',
  event: 'calendar',
  meal: 'menu',
  // Its issues.
  repository: 'kanban',
};
const chooses = (type: ObjectType) => type.properties.some((d) => d.kind === 'select' && !d.hidden);
/** A type one made: rows, and columns of one's own. */
const isOwn = (type: ObjectType) => type.spaceId !== null && !type.extends;

function wayOf({ type }: Kind, { kinds, photos }: Holds): ViewRenderer {
  const known = OF_KIND[type.key];
  if (known) return known;
  if (type.key === 'file') return photos * 2 > (kinds.find((k) => k.type.key === 'file')?.count ?? 0) ? 'gallery' : 'list';
  if (isOwn(type)) return 'table';
  return type.properties.some((d) => (d.key === 'status' || d.key === 'state') && d.kind === 'select') ? 'kanban' : 'list';
}

/** Whether a way has something of its own to show there. */
export function fits(renderer: ViewRenderer, holds: Holds): boolean {
  if (renderer === 'list') return true;
  if (renderer === 'calendar' && holds.dated) return true;
  if (renderer === 'map' && holds.located) return true;
  if (renderer === 'gallery' && holds.pictures > 0) return true;
  if (renderer === 'kanban' && holds.kinds.some((k) => isOwn(k.type) && chooses(k.type))) return true;
  return holds.kinds.some((k) => wayOf(k, holds) === renderer);
}

/** These show anything there is; the others are empty where there is nothing of theirs. */
const SHOWS_ALL = new Set<ViewRenderer>(['list', 'timeline', 'table', 'canvas', 'graph', 'dashboard']);
/** Whether to stay in a view when going there from another alvéole (decision 0041). */
export const staysIn = (renderer: ViewRenderer, holds: Holds): boolean => SHOWS_ALL.has(renderer) || fits(renderer, holds);

/** A page holds more than a line does. */
const HEAVY = new Set<ViewRenderer>(['notebook', 'pages']);
/** There are fourteen more meals each week: they do not make a notebook a menu. */
const weightOf = (way: ViewRenderer) => (HEAVY.has(way) ? 3 : way === 'menu' ? 0.1 : 1);

/** From the one that is most about what is there. */
export function byWeight(holds: Holds): ViewRenderer[] {
  const weights = new Map<ViewRenderer, number>();
  // What an agenda brought only counts when there is nothing else.
  const mine = holds.kinds.some((k) => !k.quiet);
  for (const k of holds.kinds) {
    const way = wayOf(k, holds);
    const n = mine ? (k.quiet ? 0 : (k.own ?? k.count)) : k.count;
    weights.set(way, (weights.get(way) ?? 0) + n * weightOf(way));
  }
  return [...weights].sort((a, b) => b[1] - a[1]).map(([way]) => way);
}

export interface Tabs {
  /** The first tab, the alvéoles there are in it. */
  cells: boolean;
  /** Then these, in the order of the ways, one's own last. */
  shown: ViewDef[];
  /** The ways that are not there, and would show something: one can add them. */
  more: ViewDef[];
}

/** The first tab, in place of a view. */
export const CELLS = 'cells';
/** Nothing there yet: one chooses what to begin with. */
export const START = 'start';

/** What an alvéole is for, as far as its tabs go: the way it is looked at (decision 0052). */
interface Main {
  way?: ViewRenderer;
}
/** Shown without one having asked for it: for what is there or what it is for, or for what one set in it. */
const byItself = (v: ViewDef, holds: Holds, placed?: ReadonlySet<Id>, main?: Main): boolean => (Boolean(main?.way) && main!.way === v.renderer) || fits(v.renderer, holds) || !isPlainWay(v) || (v.renderer === 'canvas' && !v.config.auto && Boolean(placed?.has(v.id)));
const isKept = (v: ViewDef, holds: Holds, placed?: ReadonlySet<Id>, main?: Main): boolean => !v.config.way || v.renderer === 'list' || (v.config.tab ?? byItself(v, holds, placed, main));

/** Any type but these has things to put on it: a calendar to drop them on, columns to choose from. */
const NOT_DATED = new Set(['sheet', 'file', 'model3d', 'commit', 'person']);
/** What one is likely to say the place of, and what one made: a map to put them on. */
const SOMEWHERE = new Set(['event', 'file', 'document', 'note', 'task', 'link']);
/** Whether to offer a way that has no tab: it would show what is there. One made for something else would only be empty (decision 0052). */
const offers = (v: ViewDef, holds: Holds): boolean =>
  staysIn(v.renderer, holds) ||
  (v.renderer === 'menu' && Boolean(holds.recipes)) ||
  (v.renderer === 'calendar' && holds.kinds.some((k) => !NOT_DATED.has(k.type.key))) ||
  (v.renderer === 'map' && holds.kinds.some((k) => SOMEWHERE.has(k.type.key) || isOwn(k.type))) ||
  (v.renderer === 'kanban' && holds.kinds.some((k) => chooses(k.type)));

/**
 * `placed`: the canvases where there are things. `openId`: the view that is open
 * has its tab, whatever happens to what it shows. `within`: all a view shows
 * there, in the alvéoles in it too; its tabs are about its own things, the
 * other ways are offered for all.
 */
export function tabsFor(views: readonly ViewDef[], holds: Holds, placed?: ReadonlySet<Id>, openId?: Id | null, main?: Main, within: Holds = holds): Tabs {
  const kept = new Set(views.filter((v) => isKept(v, holds, placed, main)).map((v) => v.id));
  // Everything there is, as one: said to be that, or with alvéoles in it.
  const cells = holds.cells || (main !== undefined && !main.way && holds.kinds.length > 0);
  return { cells, shown: views.filter((v) => kept.has(v.id) || v.id === openId), more: views.filter((v) => !kept.has(v.id) && (offers(v, within) || v.id === openId)) };
}

/** How it opens: through its alvéoles, else in the view that is most about what is there. */
export function opensOn(views: readonly ViewDef[], holds: Holds): typeof CELLS | typeof START | Id {
  if (holds.through) return CELLS;
  if (holds.kinds.length === 0) return START;
  const way = (renderer: ViewRenderer) => views.find((v) => v.config.way && v.renderer === renderer && v.config.tab !== false);
  return (byWeight(holds).flatMap((r) => way(r) ?? [])[0] ?? views.find((v) => v.config.way && v.renderer === 'list'))?.id ?? START;
}

/** What to keep of a tab one adds or takes away: nothing when that is how it is by itself. */
export function tabOf(view: ViewDef, on: boolean, holds: Holds, placed?: ReadonlySet<Id>, main?: Main): boolean | undefined {
  return byItself(view, holds, placed, main) === on ? undefined : on;
}
