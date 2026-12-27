import { isAgendaOnly } from './agenda';
import { QUIET_TYPE_KEYS } from './base-types';
import { blockTexts } from './document';
import { formatPropertyValue } from './properties';
import type { AlvObject, Id, ObjectType, Relation, RelationType } from './types';

/**
 * Finding anything (decision 0040): by its name, by what is written in it, by
 * what it is linked to. Every word typed has to be somewhere; where it was
 * found says how it is shown. Nothing is stored: it is read from the objects.
 */

/** Without capitals nor accents: "reinit" finds "Réinitialiser". */
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/’/g, "'");

/** The same, and for each of its characters where it was in the text. */
function foldAt(text: string): { folded: string; at: number[] } {
  let folded = '';
  const at: number[] = [];
  let i = 0;
  for (const char of text) {
    const f = fold(char);
    folded += f;
    for (let k = 0; k < f.length; k++) at.push(i);
    i += char.length;
  }
  at.push(text.length);
  return { folded, at };
}

/** Words that find nothing by themselves: "ajouter des fichiers", "relier steam ou tmdb". */
const SMALL = new Set(['un', 'une', 'des', 'de', 'du', 'd', 'le', 'la', 'les', 'l', 'a', 'au', 'aux', 'ou', 'et', 'en', 'dans']);

/** What to look for: the telling words, singular, and what is between quotes as it is. */
export function searchWords(query: string): string[] {
  const phrases: string[] = [];
  const rest = fold(query).replace(/["«“]([^"»”]+)["»”]/g, (_, phrase: string) => {
    if (phrase.trim()) phrases.push(phrase.trim().replace(/\s+/g, ' '));
    return ' ';
  });
  const all = rest.split(/[\s,'"«»“”]+/).filter(Boolean);
  const telling = all.filter((w) => !SMALL.has(w));
  const words = telling.length > 0 || phrases.length > 0 ? telling : all;
  return [...new Set([...phrases, ...words.map((w) => (w.length > 3 && /[a-z][sx]$/.test(w) ? w.slice(0, -1) : w))])];
}

const LETTER = /[\p{L}\p{N}]/u;
/** Where a word is, or -1. In a long text a short word has to start one: "art" is not in "carte". */
function place(folded: string, word: string, strict: boolean, from = 0): number {
  for (let i = folded.indexOf(word, from); i >= 0; i = folded.indexOf(word, i + 1)) if (!strict || word.length > 4 || i === 0 || !LETTER.test(folded[i - 1]!)) return i;
  return -1;
}

export type Mark = [start: number, end: number];
/** Every place of the words in a text, in order, none over another. */
export function marksIn(text: string, words: readonly string[], strict = true): Mark[] {
  const { folded, at } = foldAt(text);
  const found: Mark[] = [];
  for (const word of words)
    for (let i = place(folded, word, strict); i >= 0; i = place(folded, word, strict, i + word.length)) {
      let end = i + word.length;
      // The plural that was left out of the word.
      if (/[sx]/.test(folded[end] ?? '') && !LETTER.test(folded[end + 1] ?? ' ')) end++;
      found.push([at[i]!, at[end]!]);
    }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: Mark[] = [];
  for (const m of found) {
    const last = out.at(-1);
    if (last && m[0] < last[1]) last[1] = Math.max(last[1], m[1]);
    else out.push(m);
  }
  return out;
}

export interface Passage {
  text: string;
  marks: Mark[];
  /** What it is: a property, a kind of link. Nothing for what is written in the page. */
  label?: string;
  /** The block it comes from, to open the page there. */
  block?: string;
}

const LONG = 150;
/** The part of a text where the words are. */
export function passageOf(text: string, words: readonly string[]): Passage {
  const marks = marksIn(text, words);
  if (text.length <= LONG) return { text, marks };
  const first = marks[0]?.[0] ?? 0;
  let start = Math.max(0, Math.min(first - 45, text.length - LONG));
  if (start > 0) start = Math.min(first, text.indexOf(' ', start) + 1 || start);
  let end = Math.min(text.length, start + LONG);
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > (marks[0]?.[1] ?? start)) end = space;
  }
  const lead = start > 0 ? '…' : '';
  const shift = lead.length - start;
  return {
    text: `${lead}${text.slice(start, end)}${end < text.length ? '…' : ''}`,
    marks: marks.filter((m) => m[0] >= start && m[0] < end).map((m) => [m[0] + shift, Math.min(m[1], end) + shift]),
  };
}

/** What one is looking in. */
export interface SearchSource {
  objects: ReadonlyMap<Id, AlvObject>;
  relations: readonly Pick<Relation, 'fromId' | 'toId' | 'typeId'>[];
  relationTypes: ReadonlyMap<Id, Pick<RelationType, 'label' | 'inverseLabel'>>;
  typeOf(o: AlvObject): ObjectType | undefined;
  spaceName(id: Id): string | undefined;
  /** Who is in each family tree. */
  people?: ReadonlyMap<Id, readonly string[]>;
}

/** Found by its name (or what it is, and where), by what is written in it, or only by what it is linked to. */
export type HitKind = 'named' | 'written' | 'linked';
export interface Hit {
  object: AlvObject;
  kind: HitKind;
  score: number;
  title: Mark[];
  readonly passage?: Passage;
}

interface Entry {
  stamp: string;
  title: string;
  type: string;
  space: string;
  fields: { label: string; text: string; folded: string }[];
  blocks: { id: string; text: string }[];
  body: string;
}
/** Kept from one search to the next: an object that did not change is not read again. */
export type SearchCache = Map<Id, Entry>;

/** Properties that say something in words. A file's own (format, size) and dates are for filters. */
const SAID = new Set(['text', 'url', 'select', 'multiSelect']);
function fieldsOf(o: AlvObject, type: ObjectType | undefined, people: readonly string[]): Entry['fields'] {
  const out = people.map((text) => ({ label: 'Dans l’arbre', text }));
  for (const def of type?.properties ?? []) {
    const value = o.properties[def.key];
    if (value == null || def.archived || def.source === 'file') continue;
    // The text of a diagram has no line of its own in the panel, but it is what one wrote.
    if (def.hidden && !(def.key === 'source' && def.multiline)) continue;
    const text = def.key === 'number' && def.kind === 'number' ? `#${String(value)}` : SAID.has(def.kind) ? formatPropertyValue(def, value).replace(/\s+/g, ' ') : '';
    if (text) out.push({ label: def.label, text });
  }
  return out.map((f) => ({ ...f, folded: fold(f.text) }));
}

/** From the most to the least telling. */
const WORTH = { start: 14, word: 12, title: 8, field: 4, body: 3, about: 2, link: 1.5 };

export function search(source: SearchSource, query: string, { cache = new Map(), wanted = () => true }: { cache?: SearchCache; wanted?: (o: AlvObject) => boolean } = {}): Hit[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const { objects } = source;
  const titleOf = (id: string) => objects.get(id)?.title;

  const entry = (o: AlvObject): Entry => {
    const people = source.people?.get(o.id) ?? [];
    const stamp = JSON.stringify([o.updatedAt, o.title, o.typeId, o.spaceId, people.length]);
    const kept = cache.get(o.id);
    if (kept?.stamp === stamp) return kept;
    const type = source.typeOf(o);
    const blocks = blockTexts(o.content, titleOf);
    const made: Entry = {
      stamp,
      title: fold(o.title),
      type: fold(type?.name ?? ''),
      space: fold(source.spaceName(o.spaceId) ?? ''),
      fields: fieldsOf(o, type, people),
      blocks,
      body: fold(blocks.map((b) => b.text).join('\n')),
    };
    cache.set(o.id, made);
    return made;
  };

  // For each object, the links that answer: read from the few titles that hold a word.
  const answers = new Map<Id, Map<string, { title: string; label: string }>>();
  const telling = new Map<Id, string[]>();
  for (const o of objects.values()) {
    if (o.deletedAt) continue;
    const has = words.filter((w) => place(fold(o.title), w, true) >= 0);
    if (has.length > 0) telling.set(o.id, has);
  }
  const answer = (id: Id, other: Id, label: string | undefined) => {
    const has = telling.get(other);
    if (!has || id === other) return;
    const mine = answers.get(id) ?? new Map<string, { title: string; label: string }>();
    for (const w of has) if (!mine.has(w)) mine.set(w, { title: objects.get(other)!.title, label: label ?? 'lié à' });
    answers.set(id, mine);
  };
  for (const r of source.relations) {
    const type = source.relationTypes.get(r.typeId);
    answer(r.fromId, r.toId, type?.label);
    answer(r.toId, r.fromId, type?.inverseLabel);
  }

  const hits: Hit[] = [];
  const whole = fold(query).trim();
  for (const o of objects.values()) {
    if (o.deletedAt || !wanted(o)) continue;
    const e = entry(o);
    const links = answers.get(o.id);
    let kind: HitKind = 'named';
    let score = 0;
    let about = 0;
    let byType = false;
    const missed = words.some((w) => {
      const at = place(e.title, w, false);
      if (at >= 0) score += at === 0 ? WORTH.start : LETTER.test(e.title[at - 1]!) ? WORTH.title : WORTH.word;
      else if (place(e.type, w, true) >= 0 || place(e.space, w, true) >= 0) {
        about++;
        byType ||= place(e.type, w, true) >= 0;
        score += WORTH.about;
      } else if (e.fields.some((f) => place(f.folded, w, true) >= 0)) {
        score += WORTH.field;
        if (kind === 'named') kind = 'written';
      } else if (place(e.body, w, true) >= 0) {
        score += WORTH.body;
        if (kind === 'named') kind = 'written';
      } else if (links?.has(w)) {
        score += WORTH.link;
        kind = 'linked';
      } else return true;
      return false;
    });
    // The name of an alvéole finds that alvéole, not all it holds.
    if (missed || (about === words.length && !byType)) continue;
    score /= words.length;
    if (e.title === whole) score += 10;
    // What GitHub or the app keeps by itself comes after what one made.
    if (QUIET_TYPE_KEYS.has(source.typeOf(o)?.key ?? '')) score *= 0.3;
    else if (isAgendaOnly(o)) score *= 0.6;
    let passage: Passage | undefined | null = null;
    hits.push({
      object: o,
      kind,
      score,
      title: marksIn(o.title, words, false),
      // Of the many that are found, few are shown: made when asked for.
      get passage() {
        if (passage === null) passage = kind === 'written' ? bestOf(e, words) : kind === 'linked' ? linkOf(e, links!, words) : undefined;
        return passage;
      },
    });
  }
  return hits.sort((a, b) => b.score - a.score || (a.object.updatedAt < b.object.updatedAt ? 1 : a.object.updatedAt > b.object.updatedAt ? -1 : 0));
}

/** The link that brought it: the first word it does not hold itself. */
function linkOf(e: Entry, links: ReadonlyMap<string, { title: string; label: string }>, words: readonly string[]): Passage | undefined {
  const word = words.find((w) => links.has(w) && !inIt(e, w));
  const link = word === undefined ? undefined : links.get(word);
  return link && { label: link.label, text: link.title, marks: marksIn(link.title, words) };
}

const inIt = (e: Entry, w: string) => place(e.title, w, false) >= 0 || place(e.body, w, true) >= 0 || e.fields.some((f) => place(f.folded, w, true) >= 0);

/** The property or the block that holds the most words, the first of these. */
function bestOf(e: Entry, words: readonly string[]): Passage | undefined {
  let best: { count: number; field?: Entry['fields'][number]; block?: Entry['blocks'][number] } = { count: 0 };
  const count = (folded: string) => words.filter((w) => place(folded, w, true) >= 0).length;
  for (const field of e.fields) {
    const n = count(field.folded);
    if (n > best.count) best = { count: n, field };
  }
  for (const block of e.blocks) {
    if (best.count === words.length) break;
    const n = count(fold(block.text));
    if (n > best.count) best = { count: n, block };
  }
  if (best.field) return { ...passageOf(best.field.text, words), label: best.field.label };
  return best.block && { ...passageOf(best.block.text, words), block: best.block.id };
}

/** For what is not an object: an action, an alvéole. Every word in it; more when it starts with the first. */
export function matches(text: string, query: string): number {
  const words = searchWords(query);
  const folded = fold(text);
  if (words.length === 0) return 1;
  // As in what is written: "eau" is not in "nouveau".
  if (!words.every((w) => place(folded, w, true) >= 0)) return 0;
  return folded.startsWith(words[0]!) ? 1 : 0.5;
}

/** Whether a text says every word asked, whole: "ail" is not said by "ailleurs". */
export function saysWhole(text: string, query: string): boolean {
  const words = searchWords(query);
  return words.length > 0 && words.every((w) => marksIn(text, [w]).some(([a, b]) => !LETTER.test(text[a - 1] ?? ' ') && !LETTER.test(text[b] ?? ' ')));
}
