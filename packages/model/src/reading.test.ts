import { describe, expect, it } from 'vitest';
import { textRead, titleRead } from './reading';

/** `mot` is sure, `mot?` is not, `mot!` is very sure. */
const line = (said: string) => ({ words: said.split(' ').map((w) => ({ text: w.replace(/[?!]$/, ''), confidence: w.endsWith('?') ? 30 : w.endsWith('!') ? 95 : 75 })) });
const page = (...paragraphs: string[][]) => paragraphs.map((lines) => ({ lines: lines.map(line) }));

describe('what is read in a picture', () => {
  it('keeps the lines and the paragraphs', () => {
    expect(textRead(page(['Tarte aux mirabelles'], ['250 g de farine', '125 g de beurre']))).toBe('Tarte aux mirabelles\n\n250 g de farine\n125 g de beurre');
  });
  it('puts back together a word cut at the end of a line, and only that', () => {
    expect(textRead(page(['sans trop la tra-', 'vailler, puis au four'], ['du beurre demi-', 'Sel']))).toBe('sans trop la travailler,\npuis au four\n\ndu beurre demi-\nSel');
  });
  it('keeps a word it is not sure of in a line that reads well, not the marks around it', () => {
    expect(textRead(page(['|? laissez la pate? reposer une heure ° °?']))).toBe('laissez la pate reposer une heure °');
  });
  it('keeps a title of two words read half sure: it is what one looks for', () => {
    expect(textRead(page(['Confiture! d’abricots?']))).toBe('Confiture d’abricots');
  });
  it('keeps of what cannot be read only the words it is sure of', () => {
    expect(textRead(page(['ee? NOTICE! ÉREN? VENGLE? ab! RER? pe? vevess?', 'ÉÉÉ? sSa? Er?']))).toBe('NOTICE');
  });
  it('leaves out a line of one or two letters, not the number of the page', () => {
    expect(textRead(page(['cannelle moulue'], ['LA'], ['Préparation'], ['12']))).toBe('cannelle moulue\n\nPréparation\n\n12');
  });
  it('says nothing when there is nothing to read', () => {
    expect(textRead([])).toBe('');
    expect(textRead(page(['a b 2'], ['O? ? L?']))).toBe('');
  });
});

describe('what a scanned page is called', () => {
  /** Each line is as high as it says, one under the other. */
  const sheet = (...lines: [said: string, high: number][]) => {
    let top = 0;
    return [{ lines: lines.map(([said, high]) => ({ words: line(said).words.map((w) => ({ ...w, bbox: { y0: (top += high / said.split(' ').length), y1: top + high } })) })) }];
  };
  const recipe: [string, number][] = [['250 g de farine', 20], ['6 pommes acidulées', 21], ['Étalez la pâte dans un moule', 20], ['et enfournez quarante minutes', 20]];
  it('is what stands out near its top', () => {
    expect(titleRead(sheet(['Cuisine! de! Mamie!', 20], ['Tarte! aux! pommes!', 48], ['pour six personnes', 20], ...recipe))).toBe('Tarte aux pommes');
    expect(titleRead(sheet(['Tarte! aux! pommes!', 48], ['et! aux! mirabelles!', 47], ...recipe))).toBe('Tarte aux pommes et aux mirabelles');
    expect(titleRead(sheet(['TARTE! AUX! POMMES!', 40]))).toBe('TARTE AUX POMMES');
  });
  it('is nothing when it is not sure, or when all is written the same', () => {
    expect(titleRead(sheet(['Tarte! aux? pommes!', 48], ...recipe))).toBe('');
    expect(titleRead(sheet(...recipe))).toBe('');
    expect(titleRead(sheet(...recipe, ...recipe, ['BON! APPÉTIT!', 60]))).toBe('');
    expect(titleRead([])).toBe('');
  });
});
