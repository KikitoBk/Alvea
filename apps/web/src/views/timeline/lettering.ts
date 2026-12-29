import { useEffect, useState } from 'react';

const FONTS = { line: '500 13px "Instrument Sans Variable"', title: '600 14px "Instrument Sans Variable"', more: '400 12.5px "Instrument Sans Variable"' };
const known = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;
/** How wide a text is, in the typeface of what it is for. */
export function measure(text: string, as: keyof typeof FONTS): number {
  const key = `${as} ${text}`;
  let w = known.get(key);
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')!;
    pen.font = FONTS[as];
    known.set(key, (w = Math.ceil(pen.measureText(text).width) + 1));
  }
  return w;
}
/** Names are measured once their typeface is there. */
export function useLettering(): boolean {
  const [ready, setReady] = useState(() => Object.values(FONTS).every((f) => document.fonts.check(f)));
  useEffect(() => {
    if (ready) return;
    void Promise.all([...Object.values(FONTS), '800 100px "Bricolage Grotesque Variable"'].map((f) => document.fonts.load(f))).finally(() => {
      known.clear();
      setReady(true);
    });
  }, [ready]);
  return ready;
}
