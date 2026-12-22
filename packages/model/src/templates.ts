/**
 * Templates (decision 0025): a page can follow another one, its template. It
 * holds all its blocks, so it reads and works without the template; beside them
 * it notes, for each block that came from the template, what that block was when
 * it was last taken. Comparing the three says what to do with a change:
 *
 * - the page left the block as it came: it takes the template's new version;
 * - the page rewrote it: the page's version stays, and the difference is shown;
 * - the page removed it: it stays removed;
 * - the page wrote something else around it: that never moves out of its section.
 *
 * Pure and repeatable: applied twice, or on two devices, the result is the same.
 */
import type { Id } from './types';

export interface PageBlock {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: PageBlock[];
}

export interface TemplateLink {
  /** The template: an object with a page. */
  id: Id;
  /** Blocks taken from it, in its order: id, and fingerprint when taken. */
  base: Array<[string, string]>;
}

/** A page and the template it follows. */
export interface FollowingPage {
  blocks: PageBlock[];
  template: TemplateLink;
}

/**
 * In `content` the link is a key of the first block, one the editor does not
 * look at. The page and what it took from its template thus travel as one, and
 * a version of the app that knows nothing of templates still reads and saves
 * the page: at worst it stops following.
 */
type Carrier = PageBlock & { template?: TemplateLink; shared?: SharedState };

/**
 * What lets two versions of a page be put together letter by letter (decision
 * 0033): the Yjs state it was written with, carried like the link above.
 * `print` says which blocks that state is about: when something wrote the page
 * without it, they no longer agree.
 */
export interface SharedState {
  state: string;
  print: string;
}

/** The blocks of a page, whether or not it follows a template. */
export function pageBlocks(content: unknown): PageBlock[] {
  if (!Array.isArray(content)) return [];
  const blocks = content as Carrier[];
  if (!blocks[0]?.template && !blocks[0]?.shared) return blocks;
  const { template: _, shared: __, ...first } = blocks[0];
  return [first, ...blocks.slice(1)];
}

export function templateLink(content: unknown): TemplateLink | null {
  const link = Array.isArray(content) ? (content as Carrier[])[0]?.template : undefined;
  return link && typeof link.id === 'string' && Array.isArray(link.base) ? { id: link.id, base: link.base } : null;
}

export function sharedState(content: unknown): SharedState | null {
  const shared = Array.isArray(content) ? (content as Carrier[])[0]?.shared : undefined;
  return shared && typeof shared.state === 'string' && typeof shared.print === 'string' ? { state: shared.state, print: shared.print } : null;
}

/** The mark of a whole page, to know whether its state is still about it. */
export const pagePrint = (blocks: readonly PageBlock[]): string => fingerprint({ id: '', type: 'page', children: blocks.map((b) => ({ ...b, mark: b.id }) as PageBlock) } as PageBlock);

export function followingPage(content: unknown): FollowingPage | null {
  const template = templateLink(content);
  return template && { blocks: pageBlocks(content), template };
}

/** `content` for blocks, with or without a template to follow. */
export function pageContent(blocks: unknown, link: TemplateLink | null, shared: SharedState | null = null): unknown {
  if (!link && !shared) return blocks;
  const [first = { id: 'start', type: 'paragraph', content: [], children: [] }, ...rest] = Array.isArray(blocks) ? (blocks as PageBlock[]) : [];
  return [{ ...first, ...(link ? { template: link } : {}), ...(shared ? { shared } : {}) }, ...rest];
}

// ---------------------------------------------------------------------------
// Comparing blocks

/** What the editor writes for "nothing special", and may or may not write. */
const PLAIN = new Set<unknown>(['default', 'left', '', false, undefined, null]);

function canonical(node: unknown): unknown {
  if (Array.isArray(node)) {
    const out: unknown[] = [];
    for (const item of node.map(canonical)) {
      const last = out.at(-1) as Record<string, unknown> | undefined;
      const now = item as Record<string, unknown> | null;
      // "Bon" + "jour" in the same style is "Bonjour".
      if (now?.type === 'text' && last?.type === 'text' && JSON.stringify(now.styles) === JSON.stringify(last.styles)) last.text = `${String(last.text)}${String(now.text)}`;
      else if (!(now?.type === 'text' && now.text === '')) out.push(item);
    }
    return out;
  }
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(node).sort()) {
    const value = (node as Record<string, unknown>)[key];
    if (key === 'id' && typeof (node as Record<string, unknown>).type === 'string' && (node as Record<string, unknown>).type !== 'mention') continue;
    if (PLAIN.has(value) && key !== 'text') continue;
    const clean = canonical(value);
    if (clean && typeof clean === 'object' && Object.keys(clean).length === 0 && key !== 'styles') continue;
    out[key] = clean;
  }
  return out;
}

/** Short, and the same for two blocks that read the same. */
export function fingerprint(block: PageBlock): string {
  const text = JSON.stringify(canonical(block));
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function blockText(block: PageBlock): string {
  const parts: string[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    else if (n.type === 'mention') parts.push(`@${String((n.props as Record<string, unknown> | undefined)?.title ?? '')}`);
    else for (const key of ['content', 'rows', 'cells', 'children']) if (n[key]) (visit(n[key]), parts.push(' '));
  };
  visit([block]);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

const isHeading = (b: PageBlock) => b.type === 'heading';
const isBlank = (b: PageBlock) => b.type === 'paragraph' && blockText(b) === '' && !b.children?.length;

/** The template as it is followed: the empty lines an editor leaves at the end are not part of it. */
function templateBlocks(content: unknown): PageBlock[] {
  const blocks = pageBlocks(content);
  let end = blocks.length;
  while (end > 0 && isBlank(blocks[end - 1]!)) end--;
  return blocks.slice(0, end);
}

// ---------------------------------------------------------------------------
// Following

/** A block of the template in the page, and what the page wrote after it. */
interface Chunk {
  block: PageBlock;
  own: PageBlock[];
}

/**
 * Brings to a page what changed in its template. Returns the very same object
 * when there is nothing to bring.
 */
export function followTemplate(page: FollowingPage, templateContent: unknown): FollowingPage {
  const template = templateBlocks(templateContent);
  // Emptied: more likely a slip, soon undone, than the wish to empty every page.
  if (template.length === 0) return page;
  const theirs = new Map(template.map((b) => [b.id, fingerprint(b)]));
  const base = new Map(page.template.base);
  const untouched = (b: PageBlock) => base.get(b.id) === fingerprint(b);

  // The page as chunks. A second block with the same id would be a copy: it is the page's own.
  const lead: PageBlock[] = [];
  const chunks: Chunk[] = [];
  const here = new Set<string>();
  for (const block of page.blocks) {
    if (base.has(block.id) && !here.has(block.id)) {
      here.add(block.id);
      chunks.push({ block, own: [] });
    } else (chunks.at(-1)?.own ?? lead).push(block);
  }

  // Blocks the template no longer has: gone too, unless the page made something of them.
  const kept: Chunk[] = [];
  const after = (own: PageBlock[]) => (kept.at(-1)?.own ?? lead).push(...own);
  chunks.forEach((chunk, i) => {
    if (theirs.has(chunk.block.id)) return void kept.push({ block: chunk.block, own: [...chunk.own] });
    let mine = !untouched(chunk.block);
    if (!mine && isHeading(chunk.block))
      // A title goes only with its section: not while the page has words under it.
      for (let j = i; j < chunks.length && !mine; j++) {
        if (j > i && isHeading(chunks[j]!.block)) break;
        if (j > i && !untouched(chunks[j]!.block)) mine = true;
        const stop = chunks[j]!.own.findIndex(isHeading);
        mine ||= (stop < 0 ? chunks[j]!.own : chunks[j]!.own.slice(0, stop)).some((b) => !isBlank(b));
        if (stop >= 0) break;
      }
    after(mine ? [chunk.block, ...chunk.own] : chunk.own);
  });

  // Its new version, for the blocks the page left as they came.
  const byId = new Map(template.map((b) => [b.id, b]));
  const nextBase: Array<[string, string]> = [];
  for (const chunk of kept) {
    const { id } = chunk.block;
    if (untouched(chunk.block) && base.get(id) !== theirs.get(id)) chunk.block = byId.get(id)!;
  }
  const mine = new Map(kept.map((c) => [c.block.id, c]));
  for (const b of template) {
    const print = theirs.get(b.id)!;
    const chunk = mine.get(b.id);
    // Rewritten here and changed there: the older print stays, that is how one knows.
    nextBase.push([b.id, chunk && base.has(b.id) && fingerprint(chunk.block) !== print ? base.get(b.id)! : print]);
  }

  // Order: the template's, unless the page arranged its blocks differently.
  const order = new Map(page.template.base.map(([id], i) => [id, i]));
  const arranged = chunks.some((c, i) => i > 0 && order.get(c.block.id)! < order.get(chunks[i - 1]!.block.id)!);
  const result: Chunk[] = arranged ? [...kept] : template.flatMap((b) => mine.get(b.id) ?? []);

  // New blocks go after the one before them in the template: a title once that
  // section is over, a line right under it, above what the page wrote.
  template.forEach((b, i) => {
    if (base.has(b.id)) return;
    let at = -1;
    for (let j = i - 1; j >= 0 && at < 0; j--) at = result.findIndex((c) => c.block.id === template[j]!.id);
    const fresh: Chunk = { block: b, own: [] };
    const before = result[at];
    if (before && !isHeading(b)) {
      fresh.own = before.own;
      before.own = [];
    }
    result.splice(at + 1, 0, fresh);
  });

  const blocks = [...lead, ...result.flatMap((c) => [c.block, ...c.own])];
  const same =
    blocks.length === page.blocks.length &&
    blocks.every((b, i) => b === page.blocks[i]) &&
    nextBase.length === page.template.base.length &&
    nextBase.every(([id, print], i) => id === page.template.base[i]![0] && print === page.template.base[i]![1]);
  return same ? page : { blocks, template: { id: page.template.id, base: nextBase } };
}

/**
 * Makes a page follow a template. An empty page becomes a copy of it; one with
 * content keeps it: titles that read the same are taken as the template's, so
 * its sections fall into place, and the missing ones are added. Blocks that came
 * from this template once are recognised.
 */
export function startFollowing(templateId: Id, templateContent: unknown, existing: readonly PageBlock[] = []): FollowingPage {
  const template = templateBlocks(templateContent);
  const known = new Map(template.map((b) => [b.id, b]));
  const already = new Set(existing.map((b) => b.id));
  const free = template.filter((b) => isHeading(b) && !already.has(b.id));
  const adopted = new Map<string, string>();
  const plain = (b: PageBlock) => blockText(b).toLocaleLowerCase('fr');
  const blocks = existing.every(isBlank)
    ? []
    : existing.map((b) => {
        const same = known.get(b.id);
        if (same) return void adopted.set(b.id, fingerprint(same)), b;
        const i = isHeading(b) && plain(b) ? free.findIndex((t) => plain(t) === plain(b)) : -1;
        if (i < 0) return b;
        const [title] = free.splice(i, 1);
        adopted.set(title!.id, fingerprint(title!));
        return { ...b, id: title!.id };
      });
  const base = template.flatMap((b): Array<[string, string]> => (adopted.has(b.id) ? [[b.id, adopted.get(b.id)!]] : []));
  return followTemplate({ blocks, template: { id: templateId, base } }, templateContent);
}

// ---------------------------------------------------------------------------
// What differs

export interface TemplateState {
  /** Blocks that are the template's, as it has them. */
  followed: string[];
  /** Blocks of the template the page rewrote. */
  rewritten: string[];
  /** Among those, the ones the template changed since: both versions. */
  changed: Array<{ mine: PageBlock; theirs: PageBlock }>;
  /** Blocks of the template the page took out. */
  removed: PageBlock[];
}

export function templateState(page: FollowingPage, templateContent: unknown): TemplateState {
  const base = new Map(page.template.base);
  const blocks = new Map(page.blocks.map((b) => [b.id, b]));
  const state: TemplateState = { followed: [], rewritten: [], changed: [], removed: [] };
  for (const theirs of templateBlocks(templateContent)) {
    const taken = base.get(theirs.id);
    if (taken === undefined) continue; // not brought yet
    const mine = blocks.get(theirs.id);
    if (!mine) {
      if (!isBlank(theirs)) state.removed.push(theirs);
      continue;
    }
    const print = fingerprint(theirs);
    if (fingerprint(mine) === print) state.followed.push(mine.id);
    else {
      state.rewritten.push(mine.id);
      if (taken !== print) state.changed.push({ mine, theirs });
    }
  }
  return state;
}

/** Settles a block both sides changed: the template's version, or the page's for good. */
export function settleBlock(page: FollowingPage, templateContent: unknown, blockId: string, take: 'theirs' | 'mine'): FollowingPage {
  const theirs = templateBlocks(templateContent).find((b) => b.id === blockId);
  if (!theirs) return page;
  return {
    blocks: take === 'theirs' ? page.blocks.map((b) => (b.id === blockId ? theirs : b)) : page.blocks,
    template: { ...page.template, base: page.template.base.map(([id, print]) => [id, id === blockId ? fingerprint(theirs) : print]) },
  };
}

/** Puts back every part of the template the page had taken out. */
export function restoreRemoved(page: FollowingPage, templateContent: unknown): FollowingPage {
  const here = new Set(page.blocks.map((b) => b.id));
  const base = page.template.base.filter(([id]) => here.has(id));
  return followTemplate({ blocks: page.blocks, template: { ...page.template, base } }, templateContent);
}

/** Whether `id` following `target` would go round in circles. */
export function followsInCircle(id: Id, target: Id, linkOf: (id: Id) => TemplateLink | null): boolean {
  const seen = new Set<Id>();
  for (let at: Id | undefined = target; at && !seen.has(at); at = linkOf(at)?.id) {
    if (at === id) return true;
    seen.add(at);
  }
  return false;
}
