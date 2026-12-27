import { marksIn, type Id } from '@alvea/model';
import { useEffect, type RefObject } from 'react';
import { useUi } from '../state/ui';

/**
 * A page opened from the search opens where the words are, and they are lit
 * (decision 0040). The browser paints them over the text: what is written, and
 * what is saved, are not touched. Where it cannot, one is still at the right place.
 */
const NAME = 'alvea-found';
const lights = () => (typeof Highlight !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null);

const EVERY = 60;
const WAIT = 8000;

export function useFound(pageId: Id, root: RefObject<HTMLElement | null>) {
  const found = useUi((s) => (s.found?.pageId === pageId ? s.found : null));
  useEffect(() => {
    if (!found) return;
    const { block, words } = found;
    let moved = false;
    let again = 0;
    let picture: HTMLElement | null = null;
    const show = () => {
      // The page of a notebook, else a document.
      const paper = root.current?.querySelector<HTMLElement>(`[data-leaf="${CSS.escape(pageId)}"] .sheet`);
      const editor = paper ?? root.current?.querySelector<HTMLElement>('.ProseMirror');
      const at = editor && block ? editor.querySelector<HTMLElement>(['id', 'element', 'item'].map((by) => `[data-${by}="${CSS.escape(block)}"]`).join()) : null;
      if (!editor || (block && !at)) return false;
      const ranges = rangesOf(editor, words);
      lights()?.set(NAME, new Highlight(...ranges));
      // The words are in a picture (decision 0055): that one is shown.
      if (at?.dataset.kind === 'picture') {
        picture = at;
        at.dataset.found = '';
      }
      // Seen whole: there is nowhere to go.
      if (paper) return true;
      const target = (ranges.find((r) => at?.contains(r.startContainer)) ?? ranges[0])?.startContainer.parentElement ?? at;
      const go = () => target?.scrollIntoView({ block: 'center' });
      go();
      // What is above takes its height a moment later (a view, a picture), unless one is already elsewhere.
      again = window.setTimeout(() => !moved && go(), 400);
      return true;
    };
    // The page is read, then the editor comes: nothing says when.
    const from = Date.now();
    const timer = window.setInterval(() => (show() || Date.now() - from > WAIT) && window.clearInterval(timer), EVERY);
    // Writing, or Escape: one has seen it.
    const clear = () => {
      lights()?.delete(NAME);
      delete picture?.dataset.found;
    };
    const onKey = (e: KeyboardEvent) => {
      moved = true;
      if (e.key === 'Escape') clear();
    };
    const onMove = () => (moved = true);
    document.addEventListener('beforeinput', clear);
    document.addEventListener('keydown', onKey);
    for (const event of ['wheel', 'touchmove'] as const) document.addEventListener(event, onMove, { passive: true });
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(again);
      clear();
      document.removeEventListener('beforeinput', clear);
      document.removeEventListener('keydown', onKey);
      for (const event of ['wheel', 'touchmove'] as const) document.removeEventListener(event, onMove);
    };
  }, [found, root, pageId]);
}

function rangesOf(root: HTMLElement, words: readonly string[]): Range[] {
  const out: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    for (const [start, end] of marksIn(node.nodeValue ?? '', words)) {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      out.push(range);
    }
  return out;
}
