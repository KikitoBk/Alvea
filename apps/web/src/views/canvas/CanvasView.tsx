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
  ViewportPortal,
  getBezierPath,
  useInternalNode,
  useNodesState,
  useReactFlow,
  useViewport,
  type InternalNode,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type EdgeProps,
  type Node,
  type NodeProps,
  type OnNodesChange,
} from '@xyflow/react';
import { cardChoices, formatWhen, mainDateKey, shownValue, autoPlace,
  buildGraph,
  cameraFor,
  findOption,
  frameOf,
  isInFrame,
  type AlvObject,
  type Area,
  type CanvasLayout,

  type Id,
  type ObjectType,
  type PropertyValues,
  type Space,
  type ViewDef } from '@alvea/model';
import { ON_CANVAS, cardUnder, inkColor, type Box as InkBox } from '@alvea/model/ink';
import { CalendarDays, Paperclip, PenLine, PenTool, Plus, Route, SquareCheck, StickyNote } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState, type ReactNode, type WheelEvent } from 'react';
import { MAKE } from '../../components/CreateMenu';
import { FileThumb, pickFiles, useAddFiles } from '../../components/Files';
import { Badge, TypeIcon, typeColor } from '../../components/ui';
import { useAllRelations, useDb, useRelationTypes, useViewLayouts, type TypeIndex } from '../../data/hooks';
import { useHere } from '../../data/places';
import { createRelation, deleteRelation, setViewLayouts } from '../../data/repo';
import { InkDesk } from '../../ink/InkDesk';
import type { Look } from '../../ink/InkSurface';
import { useCanvasInk } from '../../state/ink';
import { useUi } from '../../state/ui';
import { closeVoyage, onCanvas, openVoyage, useVoyage } from '../../state/voyage';
import { useViewObjects } from '../viewModel';
import { cardLayout } from '../graph/forces';
import { stagePadding, UNDER_BAR } from '../stage';
import { FLOW_WORDS } from '../flowWords';
import { DrawingView, originOf, roomOf, type DrawingNode } from './DrawingNode';
import { NOTE_HEIGHT, NOTE_WIDTH, NoteCard, useNotes, type NoteNode } from './NoteCard';
import { PresenterBar } from './PresenterBar';
import { useCamera } from './useCamera';
import { useDrawings } from './useDrawings';
import { usePresenter, type Stop } from './usePresenter';
import { useVoyagePlan } from './useVoyagePlan';
import { VoyageStrip, type Piece } from './VoyageStrip';
import './voyage.css';

interface CardData extends Record<string, unknown> {
  object: AlvObject;
  type: ObjectType | undefined;
  spaceName: string | null;
}
type CardNode = Node<CardData, 'card'>;
type CanvasNode = CardNode | NoteNode | DrawingNode;
type RelationEdge = Edge<{ label: string; focused: boolean; dimmed: boolean }, 'relation'>;

const CARD_WIDTH = 248;
/** Typical card height, for the first layout (cards vary a little). */
const CARD_HEIGHT = 96;
/** How far, and how close, one looks. */
const [FAR, CLOSE] = [0.15, 3];
/** A drawing is over the cards, the one being carried too. */
const OVER = 1500;

export interface CanvasViewProps {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
  /** Creates an object in the current space and returns its id. A note stays closed: it is written in place. */
  onCreate: (properties?: PropertyValues, typeKey?: string, title?: string, id?: Id) => Promise<Id | undefined>;
  /** Where added files go. */
  spaceId: Id | null;
}

export function CanvasView(props: CanvasViewProps) {
  return (
    <ReactFlowProvider>
      <CanvasBoard {...props} />
    </ReactFlowProvider>
  );
}

/** Where things are: in this one, or else where they were for the whole alvéole (see `placedIn`). */
function useLayoutsHere(view: ViewDef, rows: readonly AlvObject[]): Map<Id, CanvasLayout> | null {
  const mine = useViewLayouts<CanvasLayout>(view.id);
  const before = useViewLayouts<CanvasLayout>(view.placedIn ?? '');
  return useMemo(() => {
    if (!mine || (view.placedIn && !before)) return null;
    if (!before?.size) return mine;
    return new Map([...rows.flatMap((o) => (before.has(o.id) ? [[o.id, before.get(o.id)!] as const] : [])), ...mine]);
  }, [mine, before, view.placedIn, rows]);
}

/** How long the place of a thing can take to be read after the thing itself. */
const READ_MS = 250;
/** On a busy device, it is there and still not read: past that, it is not one that can be read. */
const MOST_MS = 4000;
/**
 * Where each thing is. A thing and its place are read one after the other: what
 * has just come, or is just leaving, is somewhere else in between. Its place is
 * then the last one it had, or it waits (`waits`), until the database says that
 * it really has none.
 */
function usePlaces(view: ViewDef, rows: readonly AlvObject[]) {
  const db = useDb();
  const layouts = useLayoutsHere(view, rows);
  const [, again] = useReducer((n: number) => n + 1, 0);
  /** The last place each was seen at, here. */
  const last = useRef(new Map<Id, CanvasLayout>());
  useMemo(() => layouts?.forEach((at, id) => last.current.set(id, at)), [layouts]);
  /** Those that have none: what is there as one opens it is not waited for. */
  const bare = useRef<Set<Id> | null>(null);
  if (layouts && bare.current === null) bare.current = new Set(rows.map((o) => o.id));
  const missing = rows.flatMap((o) => {
    if (!layouts || !bare.current) return [o.id];
    if (!layouts.has(o.id)) return last.current.size > 0 && !bare.current.has(o.id) ? [o.id] : [];
    bare.current.delete(o.id);
    return [];
  });
  const key = missing.join();
  useEffect(() => {
    if (!key || !layouts) return;
    const ids = key.split(',');
    const since = performance.now();
    let here = true;
    let t = window.setTimeout(check, READ_MS);
    async function check() {
      const found = await db.getAll<{ id: Id; placed: number }>(
        'SELECT id, EXISTS (SELECT 1 FROM view_items i WHERE i.object_id = o.id AND i.view_id IN (?, ?)) AS placed FROM objects o WHERE o.id IN (SELECT value FROM json_each(?)) AND o.deleted_at IS NULL',
        [view.id, view.placedIn ?? '', JSON.stringify(ids)],
      );
      if (!here) return;
      const none = found.filter((o) => !o.placed || performance.now() - since > MOST_MS);
      for (const o of none) bare.current?.add(o.id);
      if (none.length > 0) again();
      if (none.length < ids.length) t = window.setTimeout(check, READ_MS);
    }
    return () => {
      here = false;
      window.clearTimeout(t);
    };
  }, [key, layouts, db, view.id, view.placedIn]);

  const held = useMemo(() => new Map(key.split(',').flatMap((id) => (last.current.has(id) ? [[id, last.current.get(id)!] as const] : []))), [key]);
  const positions = useMemo(() => autoPlace(rows, new Map([...(layouts ?? []), ...held])), [rows, layouts, held]);
  const waits = useMemo(() => new Set(key.split(',').filter((id) => !held.has(id))), [key, held]);
  /** Nobody ever put anything here. */
  const blank = layouts !== null && layouts.size === 0 && last.current.size === 0;
  return { layouts, positions, waits, blank };
}

function CanvasBoard({ view, objects, types, spaces, showSpace, onCreate, spaceId }: CanvasViewProps) {
  const addFiles = useAddFiles();
  const { inside } = useHere();
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const { layouts, positions, waits, blank } = usePlaces(view, rows);
  const relations = useAllRelations();
  const relationTypes = useRelationTypes();
  const graph = useMemo(() => buildGraph(rows, relations), [rows, relations]);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const { screenToFlowPosition, fitView, getNodes, getViewport, setViewport } = useReactFlow<CanvasNode, RelationEdge>();

  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>([]);
  /** This opening is the first one: the cards are being laid out. */
  const laidOut = useRef(false);
  /** True once every card has a saved position and the view has been fitted. */
  const [ready, setReady] = useState(false);
  const hasLayouts = layouts !== null && layouts.size > 0;
  useEffect(() => {
    if ((!hasLayouts && rows.length > 0) || laidOut.current) return;
    const t = setTimeout(() => setReady(true), 700); // after the fit animation
    return () => clearTimeout(t);
  }, [hasLayouts, rows.length]);
  const [pending, setPending] = useState<{ source: Id; target: Id; x: number; y: number } | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const wrapper = useRef<HTMLDivElement>(null);

  // First opening of an empty canvas: lay cards out by their relations, once,
  // and save it, so the canvas starts readable and then belongs to the user.
  useEffect(() => {
    if (laidOut.current || !blank || rows.length === 0) return;
    laidOut.current = true;
    const initial = cardLayout(
      rows.map((o) => o.id),
      graph.edges,
      { width: CARD_WIDTH, height: CARD_HEIGHT },
    );
    void setViewLayouts(
      db,
      view,
      [...initial].map(([objectId, layout]) => ({ objectId, layout })),
      { auto: true },
    );
  }, [blank, rows, graph.edges, db, view]);
  // Framed once the cards are where they were put, however long that takes.
  const framed = useRef(false);
  useEffect(() => {
    if (!laidOut.current || framed.current || !hasLayouts || nodes.length === 0) return;
    if (!nodes.every((n) => n.position.x === positions.get(n.id)?.x && n.position.y === positions.get(n.id)?.y)) return;
    framed.current = true;
    void fitView({ padding: stagePadding(), duration: 500, maxZoom: 1 }).then(() => setReady(true));
  }, [nodes, positions, hasLayouts, fitView]);

  // Read by callbacks that outlive a render.
  const saved = useRef(positions);
  saved.current = positions;
  /** Saves a place without losing the size a note was given, or what a drawing is on (null: no longer on anything). */
  const place = useCallback(
    (moved: Array<{ id: Id; x: number; y: number; w?: number; h?: number; k?: number; on?: Id | null }>) =>
      setViewLayouts(
        db,
        view,
        moved.map(({ id, x, y, w, h, k, on }) => {
          const before = saved.current.get(id);
          const width = w ?? before?.w;
          const height = h ?? before?.h;
          const larger = k ?? before?.k ?? 1;
          const under = on === undefined ? before?.on : on;
          return {
            objectId: id,
            layout: { x: Math.round(x), y: Math.round(y), ...(width && height ? { w: Math.round(width), h: Math.round(height) } : {}), ...(Math.abs(larger - 1) > 0.001 ? { k: Math.round(larger * 1000) / 1000 } : {}), ...(under ? { on: under } : {}) },
          };
        }),
      ),
    [db, view],
  );

  // What is drawn by hand (decision 0058).
  const [drawing, setDrawing] = useState(false);
  /** What one can draw on, or see something drawn on, in units of drawing. */
  const cards = (): Array<{ id: Id; box: InkBox }> =>
    getNodes().flatMap((n) => {
      if (n.type === 'drawing') return [];
      const [w, h] = [n.measured?.width ?? CARD_WIDTH, n.measured?.height ?? CARD_HEIGHT];
      return [{ id: n.id, box: { left: n.position.x / ON_CANVAS, top: n.position.y / ON_CANVAS, right: (n.position.x + w) / ON_CANVAS, bottom: (n.position.y + h) / ON_CANVAS } }];
    });
  const drawings = useMemo(() => rows.filter((o) => types.of(o)?.key === 'drawing'), [rows, types]);
  const { laid, ink, begin, finish } = useDrawings({
    drawings,
    positions,
    saved: layouts,
    cards,
    zoom: () => getViewport().zoom,
    make: async (id, at) => {
      // The first thing on an empty canvas stays where one draws it.
      laidOut.current = framed.current = true;
      if (await onCreate({}, 'drawing', 'Dessin', id)) await place([{ id, x: at.x, y: at.y, on: at.on }]);
    },
  });
  const draw = () => {
    begin();
    // Still coming into view: there at once, or it would slip away under the pen.
    if (!ready) void fitView({ padding: stagePadding(), maxZoom: 1 });
    setNodes((all) => all.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setDrawing(true);
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const asked = useCanvasInk((s) => s.asked);
  useEffect(() => {
    if (!asked) return;
    useCanvasInk.setState({ asked: false });
    drawRef.current();
  }, [asked]);
  // The drawing one goes on with comes in front, once it is there.
  const goOn = useCanvasInk((s) => s.at);
  const there = goOn !== null && nodes.some((n) => n.id === goOn);
  useEffect(() => {
    if (!there || !ready) return;
    useCanvasInk.setState({ at: null });
    void fitView({ nodes: [{ id: goOn! }], padding: 0.4, maxZoom: 1.5, duration: 400 });
  }, [there, ready, goOn, fitView]);

  /** Let go a moment ago, and where each was before: it stays under the hand until its new place is read, or it would jump back and forth. */
  const letGo = useRef(new Map<Id, { x: number; y: number }>());
  /** Moved, and moved back before the first was read: nothing new would come, and it would stay where it was let go. */
  const [settled, settle] = useState(0);
  // Database → nodes. A node being dragged keeps its live position.
  useEffect(() => {
    setNodes((previous) => {
      const before = new Map(previous.map((n) => [n.id, n]));
      // Drawn a moment ago, it is there already.
      const stays = (id: Id, at: { x: number; y: number }) => {
        const [old, from] = [before.get(id), letGo.current.get(id)];
        if (old?.dragging) return old.position;
        if (old && from && from.x === at.x && from.y === at.y) return old.position;
        letGo.current.delete(id);
        return null;
      };
      const later = (id: Id) => waits.has(id) && !before.has(id);
      const flat = rows.flatMap((o): CanvasNode[] => {
        if (types.of(o)?.key === 'drawing' || later(o.id)) return [];
        const old = before.get(o.id);
        const type = types.of(o);
        const spaceName = showSpace ? (spaces.get(o.spaceId)?.name ?? null) : null;
        if (type?.key === 'note') {
          const at = positions.get(o.id) ?? { x: 0, y: 0 };
          return [{
            id: o.id,
            type: 'note',
            position: stays(o.id, at) ?? { x: at.x, y: at.y },
            width: at.w ?? NOTE_WIDTH,
            height: at.h ?? NOTE_HEIGHT,
            selected: old?.selected ?? false,
            deletable: false,
            data: { object: o, type, spaceName, onResized: (id, box) => void place([{ id, ...box }]) },
          } satisfies NoteNode];
        }
        const spot = positions.get(o.id) ?? { x: 0, y: 0 };
        return [{
          id: o.id,
          type: 'card',
          position: stays(o.id, spot) ?? { x: spot.x, y: spot.y },
          selected: old?.selected ?? false,
          deletable: false, // objects are trashed from the context panel, never by a stray key
          data: { object: o, type, spaceName },
        } satisfies CardNode];
      });
      const drawn = laid.flatMap(({ id, at, box, shown }): DrawingNode[] => {
        if (!box || later(id)) return [];
        const old = before.get(id);
        const object = drawings.find((o) => o.id === id) ?? { id, spaceId: spaceId ?? '', typeId: 'type.drawing', title: 'Dessin', properties: {}, content: null, createdAt: '', updatedAt: '', deletedAt: null };
        const { x, y, width, height } = roomOf(box, at);
        const under = at.on && rows.find((o) => o.id === at.on);
        return [
          {
            id,
            type: 'drawing',
            position: stays(id, at) ?? { x, y },
            width,
            height,
            zIndex: OVER,
            selected: old?.selected ?? false,
            deletable: false,
            style: { pointerEvents: 'none' },
            data: {
              object,
              type: types.of(object),
              spaceName: showSpace ? (spaces.get(object.spaceId)?.name ?? null) : null,
              strokes: shown,
              box,
              onPaper: Boolean(under) && types.of(under as AlvObject)?.key === 'note',
              onResized: (it, to) => void place([{ id: it, ...originOf(box, to) }]),
              onDraw: () => drawRef.current(),
            },
          },
        ];
      });
      return [...flat, ...drawn];
    });
  }, [rows, positions, types, spaces, showSpace, setNodes, place, drawings, spaceId, laid, waits, settled]);

  /** What is drawn on a card goes with it. */
  const followersOf = (id: Id, but: ReadonlySet<Id>) => laid.filter((l) => l.at.on === id && l.box && !but.has(l.id));
  const onMoved: OnNodesChange<CanvasNode> = (changes) => {
    const carried = changes.getByType('position');
    const moved = new Set(carried.map((c) => c.id));
    const at = new Map(getNodes().map((n) => [n.id, n.position]));
    const more = carried.flatMap((c) => {
      const from = at.get(c.id);
      if (!c.position || !from) return [];
      const by = { x: c.position.x - from.x, y: c.position.y - from.y };
      return followersOf(c.id, moved).flatMap((l) => {
        const p = at.get(l.id);
        return p ? [{ type: 'position' as const, id: l.id, dragging: c.dragging, position: { x: p.x + by.x, y: p.y + by.y } }] : [];
      });
    });
    if (more.length > 0) changes.add(more);
    onNodesChange(changes);
  };
  const onDropped = (dragged: readonly CanvasNode[]) => {
    const all = new Set(dragged.map((n) => n.id));
    const under = cards();
    const moves: Parameters<typeof place>[0] = dragged.flatMap((n) => {
      const { x, y } = n.position;
      if (n.type !== 'drawing') {
        const from = saved.current.get(n.id) ?? n.position;
        return [{ id: n.id, x, y }, ...followersOf(n.id, all).map((l) => ({ id: l.id, x: l.at.x + x - from.x, y: l.at.y + y - from.y }))];
      }
      const drawn = laid.find((l) => l.id === n.id);
      if (!drawn?.box) return [];
      // Carried with its card, it stays on it; alone, it is on what it is now over.
      const on = drawn.at.on && all.has(drawn.at.on) ? drawn.at.on : cardUnder({ left: x / ON_CANVAS, top: y / ON_CANVAS, right: (x + (n.width ?? 0)) / ON_CANVAS, bottom: (y + (n.height ?? 0)) / ON_CANVAS }, under);
      return [{ id: n.id, ...originOf(drawn.box, { x, y }, drawn.at.k), on }];
    });
    for (const { id } of moves) {
      const from = laid.find((l) => l.id === id)?.at ?? saved.current.get(id);
      if (from) letGo.current.set(id, { x: from.x, y: from.y });
    }
    const held = new Map(letGo.current);
    void Promise.resolve(place(moves)).finally(() =>
      window.setTimeout(() => {
        const late = [...held].filter(([id, from]) => letGo.current.get(id) === from);
        for (const [id] of late) letGo.current.delete(id);
        if (late.length > 0) settle((n) => n + 1);
      }, READ_MS),
    );
  };

  // A voyage through it (decision 0059).
  const mode = useVoyage((s) => (s.view === view.id ? s.mode : null));
  const [preparing, presenting] = [mode === 'prepare', mode === 'present'];
  const boxes = () => getNodes().map((n) => ({ id: n.id, box: { x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? CARD_WIDTH, h: n.measured?.height ?? n.height ?? CARD_HEIGHT } }));
  const camera = useCamera(wrapper);
  /** The part of the canvas that nothing is laid over while one prepares, on the screen. */
  const free = (): Area => {
    const [stage, strip] = [wrapper.current!.getBoundingClientRect(), wrapper.current!.querySelector('[data-testid="voyage-strip"]')?.getBoundingClientRect()];
    const top = parseFloat(stagePadding().top) - 14;
    return { x: 0, y: top, w: stage.width, h: Math.max(120, (strip?.top ?? stage.bottom) - stage.top - 12 - top) };
  };
  const seen = (): Area => {
    const [{ x, y, zoom }, at] = [getViewport(), free()];
    return { x: (at.x - x) / zoom, y: (at.y - y) / zoom, w: at.w / zoom, h: at.h / zoom };
  };
  const inStep = ({ step, frame }: Stop) => boxes().filter(({ id, box }) => id === step.card || isInFrame(box, frame)).map((b) => b.box);
  const chosen = preparing ? nodes.filter((n) => n.selected).map((n) => n.id) : [];
  const where = useMemo(() => new Map([...(layouts ?? []), ...positions]), [layouts, positions]);
  const titles = useMemo(() => new Map(rows.map((o) => [o.id, o.title])), [rows]);
  const { plan, stops } = useVoyagePlan({ view, positions: where, titles, boxes, seen, chosen, onAdded: () => choose(() => false) });
  const choose = (is: (n: CanvasNode) => boolean) => setNodes((all) => all.map((n) => (Boolean(n.selected) === is(n) ? n : { ...n, selected: is(n) })));
  const stepId = useVoyage((s) => s.step);
  const see = (id: string) => {
    const stop = stops.find((s) => s.step.id === id);
    if (!stop) return;
    useVoyage.setState({ step: id });
    // In the room that is left, not under what is laid over it.
    const at = free();
    const to = cameraFor(stop.frame, inStep(stop), at);
    const { w, h } = camera.screen();
    void camera.fly({ ...to, x: to.x + (w / 2 - at.x - at.w / 2) / to.zoom, y: to.y + (h / 2 - at.y - at.h / 2) / to.zoom });
  };
  const prepare = () => {
    select(null);
    choose(() => false);
    openVoyage(view.id, 'prepare');
  };
  const present = () => {
    choose(() => false);
    // From where one is in it; at its end, from its beginning.
    if (!stops.slice(0, -1).some((s) => s.step.id === stepId)) useVoyage.setState({ step: stops[0]?.step.id ?? null });
    openVoyage(view.id, 'present');
    // It has to be asked for by the hand that touches. Refused, one presents without.
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  };
  const closeRef = useRef(() => {});
  closeRef.current = () => {
    // One thing at a time: what is chosen, then the voyage.
    if (chosen.length > 0) return choose(() => false);
    closeVoyage();
  };
  useEffect(() => {
    if (!preparing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement).closest?.('input, textarea, [data-testid="voyage-step"]') && closeRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preparing]);
  useEffect(() => onCanvas(view.id), [view.id]);
  const voyageAsked = useVoyage((s) => s.asked);
  useEffect(() => {
    if (voyageAsked) prepare();
  }, [voyageAsked]);
  // While one prepares, a drag of a card does not draw every thumbnail again at each move.
  const still = useDeferredValue(nodes);
  const pieces = useMemo(
    (): Piece[] =>
      preparing
        ? still.map((n) => {
            const box = { x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? CARD_WIDTH, h: n.measured?.height ?? n.height ?? CARD_HEIGHT };
            const { object, type } = n.data as CardData;
            return { id: n.id, box, color: typeColor(type), note: n.type === 'note' ? String(object.properties.color ?? 'honey') : null, ...(n.type === 'drawing' ? { ink: { strokes: n.data.strokes, box: n.data.box } } : {}) };
          })
        : [],
    [preparing, still],
  );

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
    // What is drawn around cards does not hide them.
    const other = getNodes().sort((a, b) => Number(a.type === 'drawing') - Number(b.type === 'drawing')).find((n) => {
      const w = n.measured?.width ?? CARD_WIDTH;
      const h = n.measured?.height ?? CARD_HEIGHT;
      return at.x >= n.position.x && at.x <= n.position.x + w && at.y >= n.position.y && at.y <= n.position.y + h;
    })?.id;
    if (!other) return;
    const fromSource = state.fromHandle?.type !== 'target';
    askRelation(fromSource ? state.fromNode.id : other, fromSource ? other : state.fromNode.id, point.clientX, point.clientY);
  };

  const writeAt = async (clientX: number, clientY: number) => {
    const at = screenToFlowPosition({ x: clientX, y: clientY });
    const id = await onCreate({ color: useNotes.getState().color }, 'note');
    if (!id) return;
    useNotes.setState({ editing: id });
    await place([{ id, x: at.x - NOTE_WIDTH / 2, y: at.y - 24 }]);
  };
  const createTaskAt = async (clientX: number, clientY: number) => {
    const at = screenToFlowPosition({ x: clientX, y: clientY });
    const id = await onCreate();
    if (id) await place([{ id, x: at.x - CARD_WIDTH / 2, y: at.y - 30 }]);
  };
  const createAt = async (typeKey: string, clientX: number, clientY: number) => {
    const at = screenToFlowPosition({ x: clientX, y: clientY });
    const id = await onCreate({}, typeKey);
    if (id) await place([{ id, x: at.x - CARD_WIDTH / 2, y: at.y - 30 }]);
  };
  const addFilesAt = async (files: File[], clientX: number, clientY: number) => {
    if (!spaceId || files.length === 0) return;
    const at = screenToFlowPosition({ x: clientX, y: clientY });
    const ids = await addFiles(files, { spaceId, attachTo: view.query.within ?? inside?.id });
    await place(ids.map((id, i) => ({ id, x: at.x - CARD_WIDTH / 2 + (i % 4) * (CARD_WIDTH + 24), y: at.y - 60 + Math.floor(i / 4) * 240 })));
  };
  const nudge = useRef(0);
  /** The middle of what is visible: under the bar, beside an open panel. */
  const middle = (): [number, number] => {
    const box = wrapper.current!.getBoundingClientRect();
    const panel = selectedId !== null && box.width > 1000 ? 420 : 0;
    // Each addition a step aside from the last, so none hides another.
    const step = (nudge.current++ % 6) * 44;
    return [box.left + (box.width - panel) / 2 - 110 + step, box.top + box.height / 2 - 150 + step];
  };

  const presenter = usePresenter({ stage: wrapper, camera, stops: presenting ? stops : NO_STOPS, nodes, edges, boxes, seat: (stop) => cameraFor(stop.frame, inStep(stop), camera.screen()), ready });
  const bare = drawing || mode !== null;

  return (
    <div
      ref={wrapper}
      className="relative h-full"
      data-testid="canvas-view"
      data-ready={ready}
      data-drawing={drawing ? 'canvas' : undefined}
      data-preparing={preparing || undefined}
      data-presenting={presenting || undefined}
      // A finger on what flies holds it.
      onPointerDownCapture={(e) => (e.target as Element).closest('.react-flow') && camera.stop()}
      onDoubleClickCapture={(e) => mode && e.stopPropagation()}
      onContextMenuCapture={(e) => {
        if (!presenting) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).classList.contains('react-flow__pane')) void writeAt(e.clientX, e.clientY);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault(); // tells the app-wide drop that this one is taken
        void addFilesAt([...e.dataTransfer.files], e.clientX, e.clientY);
      }}
    >
      <ReactFlow<CanvasNode, RelationEdge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onMoved}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        ariaLabelConfig={FLOW_WORDS}
        fitView
        fitViewOptions={{ padding: stagePadding(), maxZoom: 1 }}
        minZoom={FAR}
        maxZoom={CLOSE}
        zoomOnDoubleClick={false}
        deleteKeyCode={['Backspace', 'Delete']}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        onEdgesDelete={(deleted) => deleted.forEach((e) => void deleteRelation(db, e.id))}
        nodesDraggable={!presenting}
        nodesConnectable={mode === null}
        elementsSelectable={mode === null}
        {...(presenting ? presenter.hands : {})}
        onPaneClick={() => (presenting ? presenter.tap() : preparing && choose(() => false))}
        onEdgeClick={() => presenting && presenter.tap()}
        // A note is worked on in place; its panel opens from its toolbar. While one prepares, one chooses what a step is about.
        onNodeClick={(e, n) => {
          // What stepped back is not what one presents: touched, one goes on.
          if (presenting && (e.target as Element).closest('[data-aside]')) presenter.tap();
          else if (preparing) choose((o) => (o.id === n.id ? !o.selected : Boolean(o.selected)));
          else if (n.type === 'card') select(n.id);
          else if (presenting) presenter.tap();
        }}
        onNodeDragStop={(_, _node, dragged) => onDropped(dragged)}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        {preparing && <StepFrames stops={stops} current={stepId} />}
        {!bare && <MiniMap pannable zoomable nodeColor={(n) => typeColor((n.data as CardData).type)} nodeBorderRadius={6} />}
        {!bare && <Controls showInteractive={false} />}
        {!bare && <Panel position="bottom-center">
          <div className="glass-strong canvas-tools select-none flex items-center gap-1 rounded-2xl p-1" role="toolbar" aria-label="Ajouter au canvas">
            <Tool label="Note" title="Écrire une note, ou double-clic n’importe où" onClick={() => void writeAt(...middle())}>
              <StickyNote size={16} />
            </Tool>
            <Tool label="Dessin" title="Dessiner à la main, au stylet ou au doigt" onClick={draw}>
              <PenLine size={16} />
            </Tool>
            <Tool label="Tâche" title="Créer une tâche" onClick={() => void createTaskAt(...middle())}>
              <SquareCheck size={16} />
            </Tool>
            <Tool label="Design" title="Dessiner une interface dans Penpot" onClick={() => void createAt('design', ...middle())}>
              <PenTool size={16} />
            </Tool>
            <Tool label="Fichier" title="Ajouter des fichiers, ou les déposer ici" onClick={() => pickFiles((files) => void addFilesAt(files, ...middle()))}>
              <Paperclip size={16} />
            </Tool>
            <MoreTypes types={types} onPick={(key) => void createAt(key, ...middle())} />
          </div>
        </Panel>}
        {!bare && <Panel position="top-right" className={`${UNDER_BAR} flex gap-2`}>
          {(rows.length > 0 || plan.voyages.length > 0) && (
            <button
              type="button"
              title="Préparer des étapes, et voler de l’une à l’autre"
              onClick={prepare}
              className="glass-strong flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-medium text-ink-muted transition-colors hover:text-ink"
            >
              <Route size={14} /> Voyage
            </button>
          )}
          <button
            type="button"
            onClick={() => void fitView({ padding: stagePadding(), duration: 400, maxZoom: 1 })}
            className="glass-strong rounded-xl px-3 py-2 text-[12px] font-medium text-ink-muted transition-colors hover:text-ink"
          >
            Tout afficher
          </button>
        </Panel>}
      </ReactFlow>
      {preparing && (
        <VoyageStrip
          plan={plan}
          stops={stops}
          current={stepId}
          pieces={pieces}
          chosen={chosen.length === 0 ? null : chosen.length === 1 ? `« ${titles.get(chosen[0]!) || 'cette carte'} »` : `les ${chosen.length} choisies`}
          onSee={see}
          onPresent={present}
          onClose={() => {
            choose(() => false);
            closeVoyage();
          }}
        />
      )}
      {presenter.on && <PresenterBar presenter={presenter} total={stops.length} word={plan.words.get(presenter.stop?.step.id ?? '') ?? ''} />}
      {drawing && (
        <DrawOver
          ink={ink}
          onPaper={(p) => {
            const on = cardUnder({ left: p.x, top: p.y, right: p.x, bottom: p.y }, cards());
            const card = rows.find((o) => o.id === on);
            return card !== undefined && types.of(card)?.key === 'note';
          }}
          onDone={() => {
            setDrawing(false);
            void finish();
          }}
        />
      )}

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

const NO_STOPS: Stop[] = [];
/** Where the steps are, while one prepares them. */
function StepFrames({ stops, current }: { stops: readonly Stop[]; current: string | null }) {
  const { zoom } = useViewport();
  return (
    <ViewportPortal>
      <div style={{ '--px': `${1 / zoom}px` } as React.CSSProperties} aria-hidden>
        {stops.map(({ step, frame }, i) => (
          <div key={step.id} className="step-frame" data-on={step.id === current || undefined} style={{ transform: `translate(${frame.x}px, ${frame.y}px)`, width: frame.w, height: frame.h }}>
            <span>{i + 1}</span>
          </div>
        ))}
      </div>
    </ViewportPortal>
  );
}

/** The pen over the canvas. Apart, so that looking around draws only this again. What still moves by itself stops as the pen comes down. */
function DrawOver({ ink, onPaper, onDone }: { ink: ReturnType<typeof useDrawings>['ink']; onPaper(p: { x: number; y: number }): boolean; onDone(): void }) {
  const { x, y, zoom } = useViewport();
  const { getViewport, setViewport } = useReactFlow();
  const from = useRef(1);
  const auto = useMemo(() => getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim(), []);
  const look = (at: { x: number; y: number }, to: number, by = { x: 0, y: 0 }) => {
    const v = getViewport();
    const k = Math.max(FAR, Math.min(CLOSE, to));
    void setViewport({ x: at.x - ((at.x - by.x - v.x) / v.zoom) * k, y: at.y - ((at.y - by.y - v.y) / v.zoom) * k, zoom: k });
  };
  const onLook = ({ at, by, ratio, began }: Look) => {
    if (began) from.current = getViewport().zoom;
    look(at, from.current * ratio, by);
  };
  const onWheel = (e: WheelEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    look({ x: e.clientX - box.left, y: e.clientY - box.top }, getViewport().zoom * 2 ** (-e.deltaY * (e.ctrlKey ? 0.02 : 0.002)));
  };
  return (
    <div className="absolute inset-0 z-10" onPointerDownCapture={() => void setViewport(getViewport())}>
      <InkDesk
        view={{ scale: zoom * ON_CANVAS, left: x, up: y }}
        strokes={ink.strokes}
        auto={auto}
        autoAt={(p) => (onPaper(p) ? inkColor('ink', auto) : auto)}
        onStroke={ink.add}
        onRub={ink.rub}
        onHide={ink.hide}
        onChange={ink.change}
        onCopy={ink.copy}
        onLook={onLook}
        onWheel={onWheel}
        onDone={onDone}
        back={ink}
      />
    </div>
  );
}

function Tool({ label, title, onClick, children }: { label: string; title: string; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" title={title} onClick={onClick} className="canvas-tool flex h-10 items-center gap-2 rounded-xl px-3.5 font-medium text-ink-muted transition-colors hover:bg-ink/[0.08] hover:text-ink">
      {children} {label}
    </button>
  );
}

/** Everything else one can put on a canvas, types of one's own first. */
const MORE = [...MAKE.write, ...MAKE.work].filter((k) => !['task', 'note', 'drawing', 'design', 'meal'].includes(k)); // those have their button, a meal has its menu
function MoreTypes({ types, onPick }: { types: TypeIndex; onPick(typeKey: string): void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as globalThis.Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const choices = [...types.list.filter((t) => t.spaceId !== null), ...MORE.map((k) => types.byKey.get(k)).filter((t) => t !== undefined)];
  return (
    <div ref={ref} className="relative">
      <Tool label="Autre" title="Ajouter autre chose" onClick={() => setOpen(!open)}>
        <Plus size={16} />
      </Tool>
      {open && (
        <div role="menu" aria-label="Ajouter autre chose" className="menu-solid animate-pop absolute right-0 bottom-12 flex max-h-80 w-56 flex-col overflow-y-auto rounded-2xl p-1.5">
          {choices.map((t) => (
            <button
              key={t.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(t.key);
              }}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-ink/[0.07]"
            >
              <span style={{ color: typeColor(t) }}>
                <TypeIcon name={t.icon} size={16} />
              </span>
              <span className="truncate">{t.name}</span>
            </button>
          ))}
        </div>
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
            className="block w-full rounded-lg px-2 py-1.5 text-left first-letter:uppercase hover:bg-ink/[0.08]"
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
  const due = shownValue(object, mainDateKey(type)) ?? null;
  const choices = cardChoices(object, type, ['status', 'priority']);
  const color = typeColor(type);
  const heavy = priority?.value === 'high';

  return (
    <div
      data-testid="canvas-card"
      data-object={object.id}
      className={`alv-card glass-lite ${heavy ? 'card-heavy on-ink' : ''} relative rounded-2xl transition-[border-color,box-shadow] ${
        isOpen || selected
          ? 'is-picked'
          : 'hover:!border-(--card-hover-border)'
      }`}
      style={{ width: CARD_WIDTH }}
    >
      <span
        className="absolute inset-y-3 left-0 w-[3px] rounded-r"
        style={{ background: color, boxShadow: `0 0 var(--card-bar-glow) ${color}` }}
        aria-hidden
      />
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <FileThumb object={object} className="h-[150px] w-full rounded-t-2xl bg-well" />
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
        {(priority || due || choices.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-muted">
            {priority && <Badge tone={priority.tone}>{priority.label}</Badge>}
            {choices.map((o) => (
              <Badge key={o.label} tone={o.tone}>
                {o.label}
              </Badge>
            ))}
            {due && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={12} />
                {formatWhen(due)}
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
            className="nodrag nopan pointer-events-none absolute rounded-full edge-chip px-2 py-0.5 text-[11px]"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { card: CardView, note: NoteCard, drawing: DrawingView };
const edgeTypes = { relation: RelationEdgeView };
