/**
 * Pages: the block document stored in an object's `content`. The editor owns
 * the format; these helpers only look for what the rest of the app needs:
 * the objects a page mentions, and a short plain-text excerpt.
 */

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

/** The page as plain text, mentions written as "@title", cut at `max` characters. */
export function pageExcerpt(content: unknown, titleOf: (id: string) => string | undefined, max = 160): string {
  const parts: string[] = [];
  const visitInline = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visitInline);
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    else if (n.type === MENTION) {
      const props = (n.props ?? {}) as Record<string, unknown>;
      parts.push(`@${titleOf(String(props.id)) ?? String(props.title ?? '')}`);
    } else if (n.content) visitInline(n.content);
    else if (n.rows) visitInline(n.rows);
    else if (Array.isArray(n.cells))
      for (const cell of n.cells) {
        visitInline(cell);
        parts.push(' ');
      }
  };
  const visitBlocks = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return;
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      const block = b as Record<string, unknown>;
      const before = parts.length;
      visitInline(block.content);
      if (parts.length > before) parts.push(' ');
      visitBlocks(block.children);
    }
  };
  visitBlocks(content);
  const text = parts.join('').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
