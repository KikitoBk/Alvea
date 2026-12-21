/**
 * Who can work in a repository, set against who is in the alvéole (decision
 * 0014). Pure: the calls are in the app's adapter.
 */
import type { Id } from './types';

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The object that stands for a member in an alvéole. Derived: every device writes the same one. */
export const personObjectId = (spaceId: Id, userId: string): Id => `person:${spaceId}:${userId}`;

/** A GitHub name, from "camille", "@camille" or the address of a profile. null when it cannot be one. */
export function parseLogin(input: string): string | null {
  const name = input
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/^@/, '')
    .replace(/\/$/, '');
  return /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(name) ? name : null;
}

/** What a person can do, from the least to the most. Personal repositories only know the second. */
export type RepoRole = 'pull' | 'push' | 'admin';

export interface RepoAccess {
  owner: string;
  /** Only organisations let one choose a role: elsewhere, a collaborator can write. */
  isOrg: boolean;
  /** Whether this token may change who has access. */
  canManage: boolean;
  collaborators: Array<{ login: string; role: RepoRole }>;
  invitations: Array<{ id: number; login: string; expired: boolean }>;
}

function roleOf(json: Json): RepoRole {
  const p = (json.permissions ?? {}) as Json;
  return p.admin ? 'admin' : p.push ? 'push' : 'pull';
}

export function toRepoAccess(repo: Json, collaborators: unknown, invitations: unknown): RepoAccess {
  const owner = (repo.owner ?? {}) as Json;
  return {
    owner: text(owner.login),
    isOrg: owner.type === 'Organization',
    canManage: roleOf(repo) === 'admin',
    collaborators: list(collaborators).map((c) => ({ login: text(c.login), role: roleOf(c) })),
    invitations: list(invitations)
      // An invitation by e-mail has no account yet.
      .filter((i) => i.invitee)
      .map((i) => ({ id: Number(i.id), login: text((i.invitee as Json).login), expired: i.expired === true })),
  };
}

export type AccessState =
  | 'owner'
  | 'access'
  | 'invited'
  /** Invited, but the invitation was left too long. */
  | 'expired'
  /** Known on GitHub, not in the repository. */
  | 'none'
  /** A member whose GitHub name nobody knows yet. */
  | 'unknown';

export interface AccessRow {
  key: string;
  /** Their name in the alvéole, for its members. */
  name: string | null;
  login: string | null;
  userId: string | null;
  state: AccessState;
  role: RepoRole | null;
  invitationId: number | null;
}

/** The members of the alvéole first, then whoever else is in the repository. */
export function planAccess(access: RepoAccess, members: ReadonlyArray<{ userId: string; name: string | null; github: string | null }>): AccessRow[] {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const rowFor = (login: string): Pick<AccessRow, 'state' | 'role' | 'invitationId'> => {
    if (same(login, access.owner)) return { state: 'owner', role: 'admin', invitationId: null };
    const collaborator = access.collaborators.find((c) => same(c.login, login));
    if (collaborator) return { state: 'access', role: collaborator.role, invitationId: null };
    const invitation = access.invitations.find((i) => same(i.login, login));
    if (invitation) return { state: invitation.expired ? 'expired' : 'invited', role: null, invitationId: invitation.id };
    return { state: 'none', role: null, invitationId: null };
  };

  const rows: AccessRow[] = members.map((m) => ({
    key: m.userId,
    name: m.name,
    login: m.github,
    userId: m.userId,
    ...(m.github ? rowFor(m.github) : { state: 'unknown' as const, role: null, invitationId: null }),
  }));
  const seen = new Set(rows.flatMap((r) => (r.login ? [r.login.toLowerCase()] : [])));
  const others = [...(access.isOrg ? [] : [access.owner]), ...access.collaborators.map((c) => c.login), ...access.invitations.map((i) => i.login)];
  for (const login of others) {
    if (!login || seen.has(login.toLowerCase())) continue;
    seen.add(login.toLowerCase());
    rows.push({ key: `github:${login}`, name: null, login, userId: null, ...rowFor(login) });
  }
  return rows;
}

/** An invitation the person received, to accept or decline. */
export interface ReceivedInvitation {
  id: number;
  repo: string;
  from: string;
  /** Its page on GitHub, for a token that cannot accept it from here. */
  url: string;
}

export function toReceivedInvitations(json: unknown): ReceivedInvitation[] {
  return list(json)
    .filter((i) => i.expired !== true && i.repository)
    .map((i) => ({ id: Number(i.id), repo: text((i.repository as Json).full_name), from: text((i.inviter as Json | null)?.login), url: text(i.html_url) }));
}
