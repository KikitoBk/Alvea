import { PLACE_TYPE, readTypeId, type AlvObject } from '@alvea/model';
import { boxOf } from '@alvea/model/ink';
import { PenLine } from 'lucide-react';
import { useMemo } from 'react';
import { useRelationsOf, useViews } from '../data/hooks';
import { useInk } from '../data/ink';
import { useHere } from '../data/places';
import { InkPaths } from '../ink/InkPaths';
import { useCanvasInk } from '../state/ink';
import { useUi } from '../state/ui';

/** Around what is drawn, in its own units. */
const EDGE = 2;

/** What is drawn by hand on a canvas (decision 0058), wherever an object shows its picture. Loaded when there is one. */
export function DrawingThumb({ id, className = '' }: { id: string; className?: string }) {
  const strokes = useInk(id);
  const box = useMemo(() => boxOf(strokes), [strokes]);
  if (!box) return null;
  return (
    <svg viewBox={`${box.left - EDGE} ${box.top - EDGE} ${box.right - box.left + 2 * EDGE} ${box.bottom - box.top + 2 * EDGE}`} className={`drawing-thumb ${className}`} aria-hidden data-testid="drawing-thumb">
      <InkPaths strokes={strokes} auto="var(--color-ink)" />
    </svg>
  );
}

/** A drawing in its panel: how it looks, and the way to go on with it, on its canvas. */
export function DrawingPreview({ object }: { object: AlvObject }) {
  const { places } = useHere();
  const relations = useRelationsOf(object.id);
  const inside = relations.find((r) => {
    const place = r.fromId === object.id && r.typeId === 'relation.belongs_to' ? places.objects.get(r.toId) : undefined;
    return place !== undefined && readTypeId(place.typeId) === PLACE_TYPE;
  })?.toId;
  const canvas = useViews(object.spaceId, inside ?? null).find((v) => v.renderer === 'canvas' && v.config.way);
  const goOn = () => {
    const ui = useUi.getState();
    const here = document.querySelector(`.react-flow__node[data-id="${object.id}"]`) !== null;
    ui.select(null);
    useCanvasInk.setState({ asked: true, at: object.id });
    if (!here && canvas) ui.openViewAt({ spaceId: object.spaceId, door: null, insideId: inside ?? null }, canvas.id);
  };
  return (
    <section className="px-5 pb-4" data-testid="drawing-preview">
      <div className="mb-3 grid place-items-center overflow-hidden rounded-2xl bg-well ring-1 ring-ink/10 ring-inset empty:hidden">
        <DrawingThumb id={object.id} className="h-[200px] w-full p-3" />
      </div>
      <button type="button" onClick={goOn} className="flex h-10 max-w-full items-center gap-2 rounded-2xl px-3.5 font-medium text-ink-muted ring-1 ring-line transition-colors ring-inset hover:bg-ink/[0.06] hover:text-ink">
        <PenLine size={15} className="shrink-0" /> Continuer le dessin
      </button>
    </section>
  );
}
