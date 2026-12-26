/**
 * Pages to start from (decision 0048). A template is a page like another: what
 * is made from it is a copy, that owes it nothing.
 */
import { PAPERS, SHEET, SHEET_MARGIN, rankBetween, type Paper, type Sheet, type SheetElement, type SheetItem } from './sheets';

type Draft = Omit<SheetElement, 'id' | 'z' | 'items'> & { items?: readonly string[] };
export interface SheetTemplate {
  key: string;
  name: string;
  /** What it is for, in a few words. */
  hint: string;
  paper: Paper;
  /** What the page is made of, from the bottom one to the top one. */
  parts: readonly Draft[];
}

const M = SHEET_MARGIN;
const W = SHEET.width;
const INNER = W - 2 * M;
const title = (x: number, y: number, w: number, more: Partial<Draft> = {}): Draft => ({ kind: 'text', bind: 'title', x, y, w, font: 'title', size: 28, bold: true, ...more });
const heading = (text: string, x: number, y: number, w: number, more: Partial<Draft> = {}): Draft => ({ kind: 'text', text, x, y, w, font: 'title', size: 14, bold: true, color: 'copper', ...more });
const fact = (text: string, y: number): Draft => ({ kind: 'shape', shape: 'round', text, x: 100, y, w: 38, h: 8, fill: 'sand', size: 9.5, align: 'center' });

export const SHEET_TEMPLATES: readonly SheetTemplate[] = [
  { key: 'blank', name: 'Page blanche', hint: 'Tout reste à poser', paper: 'white', parts: [] },
  {
    key: 'recipe',
    name: 'Recette',
    hint: 'Photo, temps, portions, ingrédients, étapes',
    paper: 'cream',
    parts: [
      { kind: 'picture', x: 0, y: 0, w: W, h: 74 },
      // Beside the title, not under it: a long name takes two or three lines and covers nothing.
      title(M, 81, 86, { size: 25 }),
      fact('Préparation 20 min', 82),
      fact('Cuisson 35 min', 92),
      fact('4 personnes', 102),
      heading('Ingrédients', M, 117, 46),
      { kind: 'checklist', x: M, y: 126, w: 46, size: 11, marks: 'box', items: ['', '', '', ''] },
      heading('Étapes', 62, 117, 76),
      { kind: 'checklist', x: 62, y: 126, w: 76, size: 11, marks: 'number', items: ['', '', ''] },
    ],
  },
  {
    key: 'day',
    name: 'Journée',
    hint: 'Un jour de voyage : photos, notes, ce qu’on a vu',
    paper: 'white',
    parts: [
      { kind: 'text', text: 'Jour 1', x: M, y: 11, w: 60, font: 'hand', size: 20, color: 'copper' },
      title(M, 20, INNER, { size: 30 }),
      { kind: 'picture', x: M, y: 40, w: 84, h: 62 },
      { kind: 'picture', x: 98, y: 40, w: 40, h: 29.5 },
      { kind: 'picture', x: 98, y: 72.5, w: 40, h: 29.5 },
      { kind: 'text', text: '', x: M, y: 110, w: 78, font: 'serif', size: 11 },
      { kind: 'note', text: '', x: 96, y: 112, w: 42, h: 40, turn: 3, fill: 'honey', font: 'hand', size: 14 },
    ],
  },
  {
    key: 'plate',
    name: 'Planche',
    hint: 'Une image en grand et sa légende',
    paper: 'night',
    parts: [
      { kind: 'picture', x: M, y: M, w: INNER, h: 158 },
      title(M, 174, 90, { size: 18 }),
      { kind: 'text', text: '', x: M, y: 184, w: 90, size: 9.5 },
    ],
  },
  {
    key: 'full',
    name: 'Pleine image',
    hint: 'Une image d’un bord à l’autre, le titre dessus',
    paper: 'night',
    parts: [
      { kind: 'picture', x: 0, y: 0, w: W, h: SHEET.height },
      title(M, 168, INNER, { size: 38, color: 'white' }),
    ],
  },
  {
    key: 'list',
    name: 'À cocher',
    hint: 'Une valise, des courses, des préparatifs',
    paper: 'sky',
    parts: [title(M, 14, INNER, { size: 28 }), { kind: 'checklist', x: M, y: 36, w: INNER, size: 13, marks: 'box', items: ['', '', '', '', '', ''] }],
  },
];

/** Ranks one after the other. */
export function ranks(count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(rankBetween(out[i - 1] ?? null, null));
  return out;
}

/** A page made from a template, everything on it with an id of its own. */
export function sheetFrom(template: SheetTemplate, id: () => string): Sheet {
  const z = ranks(template.parts.length);
  return {
    paper: template.paper in PAPERS ? template.paper : 'white',
    elements: template.parts.map(({ items, ...part }, i): SheetElement => {
      const places = ranks(items?.length ?? 0);
      return { ...part, id: id(), z: z[i]!, ...(items ? { items: items.map((text, n): SheetItem => ({ id: id(), text, done: false, z: places[n]! })) } : {}) };
    }),
  };
}
