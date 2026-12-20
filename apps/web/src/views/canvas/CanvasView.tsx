import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useInternalNode,
  useNodesState,
  useReactFlow,
  type InternalNode,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import {
  autoPlace,
  buildGraph,
  findOption,
  type AlvObject,
  type CanvasLayout,
  type Id,
  type ObjectType,
  type PropertyValues,
  type Space,
  type ViewDef,
} from '@alvea/model';
import { CalendarDays } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, TypeIcon } from '../../components/ui';
import { useAllRelations, useDb, useRelationTypes, useViewLayouts, type TypeIndex } from '../../data/hooks';
import { createRelation, deleteRelation, setViewLayouts } from '../../data/repo';
import { useUi } from '../../state/ui';
import { useViewObjects } from '../viewModel';
import { cardLayout } from '../graph/forces';
import { STAGE_PADDING, UNDER_BAR } from '../stage';

interface CardData extends Record<string, unknown> {
  object: AlvObject;
  type: ObjectType | undefined;
  spaceName: string | null;
}
type CardNode = Node<CardData, 'card'>;
type RelationEdge = Edge<{ label: string; focused: boolean; dimmed: boolean }, 'relation'>;

const CARD_WIDTH = 248;
/** Typical card height, for the first layout (cards vary a little). */
const CARD_HEIGHT = 96;

export interface CanvasViewProps {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
  /** Creates an object in the current space and returns its id. */
  onCreate: (properties?: PropertyValues) => Promise<Id | undefined>;
}

export function CanvasView(props: CanvasViewProps) {
  return (
    <ReactFlowProvider>
      <CanvasBoard {...props} />
    </ReactFlowProvider>
  );
}

function CanvasBoard({ view, objects, types, spaces, showSpace, onCreate }: CanvasViewProps) {
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const layouts = useViewLayouts<CanvasLayout>(view.id);
  const relations = useAllRelations();
  const relationTypes = useRelationTypes();
  const graph = useMemo(() => buildGraph(rows, relations), [rows, relations]);
  const positions = useMemo(() => autoPlace(rows, layouts ?? new Map()), [rows, layouts]);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const { screenToFlowPosition, fitView, getNodes } = useReactFlow<CardNode, RelationEdge>();

  const [nodes, setNodes, onNodesChange] = useNodesState<CardNode>([]);
  /** True once every card has a saved position and the view has been fitted. */
  const [ready, setReady] = useState(false);
  const hasLayouts = layouts !== null && layouts.size > 0;
  useEffect(() => {
    if (!hasLayouts && rows.length > 0) return;
    const t = setTimeout(() => setReady(true), 700); // after the fit animation
    return () => clearTimeout(t);
  }, [hasLayouts, rows.length]);
  const [pending, setPending] = useState<{ source: Id; target: Id; x: number; y: number } | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const wrapper = useRef<HTMLDivElement>(null);

  // First opening of an empty canvas: lay cards out by their relations, once,
  // and save it, so the canvas starts readable and then belongs to the user.
  const laidOut = useRef(false);
  useEffect(() => {
    if (laidOut.current || !layouts || layouts.size > 0 || rows.length === 0) return;
    laidOut.current = true;
    const initial = cardLayout(
      rows.map((o) => o.id),
      graph.edges,
      { width: CARD_WIDTH, height: CARD_HEIGHT },
    );
    void setViewLayouts(
      db,
      view.id,
      [...initial].map(([objectId, layout]) => ({ objectId, layout })),
    ).then(() => setTimeout(() => void fitView({ padding: STAGE_PADDING, duration: 500, maxZoom: 1 }), 50));
  }, [layouts, rows, graph.edges, db, view.id, fitView]);

  // Database → nodes. A node being dragged keeps its live position.
  useEffect(() => {
    setNodes((previous) => {
      const before = new Map(previous.map((n) => [n.id, n]));
      return rows.map((o) => {
        const old = before.get(o.id);
        return {
          id: o.id,
          type: 'card',
          position: old?.dragging ? old.position : (positions.get(o.id) ?? { x: 0, y: 0 }),
          selected: old?.selected ?? false,
          deletable: false, // objects are trashed from the context panel, never by a stray key
          data: { object: o, type: types.byId.get(o.typeId), spaceName: showSpace ? (spaces.get(o.spaceId)?.name ?? null) : null },
        } satisfies CardNode;
      });
    });
  }, [rows, positions, types, spaces, showSpace, setNodes]);

  const edges: RelationEdge[] = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        type: 'relation',
        source: e.source,
        target: e.target,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: 'var(--color-line-strong)' },
        data: {
          label: relationTypes.get(e.typeId)?.label ?? '',
          // Labels show for the open card's links only: all at once is noise.
          focused: e.source === selectedId || e.target === selectedId,
          dimmed: selectedId !== null && rows.some((o) => o.id === selectedId),
        },
      })),
    [graph.edges, relationTypes, selectedId, rows],
  );

  const askRelation = (source: Id, target: Id, clientX: number, clientY: number) => {
    if (source === target) return;
    const box = wrapper.current?.getBoundingClientRect();
    setPending({ source, target, x: clientX - (box?.left ?? 0), y: clientY - (box?.top ?? 0) });
  };

  const onConnect = (c: Connection) => {
    if (c.source && c.target) askRelation(c.source, c.target, pointer.current.x, pointer.current.y);
  };

  /** Dropping a link anywhere on a card counts, not only on its small handle. */
  const onConnectEnd = (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    if (state.isValid || !state.fromNode) return;
    const point = 'changedTouches' in event ? event.changedTouches[0] : event;
    if (!point) return;
    // Hit-test in flow coordinates: the DOM is busy with the connection line at this moment.
    const at = screenToFlowPosition({ x: point.clientX, y: point.clientY });
    const other = getNodes().find((n) => {
      const w = n.measured?.width ?? CARD_WIDTH;
      const h = n.measured?.height ?? CARD_HEIGHT;
      return at.x >= n.position.x && at.x <= n.position.x + w && at.y >= n.position.y && at.y <= n.position.y + h;
    })?.id;
    if (!other) return;
    const fromSource = state.fromHandle?.type !== 'target';
    askRelation(fromSource ? state.fromNode.id : other, fromSource ? other : state.fromNode.id, point.clientX, point.clientY);
  };

  const createAt = async (clientX: number, clientY: number) => {
    const at = screenToFlowPosition({ x: clientX, y: clientY });
    const id = await onCreate();
    if (id) await setViewLayouts(db, view.id, [{ objectId: id, layout: { x: at.x - CARD_WIDTH / 2, y: at.y - 30 } }]);
  };

  return (
    <div
      ref={wrapper}
      className="relative h-full"
      data-testid="canvas-view"
      data-ready={ready}
      onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).classList.contains('react-flow__pane')) void createAt(e.clientX, e.clientY);
      }}
    >
      <ReactFlow<CardNode, RelationEdge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: STAGE_PADDING, maxZoom: 1 }}
        minZoom={0.15}
        maxZoom={2}
        zoomOnDoubleClick={false}
        deleteKeyCode={['Backspace', 'Delete']}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        onEdgesDelete={(deleted) => deleted.forEach((e) => void deleteRelation(db, e.id))}
        onNodeClick={(_, n) => select(n.id)}
        onNodeDragStop={(_, _node, dragged) =>
          void setViewLayouts(
            db,
            view.id,
            dragged.map((n) => ({ objectId: n.id, layout: { x: Math.round(n.position.x), y: Math.round(n.position.y) } })),
          )
        }
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <MiniMap pannable zoomable nodeColor={(n) => `var(--color-type-${(n.data as CardData).type?.key ?? 'file'})`} nodeBorderRadius={6} />
        <Controls showInteractive={false} />
        <Panel position="bottom-center">
          <p className="glass-strong flex gap-4 rounded-xl px-3 py-2 text-[12px] text-ink-faint">
            <span>Double-clic pour créer une tâche</span>
            <span>Glisser d'une carte à l'autre pour les relier</span>
          </p>
        </Panel>
        <Panel position="top-right" style={UNDER_BAR}>
          <button
            type="button"
            onClick={() => void fitView({ padding: STAGE_PADDING, duration: 400, maxZoom: 1 })}
            className="glass-strong rounded-xl px-3 py-2 text-[12px] font-medium text-ink-muted transition-colors hover:text-ink"
          >
            Tout afficher
          </button>
        </Panel>
      </ReactFlow>

      {pending && (
        <RelationMenu
          x={pending.x}
          y={pending.y}
          types={[...relationTypes.values()]}
          onPick={(typeId) => {
            void createRelation(db, pending.source, pending.target, typeId);
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

function RelationMenu({
  x,
  y,
  types,
  onPick,
  onCancel,
}: {
  x: number;
  y: number;
  types: Array<{ id: Id; label: string }>;
  onPick: (typeId: Id) => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="absolute inset-0 z-20" onMouseDown={onCancel}>
      <div
        role="menu"
        aria-label="Type de relation"
        className="glass-strong absolute w-52 animate-pop rounded-xl p-1.5"
        style={{ left: x + 8, top: y + 8 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <p className="px-2 pt-1 pb-1.5 text-[12px] font-semibold text-ink-faint">Type de relation</p>
        {types.map((t) => (
          <button
            key={t.id}
            type="button"
            role="menuitem"
            onClick={() => onPick(t.id)}
            className="block w-full rounded-lg px-2 py-1.5 text-left first-letter:uppercase hover:bg-ink/[0.07]"
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function CardView({ data, selected }: NodeProps<CardNode>) {
  const isOpen = useUi((s) => s.selectedId === data.object.id);
  const { object, type } = data;
  const statusDef = type?.properties.find((p) => p.key === 'status');
  const status = statusDef ? findOption(statusDef, object.properties.status ?? null) : undefined;
  const priorityDef = type?.properties.find((p) => p.key === 'priority');
  const priority = priorityDef ? findOption(priorityDef, object.properties.priority ?? null) : undefined;
  const due = typeof object.properties.due === 'string' ? object.properties.due : null;
  const color = `var(--color-type-${type?.key ?? 'file'})`;
  // Same rule as the board: high priority is poured in ink.
  const heavy = priority?.value === 'high';

  return (
    <div
      data-testid="canvas-card"
      className={`alv-card ${heavy ? 'ink-slab on-ink' : 'glass-lite'} relative rounded-2xl transition-[border-color,box-shadow] ${
        isOpen || selected
          ? '!border-ink shadow-[0_0_0_2px_var(--color-ink),0_18px_36px_-14px_rgb(90_30_0/0.6)]'
          : heavy
            ? 'hover:!border-amber'
            : 'hover:!border-white'
      }`}
      style={{ width: CARD_WIDTH }}
    >
      <span
        className="absolute inset-y-3 left-0 w-[3px] rounded-r"
        style={{ background: color }}
        aria-hidden
      />
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <div className="px-4 pt-3 pb-3.5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] text-ink-faint">
          <span style={{ color }}>
            <TypeIcon name={type?.icon ?? 'box'} size={12} />
          </span>
          {type?.name}
          {data.spaceName && <span className="text-ink-faint/70">dans {data.spaceName}</span>}
          {status && (
            <span className="ml-auto">
              <Badge tone={status.tone}>{status.label}</Badge>
            </span>
          )}
        </div>
        <p className="leading-snug font-medium text-ink">{object.title || <span className="text-ink-faint">Sans titre</span>}</p>
        {(priority || due) && (
          <div className="mt-2 flex items-center gap-2 text-[11.5px] text-ink-muted">
            {priority && <Badge tone={priority.tone}>{priority.label}</Badge>}
            {due && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={12} />
                {new Date(`${due}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Where the line between two card centres leaves the source card's border. */
function borderPoint(node: InternalNode, toward: { x: number; y: number }) {
  const w = node.measured.width ?? CARD_WIDTH;
  const h = node.measured.height ?? CARD_HEIGHT;
  const cx = node.internals.positionAbsolute.x + w / 2;
  const cy = node.internals.positionAbsolute.y + h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  const sx = Math.abs(dx) / (w / 2);
  const sy = Math.abs(dy) / (h / 2);
  const k = 1 / Math.max(sx, sy, 1e-6);
  const side = sx > sy ? (dx > 0 ? Position.Right : Position.Left) : dy > 0 ? Position.Bottom : Position.Top;
  return { x: cx + dx * k, y: cy + dy * k, side };
}

const centerOf = (n: InternalNode) => ({
  x: n.internals.positionAbsolute.x + (n.measured.width ?? CARD_WIDTH) / 2,
  y: n.internals.positionAbsolute.y + (n.measured.height ?? CARD_HEIGHT) / 2,
});

/**
 * "Floating" connector: it leaves each card on the side facing the other one,
 * so links never loop around a card, whatever the handle used to draw them.
 */
function RelationEdgeView({ id, source, target, markerEnd, selected, data }: EdgeProps<RelationEdge>) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  if (!from || !to) return null;
  const a = borderPoint(from, centerOf(to));
  const b = borderPoint(to, centerOf(from));
  const [path, labelX, labelY] = getBezierPath({
    sourceX: a.x,
    sourceY: a.y,
    sourcePosition: a.side,
    targetX: b.x,
    targetY: b.y,
    targetPosition: b.side,
  });
  const lit = selected || data?.focused;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: lit ? 'var(--color-amber)' : 'var(--color-line-strong)',
          strokeWidth: lit ? 1.75 : 1.1,
          // When a card is open, its links stand out and the rest step back.
          opacity: lit ? 1 : data?.dimmed ? 0.18 : 0.55,
          transition: 'stroke 150ms, opacity 150ms',
        }}
      />
      {lit && data?.label && (
        <EdgeLabelRenderer>
          <span
            className="nodrag nopan pointer-events-none absolute rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-medium text-wax"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { card: CardView };
const edgeTypes = { relation: RelationEdgeView };
