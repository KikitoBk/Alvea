/**
 * GitHub, as seen by Alvéa: a repository linked to an alvéole, its issues and
 * pull requests copied in as objects. Pure: fetching is the app's adapter's
 * job (apps/web/src/data/github.ts); here, only what to write.
 */
import type { AlvObject, Id, PropertyValues } from './types';

export interface RepoRef {
  owner: string;
  name: string;
}

/** "owner/name", or any github.com address of the repository. */
export function parseRepo(input: string): RepoRef | null {
  const text = input.trim().replace(/\.git$/, '');
  const fromUrl = text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i);
  const plain = text.match(/^([\w.-]+)\/([\w.-]+)$/);
  const m = fromUrl ?? plain;
  if (!m) return null;
  return { owner: m[1]!, name: m[2]! };
}

export const repoSlug = (r: RepoRef) => `${r.owner}/${r.name}`.toLowerCase();

/**
 * The object id of an issue or pull request in an alvéole. Derived, not
 * random: two devices importing the same issue write the same row.
 */
export function githubObjectId(spaceId: Id, repo: RepoRef, number: number): Id {
  return `github:${spaceId}:${repoSlug(repo)}#${number}`;
}

export interface GitHubItem {
  kind: 'issue' | 'pull_request';
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged' | 'draft';
  labels: string[];
  author: string;
  assignees: string[];
  url: string;
  body: string;
  comments: number;
}

/** One entry of GitHub's "list repository issues" (which includes pull requests). */
export function fromGitHubApi(json: Record<string, unknown>): GitHubItem {
  const pr = json.pull_request as { merged_at?: string | null } | undefined;
  const closed = json.state === 'closed';
  const state: GitHubItem['state'] = pr
    ? pr.merged_at
      ? 'merged'
      : closed
        ? 'closed'
        : json.draft
          ? 'draft'
          : 'open'
    : closed
      ? 'closed'
      : 'open';
  const names = (list: unknown, key: string) =>
    Array.isArray(list) ? list.map((x) => (typeof x === 'string' ? x : String((x as Record<string, unknown>)[key] ?? ''))).filter(Boolean) : [];
  return {
    kind: pr ? 'pull_request' : 'issue',
    number: Number(json.number),
    title: String(json.title ?? ''),
    state,
    labels: names(json.labels, 'name'),
    author: String((json.user as Record<string, unknown> | undefined)?.login ?? ''),
    assignees: names(json.assignees, 'login'),
    url: String(json.html_url ?? ''),
    body: String(json.body ?? ''),
    comments: Number(json.comments ?? 0),
  };
}

/** Issue numbers a pull request closes: "Fixes #12", "closes #3, resolves #4". */
export function closingRefs(body: string): number[] {
  const out = new Set<number>();
  for (const m of body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi)) out.add(Number(m[1]));
  return [...out];
}

/** GitHub's fields, as the properties they are copied into. */
function githubProperties(item: GitHubItem): PropertyValues {
  const props: PropertyValues = {
    state: item.state,
    number: item.number,
    labels: item.labels.join(', ') || null,
    author: item.author || null,
    comments: item.comments || null,
    url: item.url || null,
  };
  if (item.kind === 'issue') props.assignees = item.assignees.join(', ') || null;
  return props;
}

export interface GitHubImportPlan {
  create: Array<{ id: Id; typeKey: 'issue' | 'pull_request'; title: string; properties: PropertyValues }>;
  /** Only what changed on GitHub; Alvéa's own properties are left alone. */
  update: Array<{ id: Id; title?: string; properties: PropertyValues }>;
  /** Links to make sure of (each item belongs to the repository; a PR implements the issues it closes). */
  links: Array<{ fromId: Id; toId: Id; key: 'belongs_to' | 'implements' | 'tracked_in' }>;
}

/**
 * What to write so the alvéole reflects GitHub. Nothing is ever deleted:
 * an issue that disappears from a fetch simply stays as it was.
 */
export function planGitHubImport(input: {
  spaceId: Id;
  repo: RepoRef;
  repositoryId: Id;
  items: readonly GitHubItem[];
  existing: ReadonlyMap<Id, AlvObject>;
  /** Fields with a change of ours not yet on GitHub: GitHub's older value must not overwrite them. */
  held?: ReadonlyMap<Id, ReadonlySet<string>>;
}): GitHubImportPlan {
  const plan: GitHubImportPlan = { create: [], update: [], links: [] };
  const idOf = (n: number) => githubObjectId(input.spaceId, input.repo, n);
  const known = new Set(input.existing.keys());

  for (const item of input.items) {
    const id = idOf(item.number);
    const props = githubProperties(item);
    const current = input.existing.get(id);
    if (!current) {
      plan.create.push({ id, typeKey: item.kind, title: item.title, properties: props });
      known.add(id);
    } else {
      const held = input.held?.get(id);
      const changed: PropertyValues = {};
      for (const [k, v] of Object.entries(props)) if (!held?.has(k) && (current.properties[k] ?? null) !== v) changed[k] = v;
      const title = !held?.has('title') && current.title !== item.title ? item.title : undefined;
      if (title !== undefined || Object.keys(changed).length > 0) plan.update.push({ id, ...(title !== undefined ? { title } : {}), properties: changed });
    }
    plan.links.push({ fromId: id, toId: input.repositoryId, key: 'belongs_to' });
  }

  for (const item of input.items) {
    if (item.kind !== 'pull_request') continue;
    for (const n of closingRefs(item.body)) {
      const target = idOf(n);
      if (known.has(target)) plan.links.push({ fromId: idOf(item.number), toId: target, key: 'implements' });
    }
  }
  return plan;
}

/** The issue or pull request an object id stands for, when it is one. */
export function parseGitHubObjectId(id: Id): { spaceId: Id; repo: RepoRef; number: number } | null {
  const m = id.match(/^github:([^:]+):([\w.-]+)\/([\w.-]+)#(\d+)$/);
  if (!m) return null;
  return { spaceId: m[1]!, repo: { owner: m[2]!, name: m[3]! }, number: Number(m[4]) };
}

/**
 * Something to do on GitHub, decided in Alvéa. It waits on the device that
 * asked for it until GitHub has taken it (network, token).
 */
export type GitHubChange =
  | { kind: 'state'; state: 'open' | 'closed' }
  | { kind: 'title'; title: string }
  | { kind: 'comment'; body: string }
  | { kind: 'create_issue'; title: string; body: string };

/** What the next state change can be: none once a pull request is merged. */
export function nextState(state: unknown): 'open' | 'closed' | null {
  if (state === 'open' || state === 'draft') return 'closed';
  if (state === 'closed') return 'open';
  return null;
}

/** The object fields a waiting change already shows, which an import must leave alone. */
export function heldFields(change: GitHubChange): string[] {
  if (change.kind === 'state') return ['state'];
  if (change.kind === 'title') return ['title'];
  return [];
}

export interface GitHubRequest {
  method: 'PATCH' | 'POST';
  path: string;
  body: Record<string, unknown>;
}

/** The API call that carries a change. `target` is the issue or pull request, absent when creating one. */
export function githubRequest(repo: RepoRef, target: { kind: 'issue' | 'pull_request'; number: number } | null, change: GitHubChange): GitHubRequest {
  const base = `/repos/${repo.owner}/${repo.name}`;
  if (change.kind === 'create_issue') return { method: 'POST', path: `${base}/issues`, body: { title: change.title, body: change.body } };
  if (!target) throw new Error('This change needs an existing issue or pull request.');
  const item = `${base}/${target.kind === 'pull_request' ? 'pulls' : 'issues'}/${target.number}`;
  switch (change.kind) {
    case 'comment':
      // Pull requests are issues for conversation comments.
      return { method: 'POST', path: `${base}/issues/${target.number}/comments`, body: { body: change.body } };
    case 'title':
      return { method: 'PATCH', path: item, body: { title: change.title } };
    case 'state':
      return {
        method: 'PATCH',
        path: item,
        body: target.kind === 'issue' ? { state: change.state, state_reason: change.state === 'closed' ? 'completed' : 'reopened' } : { state: change.state },
      };
  }
}
