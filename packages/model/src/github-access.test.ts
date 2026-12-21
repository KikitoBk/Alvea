import { describe, expect, it } from 'vitest';
import { parseLogin, planAccess, toReceivedInvitations, toRepoAccess } from './index';

describe('GitHub names', () => {
  it('reads a name, an @name or the address of a profile', () => {
    for (const input of ['camille-b', '@camille-b', 'https://github.com/camille-b/', ' github.com/camille-b ']) expect(parseLogin(input)).toBe('camille-b');
    for (const bad of ['', 'camille b', '-camille', 'camille-', 'ca--mille', 'camille@mail.fr', 'github.com/a/b', 'x'.repeat(40)]) expect(parseLogin(bad)).toBeNull();
  });
});

describe('who can work in a repository', () => {
  const repo = { owner: { login: 'Kilian', type: 'User' }, permissions: { admin: true, push: true, pull: true } };
  const access = toRepoAccess(
    repo,
    [
      { login: 'Kilian', permissions: { admin: true } },
      { login: 'camille', permissions: { push: true, pull: true } },
      { login: 'dehors', permissions: { pull: true } },
    ],
    [
      { id: 7, invitee: { login: 'Noa' } },
      { id: 8, invitee: { login: 'lou' }, expired: true },
      { id: 9, invitee: null },
    ],
  );

  it('reads the repository, its collaborators and its invitations', () => {
    expect(access).toMatchObject({ owner: 'Kilian', isOrg: false, canManage: true });
    expect(access.collaborators.map((c) => c.role)).toEqual(['admin', 'push', 'pull']);
    expect(access.invitations.map((i) => i.id)).toEqual([7, 8]);
    expect(toRepoAccess({ owner: { login: 'o', type: 'Organization' }, permissions: { push: true } }, [], [])).toMatchObject({ isOrg: true, canManage: false });
  });

  it('places each member of the alvéole, then the others, whatever the case of names', () => {
    const rows = planAccess(access, [
      { userId: 'u1', name: 'Kilian', github: 'kilian' },
      { userId: 'u2', name: 'Camille', github: 'Camille' },
      { userId: 'u3', name: 'Noa', github: 'noa' },
      { userId: 'u4', name: 'Sam', github: 'sam' },
      { userId: 'u5', name: 'Alex', github: null },
    ]);
    expect(rows.map((r) => [r.name ?? r.login, r.state, r.invitationId])).toEqual([
      ['Kilian', 'owner', null],
      ['Camille', 'access', null],
      ['Noa', 'invited', 7],
      ['Sam', 'none', null],
      ['Alex', 'unknown', null],
      ['dehors', 'access', null],
      ['lou', 'expired', 8],
    ]);
  });

  it('lists the invitations one received, those still good', () => {
    const json = [
      { id: 1, repository: { full_name: 'kilian/alvea' }, inviter: { login: 'kilian' }, html_url: 'u' },
      { id: 2, repository: { full_name: 'kilian/vieux' }, inviter: null, expired: true },
    ];
    expect(toReceivedInvitations(json)).toEqual([{ id: 1, repo: 'kilian/alvea', from: 'kilian', url: 'u' }]);
  });
});
