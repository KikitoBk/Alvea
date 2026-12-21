/**
 * What an issue or pull request says on GitHub beyond its fields: its
 * description and conversation, and for a pull request its files, its checks
 * and whether it can be merged (decision 0013). Read when its panel opens and
 * kept on the device as a cache; never objects, never synced. Pure: the
 * fetching is in the app's adapter.
 */
import type { MergeMethod } from './github';

type Json = Record<string, unknown>;

export interface ThreadEntry {
  id: string;
  author: string;
  at: string;
  body: string;
  /** What a review decided, when the entry is one. */
  verdict?: 'approved' | 'changes';
  /** The file a review comment is about. */
  path?: string;
}

export interface ChangedFile {
  path: string;
  /** Its former path, when it was renamed. */
  from?: string;
  status: 'added' | 'removed' | 'renamed' | 'modified';
  additions: number;
  deletions: number;
  /** The diff. Absent for a binary or very large file. */
  patch?: string;
}

export interface CheckSummary {
  passed: number;
  failed: string[];
  running: string[];
}

export type MergeStatus =
  | 'ready'
  | 'draft'
  | 'conflicts'
  /** The repository wants the target branch's latest commits first. */
  | 'behind'
  /** The repository's rules are not met (a review, a check). */
  | 'blocked'
  /** GitHub is still working it out. */
  | 'unknown';

export interface PullDetails {
  nodeId: string;
  sha: string;
  head: string;
  base: string;
  /** The branch can be deleted after the merge: same repository, not its main branch. */
  deletable: boolean;
  status: MergeStatus;
  methods: MergeMethod[];
  files: ChangedFile[];
  additions: number;
  deletions: number;
  checks: CheckSummary;
}

export interface GitHubDetails {
  body: string;
  author: string;
  thread: ThreadEntry[];
  pull?: PullDetails;
}

const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const login = (json: Json) => String((json.user as Json | null)?.login ?? 'quelqu’un');
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Comments, reviews and comments on lines, in the order they were written. */
export function toThread(comments: unknown, reviews: unknown = [], lineComments: unknown = []): ThreadEntry[] {
  const out: ThreadEntry[] = [];
  for (const c of list(comments)) out.push({ id: `c${String(c.id)}`, author: login(c), at: text(c.created_at), body: text(c.body) });
  for (const r of list(reviews)) {
    const verdict = r.state === 'APPROVED' ? ('approved' as const) : r.state === 'CHANGES_REQUESTED' ? ('changes' as const) : undefined;
    // A review with neither words nor a verdict only carries its line comments.
    if (!verdict && !text(r.body)) continue;
    out.push({ id: `r${String(r.id)}`, author: login(r), at: text(r.submitted_at), body: text(r.body), ...(verdict ? { verdict } : {}) });
  }
  for (const c of list(lineComments)) out.push({ id: `l${String(c.id)}`, author: login(c), at: text(c.created_at), body: text(c.body), path: text(c.path) });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

export function toFiles(json: unknown): ChangedFile[] {
  return list(json).map((f) => ({
    path: text(f.filename),
    ...(f.status === 'renamed' ? { from: text(f.previous_filename) } : {}),
    status: f.status === 'added' || f.status === 'removed' || f.status === 'renamed' ? f.status : 'modified',
    additions: Number(f.additions ?? 0),
    deletions: Number(f.deletions ?? 0),
    ...(typeof f.patch === 'string' ? { patch: f.patch } : {}),
  }));
}

/** GitHub has two kinds of checks: runs (Actions) and statuses (older services). */
export function toChecks(runs: unknown, statuses: unknown = []): CheckSummary {
  const out: CheckSummary = { passed: 0, failed: [], running: [] };
  for (const r of list(runs)) {
    if (r.status !== 'completed') out.running.push(text(r.name));
    else if (r.conclusion === 'success' || r.conclusion === 'neutral' || r.conclusion === 'skipped') out.passed++;
    else out.failed.push(text(r.name));
  }
  for (const s of list(statuses)) {
    if (s.state === 'success') out.passed++;
    else if (s.state === 'pending') out.running.push(text(s.context));
    else out.failed.push(text(s.context));
  }
  return out;
}

export function mergeStatus(pull: Json): MergeStatus {
  if (pull.draft) return 'draft';
  if (pull.mergeable === false || pull.mergeable_state === 'dirty') return 'conflicts';
  if (pull.mergeable === null || pull.mergeable === undefined) return 'unknown';
  if (pull.mergeable_state === 'behind') return 'behind';
  if (pull.mergeable_state === 'blocked') return 'blocked';
  return 'ready';
}

/** The ways of merging a repository allows; all of them when it does not say. */
export function mergeMethods(repo: Json): MergeMethod[] {
  const allowed: MergeMethod[] = [];
  if (repo.allow_merge_commit !== false) allowed.push('merge');
  if (repo.allow_squash_merge !== false) allowed.push('squash');
  if (repo.allow_rebase_merge !== false) allowed.push('rebase');
  return allowed;
}

export function toPullDetails(pull: Json, repo: Json, files: unknown, checks: CheckSummary): PullDetails {
  const head = (pull.head ?? {}) as Json;
  const base = (pull.base ?? {}) as Json;
  const headRepo = text((head.repo as Json | null)?.full_name);
  const baseRepo = text((base.repo as Json | null)?.full_name);
  return {
    nodeId: text(pull.node_id),
    sha: text(head.sha),
    head: text(head.ref),
    base: text(base.ref),
    deletable: headRepo !== '' && headRepo === baseRepo && head.ref !== repo.default_branch,
    status: mergeStatus(pull),
    methods: mergeMethods(repo),
    files: toFiles(files),
    additions: Number(pull.additions ?? 0),
    deletions: Number(pull.deletions ?? 0),
    checks,
  };
}

/** A diff as lines to show: what was added, removed, kept, and where. */
export function patchLines(patch: string): Array<{ kind: 'add' | 'remove' | 'same' | 'place'; text: string }> {
  return patch.split('\n').map((line) => {
    if (line.startsWith('@@')) return { kind: 'place', text: line };
    if (line.startsWith('+')) return { kind: 'add', text: line.slice(1) };
    if (line.startsWith('-')) return { kind: 'remove', text: line.slice(1) };
    return { kind: 'same', text: line.slice(1) };
  });
}

/** One of the repositories a person can work in. */
export interface RepoChoice {
  fullName: string;
  description: string | null;
  isPrivate: boolean;
  pushedAt: string;
}

/** Repositories to offer: archived ones cannot be worked in. */
export function toRepoChoices(json: unknown): RepoChoice[] {
  return list(json)
    .filter((r) => !r.archived)
    .map((r) => ({ fullName: text(r.full_name), description: text(r.description) || null, isPrivate: Boolean(r.private), pushedAt: text(r.pushed_at) }));
}
