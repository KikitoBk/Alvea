/**
 * Free notes (decision 0015): one text, kept as a title (its first line) and a
 * body (the rest), so every view shows a note like any other object.
 */
import type { AlvObject, ObjectType, PropertyValues } from './types';
import { coercePropertyValue } from './properties';

export function splitNote(text: string): { title: string; body: string | null } {
  const [first = '', ...rest] = text.replace(/\r\n?/g, '\n').trim().split('\n');
  return { title: first.trim(), body: rest.join('\n').replace(/^\n+/, '').trimEnd() || null };
}

export function joinNote(title: string, body: unknown): string {
  return typeof body === 'string' && body ? `${title}\n${body}` : title;
}

/** Text as page blocks, one per line. The page's editor completes them with ids. */
export function textToBlocks(text: string): unknown[] {
  return text.split('\n').map((line) => {
    const item = line.match(/^\s*[-*•]\s+(.*)$/);
    const words = item ? item[1]! : line;
    return { type: item ? 'bulletListItem' : 'paragraph', content: words ? [{ type: 'text', text: words, styles: {} }] : [] };
  });
}

/**
 * The same object as another type (a note that becomes a task): what the new
 * type knows is kept, and a note's body becomes the page, unless there is one.
 * `keepAll`: what it does not know stays too, unseen, for the way back.
 */
export function convertObject(object: AlvObject, to: ObjectType, keepAll = false): { properties: PropertyValues; content: unknown } {
  const properties: PropertyValues = keepAll ? { ...object.properties } : {};
  for (const def of to.properties) {
    const value = coercePropertyValue(def, object.properties[def.key]);
    if (value !== null) properties[def.key] = value;
  }
  const { body } = object.properties;
  const moves = typeof body === 'string' && body && !to.properties.some((d) => d.key === 'body');
  if (moves && object.content == null) delete properties.body;
  return { properties, content: object.content ?? (moves ? textToBlocks(body) : null) };
}
