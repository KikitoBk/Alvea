import { QUIET_TYPE_KEYS, readTypeKeys } from './base-types';
import { pageExcerpt } from './document';
import { SHEET_TYPE } from './sheets';
import { pageBlocks } from './templates';
import type { AlvObject, Id, Relation, ViewDef, ViewQuery, ViewRenderer } from './types';

/**
 * Pages in pages (decision 0036). A sub-page is an object like any other, that
 * belongs to the page it is in: the tree is read from the relations, there is
 * no second one kept beside. Where it stands in the text of its parent is a
 * block that points to it; without one, it is listed under the text.
 */

const HOLDS = 'relation.belongs_to';
/** Written on their own page: pages from the start, even empty. */
const WRITTEN = new Set(['type.document', 'type.decision', 'type.diagram']);

export const isWritten = (o: Pick<AlvObject, 'typeId'>): boolean => WRITTEN.has(o.typeId);

/** What has its place in a tree of pages. What GitHub writes is read elsewhere, and a notebook has a view of its own (decision 0048). */
export const isPage = (o: AlvObject): boolean => !o.deletedAt && o.typeId !== SHEET_TYPE && (isWritten(o) || (!/^github:/.test(o.id) && !QUIET_TYPE_KEYS.has(o.typeId.replace(/^type\./, '')) && Array.isArray(o.content) && pageExcerpt(o.content, () => 'x', 2) !== ''));

type Link = Pick<Relation, 'fromId' | 'toId' | 'typeId' | 'createdAt'>;
type Known = ReadonlyMap<Id, Pick<AlvObject, 'id' | 'typeId' | 'deletedAt'>>;

/**
 * The one place of each object: a document can be of a project and in a page,
 * and is shown once. A page comes before anything else, then the oldest link.
 */
export function parentsOf(objects: Known, relations: readonly Link[]): Map<Id, Id> {
  const best = new Map<Id, Link>();
  const rank = (r: Link) => (isWritten(objects.get(r.toId)!) ? 0 : 1);
  for (const r of relations) {
    if (r.typeId !== HOLDS || r.fromId === r.toId || !objects.has(r.fromId) || !objects.has(r.toId)) continue;
    const known = best.get(r.fromId);
    if (!known || rank(r) < rank(known) || (rank(r) === rank(known) && (r.createdAt < known.createdAt || (r.createdAt === known.createdAt && r.toId < known.toId)))) best.set(r.fromId, r);
  }
  const parents = new Map([...best].map(([id, r]) => [id, r.toId]));
  // Two devices can each put one page in the other: the circle opens at the same place for all.
  for (const id of [...parents.keys()].sort()) {
    const seen = new Set<Id>([id]);
    for (let at = parents.get(id); at !== undefined; at = parents.get(at)) {
      if (at === id) {
        parents.delete(id);
        break;
      }
      if (seen.has(at)) break;
      seen.add(at);
    }
  }
  return parents;
}

/** From the outermost to the parent. */
export function ancestorsOf(id: Id, parents: ReadonlyMap<Id, Id>): Id[] {
  const out: Id[] = [];
  for (let at = parents.get(id); at !== undefined && !out.includes(at); at = parents.get(at)) out.unshift(at);
  return out;
}

/** Everything under it, nearest first. */
export function under(id: Id, parents: ReadonlyMap<Id, Id>): Id[] {
  const children = new Map<Id, Id[]>();
  for (const [child, parent] of parents) children.set(parent, [...(children.get(parent) ?? []), child]);
  const out: Id[] = [];
  const queue = [id];
  for (const at of queue)
    for (const child of children.get(at) ?? [])
      if (child !== id && !out.includes(child)) {
        out.push(child);
        queue.push(child);
      }
  return out;
}

/** The written pages under a written page: what goes to the trash with it, and comes back with it. */
export function subpagesUnder(id: Id, objects: Known, relations: readonly Link[]): Id[] {
  const start = objects.get(id);
  if (!start || !isWritten(start)) return [];
  const written = new Map([...objects].filter(([, o]) => isWritten(o)));
  return under(id, parentsOf(written, relations));
}

export interface PageNode {
  object: AlvObject;
  children: PageNode[];
}

/** Sub-pages in the order the text of their parent gives them, then by title. */
export function sortPages(pages: readonly AlvObject[], parent: AlvObject | null): AlvObject[] {
  const placed = parent ? pagesIn(parent.content) : [];
  const at = (o: AlvObject) => {
    const i = placed.indexOf(o.id);
    return i < 0 ? placed.length : i;
  };
  // One without a title is being written: last, where it was just added.
  return [...pages].sort((a, b) => at(a) - at(b) || Number(!a.title) - Number(!b.title) || a.title.localeCompare(b.title, 'fr', { numeric: true, sensitivity: 'base' }) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** The pages among `objects`, and what holds them (a project), as a tree. */
export function pageTree(objects: readonly AlvObject[], relations: readonly Link[], wanted: (o: AlvObject) => boolean = isPage): PageNode[] {
  const index = new Map(objects.filter((o) => !o.deletedAt).map((o) => [o.id, o]));
  const parents = parentsOf(index, relations);
  const shown = new Set<Id>();
  for (const o of index.values())
    if (isPage(o) && wanted(o)) {
      shown.add(o.id);
      for (const a of ancestorsOf(o.id, parents)) shown.add(a);
    }
  const children = new Map<Id | null, AlvObject[]>();
  for (const id of shown) {
    const parent = parents.get(id) ?? null;
    children.set(parent, [...(children.get(parent) ?? []), index.get(id)!]);
  }
  const nodes = (parent: AlvObject | null): PageNode[] => sortPages(children.get(parent?.id ?? null) ?? [], parent).map((object) => ({ object, children: nodes(object) }));
  return nodes(null);
}

/** Whether a page can go in another: not in itself, nor in what it holds. */
export const canHold = (parentId: Id, id: Id, parents: ReadonlyMap<Id, Id>): boolean => parentId !== id && !ancestorsOf(parentId, parents).includes(id);

// ---------------------------------------------------------------------------
// Blocks of a page that show something else

/** A block that points to a sub-page. */
export const SUBPAGE = 'subpage';
/** A block that is a view: a table, a board, a calendar in the text. */
export const PAGE_VIEW = 'dataview';

function* blocksIn(content: unknown): Generator<{ type: string; props?: Record<string, unknown> }> {
  for (const b of pageBlocks(content)) {
    yield b;
    if (b.children?.length) yield* blocksIn(b.children);
  }
}

/** The sub-pages placed in a text, in order. */
export function pagesIn(content: unknown): Id[] {
  const out: Id[] = [];
  for (const b of blocksIn(content)) if (b.type === SUBPAGE && typeof b.props?.page === 'string' && b.props.page && !out.includes(b.props.page)) out.push(b.props.page);
  return out;
}

/**
 * In a view written in a page: what is in that page. A word rather than an id,
 * so that a page made from another (a template, a copy) shows its own things.
 */
export const THIS_PAGE = '@page';

/** The ways of looking that fit in a text. Canvas, graph and timeline need the whole screen. */
export const PAGE_RENDERERS: readonly ViewRenderer[] = ['table', 'list', 'kanban', 'calendar', 'gallery', 'dashboard'];

export type PageViewDef = Pick<ViewDef, 'name' | 'renderer' | 'query' | 'config'>;

/** What a page writes for a new one: the things of this page, to begin with. */
export function newPageView(renderer: ViewRenderer): PageViewDef {
  const query: ViewQuery = { within: THIS_PAGE };
  if (renderer === 'gallery') query.typeKeys = ['media_item'];
  else if (renderer !== 'calendar') query.typeKeys = ['task'];
  return {
    name: '',
    renderer,
    query,
    config: renderer === 'table' || renderer === 'list' ? { columns: ['status', 'due'] } : renderer === 'kanban' || renderer === 'dashboard' ? { groupBy: 'status' } : {},
  };
}

/** Reads one back. Null when it is not one: a page can come from anywhere. */
export function readPageView(json: unknown): PageViewDef | null {
  if (typeof json !== 'string' || !json) return null;
  try {
    const d = JSON.parse(json) as Partial<PageViewDef> | null;
    if (!d || typeof d !== 'object' || !PAGE_RENDERERS.includes(d.renderer as ViewRenderer)) return null;
    const query = d.query && typeof d.query === 'object' && !Array.isArray(d.query) ? d.query : {};
    const config = d.config && typeof d.config === 'object' && !Array.isArray(d.config) ? d.config : {};
    return {
      name: typeof d.name === 'string' ? d.name : '',
      renderer: d.renderer!,
      query: { ...query, typeKeys: query.typeKeys ? readTypeKeys(strings(query.typeKeys) ?? []) : undefined, filters: Array.isArray(query.filters) ? query.filters.filter((f) => f && typeof f.field === 'string' && typeof f.op === 'string') : undefined, sort: Array.isArray(query.sort) ? query.sort.filter((s) => s && typeof s.field === 'string') : undefined },
      config: { ...config, columns: strings(config.columns), dates: strings(config.dates) },
    };
  } catch {
    return null;
  }
}
const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);

/** The view itself, for the page it is in. */
export const pageViewOf = (def: PageViewDef, blockId: string, page: Pick<AlvObject, 'id' | 'spaceId'>): ViewDef => ({
  ...def,
  id: `${page.id}#${blockId}`,
  spaceId: page.spaceId,
  query: { ...def.query, within: def.query.within === THIS_PAGE ? page.id : def.query.within },
  position: 0,
});
