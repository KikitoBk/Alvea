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
const clusterRadius = (n: number) => 70 + 82 * Math.sqrt(n);

/** Room for a group's name, over it, and half of what it takes across. */
const NAME = { high: 62, half: 100 };

/** Room between the outline of a group and its objects. */
const ZONE_MARGIN = 16;

/** The hexagon drawn around a group: its inner circle holds every member, R = r / cos(30°). */
export function zoneAround(points: Array<{ x: number; y: number; r: number }>): { x: number; y: number; r: number; R: number } {
  const c = enclosing(points.map((p) => ({ ...p, r: p.r + 28 })));
  const r = c.r + ZONE_MARGIN;
  return { x: c.x, y: c.y, r, R: r / Math.cos(Math.PI / 6) };
}

/**
 * Keeps groups off each other: whole, as their outlines are drawn, with the
 * name that stands over each. A group keeps its shape, it only moves aside.
 */
function forceZones() {
  let groups: SimNode[][] = [];
  const force = () => {
    const zones = groups.map((nodes) => ({ nodes, ...zoneAround(nodes.map((n) => ({ x: n.x ?? 0, y: n.y ?? 0, r: n.radius }))) }));
    // Three times over: one that moved aside may have come upon another.
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < zones.length; i++)
      for (let j = i + 1; j < zones.length; j++) {
        const [a, b] = [zones[i]!, zones[j]!];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        // Side by side, the flat sides face each other, but a short group's name may be wider than it is.
        const wide = Math.max(a.r, NAME.half) + Math.max(b.r, NAME.half) + 14;
        const high = a.R + b.R + NAME.high;
        const [ox, oy] = [wide - Math.abs(dx), high - Math.abs(dy)];
        if (ox <= 0 || oy <= 0) continue;
        // The shorter way out; the heavier one moves less.
        const across = ox < oy;
        const push = (across ? ox : oy) * 0.5 * (Math.sign(across ? dx : dy) || 1);
        const share = b.nodes.length / (a.nodes.length + b.nodes.length);
        for (const [zone, by] of [[a, -push * share], [b, push * (1 - share)]] as const) {
          for (const n of zone.nodes) {
            if (across) n.x = (n.x ?? 0) + by;
            else n.y = (n.y ?? 0) + by;
          }
          if (across) zone.x += by;
          else zone.y += by;
        }
      }
  };
  force.initialize = (nodes: SimNode[]) => {
    const by = new Map<string, SimNode[]>();
    for (const n of nodes) by.set(n.group, [...(by.get(n.group) ?? []), n]);
    groups = [...by.values()];
  };
  return force;
}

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

  const simulation = forceSimulation(nodes)
    .force(
      'link',
      forceLink<SimNode, SimLink>(links)
        .id((n) => n.id)
        .distance((l) => 80 + (l.source as SimNode).radius + (l.target as SimNode).radius)
        // Links across groups pull less, so clusters keep their own cell.
        .strength((l) => (grouped && !sameGroup(l) ? 0.01 : 0.45)),
    )
    .force('charge', forceManyBody<SimNode>().strength(grouped ? -260 : -520).distanceMax(grouped ? 260 : 600))
    // Labels hang under the hexagon: the collision radius leaves room for them.
    .force('collide', forceCollide<SimNode>((n) => n.radius + 50).strength(1).iterations(2))
    .force('x', forceX<SimNode>((n) => anchors.get(n.group)?.x ?? 0).strength(grouped ? 0.2 : 0.04))
    .force('y', forceY<SimNode>((n) => anchors.get(n.group)?.y ?? 0).strength(grouped ? 0.2 : 0.04))
    .alphaDecay(0.045)
    .velocityDecay(0.38);
  if (grouped) simulation.force('zones', forceZones());
  return simulation;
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
