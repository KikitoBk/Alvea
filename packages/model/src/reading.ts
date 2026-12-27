/**
 * What is written in a picture (decision 0055): from the words a reader makes
 * out, those worth keeping. It always sees something, in a drawing or in a
 * handwriting too: what it is not sure of would be found by the search, and be
 * wrong. Pure.
 */
export interface ReadWord {
  text: string;
  /** From 0 to 100. */
  confidence: number;
}
export interface ReadLine {
  words: readonly ReadWord[];
}
export interface ReadParagraph {
  lines: readonly ReadLine[];
}

const SURE = 60;
/** On its own among what cannot be read, a word has to be surer, and not a stray letter. */
const ALONE = 80;
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '').length;

function lineOf({ words }: ReadLine): string {
  let sure = 0;
  let all = 0;
  for (const w of words) {
    const n = letters(w.text);
    all += n;
    if (w.confidence >= SURE) sure += n;
  }
  if (all === 0) return '';
  // A line that reads well is kept whole: a hole in it would say less than a word with a wrong letter.
  const well = sure >= all * 0.6;
  // The edge of the paper, a rule, a stain make signs of their own.
  const kept = words.filter((w) => (well ? w.confidence >= SURE || letters(w.text) > 1 : w.confidence >= ALONE && letters(w.text) > 3));
  const said = kept.map((w) => w.text).join(' ').trim();
  // Two letters alone on a line are a stain more often than a word; a number is that of the page.
  return letters(said) > 2 || /\p{N}/u.test(said) ? said : '';
}

/** Line by line, as on paper, but for a word cut at the end of one. Empty: nothing to read. */
export function textRead(paragraphs: readonly ReadParagraph[]): string {
  const out: string[] = [];
  for (const { lines } of paragraphs) {
    const said: string[] = [];
    for (const line of lines) {
      const text = lineOf(line);
      if (!text) continue;
      const last = said.at(-1);
      const cut = last !== undefined && /\p{L}[-‐¬]$/u.test(last) && /^\p{Ll}/u.test(text);
      if (!cut) {
        said.push(text);
        continue;
      }
      const [end, ...rest] = text.split(' ');
      said[said.length - 1] = last.slice(0, -1) + end;
      if (rest.length > 0) said.push(rest.join(' '));
    }
    if (said.length > 0) out.push(said.join('\n'));
  }
  const text = out.join('\n\n');
  return /[\p{L}\p{N}]{3}/u.test(text) ? text : '';
}
