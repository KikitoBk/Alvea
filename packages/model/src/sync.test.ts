import { describe, expect, it } from 'vitest';
import { adoptRows, planUpload } from './index';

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
