import { describe, expect, it } from 'vitest';
import { changedField, githubRequest, mergeMethods, mergeStatus, patchLines, toChecks, toFiles, toPullDetails, toRepoChoices, toThread } from './index';

const repo = { owner: 'KikitoBk', name: 'Alvea' };
const pr = { kind: 'pull_request' as const, number: 4 };

describe('acting on a pull request', () => {
  it('merges what was read, and shows it merged at once', () => {
    const change = { kind: 'merge' as const, method: 'squash' as const, sha: 'abc', deleteBranch: '1-graphe' };
    expect(githubRequest(repo, pr, change)).toEqual({ method: 'PUT', path: '/repos/KikitoBk/Alvea/pulls/4/merge', body: { merge_method: 'squash', sha: 'abc' } });
    expect(changedField(change)).toEqual({ field: 'state', value: 'merged' });
  });

  it('leaves draft, updates its branch, reviews, rewrites its description', () => {
    expect(githubRequest(repo, pr, { kind: 'ready', nodeId: 'PR_1' })).toMatchObject({ path: '/graphql', body: { variables: { id: 'PR_1' } } });
    expect(changedField({ kind: 'ready', nodeId: 'PR_1' })).toEqual({ field: 'state', value: 'open' });
    expect(githubRequest(repo, pr, { kind: 'update_branch', sha: 'abc' })).toMatchObject({ method: 'PUT', path: '/repos/KikitoBk/Alvea/pulls/4/update-branch' });
    expect(githubRequest(repo, pr, { kind: 'review', event: 'APPROVE', body: '' })).toMatchObject({ method: 'POST', path: '/repos/KikitoBk/Alvea/pulls/4/reviews' });
    expect(githubRequest(repo, { kind: 'issue', number: 1 }, { kind: 'body', body: 'x' })).toEqual({ method: 'PATCH', path: '/repos/KikitoBk/Alvea/issues/1', body: { body: 'x' } });
  });
});

describe('reading a pull request', () => {
  it('puts comments, reviews and line comments in one thread, in order', () => {
    const user = { login: 'kiki' };
    const thread = toThread(
      [{ id: 1, user, created_at: '2026-12-03', body: 'Merci' }],
      [
        { id: 2, user, submitted_at: '2026-12-02', state: 'CHANGES_REQUESTED', body: 'À revoir' },
        { id: 3, user, submitted_at: '2026-12-02', state: 'COMMENTED', body: '' },
        { id: 4, user: null, submitted_at: '2026-12-04', state: 'APPROVED', body: '' },
      ],
      [{ id: 5, user, created_at: '2026-12-01', body: 'ici', path: 'a.ts' }],
    );
    expect(thread.map((e) => [e.id, e.verdict ?? e.path ?? null])).toEqual([
      ['l5', 'a.ts'],
      ['r2', 'changes'],
      ['c1', null],
      ['r4', 'approved'],
    ]);
    expect(thread[3]!.author).toBe('quelqu’un');
  });

  it('says whether it can be merged', () => {
    expect(mergeStatus({ draft: true, mergeable: true })).toBe('draft');
    expect(mergeStatus({ mergeable: false })).toBe('conflicts');
    expect(mergeStatus({ mergeable: null })).toBe('unknown');
    expect(mergeStatus({ mergeable: true, mergeable_state: 'behind' })).toBe('behind');
    expect(mergeStatus({ mergeable: true, mergeable_state: 'blocked' })).toBe('blocked');
    // Checks that are not required do not prevent merging.
    expect(mergeStatus({ mergeable: true, mergeable_state: 'unstable' })).toBe('ready');
    expect(mergeMethods({ allow_merge_commit: false, allow_squash_merge: true })).toEqual(['squash', 'rebase']);
  });

  it('sums up its checks', () => {
    const runs = [
      { name: 'tests', status: 'completed', conclusion: 'success' },
      { name: 'lint', status: 'completed', conclusion: 'failure' },
      { name: 'e2e', status: 'in_progress', conclusion: null },
    ];
    expect(toChecks(runs, [{ context: 'netlify', state: 'success' }])).toEqual({ passed: 2, failed: ['lint'], running: ['e2e'] });
  });

  it('only offers to delete a branch of the same repository, never the main one', () => {
    const pull = (ref: string, from: string) => ({ head: { ref, sha: 's', repo: { full_name: from } }, base: { ref: 'main', repo: { full_name: 'k/a' } } });
    const details = (ref: string, from: string) => toPullDetails(pull(ref, from), { default_branch: 'main' }, [], { passed: 0, failed: [], running: [] });
    expect(details('1-graphe', 'k/a').deletable).toBe(true);
    expect(details('1-graphe', 'autre/a').deletable).toBe(false);
    expect(details('main', 'k/a').deletable).toBe(false);
  });

  it('reads changed files and their diffs', () => {
    expect(toFiles([{ filename: 'b.ts', previous_filename: 'a.ts', status: 'renamed', additions: 1, deletions: 0, patch: '@@ -1 +1 @@' }, { filename: 'c.png', status: 'changed' }])).toEqual([
      { path: 'b.ts', from: 'a.ts', status: 'renamed', additions: 1, deletions: 0, patch: '@@ -1 +1 @@' },
      { path: 'c.png', status: 'modified', additions: 0, deletions: 0 },
    ]);
    expect(patchLines('@@ -1,2 +1,2 @@\n même\n-avant\n+après').map((l) => [l.kind, l.text])).toEqual([
      ['place', '@@ -1,2 +1,2 @@'],
      ['same', 'même'],
      ['remove', 'avant'],
      ['add', 'après'],
    ]);
  });

  it('offers the repositories one can work in', () => {
    expect(toRepoChoices([{ full_name: 'k/a', private: true, pushed_at: 'd', description: '' }, { full_name: 'k/vieux', archived: true }])).toEqual([
      { fullName: 'k/a', description: null, isPrivate: true, pushedAt: 'd' },
    ]);
  });
});
