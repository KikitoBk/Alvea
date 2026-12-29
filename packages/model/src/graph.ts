import type { AlvObject, Id, Relation } from './types';

/**
 * Graph projection of objects and relations: what the Graph view draws and
 * what the Canvas view uses for its connectors. Relations whose ends are not
 * both in the set are left out (other space, filtered out, deleted).
 */
export interface GraphEdge {
  id: Id;
  source: Id;
  target: Id;
  typeId: Id;
}

export interface Graph {
  nodes: AlvObject[];
  edges: GraphEdge[];
  degree: Map<Id, number>;
  neighbors: Map<Id, Set<Id>>;
}

export function buildGraph(objects: readonly AlvObject[], relations: readonly Relation[]): Graph {
  const ids = new Set(objects.map((o) => o.id));
  const degree = new Map<Id, number>(objects.map((o) => [o.id, 0]));
  const neighbors = new Map<Id, Set<Id>>(objects.map((o) => [o.id, new Set<Id>()]));
  const edges: GraphEdge[] = [];

  for (const r of relations) {
    if (!ids.has(r.fromId) || !ids.has(r.toId) || r.fromId === r.toId) continue;
    edges.push({ id: r.id, source: r.fromId, target: r.toId, typeId: r.typeId });
    degree.set(r.fromId, (degree.get(r.fromId) ?? 0) + 1);
    degree.set(r.toId, (degree.get(r.toId) ?? 0) + 1);
    neighbors.get(r.fromId)!.add(r.toId);
    neighbors.get(r.toId)!.add(r.fromId);
  }
  return { nodes: [...objects], edges, degree, neighbors };
}

// ---------------------------------------------------------------------------
// Canvas placement
// ---------------------------------------------------------------------------

export interface CanvasLayout {
  x: number;
  y: number;
  /** Size, for what can be resized (notes). */
  w?: number;
  h?: number;
  /** A drawing (decision 0058): how much larger than it was drawn, and the card it is drawn on, that it follows. */
  k?: number;
  on?: Id;
}

export interface AutoPlaceOptions {
  columns?: number;
  gapX?: number;
  gapY?: number;
}

/**
 * Gives a position to every object that has none in this canvas yet, in a
 * grid to the right of what the user already placed. Placed objects keep
 * their position; the result is deterministic (same input, same layout).
 */
export function autoPlace(
  objects: readonly AlvObject[],
  layouts: ReadonlyMap<Id, CanvasLayout>,
  { columns = 4, gapX = 300, gapY = 150 }: AutoPlaceOptions = {},
): Map<Id, CanvasLayout> {
  const result = new Map<Id, CanvasLayout>();
  const placed = objects.filter((o) => layouts.has(o.id));
  for (const o of placed) result.set(o.id, layouts.get(o.id)!);

  const originX = placed.length > 0 ? Math.max(...placed.map((o) => layouts.get(o.id)!.x)) + gapX : 0;
  const originY = placed.length > 0 ? Math.min(...placed.map((o) => layouts.get(o.id)!.y)) : 0;

  let i = 0;
  for (const o of objects) {
    if (result.has(o.id)) continue;
    result.set(o.id, { x: originX + (i % columns) * gapX, y: originY + Math.floor(i / columns) * gapY });
    i++;
  }
  return result;
}
