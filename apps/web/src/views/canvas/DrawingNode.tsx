import { SHEET_COLORS, type AlvObject, type ObjectType } from '@alvea/model';
import { ON_CANVAS, linePath, type Box, type Drawn } from '@alvea/model/ink';
import { Handle, NodeResizer, NodeToolbar, Position, type Node, type NodeProps } from '@xyflow/react';
import { PanelRight, PenLine, Trash } from 'lucide-react';
import { useMemo } from 'react';
import { trash } from '../../components/Trash';
import { useDb } from '../../data/hooks';
import { InkPaths } from '../../ink/InkPaths';
import { useUi } from '../../state/ui';
import { ToolbarButton } from './NoteCard';

/** Around what is drawn, in units of drawing. */
export const EDGE = 2;
/** How far from a line a finger still takes it, in pixels of the canvas. */
const NEAR = 22;

export interface DrawingData extends Record<string, unknown> {
  object: AlvObject;
  type: ObjectType | undefined;
  spaceName: string | null;
  /** What shows of it, and the room all of it takes. */
  strokes: readonly Drawn[];
  box: Box;
  /** On a note, whose paper is light in both themes. */
  onPaper: boolean;
  onResized(id: string, box: { x: number; y: number; width: number }): void;
  onDraw(): void;
}
export type DrawingNode = Node<DrawingData, 'drawing'>;

/**
 * Drawn by hand on the canvas (decision 0058): an object like any other. Its
 * lines are what one takes, not the room around them: what is behind stays in
 * reach.
 */
export function DrawingView({ id, data, selected, width, height }: NodeProps<DrawingNode>) {
  const db = useDb();
  const select = useUi((s) => s.select);
  const isOpen = useUi((s) => s.selectedId === id);
  const { strokes, box, object } = data;
  const reach = useMemo(() => strokes.map(linePath).join(''), [strokes]);
  const [w, h] = [box.right - box.left + 2 * EDGE, box.bottom - box.top + 2 * EDGE];
  const k = (width ?? w) / w;
  return (
    <div className={`alv-card alv-drawing ${selected || isOpen ? 'is-picked' : ''}`} style={{ width, height }} data-testid="canvas-drawing" data-object={id} onDoubleClick={() => data.onDraw()}>
      <NodeResizer isVisible={selected} keepAspectRatio minWidth={24} minHeight={24} lineClassName="!border-transparent" handleClassName="note-handle" onResizeEnd={(_, to) => data.onResized(id, to)} />
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <svg viewBox={`${box.left - EDGE} ${box.top - EDGE} ${w} ${h}`} width="100%" height="100%" overflow="visible" role="img" aria-label={object.title || 'Dessin'}>
        <InkPaths strokes={strokes} auto={data.onPaper ? SHEET_COLORS.ink : 'var(--color-ink)'} />
        <path d={reach} className="alv-drawing-reach" strokeWidth={NEAR / k} />
      </svg>
      <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
        <div className="glass-strong flex items-center gap-0.5 rounded-xl p-1" role="toolbar" aria-label="Dessin">
          <ToolbarButton label="Continuer le dessin" onClick={() => data.onDraw()}>
            <PenLine size={15} />
          </ToolbarButton>
          <ToolbarButton label="Ouvrir" onClick={() => select(id)}>
            <PanelRight size={15} />
          </ToolbarButton>
          <ToolbarButton label="Mettre à la corbeille" onClick={() => void trash(db, { id, title: object.title })}>
            <Trash size={15} />
          </ToolbarButton>
        </div>
      </NodeToolbar>
    </div>
  );
}

/** Where its room is on the canvas, from its own origin. */
export function roomOf(box: Box, { x, y, k = 1 }: { x: number; y: number; k?: number }) {
  const s = ON_CANVAS * k;
  return { x: x + (box.left - EDGE) * s, y: y + (box.top - EDGE) * s, width: (box.right - box.left + 2 * EDGE) * s, height: (box.bottom - box.top + 2 * EDGE) * s };
}
/** And back: where its origin is, once its room is there. */
export function originOf(box: Box, to: { x: number; y: number; width?: number }, before = 1): { x: number; y: number; k: number } {
  const k = to.width ? to.width / ((box.right - box.left + 2 * EDGE) * ON_CANVAS) : before;
  return { x: to.x - (box.left - EDGE) * ON_CANVAS * k, y: to.y - (box.top - EDGE) * ON_CANVAS * k, k };
}
