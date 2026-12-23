/**
 * Pages: the block document stored in an object's `content`. The editor owns
 * the format; these helpers only look for what the rest of the app needs:
 * the objects a page mentions, and a short plain-text excerpt.
 */

import { pageBlocks } from './templates';

/** Inline node the editor writes for an @mention. */
export const MENTION = 'mention';

/** Ids of the objects a page mentions, in order of first appearance. */
export function extractMentions(content: unknown): string[] {
  const found = new Set<string>();
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    if (record.type === MENTION) {
      const id = (record.props as Record<string, unknown> | undefined)?.id;
      if (typeof id === 'string' && id) found.add(id);
    }
    for (const value of Object.values(record)) if (value && typeof value === 'object') visit(value);
  };
  visit(content);
  return [...found];
}

/**
 * What to change so the page's "mentions" relations match its mentions:
 * links to add (target ids) and relations to remove (relation ids).
 * A page never mentions itself.
 */
export function diffMentions(
  pageId: string,
  mentioned: readonly string[],
  existing: ReadonlyArray<{ id: string; toId: string }>,
): { add: string[]; remove: string[] } {
  const wanted = new Set(mentioned.filter((id) => id !== pageId));
  const have = new Set(existing.map((r) => r.toId));
  return {
    add: [...wanted].filter((id) => !have.has(id)),
    remove: existing.filter((r) => !wanted.has(r.toId)).map((r) => r.id),
  };
}

type TitleOf = (id: string) => string | undefined;

/** The text of one block, without the blocks under it. */
function textOf(content: unknown, titleOf: TitleOf): string {
  const parts: string[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    else if (n.type === MENTION) {
      const props = (n.props ?? {}) as Record<string, unknown>;
      parts.push(`@${titleOf(String(props.id)) ?? String(props.title ?? '')}`);
    } else if (n.content) visit(n.content);
    else if (n.rows) visit(n.rows);
    else if (Array.isArray(n.cells))
      for (const cell of n.cells) {
        visit(cell);
        parts.push(' ');
      }
  };
  visit(content);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/** What is written in a page, block by block, those that say nothing left out. */
export function blockTexts(content: unknown, titleOf: TitleOf): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  const visit = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return;
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      const block = b as Record<string, unknown>;
      const text = textOf(block.content, titleOf);
      if (text) out.push({ id: String(block.id ?? ''), text });
      visit(block.children);
    }
  };
  visit(pageBlocks(content));
  return out;
}

/** The page as plain text, mentions written as "@title", cut at `max` characters. */
export function pageExcerpt(content: unknown, titleOf: TitleOf, max = 160): string {
  const text = blockTexts(content, titleOf)
    .map((b) => b.text)
    .join(' ');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * The page as Markdown, for places that speak it (a GitHub issue). Lists,
 * headings, quotes, checklists, code and links survive; mentions become the
 * title of the object, without "@", which on GitHub would ping someone.
 */
export function pageMarkdown(content: unknown, titleOf: (id: string) => string | undefined): string {
  const inline = (node: unknown): string => {
    if (Array.isArray(node)) return node.map(inline).join('');
    if (!node || typeof node !== 'object') return '';
    const n = node as Record<string, unknown>;
    if (n.type === 'text' && typeof n.text === 'string') {
      const styles = (n.styles ?? {}) as Record<string, unknown>;
      // Markers hug the words: "** vite**" is not bold in Markdown.
      const [, lead, word, trail] = n.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      let t = word!;
      if (!t) return n.text;
      if (styles.code) t = `\`${t}\``;
      else {
        if (styles.bold) t = `**${t}**`;
        if (styles.italic) t = `*${t}*`;
        if (styles.strike) t = `~~${t}~~`;
      }
      return `${lead}${t}${trail}`;
    }
    if (n.type === 'link') return `[${inline(n.content)}](${String(n.href ?? '')})`;
    if (n.type === MENTION) {
      const props = (n.props ?? {}) as Record<string, unknown>;
      return titleOf(String(props.id)) ?? String(props.title ?? '');
    }
    return n.content ? inline(n.content) : '';
  };
  const lines: string[] = [];
  const blocks = (list: unknown, indent: string) => {
    if (!Array.isArray(list)) return;
    let number = 0;
    for (const b of list) {
      if (!b || typeof b !== 'object') continue;
      const block = b as Record<string, unknown>;
      const props = (block.props ?? {}) as Record<string, unknown>;
      const text = inline(block.content);
      number = block.type === 'numberedListItem' ? number + 1 : 0;
      switch (block.type) {
        case 'subpage':
          lines.push('', `${indent}${titleOf(String(props.page)) ?? String(props.title ?? '')}`, '');
          break;
        case 'dataview':
          break;
        case 'heading':
          lines.push('', `${'#'.repeat(Math.min(Number(props.level) || 1, 6))} ${text}`, '');
          break;
        case 'bulletListItem':
          lines.push(`${indent}- ${text}`);
          break;
        case 'numberedListItem':
          lines.push(`${indent}${number}. ${text}`);
          break;
        case 'checkListItem':
          lines.push(`${indent}- [${props.checked ? 'x' : ' '}] ${text}`);
          break;
        case 'quote':
          lines.push('', `> ${text}`, '');
          break;
        case 'codeBlock':
          lines.push('', `\`\`\`${String(props.language ?? '').replace('text', '')}`, ...text.split('\n'), '\`\`\`', '');
          break;
        default:
          lines.push('', `${indent}${text}`, '');
      }
      blocks(block.children, `${indent}  `);
    }
  };
  blocks(pageBlocks(content), '');
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
