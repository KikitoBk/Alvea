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
  /** Where it is, from the top. */
  bbox?: { y0: number; y1: number };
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
  const well = sure >= all / 2;
  // The edge of the paper, a rule, a stain make signs of their own.
  const kept = words.filter((w) => (well ? w.confidence >= SURE || letters(w.text) > 1 : w.confidence >= ALONE && letters(w.text) > 3));
  const said = kept.map((w) => w.text).join(' ').trim();
  // Two letters alone on a line are a stain more often than a word; a number is that of the page.
  return letters(said) > 2 || /\p{N}/u.test(said) ? said : '';
}

const high = ({ words }: ReadLine) => Math.max(0, ...words.filter((w) => letters(w.text) > 2).map((w) => (w.bbox ? w.bbox.y1 - w.bbox.y0 : 0)));

/** What the page is called: what is written larger than the rest, near its top. Empty: nothing stands out, or it is not sure. */
export function titleRead(paragraphs: readonly ReadParagraph[]): string {
  const lines = paragraphs.flatMap((p) => p.lines).map((line) => ({ line, text: lineOf(line), size: high(line), top: Math.min(...line.words.map((w) => w.bbox?.y0 ?? 0)) }));
  const read = lines.filter((l) => l.text && l.size > 0);
  if (read.length === 0) return '';
  const usual = read.map((l) => l.size).sort((a, b) => a - b)[read.length >> 1]!;
  const tops = read.map((l) => l.top);
  const middle = (Math.min(...tops) + Math.max(...tops)) / 2;
  const sure = (l: (typeof lines)[number]) => l.text !== '' && l.line.words.every((w) => letters(w.text) === 0 || w.confidence >= ALONE) && /\p{L}{3}/u.test(l.text);
  const stands = (l: (typeof lines)[number]) => sure(l) && (read.length < 3 || (l.size > usual * 1.25 && l.top <= middle));
  const most = Math.max(...lines.filter(stands).map((l) => l.size));
  const first = lines.findIndex((l) => stands(l) && l.size > most * 0.9);
  if (first < 0) return '';
  // A long one goes on the next line, as large.
  let title = lines[first]!.text;
  for (let i = first + 1; i < lines.length && stands(lines[i]!) && Math.abs(lines[i]!.size / lines[first]!.size - 1) < 0.2; i++) title += ` ${lines[i]!.text}`;
  return title.length <= LONGEST ? title : '';
}
const LONGEST = 80;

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
