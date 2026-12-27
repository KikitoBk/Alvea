import { describe, expect, it } from 'vitest';
import { textRead } from './reading';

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
