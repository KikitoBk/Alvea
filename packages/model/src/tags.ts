/**
 * Tags (decision 0053): words one puts on anything, the same in every view.
 * They are free, so what helps is to see those there are: the ones already used
 * around are offered first, and written the way they were the first time. Pure.
 */
import type { AlvObject, PropertyDef } from './types';

/**
 * Anything can have tags. The types that have none of their own get these
 * without it being written anywhere, like the date (decision 0029).
 */
export const TAGS: PropertyDef = { key: 'tags', label: 'Tags', kind: 'multiSelect', options: [], implied: true };

/** Typed freely, rather than chosen among what a type says. */
export const isTags = (def: Pick<PropertyDef, 'key' | 'kind' | 'options' | 'owner' | 'source'>): boolean =>
  def.kind === 'multiSelect' && !def.source && !def.options?.length && (def.key === 'tags' || !def.owner);

export const tagsOf = (o: Pick<AlvObject, 'properties'>, key = 'tags'): string[] => {
  const value = o.properties[key];
  return Array.isArray(value) ? value : [];
};

/** "#  Jardin,  été" says "Jardin été": one word or several, never the sign itself. */
export const cleanTag = (text: string): string => text.replace(/^[\s#]+/, '').replace(/[\s,;]+/g, ' ').trim().slice(0, 60).trim();

/** Read the same, whatever the capitals and accents. */
const read = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');

export interface TagCount {
  tag: string;
  count: number;
}

/** Those there are, the most used first. */
export function tagsIn(objects: Iterable<Pick<AlvObject, 'properties' | 'deletedAt'>>, key = 'tags'): TagCount[] {
  const counts = new Map<string, number>();
  for (const o of objects) if (!o.deletedAt) for (const t of new Set(tagsOf(o, key))) counts.set(t, (counts.get(t) ?? 0) + 1);
  return byUse([...counts].map(([tag, count]) => ({ tag, count })));
}
export const byUse = (tags: TagCount[]): TagCount[] => tags.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'fr'));

/** With what one typed, one tag or several with commas between: each once, spelled as it already is around. */
export function withTagsTyped(held: readonly string[], typed: string, known: readonly TagCount[] = []): string[] {
  const out = [...held];
  for (const part of typed.split(/[,;\n]/)) {
    const tag = cleanTag(part);
    if (!tag || out.some((t) => read(t) === read(tag))) continue;
    out.push(known.find((k) => k.tag === tag)?.tag ?? known.find((k) => read(k.tag) === read(tag))?.tag ?? tag);
  }
  return out;
}

/** What to offer while one types: those that begin so, then those that hold it; and what would be a new one. */
export function offerTags(known: readonly TagCount[], held: readonly string[], typed: string): { tags: TagCount[]; made: string | null } {
  const wanted = read(cleanTag(typed));
  const all = [...known, ...held.filter((t) => !known.some((k) => k.tag === t)).map((tag) => ({ tag, count: 0 }))];
  if (!wanted) return { tags: all, made: null };
  const at = (t: TagCount) => (read(t.tag) === wanted ? 0 : read(t.tag).startsWith(wanted) ? 1 : read(t.tag).includes(` ${wanted}`) ? 2 : read(t.tag).includes(wanted) ? 3 : 4);
  const tags = all.filter((t) => at(t) < 4).sort((a, b) => at(a) - at(b));
  return { tags, made: tags.some((t) => read(t.tag) === wanted) ? null : cleanTag(typed) };
}

/** Another word for a tag, or none: the others stay in their order, and none is there twice. */
export function retag(tags: readonly string[], from: string, to: string | null): string[] {
  return [...new Set(tags.flatMap((t) => (t !== from ? [t] : to ? [to] : [])))];
}
