import { SHEET, SHEET_COLORS, inkOn, type Id, type SheetElement } from '@alvea/model';
import { onPicture, seenOnPicture, type Drawn } from '@alvea/model/ink';
import { memo, useMemo } from 'react';
import { useInk } from '../data/ink';
import { InkPaths } from '../ink/InkPaths';

/** Without a colour of its own, a stroke reads on what is behind it. A photo is any colour: dark ink. */
export const autoOn = (ground: string, on: string | null): string => (on ? SHEET_COLORS.ink : inkOn(ground));

/** What is drawn on a page, over everything else: on the page itself, and on its pictures, which it follows. */
export const PageInk = memo(function PageInk({ page, elements, ground, small }: { page: Id; elements: readonly SheetElement[]; ground: string; small: boolean }) {
  const strokes = useInk(page);
  const by = useMemo(() => {
    const out = new Map<string | null, Drawn[]>();
    for (const s of strokes) out.set(s.on, [...(out.get(s.on) ?? []), s]);
    return out;
  }, [strokes]);
  if (strokes.length === 0) return null;
  return (
    <svg className="sheet-ink" viewBox={`0 0 ${SHEET.width} ${SHEET.height}`} aria-hidden data-testid="sheet-ink">
      {by.has(null) && <InkPaths strokes={by.get(null)!} auto={autoOn(ground, null)} small={small} />}
      {elements.map((e) => {
        const on = by.get(e.id);
        return on && e.kind === 'picture' && <OnPicture key={e.id} e={e} strokes={on} small={small} />;
      })}
    </svg>
  );
});

function OnPicture({ e, strokes, small }: { e: SheetElement; strokes: readonly Drawn[]; small: boolean }) {
  // Seen closer, the picture shows only a part of itself: so does what is drawn on it.
  const seen = useMemo(() => strokes.filter((s) => seenOnPicture(s, e)), [strokes, e]);
  const { x, y, k, turn } = onPicture(e);
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${k})`}>
      <InkPaths strokes={seen} auto={SHEET_COLORS.ink} small={small} />
    </g>
  );
}
