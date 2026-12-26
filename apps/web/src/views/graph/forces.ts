import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type { GraphEdge } from '@alvea/model';

export interface SimNode extends SimulationNodeDatum {
  id: string;
  /** Space the object lives in: objects of one alvéole are pulled together. */
  group: string;
  radius: number;
}

type SimLink = SimulationLinkDatum<SimNode>;

/** Node radius grows with the number of relations, capped. */
export const radiusFor = (degree: number) => 22 + Math.min(degree, 8) * 3;

/** Rough radius a cluster of n nodes needs, labels included. */
const clusterRadius = (n: number) => 70 + 62 * Math.sqrt(n);

/**
 * Anchor of each group: in rows, as many as fill a stage of this shape best,
 * so that alvéoles read as distinct cells and names stay as large as they can.
 */
export function groupAnchors(sizes: Map<string, number>, aspect = 1.6): Map<string, { x: number; y: number }> {
  const gap = 90;
  const cells = [...sizes].map(([group, n]) => ({ group, r: clusterRadius(n) }));
  const rowsOf = (width: number) => {
    const rows: Array<{ cells: typeof cells; w: number; h: number }> = [];
    for (const cell of cells) {
      const last = rows.at(-1);
      if (last && last.w + gap + cell.r * 2 <= width + 1) {
        last.cells.push(cell);
        last.w += gap + cell.r * 2;
        last.h = Math.max(last.h, cell.r * 2);
      } else rows.push({ cells: [cell], w: cell.r * 2, h: cell.r * 2 });
    }
    return rows;
  };
  // Every width that changes something; the one that ends up drawn largest.
  let best: { rows: ReturnType<typeof rowsOf>; room: number; h: number } | null = null;
  for (let i = 0; i < cells.length; i++)
    for (let j = i; j < cells.length; j++) {
      const rows = rowsOf(cells.slice(i, j + 1).reduce((sum, c) => sum + c.r * 2 + gap, -gap));
      const w = Math.max(...rows.map((r) => r.w));
      const h = rows.reduce((sum, r) => sum + r.h + gap, -gap);
      const room = Math.max(w / aspect, h);
      if (!best || room < best.room - 1) best = { rows, room, h };
    }
  const anchors = new Map<string, { x: number; y: number }>();
  let y = -(best?.h ?? 0) / 2;
  for (const row of best?.rows ?? []) {
    let x = -row.w / 2;
    for (const cell of row.cells) {
      anchors.set(cell.group, { x: x + cell.r, y: y + row.h / 2 });
      x += cell.r * 2 + gap;
    }
    y += row.h + gap;
  }
  return anchors;
}

export function createSimulation(nodes: SimNode[], edges: GraphEdge[], grouped: boolean, aspect?: number): Simulation<SimNode, SimLink> {
  const sizes = new Map<string, number>();
  for (const n of nodes) sizes.set(n.group, (sizes.get(n.group) ?? 0) + 1);
  const anchors = grouped ? groupAnchors(sizes, aspect) : new Map<string, { x: number; y: number }>();
  const links: SimLink[] = edges.map((e) => ({ source: e.source, target: e.target }));
  const sameGroup = (l: SimLink) => (l.source as SimNode).group === (l.target as SimNode).group;

  return forceSimulation(nodes)
    .force(
      'link',
      forceLink<SimNode, SimLink>(links)
        .id((n) => n.id)
        .distance((l) => 80 + (l.source as SimNode).radius + (l.target as SimNode).radius)
        // Links across groups pull less, so clusters keep their own cell.
        .strength((l) => (grouped && !sameGroup(l) ? 0.04 : 0.45)),
    )
    .force('charge', forceManyBody<SimNode>().strength(-520).distanceMax(600))
    // Labels hang under the hexagon: the collision radius leaves room for them.
    .force('collide', forceCollide<SimNode>((n) => n.radius + 50).strength(1).iterations(2))
    .force('x', forceX<SimNode>((n) => anchors.get(n.group)?.x ?? 0).strength(grouped ? 0.12 : 0.04))
    .force('y', forceY<SimNode>((n) => anchors.get(n.group)?.y ?? 0).strength(grouped ? 0.12 : 0.04))
    .alphaDecay(0.045)
    .velocityDecay(0.38);
}

/**
 * One-off layout for canvas cards: related cards end up near each other
 * instead of in a grid. Runs synchronously; d3 seeds positions
 * deterministically, so the same graph gives the same layout.
 */
export function cardLayout(ids: string[], edges: GraphEdge[], card: { width: number; height: number }) {
  const nodes: SimNode[] = ids.map((id) => ({ id, group: 'all', radius: 0 }));
  const links: SimLink[] = edges.map((e) => ({ source: e.source, target: e.target }));
  const sim = forceSimulation(nodes)
    .force('link', forceLink<SimNode, SimLink>(links).id((n) => n.id).distance(card.width * 1.35).strength(0.35))
    .force('charge', forceManyBody<SimNode>().strength(-900))
    .force('collide', forceCollide<SimNode>(Math.hypot(card.width, card.height) / 2 + 24).iterations(3))
    .force('x', forceX<SimNode>(0).strength(0.04))
    .force('y', forceY<SimNode>(0).strength(0.07))
    .stop();
  sim.tick(400);
  return new Map(nodes.map((n) => [n.id, { x: Math.round((n.x ?? 0) - card.width / 2), y: Math.round((n.y ?? 0) - card.height / 2) }]));
}

/** Smallest circle around a set of points, approximated by centroid + farthest point. */
export function enclosing(points: Array<{ x: number; y: number; r: number }>): { x: number; y: number; r: number } {
  const x = points.reduce((s, p) => s + p.x, 0) / points.length;
  const y = points.reduce((s, p) => s + p.y, 0) / points.length;
  const r = Math.max(...points.map((p) => Math.hypot(p.x - x, p.y - y) + p.r));
  return { x, y, r };
}
