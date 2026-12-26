/**
 * The typefaces of the pages (decision 0048). Not those of the app, whose
 * widths vary with the size: a line must end at the same word on every screen
 * and in the PDF.
 */
import '@fontsource/bricolage-grotesque/latin-400.css';
import '@fontsource/bricolage-grotesque/latin-700.css';
import '@fontsource/caveat/latin-400.css';
import '@fontsource/caveat/latin-700.css';
import '@fontsource/instrument-sans/latin-400-italic.css';
import '@fontsource/instrument-sans/latin-400.css';
import '@fontsource/instrument-sans/latin-700.css';
import '@fontsource/newsreader/latin-400-italic.css';
import '@fontsource/newsreader/latin-400.css';
import '@fontsource/newsreader/latin-700.css';
import type { SheetFont } from '@alvea/model';

export const FONTS: Record<SheetFont, { name: string; family: string; line: number }> = {
  plain: { name: 'Simple', family: '"Instrument Sans", sans-serif', line: 1.4 },
  title: { name: 'Titre', family: '"Bricolage Grotesque", sans-serif', line: 1.08 },
  serif: { name: 'Livre', family: 'Newsreader, serif', line: 1.4 },
  hand: { name: 'À la main', family: 'Caveat, cursive', line: 1.15 },
};
