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
 * Anchor of each group: groups sit on a ring wide enough that neighbouring
 * clusters don't overlap, so alvéoles read as distinct cells.
 */
export function groupAnchors(sizes: Map<string, number>): Map<string, { x: number; y: number }> {
  const groups = [...sizes.keys()];
  const anchors = new Map<string, { x: number; y: number }>();
  if (groups.length <= 1) {
    if (groups[0] !== undefined) anchors.set(groups[0], { x: 0, y: 0 });
    return anchors;
  }
  const radii = groups.map((g) => clusterRadius(sizes.get(g) ?? 1));
  const gap = 170;
  // Adjacent groups on the ring are 2R·sin(π/n) apart: make that hold both clusters.
  const chord = 2 * Math.sin(Math.PI / groups.length);
  const ring = Math.max(...radii.map((r, i) => (r + radii[(i + 1) % radii.length]! + gap) / chord));
  groups.forEach((g, i) => {
    // Start on the left: two cells sit side by side, flat edge to flat edge, like a honeycomb.
    const angle = (i / groups.length) * Math.PI * 2 + Math.PI;
    anchors.set(g, { x: Math.cos(angle) * ring, y: Math.sin(angle) * ring });
  });
  return anchors;
}

export function createSimulation(nodes: SimNode[], edges: GraphEdge[], grouped: boolean): Simulation<SimNode, SimLink> {
  const sizes = new Map<string, number>();
  for (const n of nodes) sizes.set(n.group, (sizes.get(n.group) ?? 0) + 1);
  const anchors = grouped ? groupAnchors(sizes) : new Map<string, { x: number; y: number }>();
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
    .force('collide', forceCollide<SimNode>((n) => n.radius + 44).strength(1).iterations(2))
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
