import { describe, expect, it } from 'vitest';
import { edgeOf, lifeIn, livesOf, withLives, type Life } from './lives';
import { fixedBecause } from './redate';
import { linesFor, momentsOf, opening, stand, stepFor, thingsOf } from './timeline';
import { tracksOf, treeTrack, HERE } from './tracks';
import { TREE_TYPE } from './trees';
import type { AlvObject } from './types';

const YEAR = 365.2425 * 86_400_000;
const now = new Date(2026, 11, 29, 12);
const object = (id: string, typeId: string): AlvObject => ({ id, spaceId: 's', typeId, title: id, properties: {}, createdAt: '2026-01-01T00:00:00Z', updatedAt: '', deletedAt: null }) as unknown as AlvObject;
const tree = object('tree', TREE_TYPE);
const life = (birth: string, death = '', more: Partial<Life> = {}): Life => ({ id: 'p', tree: 'tree', name: 'Berthe Lemoine', birth, death, dead: death !== '', sex: 'f', ...more });
const one = (l: Life) => livesOf([l], tree, undefined, now)[0];
const year = (ms: number) => new Date(ms).getFullYear();

describe('someone in a tree', () => {
  it('is read from what Hestia wrote', () => {
    const text = JSON.stringify({ kind: 'person', given: 'Berthe', surname: 'Lemoine', usedName: '', sex: 'f', birth: { date: '~1903', place: 'Doué' }, death: { date: '', place: 'Angers' }, dead: false });
    // Dead somewhere, with no date.
    expect(lifeIn('tree', 'p', text)).toEqual({ id: 'p', tree: 'tree', name: 'Berthe Lemoine', birth: '~1903', death: '', dead: true, sex: 'f' });
  });
  it('is nobody when it is something else, or broken', () => {
    expect(lifeIn('tree', 'u', JSON.stringify({ kind: 'union' }))).toBeNull();
    expect(lifeIn('tree', 'u', '{')).toBeNull();
    expect(lifeIn('tree', 'u', null)).toBeNull();
    expect(lifeIn('tree', 'p', JSON.stringify({ kind: 'person', given: 'Léa' }))).toMatchObject({ birth: '', death: '', dead: false });
  });
});

describe('a date of a tree', () => {
  it('is a day, a month or a year', () => {
    expect(edgeOf('1892-03-12')).toEqual({ from: new Date(1892, 2, 12).getTime(), to: new Date(1892, 2, 13).getTime(), say: '1892' });
    expect(edgeOf('1892-12')).toEqual({ from: new Date(1892, 11, 1).getTime(), to: new Date(1893, 0, 1).getTime(), say: '1892' });
    expect(edgeOf('1892')).toEqual({ from: new Date(1892, 0, 1).getTime(), to: new Date(1893, 0, 1).getTime(), say: '1892' });
  });
  it('is spread when it is not sure', () => {
    const about = edgeOf('~1850')!;
    expect([year(about.from), year(about.to), about.say]).toEqual([1844, 1856, 'vers 1850']);
    const before = edgeOf('<1890')!;
    expect(before.to).toBe(new Date(1890, 0, 1).getTime());
    expect(before.say).toBe('avant 1890');
    expect(edgeOf('>1890')!.from).toBe(new Date(1891, 0, 1).getTime());
    expect(edgeOf('1890/1895')).toMatchObject({ from: new Date(1890, 0, 1).getTime(), to: new Date(1896, 0, 1).getTime(), say: 'entre 1890 et 1895' });
  });
  it('is only words when no year is in them', () => {
    expect(edgeOf('')).toBeNull();
    expect(edgeOf('"au printemps')).toBeNull();
    expect(edgeOf('"printemps 1890')).toMatchObject({ say: 'printemps 1890', from: new Date(1890, 0, 1).getTime() });
    expect(edgeOf('n’importe quoi')).toBeNull();
  });
});

describe('a life', () => {
  it('goes from birth to death, sharp when both are known to the day', () => {
    expect(one(life('1931-01-12', '2009-07-04'))).toMatchObject({ id: 'tree.p', title: 'Berthe Lemoine', said: 'life', start: new Date(1931, 0, 12).getTime(), end: new Date(2009, 6, 5).getTime(), when: '1931 – 2009', fades: [0, 0] });
  });
  it('has a blurred edge for what is about', () => {
    const m = one(life('~1903', '1980-02'))!;
    expect(m.when).toBe('vers 1903 – 1980');
    expect(m.fades![0] / YEAR).toBeCloseTo(11, 0);
    expect(m.fades![1] / YEAR).toBeCloseTo(29 / 365, 2);
  });
  it('fades away when nobody knows how it ended, and says so', () => {
    const m = one(life('1850-05-01'))!;
    expect(m.when).toBe('1850 – ?');
    expect(m.end - m.fades![1]).toBe(new Date(1850, 4, 2).getTime());
    expect(one(life('1990', '', { dead: true }))!.when).toBe('1990 – ?');
    const from = one(life('', '1950'))!;
    expect([from.when, from.start + from.fades![0]]).toEqual(['? – 1950', new Date(1950, 0, 1).getTime()]);
  });
  it('goes on to today for whoever is alive', () => {
    expect(one(life('1994-05-17'))).toMatchObject({ end: now.getTime(), when: 'née en 1994', fades: [0, 0] });
    expect(one(life('~1960', '', { sex: 'm' }))!.when).toBe('né vers 1960');
    expect(one(life('1960', '', { sex: '' }))!.when).toBe('naissance en 1960');
    // Born more than 110 years ago: nothing says that they are.
    expect(one(life('1910'))!.when).toBe('1910 – ?');
  });
  it('is not there when nothing is known, or it is yet to come', () => {
    expect(one(life(''))).toBeUndefined();
    expect(one(life('2040'))).toBeUndefined();
  });
  it('is still a band when it was written the wrong way round, or on one year', () => {
    for (const l of [life('1950', '1920'), life('~1900', '~1900'), life('1900-01-01', '1900-01-01')]) {
      const m = one(l)!;
      expect(m.end).toBeGreaterThan(m.start);
      expect(m.fades![0] + m.fades![1]).toBeLessThanOrEqual(m.end - m.start);
    }
  });
});

describe('a tree on the Frise', () => {
  const lives = new Map([['tree', [life('1899-03-05', '1971'), life('1994-05-17', '', { id: 'q', name: 'Léa Vautrin' })]]]);
  const note = object('note', 'type.note');
  const moments = withLives(momentsOf([note, tree], () => undefined, now), lives, now);

  it('is its people, in place of the day it was made, and nothing of them moves', () => {
    expect(moments.map((m) => m.id)).toEqual(['note', 'tree.p', 'tree.q']);
    expect(moments.map(fixedBecause)).toEqual([null, 'Vient de l’arbre', 'Vient de l’arbre']);
    // Empty, it is a thing like any other.
    expect(withLives(momentsOf([tree], () => undefined, now), new Map(), now).map((m) => m.id)).toEqual(['tree']);
  });
  it('has a track of its own, and they are on no other', () => {
    const among = [{ key: HERE, holds: () => true }, treeTrack('tree')];
    const objects = moments.map((m) => m.object);
    expect(tracksOf(objects, among).map((t) => [t.key, t.own, t.tree])).toEqual([
      [HERE, [0], undefined],
      ['tree', [1, 2], true],
    ]);
    expect(tracksOf(objects, among, { hidden: ['tree'] }).map((t) => [t.key, t.own, t.hidden])).toEqual([
      [HERE, [0], false],
      ['tree', [1, 2], true],
    ]);
  });
  it('opens on all of them when there is nothing else', () => {
    const alone = moments.slice(1);
    const { at, scale } = opening(alone, now.getTime(), 1000);
    expect(year(at - 500 * scale)).toBeLessThan(1899);
    expect(at + 500 * scale).toBeGreaterThan(now.getTime());
    // With the rest, one starts from today.
    expect(Math.abs(opening(moments, now.getTime(), 1000).at - now.getTime())).toBeLessThan(0.1 * YEAR);
  });
  it('has as many lines as it takes for each to have a band', () => {
    const many = Array.from({ length: 200 }, (_, i): Life => life(String(1700 + ((i * 37) % 260)), String(1700 + ((i * 37) % 260) + 30 + ((i * 13) % 60)), { id: `p${i}`, name: `Personne ${i}` }));
    const things = thingsOf(livesOf(many, tree, undefined, now), (text) => text.length * 7);
    const scale = (130 * YEAR) / 1000;
    const lines = linesFor(things, scale);
    expect(lines).toBeLessThan(80);
    expect(stand(things, Math.ceil(lines * 1.12) + 1).seen(stepFor(scale), -Infinity, Infinity).length).toBeGreaterThan(195);
  });
});
