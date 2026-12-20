import { describe, expect, it } from 'vitest';
import { autoPlace, buildGraph, type AlvObject, type Relation } from './index';

const object = (id: string): AlvObject => ({
  id,
  spaceId: 's',
  typeId: 'type.task',
  title: id,
  properties: {},
  content: null,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
});
const relation = (id: string, fromId: string, toId: string): Relation => ({ id, fromId, toId, typeId: 'relation.linked_to', createdAt: '' });

describe('buildGraph', () => {
  it('keeps only relations whose two ends are present', () => {
    const g = buildGraph([object('a'), object('b'), object('c')], [
      relation('r1', 'a', 'b'),
      relation('r2', 'b', 'c'),
      relation('r3', 'c', 'outside'),
      relation('r4', 'a', 'a'),
    ]);
    expect(g.edges.map((e) => e.id)).toEqual(['r1', 'r2']);
    expect(g.degree.get('b')).toBe(2);
    expect(g.degree.get('c')).toBe(1);
    expect([...g.neighbors.get('b')!].sort()).toEqual(['a', 'c']);
  });
});

describe('autoPlace', () => {
  it('keeps placed objects and puts the others in a grid to their right', () => {
    const layouts = new Map([['a', { x: 100, y: 40 }]]);
    const result = autoPlace([object('a'), object('b'), object('c')], layouts, { columns: 1, gapX: 300, gapY: 150 });
    expect(result.get('a')).toEqual({ x: 100, y: 40 });
    expect(result.get('b')).toEqual({ x: 400, y: 40 });
    expect(result.get('c')).toEqual({ x: 400, y: 190 });
  });

  it('starts at the origin on an empty canvas', () => {
    const result = autoPlace([object('a'), object('b')], new Map(), { columns: 4, gapX: 300 });
    expect(result.get('a')).toEqual({ x: 0, y: 0 });
    expect(result.get('b')).toEqual({ x: 300, y: 0 });
  });
});
