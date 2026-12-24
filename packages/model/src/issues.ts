/**
 * From a list of issues to the code that settles them (decision 0047): an
 * issue is to do, then in progress once it has its branch, then done once it
 * has its pull request. The column says what GitHub holds, it is never chosen
 * apart: moving a card asks GitHub for what that column means. Pure.
 */
import { branchNameFor, repoSlug, type GitHubChange, type RepoRef } from './github';
import type { Id } from './types';

export type IssueStatus = 'todo' | 'in_progress' | 'done';

/** GitHub's own limit for a title. */
const TITLE_MAX = 256;

/** One issue a line, as one writes or pastes a list: dashes, numbers and boxes are not part of it. */
export function issueTitles(text: string): string[] {
  const titles = text.split('\n').map((line) =>
    line
      .replace(/^\s*(?:[-*+•–]|\d+[.)])\s+/, '')
      .replace(/^\s*\[[ xX]?\]\s+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, TITLE_MAX),
  );
  return [...new Set(titles.filter(Boolean))];
}

/**
 * An issue written here has no number until GitHub gives it one. Until then it
 * goes by an id of its own, with its alvéole and its repository in it.
 */
export const draftIssueId = (spaceId: Id, repo: RepoRef, key: string): Id => `github:${spaceId}:${repoSlug(repo)}#new-${key}`;

export function parseDraftIssueId(id: Id): { spaceId: Id; repo: RepoRef } | null {
  const m = id.match(/^github:([^:]+):([\w.-]+)\/([\w.-]+)#new-[\w-]+$/);
  return m ? { spaceId: m[1]!, repo: { owner: m[2]!, name: m[3]! } } : null;
}

export interface IssueWork {
  /** GitHub's: open or closed. */
  state: unknown;
  /** Its branch, there or asked for. */
  branch: boolean;
  /** The states of the pull requests that settle it, those asked for being open. */
  pulls: readonly unknown[];
}

/** Closed or waiting to be merged: nothing left to do on it. A draft says that work goes on. */
export function issueStatus({ state, branch, pulls }: IssueWork): IssueStatus {
  if (state === 'closed' || pulls.includes('open')) return 'done';
  return branch || pulls.includes('draft') ? 'in_progress' : 'todo';
}

export interface IssueAt {
  title: string;
  /** null: GitHub has not given it yet. */
  number: number | null;
  state: unknown;
  branch: string | null;
  /** The pull request that settles it, while it is not merged nor closed. */
  pull: { id: Id; number: number; state: 'open' | 'draft' } | null;
  /** The repository's main branch. */
  base: string;
}

/** What to ask GitHub, in order. `on`: the pull request, when it is not the issue itself. */
export type IssueMove = { steps: Array<{ change: GitHubChange; on?: Id }> } | { why: string };

/** The branch an issue is worked on. Without a number yet, its name is given when it has one. */
export const startIssue = (issue: Pick<IssueAt, 'number' | 'title' | 'base'>): GitHubChange => ({ kind: 'create_branch', name: issue.number === null ? '' : branchNameFor(issue.number, issue.title), base: issue.base });

/** The pull request that closes an issue when it is merged. */
export const settleIssue = (issue: Pick<IssueAt, 'number' | 'title' | 'base'>, head: string): GitHubChange => ({ kind: 'create_pull', title: issue.title, body: `Fixes #${issue.number}`, head, base: issue.base, draft: false });

/**
 * What putting an issue in a column means on GitHub: "en cours" gives it its
 * branch, "fait" opens its pull request, or closes it when there was no code to
 * write. Going back never throws work away: an open pull request stays, and a
 * branch only goes if there is nothing on it (GitHub is asked first).
 */
export function issueMove(issue: IssueAt, to: IssueStatus): IssueMove {
  const { state, branch, pull } = issue;
  const from = issueStatus({ state, branch: branch !== null, pulls: pull ? [pull.state] : [] });
  if (from === to) return { steps: [] };
  if (issue.number === null) return to === 'in_progress' ? { steps: [{ change: startIssue(issue) }] } : { why: 'Cette issue part encore vers GitHub : réessaie dans un instant.' };
  if (to === 'done') {
    if (pull) return { steps: [{ on: pull.id, change: { kind: 'ready', nodeId: null } }] };
    return { steps: [{ change: branch !== null ? settleIssue(issue, branch) : { kind: 'state', state: 'closed' } }] };
  }
  if (pull && (pull.state === 'open' || to === 'todo'))
    return { why: `Sa pull request #${pull.number} est ouverte : ${to === 'todo' ? 'ferme-la d’abord' : 'tu peux continuer à pousser sur sa branche, ou la fermer pour reprendre'}.` };
  const reopen: Array<{ change: GitHubChange }> = state === 'closed' ? [{ change: { kind: 'state', state: 'open' } }] : [];
  if (to === 'todo') return { steps: [...reopen, ...(branch !== null ? [{ change: { kind: 'delete_branch', name: branch, base: issue.base } as const }] : [])] };
  return { steps: [...reopen, ...(branch === null ? [{ change: startIssue(issue) }] : [])] };
}
