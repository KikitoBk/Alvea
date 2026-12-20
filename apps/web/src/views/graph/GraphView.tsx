import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getStraightPath,
  useNodesState,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { buildGraph, findOption, type AlvObject, type Id, type OptionTone, type Space, type ViewDef } from '@alvea/model';
import { Crosshair } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Simulation } from 'd3-force';
import { TypeIcon } from '../../components/ui';
import { useAllRelations, useRelationTypes, type TypeIndex } from '../../data/hooks';
import { useUi } from '../../state/ui';
import { useViewObjects } from '../viewModel';
import { createSimulation, enclosing, radiusFor, type SimNode } from './forces';

type GroupBy = 'space' | 'type' | 'none';

interface ObjectNodeData extends Record<string, unknown> {
  object: AlvObject;
  icon: string;
  color: string;
  radius: number;
  tone: OptionTone | null;
}
interface ZoneNodeData extends Record<string, unknown> {
  label: string;
  glyph: string | null;
  color: string;
  size: number;
}
type ObjectNode = Node<ObjectNodeData, 'object'>;
type ZoneNode = Node<ZoneNodeData, 'zone'>;
type GraphNode = ObjectNode | ZoneNode;
type RelationEdge = Edge<{ label: string }, 'relation'>;

/** What is in focus (hovered, else selected) and who its neighbours are. */
const Focus = createContext<{ focusId: Id | null; neighbors: Map<Id, Set<Id>> }>({ focusId: null, neighbors: new Map() });

const typeColor = (key: string | undefined) => `var(--color-type-${key ?? 'file'})`;

/** Pointy-top hexagon points for a box of the given size. */
function hexPoints(size: number, inset = 1) {
  const r = size / 2 - inset;
  const c = size / 2;
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${c + r * Math.cos(a)},${c + r * Math.sin(a)}`;
  }).join(' ');
}

export function GraphView(props: GraphViewProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvas {...props} />
    </ReactFlowProvider>
  );
}

interface GraphViewProps {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
}

function GraphCanvas({ view, objects, types, spaces, showSpace }: GraphViewProps) {
  const rows = useViewObjects(view, objects, types);
  const relations = useAllRelations();
  const relationTypes = useRelationTypes();
  const graph = useMemo(() => buildGraph(rows, relations), [rows, relations]);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const { fitView } = useReactFlow();

  const [groupBy, setGroupBy] = useState<GroupBy>(showSpace ? 'space' : 'type');
  const [hovered, setHovered] = useState<Id | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<GraphNode>([]);

  const positions = useRef(new Map<Id, { x: number; y: number }>());
  const simulation = useRef<Simulation<SimNode, undefined> | null>(null);
  const simNodes = useRef(new Map<Id, SimNode>());
  const latest = useRef({ graph, types, spaces, groupBy });
  latest.current = { graph, types, spaces, groupBy };
  /** Fit the view once the layout has roughly settled (first time, then after a regroup). */
  const fitPending = useRef(true);

  const groupOf = useCallback(
    (o: AlvObject, by: GroupBy) => (by === 'space' ? o.spaceId : by === 'type' ? (types.byId.get(o.typeId)?.key ?? '?') : 'all'),
    [types],
  );

  /** Turns simulation positions + current data into React Flow nodes. */
  const render = useCallback(() => {
    const { graph, types, spaces, groupBy } = latest.current;
    const objectNodes: ObjectNode[] = graph.nodes.map((o) => {
      const type = types.byId.get(o.typeId);
      const statusDef = type?.properties.find((p) => p.key === 'status');
      const status = statusDef ? findOption(statusDef, o.properties.status ?? null) : undefined;
      const p = positions.current.get(o.id) ?? { x: 0, y: 0 };
      return {
        id: o.id,
        type: 'object',
        position: p,
        data: {
          object: o,
          icon: type?.icon ?? 'box',
          color: typeColor(type?.key),
          radius: radiusFor(graph.degree.get(o.id) ?? 0),
          tone: status?.tone ?? null,
        },
      };
    });

    const zones: ZoneNode[] = [];
    if (groupBy !== 'none') {
      const members = new Map<string, Array<{ x: number; y: number; r: number }>>();
      for (const n of objectNodes) {
        const key = groupOf(n.data.object, groupBy);
        members.set(key, [...(members.get(key) ?? []), { ...n.position, r: n.data.radius + 28 }]);
      }
      for (const [key, points] of members) {
        const c = enclosing(points);
        // The hexagon's inner circle must hold the cluster: R = r / cos(30°).
        const size = (2 * (c.r + 16)) / Math.cos(Math.PI / 6);
        const space = groupBy === 'space' ? spaces.get(key) : undefined;
        const type = groupBy === 'type' ? types.byKey.get(key) : undefined;
        zones.push({
          id: `zone:${key}`,
          type: 'zone',
          position: { x: c.x, y: c.y },
          draggable: false,
          selectable: false,
          focusable: false,
          zIndex: -1,
          data: {
            label: space?.name ?? type?.pluralName ?? key,
            glyph: space?.icon ?? null,
            color: groupBy === 'type' ? typeColor(type?.key) : 'var(--color-amber)',
            size,
          },
        });
      }
    }
    setNodes((previous) => {
      // Keep React Flow's own state (selection, measured size) across ticks.
      const before = new Map(previous.map((n) => [n.id, n]));
      return [...zones, ...objectNodes].map((n) => {
        const old = before.get(n.id);
        return old ? ({ ...old, position: n.position, data: n.data } as GraphNode) : n;
      });
    });
  }, [groupOf, setNodes]);

  // Structure (which nodes, which edges, grouping) → a new simulation.
  const structure = `${graph.nodes.map((n) => n.id).join(',')}|${graph.edges.map((e) => e.id).join(',')}|${groupBy}`;
  useEffect(() => {
    const { graph } = latest.current;
    const previous = simNodes.current;
    const next = new Map<Id, SimNode>();
    for (const o of graph.nodes) {
      const known = positions.current.get(o.id);
      const old = previous.get(o.id);
      next.set(o.id, {
        id: o.id,
        group: groupOf(o, groupBy),
        radius: radiusFor(graph.degree.get(o.id) ?? 0),
        // New nodes appear near the centre and spread out: that's the entrance animation.
        x: old?.x ?? known?.x ?? (Math.random() - 0.5) * 80,
        y: old?.y ?? known?.y ?? (Math.random() - 0.5) * 80,
      });
    }
    simNodes.current = next;

    simulation.current?.stop();
    const sim = createSimulation([...next.values()], graph.edges, groupBy !== 'none');
    let ticks = 0;
    sim.on('tick', () => {
      for (const n of next.values()) positions.current.set(n.id, { x: n.x ?? 0, y: n.y ?? 0 });
      render();
      if (fitPending.current && ++ticks === 45) {
        fitPending.current = false;
        void fitView({ padding: 0.16, duration: 800 }); // room for the zone labels above each cell
      }
    });
    simulation.current = sim as unknown as Simulation<SimNode, undefined>;
    return () => void sim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structure]);

  // Data-only changes (a title, a status) re-render without moving anything.
  useEffect(render, [rows, render]);

  const edges: RelationEdge[] = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        type: 'relation',
        source: e.source,
        target: e.target,
        sourceHandle: 'c',
        targetHandle: 'c',
        selectable: false,
        data: { label: relationTypes.get(e.typeId)?.label ?? '' },
      })),
    [graph.edges, relationTypes],
  );

  const regroup = (by: GroupBy) => {
    fitPending.current = true;
    setGroupBy(by);
  };

  const legend = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of graph.nodes) counts.set(o.typeId, (counts.get(o.typeId) ?? 0) + 1);
    return [...counts.entries()].map(([typeId, count]) => ({ type: types.byId.get(typeId), count }));
  }, [graph.nodes, types]);

  const focus = useMemo(() => ({ focusId: hovered ?? selectedId, neighbors: graph.neighbors }), [hovered, selectedId, graph.neighbors]);

  return (
    <Focus.Provider value={focus}>
      <div className="h-full" data-testid="graph-view">
        <ReactFlow<GraphNode, RelationEdge>
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodeOrigin={[0.5, 0.5]}
          nodesConnectable={false}
          minZoom={0.2}
          maxZoom={2.5}
          onNodeClick={(_, n) => n.type === 'object' && select(n.id)}
          onNodeMouseEnter={(_, n) => n.type === 'object' && setHovered(n.id)}
          onNodeMouseLeave={() => setHovered(null)}
          onNodeDragStart={(_, n) => {
            const s = simNodes.current.get(n.id);
            if (!s) return;
            s.fx = n.position.x;
            s.fy = n.position.y;
            simulation.current?.alphaTarget(0.25).restart();
          }}
          onNodeDrag={(_, n) => {
            const s = simNodes.current.get(n.id);
            if (!s) return;
            s.fx = n.position.x;
            s.fy = n.position.y;
          }}
          onNodeDragStop={(_, n) => {
            const s = simNodes.current.get(n.id);
            if (!s) return;
            s.fx = null;
            s.fy = null;
            simulation.current?.alphaTarget(0);
          }}
          onPaneClick={() => select(null)}
        >
          <Background variant={BackgroundVariant.Dots} gap={26} size={1.1} />
          <Controls showInteractive={false} position="bottom-right" />
          <Panel position="top-right">
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface/90 p-1 backdrop-blur">
              <span className="px-2 text-[11.5px] text-ink-faint">Regrouper</span>
              {(
                [
                  ['space', 'par alvéole'],
                  ['type', 'par type'],
                  ['none', 'non'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={groupBy === value}
                  onClick={() => regroup(value)}
                  className={`rounded-md px-2 py-1 ${groupBy === value ? 'bg-surface-3 text-ink' : 'text-ink-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                aria-label="Recentrer"
                title="Recentrer"
                onClick={() => void fitView({ padding: 0.15, duration: 500 })}
                className="ml-1 rounded-md p-1.5 text-ink-muted hover:bg-surface-3 hover:text-ink"
              >
                <Crosshair size={14} />
              </button>
            </div>
          </Panel>
          <Panel position="bottom-left">
            <ul className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg border border-line bg-surface/90 px-3 py-2 backdrop-blur" aria-label="Légende">
              {legend.map(({ type, count }) => (
                <li key={type?.id ?? '?'} className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
                  <svg viewBox="0 0 12 12" className="size-2.5" aria-hidden>
                    <polygon points={hexPoints(12, 0.5)} fill={typeColor(type?.key)} />
                  </svg>
                  {type?.pluralName ?? '?'} <span className="font-mono text-ink-faint">{count}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </ReactFlow>
      </div>
    </Focus.Provider>
  );
}

function ObjectNodeView({ id, data }: NodeProps<ObjectNode>) {
  const { focusId, neighbors } = useContext(Focus);
  const selected = useUi((s) => s.selectedId === id);
  const inFocus = !focusId || focusId === id || neighbors.get(focusId)?.has(id);
  const size = data.radius * 2;

  return (
    <div
      data-testid="graph-node"
      className={`relative cursor-pointer transition-opacity duration-200 ${inFocus ? 'opacity-100' : 'opacity-20'}`}
      style={{ width: size, height: size }}
    >
      <Handle type="source" id="c" position={Position.Top} className="alv-graph-handle" isConnectable={false} />
      <Handle type="target" id="c" position={Position.Top} className="alv-graph-handle" isConnectable={false} />
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="absolute inset-0 size-full overflow-visible"
        style={selected ? { filter: 'drop-shadow(0 0 10px rgb(240 167 58 / 0.55))' } : undefined}
        aria-hidden
      >
        <polygon
          points={hexPoints(size, 1.5)}
          fill="var(--color-surface-2)"
          stroke={selected ? 'var(--color-amber)' : data.color}
          strokeWidth={selected ? 2.5 : 1.5}
          strokeLinejoin="round"
        />
        <polygon points={hexPoints(size, size * 0.16)} fill={data.color} fillOpacity={0.12} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center" style={{ color: data.color }}>
        <TypeIcon name={data.icon} size={Math.round(data.radius * 0.62)} />
      </span>
      {data.tone && (
        <span
          className="absolute top-[14%] right-[10%] size-2 rounded-full ring-2 ring-bg"
          style={{ background: `var(--color-${toneVar(data.tone)})` }}
          aria-hidden
        />
      )}
      <span
        className={`pointer-events-none absolute top-full left-1/2 mt-1.5 line-clamp-2 w-40 -translate-x-1/2 text-center text-[11.5px] leading-tight ${
          selected ? 'font-medium text-ink' : 'text-ink-muted'
        }`}
      >
        {data.object.title || 'Sans titre'}
      </span>
    </div>
  );
}

const toneVar = (tone: OptionTone) =>
  ({ neutral: 'ink-faint', accent: 'amber', info: 'info', success: 'success', warning: 'warning', danger: 'danger' })[tone];

function ZoneNodeView({ data }: NodeProps<ZoneNode>) {
  return (
    <div className="pointer-events-none relative" style={{ width: data.size, height: data.size }} data-testid="graph-zone">
      <svg viewBox={`0 0 ${data.size} ${data.size}`} className="absolute inset-0 size-full" aria-hidden>
        <polygon
          points={hexPoints(data.size, 2)}
          fill={data.color}
          fillOpacity={0.035}
          stroke={data.color}
          strokeOpacity={0.35}
          strokeWidth={1.25}
          strokeDasharray="6 6"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className="absolute left-1/2 -translate-x-1/2 text-[12px] font-semibold tracking-wide whitespace-nowrap uppercase"
        style={{ bottom: '100%', marginBottom: 6, color: data.color }}
      >
        {data.label}
      </span>
    </div>
  );
}

function RelationEdgeView({ source, target, sourceX, sourceY, targetX, targetY, data }: EdgeProps<RelationEdge>) {
  const { focusId } = useContext(Focus);
  const lit = focusId !== null && (source === focusId || target === focusId);
  const [path, labelX, labelY] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  return (
    <>
      <BaseEdge
        path={path}
        style={{
          stroke: lit ? 'var(--color-amber)' : 'var(--color-line-strong)',
          strokeWidth: lit ? 1.75 : 1.1,
          opacity: focusId && !lit ? 0.15 : 1,
          transition: 'opacity 200ms, stroke 200ms',
        }}
      />
      {lit && data?.label && (
        <EdgeLabelRenderer>
          <span
            className="pointer-events-none absolute rounded border border-amber/40 bg-surface px-1.5 py-0.5 text-[10.5px] text-amber-strong"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { object: ObjectNodeView, zone: ZoneNodeView };
const edgeTypes = { relation: RelationEdgeView };
