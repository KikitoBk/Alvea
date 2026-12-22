import { BlockNoteEditor } from '@blocknote/core';
import { blocksToYXmlFragment, yXmlFragmentToBlocks } from '@blocknote/core/yjs';
import { pageBlocks, pageContent, pagePrint, sharedState, templateLink, type PageBlock, type SharedState, type TemplateLink } from '@alvea/model';
import * as Y from 'yjs';
import { fromB64, toB64 } from '../data/bytes';
import { schema } from './schema';

/**
 * A page two people can write at once (decision 0033). The page stays what it
 * was, blocks in `content`; beside them goes a Yjs state, which knows where
 * each letter comes from: two versions of it can always be put together, in
 * any order, any number of times, and give the same page.
 */

const FRAGMENT = 'page';
export const fragmentOf = (doc: Y.Doc) => doc.getXmlFragment(FRAGMENT);

/** An editor nobody sees: it knows how blocks are written in a document. */
let scribe: ReturnType<typeof makeScribe> | null = null;
const makeScribe = () => BlockNoteEditor.create({ schema });
const theScribe = () => (scribe ??= makeScribe());

export const blocksOf = (doc: Y.Doc): PageBlock[] => (fragmentOf(doc).length === 0 ? [] : (yXmlFragmentToBlocks(theScribe(), fragmentOf(doc)) as unknown as PageBlock[]));

/** A number for a text, the same everywhere. */
function numberOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Another author, but the same one wherever the same thing is worked out. */
function writeAsAll(doc: Y.Doc, pageId: string, blocks: readonly PageBlock[]): Y.Doc {
  // An empty page has one empty line, the same for all.
  const wanted = blocks.length > 0 ? named(blocks, pageId) : [{ id: `${pageId}.1`, type: 'paragraph', content: [], children: [] } as unknown as PageBlock];
  doc.clientID = numberOf(`${pageId} ${toB64(Y.encodeStateVector(doc))} ${JSON.stringify(wanted)}`);
  doc.transact(() => blocksToYXmlFragment(theScribe(), wanted as never, fragmentOf(doc)));
  // Whoever writes next is someone else.
  const out = new Y.Doc();
  Y.applyUpdate(out, Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return out;
}

/**
 * The document of a page, from its `content`. When the blocks say more than the
 * state (a page from before, one that its template changed, an older version of
 * the app), the difference is written as if by one same author wherever it is
 * worked out: two devices doing it alone give the very same letters, not twice
 * the text. Without any state, `base` is the version it was written from.
 */
export function readPage(content: unknown, pageId: string, base?: unknown): Y.Doc {
  const blocks = pageBlocks(content);
  const shared = sharedState(content);
  if (!shared && base !== undefined) return writeAsAll(readPage(base, pageId), pageId, blocks);
  const doc = new Y.Doc();
  if (shared) Y.applyUpdate(doc, fromB64(shared.state));
  return shared?.print === pagePrint(blocks) ? doc : writeAsAll(doc, pageId, blocks);
}

/** A block without a name would get one at random: not the same on two devices. */
function named(blocks: readonly PageBlock[], path: string): PageBlock[] {
  return blocks.map((b, i) => ({ ...b, id: b.id || `${path}.${i + 1}`, ...(b.children?.length ? { children: named(b.children, `${path}.${i + 1}`) } : {}) }));
}

export const stateOf = (doc: Y.Doc, blocks: readonly PageBlock[]): SharedState => ({ state: toB64(Y.encodeStateAsUpdate(doc)), print: pagePrint(blocks) });

/** Whether a saved version has all this document says. */
export function isSaved(doc: Y.Doc, content: unknown, pageId: string, base?: unknown): boolean {
  const other = readPage(content, pageId, base);
  const before = Y.snapshot(other);
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  const same = Y.equalSnapshots(before, Y.snapshot(other));
  other.destroy();
  return same;
}

/** What to save of a document. */
export function writePageOf(doc: Y.Doc, link: TemplateLink | null): unknown {
  const blocks = blocksOf(doc);
  return pageContent(blocks, link, stateOf(doc, blocks));
}

/** The same page, its state saying all that its blocks say. */
export function settled(content: unknown, pageId: string): unknown {
  const doc = readPage(content, pageId);
  const out = writePageOf(doc, templateLink(content));
  doc.destroy();
  return out;
}

/**
 * Brings to a document what someone else wrote. Nothing happens for what it
 * already knows. Two pages begun apart, with no state in common, would show
 * only one of the two: the blocks of the other are added to it.
 */
export function receive(doc: Y.Doc, update: Uint8Array, pageId: string, origin: unknown): void {
  let both = new Y.Doc();
  Y.applyUpdate(both, Y.encodeStateAsUpdate(doc));
  Y.applyUpdate(both, update);
  const roots = fragmentOf(both);
  if (roots.length > 1) {
    const versions = roots.toArray().map((_, i) => {
      const one = new Y.Doc();
      Y.applyUpdate(one, Y.encodeStateAsUpdate(both));
      const f = fragmentOf(one);
      f.delete(i + 1, f.length - i - 1);
      f.delete(0, i);
      const blocks = blocksOf(one);
      one.destroy();
      return blocks;
    });
    const all = [...versions[0]!];
    for (const block of versions.slice(1).flat()) if (!all.some((b) => b.id === block.id)) all.push(block);
    fragmentOf(both).delete(1, roots.length - 1);
    both = writeAsAll(both, pageId, all);
  }
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(both, Y.encodeStateVector(doc)), origin);
  both.destroy();
}

/** The same, from another version of the page as it is saved. `base`: the last one this document knows. */
export function absorb(doc: Y.Doc, content: unknown, pageId: string, origin: unknown, base?: unknown): void {
  const other = readPage(content, pageId, base);
  receive(doc, Y.encodeStateAsUpdate(other, Y.encodeStateVector(doc)), pageId, origin);
  other.destroy();
}

/** Two versions of a page in one, whichever comes first. `base`: what the first was written from. */
export function mergePages(mine: unknown, theirs: unknown, pageId: string, base?: unknown): unknown {
  const doc = readPage(theirs, pageId, base);
  absorb(doc, mine, pageId, null, base);
  const merged = writePageOf(doc, templateLink(mine) && templateLink(theirs) ? templateLink(theirs) : templateLink(mine));
  doc.destroy();
  return merged;
}
