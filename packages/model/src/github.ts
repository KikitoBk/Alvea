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
  /** When an issue was closed: null while it is open. */
  closedAt?: string | null;
  /** For a pull request, "head → base", when it was fetched (the issue list does not carry it). */
  branch?: string;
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
    ...(pr ? {} : { closedAt: closed && typeof json.closed_at === 'string' ? json.closed_at : null }),
  };
}

/** Issue numbers a pull request closes: "Fixes #12", "closes #3, resolves #4". */
export function closingRefs(body: string): number[] {
  const out = new Set<number>();
  for (const m of body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi)) out.add(Number(m[1]));
  return [...out];
}

/** Labels and people are kept as "a, b" text, readable and filterable like any text. */
export function joinList(list: readonly string[]): string | null {
  return list.join(', ') || null;
}


/** "head → base" for one entry of GitHub's "list pull requests". */
export function branchOf(json: Record<string, unknown>): string | undefined {
  const head = (json.head as Record<string, unknown> | undefined)?.ref;
  const base = (json.base as Record<string, unknown> | undefined)?.ref;
  return typeof head === 'string' && typeof base === 'string' ? `${head} → ${base}` : undefined;
}

/** GitHub's fields, as the properties they are copied into. */
export function githubProperties(item: GitHubItem): PropertyValues {
  const props: PropertyValues = {
    state: item.state,
    number: item.number,
    labels: joinList(item.labels),
    assignees: joinList(item.assignees),
    author: item.author || null,
    comments: item.comments || null,
    url: item.url || null,
  };
  if (item.branch !== undefined) props.branch = item.branch;
  if (item.closedAt !== undefined) props.closed_at = item.closedAt;
  return props;
}

export interface GitHubImportPlan {
  create: Array<{ id: Id; typeKey: 'issue' | 'pull_request' | 'commit'; title: string; properties: PropertyValues }>;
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
      // Its branch and its pull request, read next, can put it further.
      plan.create.push({ id, typeKey: item.kind, title: item.title, properties: item.kind === 'issue' ? { status: item.state === 'closed' ? 'done' : 'todo', ...props } : props });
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
  | { kind: 'labels'; labels: string[] }
  | { kind: 'assignees'; assignees: string[] }
  | { kind: 'comment'; body: string }
  /** `sent`: when it was first sent. Without an answer it may be there already: looked for before it is sent again. */
  | { kind: 'create_issue'; title: string; body: string; labels?: string[]; sent?: string }
  /** A branch for an issue, started from `base`. */
  | { kind: 'create_branch'; name: string; base: string }
  /** Takes back the branch of an issue, only while it has nothing `base` has not. */
  | { kind: 'delete_branch'; name: string; base: string }
  /** A pull request that closes the issue it is asked from. */
  | { kind: 'create_pull'; title: string; body: string; head: string; base: string; draft: boolean }
  | { kind: 'body'; body: string }
  /** Merges the pull request as it was read (`sha`), then deletes its branch when one is named. */
  | { kind: 'merge'; method: MergeMethod; sha: string; deleteBranch: string | null }
  /** Out of draft. GitHub only offers it through GraphQL, which has its own ids (null: to be asked first). */
  | { kind: 'ready'; nodeId: string | null }
  /** Brings the target branch's new commits into the pull request. */
  | { kind: 'update_branch'; sha: string }
  | { kind: 'review'; event: 'APPROVE' | 'REQUEST_CHANGES'; body: string };

export type MergeMethod = 'merge' | 'squash' | 'rebase';

/** What the next state change can be: none once a pull request is merged. */
export function nextState(state: unknown): 'open' | 'closed' | null {
  if (state === 'open' || state === 'draft') return 'closed';
  if (state === 'closed') return 'open';
  return null;
}

/**
 * The field a change sets on the object, and to what: shown at once, left
 * alone by imports until GitHub has it, put back if the change is cancelled.
 * Comments and new issues set none.
 */
export function changedField(change: GitHubChange): { field: string; value: string | null } | null {
  switch (change.kind) {
    case 'state':
      return { field: 'state', value: change.state };
    case 'title':
      return { field: 'title', value: change.title };
    case 'labels':
      return { field: 'labels', value: joinList(change.labels) };
    case 'assignees':
      return { field: 'assignees', value: joinList(change.assignees) };
    case 'create_branch':
      // Not named yet: its issue has no number.
      return change.name ? { field: 'branch', value: change.name } : null;
    case 'delete_branch':
      return { field: 'branch', value: null };
    case 'merge':
      return { field: 'state', value: 'merged' };
    case 'ready':
      return { field: 'state', value: 'open' };
    default:
      return null;
  }
}

/** The object fields a waiting change already shows, which an import must leave alone. */
export function heldFields(change: GitHubChange): string[] {
  const set = changedField(change);
  return set ? [set.field] : [];
}

export interface GitHubRequest {
  method: 'PATCH' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
}

/**
 * The API call that carries a change. `target` is the issue or pull request,
 * absent when creating an issue. A new branch needs the commit it starts from.
 */
export function githubRequest(
  repo: RepoRef,
  target: { kind: 'issue' | 'pull_request'; number: number } | null,
  change: GitHubChange,
  startSha?: string,
): GitHubRequest {
  const base = `/repos/${repo.owner}/${repo.name}`;
  if (change.kind === 'create_issue') return { method: 'POST', path: `${base}/issues`, body: { title: change.title, body: change.body, ...(change.labels?.length ? { labels: change.labels } : {}) } };
  if (change.kind === 'create_branch') {
    if (!startSha) throw new Error('A new branch needs the commit it starts from.');
    return { method: 'POST', path: `${base}/git/refs`, body: { ref: `refs/heads/${change.name}`, sha: startSha } };
  }
  if (change.kind === 'delete_branch') return { method: 'DELETE', path: `${base}/git/refs/heads/${change.name.split('/').map(encodeURIComponent).join('/')}` };
  if (change.kind === 'create_pull')
    return { method: 'POST', path: `${base}/pulls`, body: { title: change.title, body: change.body, head: change.head, base: change.base, draft: change.draft } };
  if (!target) throw new Error('This change needs an existing issue or pull request.');
  const item = `${base}/${target.kind === 'pull_request' ? 'pulls' : 'issues'}/${target.number}`;
  switch (change.kind) {
    case 'body':
      return { method: 'PATCH', path: item, body: { body: change.body } };
    case 'merge':
      return { method: 'PUT', path: `${item}/merge`, body: { merge_method: change.method, sha: change.sha } };
    case 'update_branch':
      return { method: 'PUT', path: `${item}/update-branch`, body: { expected_head_sha: change.sha } };
    case 'review':
      return { method: 'POST', path: `${item}/reviews`, body: { event: change.event, body: change.body } };
    case 'ready':
      return {
        method: 'POST',
        path: '/graphql',
        body: {
          query: 'mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }',
          variables: { id: change.nodeId },
        },
      };
    case 'comment':
      // Pull requests are issues for conversation comments.
      return { method: 'POST', path: `${base}/issues/${target.number}/comments`, body: { body: change.body } };
    case 'title':
      return { method: 'PATCH', path: item, body: { title: change.title } };
    // Labels and assignees live on the issue side of a pull request too.
    case 'labels':
      return { method: 'PATCH', path: `${base}/issues/${target.number}`, body: { labels: change.labels } };
    case 'assignees':
      return { method: 'PATCH', path: `${base}/issues/${target.number}`, body: { assignees: change.assignees } };
    case 'state':
      return {
        method: 'PATCH',
        path: item,
        body: target.kind === 'issue' ? { state: change.state, state_reason: change.state === 'closed' ? 'completed' : 'reopened' } : { state: change.state },
      };
  }
}

// ---------------------------------------------------------------------------
// Branches and commits (decision 0012).

/** A pull request as "get / create a pull request" returns it (unlike the issue list). */
export function fromGitHubPull(json: Record<string, unknown>): GitHubItem {
  return { ...fromGitHubApi({ ...json, pull_request: { merged_at: json.merged_at ?? null } }), branch: branchOf(json) };
}

/** Branch name proposed for an issue, in GitHub's own style: "12-le-graphe-saute". */
export function branchNameFor(number: number, title: string): string {
  const words = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let name = String(number);
  for (const w of words) {
    if (name.length + 1 + w.length > 50) break;
    name += `-${w}`;
  }
  return name;
}

/** Git's rules for a branch name, those a person can run into. */
export function isBranchName(name: string): boolean {
  return (
    name !== '' &&
    name !== '@' &&
    !/[\s~^:?*[\\\x00-\x1f\x7f]|\.\.|@\{|\/\/|\.$|\/$/.test(name) &&
    !name.startsWith('-') &&
    name.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'))
  );
}

/** The issue a branch is for, by its name: "12-…" or "fix/12-…". */
export function issueOfBranch(name: string): number | null {
  const m = name.match(/(?:^|\/)(\d+)-/);
  return m ? Number(m[1]) : null;
}

export interface GitHubBranch {
  name: string;
  /** Its latest commit. */
  sha: string;
}

export interface GitHubCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

/** One entry of GitHub's "list commits" (also of a comparison, or of a pull request). */
export function fromGitHubCommit(json: Record<string, unknown>): GitHubCommit {
  const commit = (json.commit ?? {}) as Record<string, unknown>;
  const by = (commit.author ?? {}) as Record<string, unknown>;
  const committer = (commit.committer ?? {}) as Record<string, unknown>;
  return {
    sha: String(json.sha ?? ''),
    message: String(commit.message ?? ''),
    author: String((json.author as Record<string, unknown> | null)?.login ?? by.name ?? ''),
    date: String(committer.date ?? by.date ?? ''),
    url: String(json.html_url ?? ''),
  };
}

export const githubCommitPrefix = (spaceId: Id, repo: RepoRef) => `github:${spaceId}:${repoSlug(repo)}@`;
export const githubCommitId = (spaceId: Id, repo: RepoRef, sha: string): Id => `${githubCommitPrefix(spaceId, repo)}${sha}`;
export const isGitHubCommitId = (id: Id) => /^github:[^:]+:[\w.-]+\/[\w.-]+@[0-9a-f]+$/.test(id);

/** Issues and pull requests a commit message names: "Corrige #12", "Titre (#14)". */
export function mentionedNumbers(message: string): number[] {
  const out = new Set<number>();
  for (const m of message.matchAll(/(?:^|[\s([,:;])#(\d+)\b/g)) out.add(Number(m[1]));
  return [...out];
}

/**
 * New commits as objects, oldest first. Each belongs to the repository, and is
 * linked to its pull request or issue: known from where it was read (`number`),
 * or named in its message.
 */
export function planCommits(input: {
  spaceId: Id;
  repo: RepoRef;
  repositoryId: Id;
  commits: ReadonlyArray<GitHubCommit & { number?: number }>;
  /** Ids of the commits already here. */
  known: ReadonlySet<Id>;
  /** What each number is, for those that are here. */
  kinds: ReadonlyMap<number, 'issue' | 'pull_request'>;
}): Pick<GitHubImportPlan, 'create' | 'links'> {
  const create: GitHubImportPlan['create'] = [];
  const links = new Map<string, GitHubImportPlan['links'][number]>();
  const seen = new Set(input.known);
  const link = (fromId: Id, toId: Id, key: 'belongs_to' | 'implements') => links.set(`${fromId}>${key}>${toId}`, { fromId, toId, key });
  const linkTo = (id: Id, n: number) => {
    const kind = input.kinds.get(n);
    if (kind) link(id, githubObjectId(input.spaceId, input.repo, n), kind === 'issue' ? 'implements' : 'belongs_to');
  };

  for (const c of [...input.commits].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!c.sha) continue;
    const id = githubCommitId(input.spaceId, input.repo, c.sha);
    if (!seen.has(id)) {
      seen.add(id);
      create.push({
        id,
        typeKey: 'commit',
        title: c.message.split('\n')[0]!.trim() || c.sha.slice(0, 7),
        properties: { sha: c.sha.slice(0, 7), author: c.author || null, date: c.date || null, url: c.url || null },
      });
      link(id, input.repositoryId, 'belongs_to');
      for (const n of mentionedNumbers(c.message)) linkTo(id, n);
    }
    if (c.number !== undefined) linkTo(id, c.number);
  }
  return { create, links: [...links.values()] };
}

/**
 * The branch of each issue, from the repository's branches: the one it already
 * has while it exists, else one named after it. A branch gone from GitHub is
 * cleared, but only when the whole list was read (`complete`).
 */
export function planIssueBranches(input: {
  branches: readonly GitHubBranch[];
  complete: boolean;
  /** Issues with the branch they show now; those with a branch still on its way are left out by the caller. */
  issues: ReadonlyArray<{ id: Id; number: number; branch: string | null }>;
}): Array<{ id: Id; branch: string | null }> {
  const names = new Set(input.branches.map((b) => b.name));
  const byIssue = new Map<number, string>();
  for (const b of input.branches) {
    const n = issueOfBranch(b.name);
    if (n !== null && !byIssue.has(n)) byIssue.set(n, b.name);
  }
  const out: Array<{ id: Id; branch: string | null }> = [];
  for (const issue of input.issues) {
    if (issue.branch && names.has(issue.branch)) continue;
    const branch = byIssue.get(issue.number) ?? (input.complete ? null : issue.branch);
    if (branch !== issue.branch) out.push({ id: issue.id, branch });
  }
  return out;
}
