import { describe, expect, it } from 'vitest';
import { adoptRows, inOrder, isHopeless, mergeProperties, planUpload, syncProblem } from './index';

const LOCAL = 'local-user';
const ME = '7d0f6c1e-0000-4000-8000-000000000001';

describe('adoptRows', () => {
  const tables = {
    spaces: [{ id: 's1', name: 'Perso', created_by: null }],
    space_members: [{ id: 'm1', space_id: 's1', user_id: LOCAL, role: 'owner' }],
    objects: [
      { id: 'o1', space_id: 's1', title: 'A' },
      { id: 'o2', space_id: 's2', title: 'B' },
    ],
    relations: [{ id: 'r1', from_id: 'o1', to_id: 'o2', space_id: null }],
    activity: [{ id: 'a1', object_id: 'o2', user_id: LOCAL, space_id: null }],
    views: [
      { id: 'home', space_id: null, owner_id: LOCAL },
      { id: 'v1', space_id: 's1', owner_id: null },
    ],
    view_items: [
      { id: 'home.o1', view_id: 'home', object_id: 'o1' },
      { id: 'v1.o1', view_id: 'v1', object_id: 'o1' },
      { id: 'v1.etape:e', view_id: 'v1', object_id: 'etape:e' },
      { id: `v1.mot:e:${LOCAL}`, view_id: 'v1', object_id: `mot:e:${LOCAL}`, owner_id: LOCAL },
    ],
  };
  const out = adoptRows(tables, LOCAL, ME);

  it('hands the local user over to the account', () => {
    expect(out.spaces![0]!.created_by).toBe(ME);
    expect(out.space_members![0]!.user_id).toBe(ME);
    expect(out.activity![0]!.user_id).toBe(ME);
  });

  it('gives home views and their items to the account, alvéole views to their alvéole', () => {
    expect(out.views![0]!.owner_id).toBe(ME);
    expect(out.views![1]!.owner_id).toBeNull();
    expect(out.view_items![0]).toMatchObject({ owner_id: ME, space_id: null });
    expect(out.view_items![1]).toMatchObject({ owner_id: null, space_id: 's1' });
    expect(out.view_items![2]).toMatchObject({ owner_id: null, space_id: 's1' });
    // One's own word on a step stays one's own: the alvéole's members never get it.
    expect(out.view_items![3]).toMatchObject({ id: `v1.mot:e:${ME}`, object_id: `mot:e:${ME}`, owner_id: ME, space_id: null });
  });

  it('files relations under the "from" object and history under its object', () => {
    expect(out.relations![0]!.space_id).toBe('s1');
    expect(out.activity![0]!.space_id).toBe('s2');
  });

  it('leaves other users and the input untouched', () => {
    const other = adoptRows({ space_members: [{ id: 'm', user_id: 'someone' }] }, LOCAL, ME);
    expect(other.space_members![0]!.user_id).toBe('someone');
    expect(tables.space_members[0]!.user_id).toBe(LOCAL);
  });
});

describe('planUpload', () => {
  it('groups consecutive inserts per table without reordering', () => {
    const plan = planUpload([
      { op: 'PUT', table: 'spaces', id: 's1', opData: { name: 'A' } },
      { op: 'PUT', table: 'objects', id: 'o1', opData: { title: 'x' } },
      { op: 'PUT', table: 'objects', id: 'o2', opData: { title: 'y' } },
      { op: 'PATCH', table: 'objects', id: 'o1', opData: { title: 'z' } },
      { op: 'PUT', table: 'objects', id: 'o3' },
      { op: 'DELETE', table: 'relations', id: 'r1' },
    ]);
    expect(plan.map((p) => p.kind)).toEqual(['put', 'put', 'patch', 'put', 'delete']);
    expect(plan[1]).toEqual({ kind: 'put', table: 'objects', rows: [{ title: 'x', id: 'o1' }, { title: 'y', id: 'o2' }] });
    expect(plan[3]).toEqual({ kind: 'put', table: 'objects', rows: [{ id: 'o3' }] });
  });
});

describe('when the server says no', () => {
  it('only gives up on what can never pass', () => {
    for (const code of ['23505', '22P02', '42501', 'PGRST102']) expect(isHopeless(code), code).toBe(true);
    // An expired session, a server behind the app, a cut: they wait.
    for (const code of ['', 'PGRST301', 'PGRST303', 'PGRST002', 'PGRST204', 'PGRST205', '42P01', '53300', '57014']) expect(isHopeless(code), code).toBe(false);
  });

  it('says what to do, and keeps the server’s own words', () => {
    const p = syncProblem('HTTP : {"error":{"code":"PSYNC_S2302","status":503}}');
    expect(p.text).toContain('sync-config.yaml');
    expect(p.detail).toContain('PSYNC_S2302');
    expect(syncProblem('[PSYNC_S2105] Unexpected "aud" claim value: "authenticated"').text).toContain('JWT Audience');
    expect(syncProblem('PSYNC_S2101 signature verification failed').text).toContain('Client Auth');
    expect(syncProblem('PGRST205 Could not find the table').text).toContain('schema.sql');
    expect(syncProblem('TypeError: Failed to fetch').text).toContain('réseau');
    expect(syncProblem('autre chose').detail).toBe('autre chose');
  });

  it('puts an alvéole and its members before what is in it', () => {
    const order = inOrder({ objects: [{ id: 'o' }], spaces: [{ id: 's' }], space_members: [{ id: 'm' }], object_types: [{ id: 'own', space_id: 's' }, { id: 'base', space_id: null }] }).filter((x) => x.rows.length > 0);
    expect(order.map((x) => x.rows[0]!.id)).toEqual(['base', 's', 'm', 'own', 'o']);
  });
});

describe('mergeProperties', () => {
  const base = { status: 'todo', priority: 'high', tags: ['a', 'b'], due: '2026-12-24' };
  it('keeps what each side changed', () => {
    expect(mergeProperties(base, { ...base, status: 'done' }, { ...base, priority: 'low', note: 'x' })).toEqual({ status: 'done', priority: 'low', tags: ['a', 'b'], due: '2026-12-24', note: 'x' });
  });
  it('takes away what one side took away', () => {
    const { due: _, ...without } = base;
    expect(mergeProperties(base, without, { ...base, status: 'done' })).toEqual({ status: 'done', priority: 'high', tags: ['a', 'b'] });
    expect(mergeProperties(base, { ...base, status: 'done' }, without)).toEqual({ status: 'done', priority: 'high', tags: ['a', 'b'] });
  });
  it('puts lists together, and lets the last one win for the rest', () => {
    expect(mergeProperties(base, { ...base, tags: ['b', 'c'] }, { ...base, tags: ['a', 'b', 'd'] }).tags).toEqual(['b', 'd', 'c']);
    expect(mergeProperties(base, { ...base, status: 'done' }, { ...base, status: 'review' }).status).toBe('done');
  });
});

it('carries what a line held before along with its change', () => {
  const [op] = planUpload([{ op: 'PATCH', table: 'objects', id: 'o', opData: { title: 'b' }, previousValues: { updated_at: 'x' } }]);
  expect(op).toEqual({ kind: 'patch', table: 'objects', id: 'o', values: { title: 'b' }, previous: { updated_at: 'x' } });
});
