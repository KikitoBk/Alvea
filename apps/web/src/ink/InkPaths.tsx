import { MARKER_OPACITY, inkColor, isEven, linePath, outlinePath, type Drawn, type Stroke } from '@alvea/model/ink';
import { memo, useMemo } from 'react';
import './ink.css';

const drawn = new WeakMap<object, string>();
/** Worked out once for each stroke: it never changes. */
export function pathOf(stroke: Stroke): string {
  let d = drawn.get(stroke.points);
  if (!d) drawn.set(stroke.points, (d = outlinePath(stroke)));
  return d;
}

const One = memo(function One({ stroke, auto }: { stroke: Stroke; auto: string }) {
  return <path d={pathOf(stroke)} fill={inkColor(stroke.color, auto)} />;
});

/** Seen from afar: strokes of one colour in one path, as thick all along as they are on average. */
function lines(strokes: readonly Stroke[], auto: string) {
  const by = new Map<string, { color: string; width: number; d: string }>();
  for (const s of strokes) {
    const r = isEven(s) ? s.points[0]!.r : s.points.reduce((sum, p) => sum + p.r, 0) / s.points.length;
    const width = Math.max(0.1, Math.round(r * 20) / 10);
    const key = `${s.color} ${width}`;
    const line = by.get(key) ?? { color: inkColor(s.color, auto), width, d: '' };
    line.d += linePath(s);
    by.set(key, line);
  }
  return [...by.values()];
}

/**
 * Strokes, in the millimetres of what they are on. Highlighters come first,
 * under the writing, and let what is behind show through.
 */
export const InkPaths = memo(function InkPaths({ strokes, auto, small = false }: { strokes: readonly (Drawn | Stroke)[]; auto: string; small?: boolean }) {
  const [marks, pens] = useMemo(() => [strokes.filter((s) => s.tool === 'marker'), strokes.filter((s) => s.tool !== 'marker')], [strokes]);
  const some = (list: readonly (Drawn | Stroke)[]) => (small ? lines(list, auto).map((l) => <path key={`${l.color}${l.width}`} d={l.d} fill="none" stroke={l.color} strokeWidth={l.width} strokeLinecap="round" strokeLinejoin="round" />) : list.map((s, i) => <One key={'id' in s ? s.id : i} stroke={s} auto={auto} />));
  return (
    <>
      {marks.length > 0 && (
        <g className="ink-marks" fillOpacity={MARKER_OPACITY} strokeOpacity={MARKER_OPACITY}>
          {some(marks)}
        </g>
      )}
      {pens.length > 0 && <g>{some(pens)}</g>}
    </>
  );
});
