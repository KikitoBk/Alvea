import { describe, expect, it } from 'vitest';
import {
  branchNameFor,
  branchOf,
  changedField,
  closingRefs,
  fromGitHubApi,
  fromGitHubCommit,
  fromGitHubPull,
  githubCommitId,
  githubObjectId,
  githubProperties,
  githubRequest,
  heldFields,
  isBranchName,
  isGitHubCommitId,
  issueOfBranch,
  mentionedNumbers,
  nextState,
  parseGitHubObjectId,
  parseRepo,
  planCommits,
  planGitHubImport,
  planIssueBranches,
  splitList,
  type AlvObject,
} from './index';

describe('linking a repository', () => {
  it('reads "owner/name" or a github.com address', () => {
    expect(parseRepo('KikitoBk/Alvea')).toEqual({ owner: 'KikitoBk', name: 'Alvea' });
    expect(parseRepo('https://github.com/KikitoBk/Alvea.git')).toEqual({ owner: 'KikitoBk', name: 'Alvea' });
    expect(parseRepo('github.com/KikitoBk/Alvea/issues/3')).toEqual({ owner: 'KikitoBk', name: 'Alvea' });
    expect(parseRepo('Alvea')).toBeNull();
  });
});

describe('reading GitHub', () => {
  const base = { number: 7, title: 'T', html_url: 'https://github.com/o/r/issues/7', user: { login: 'kiki' }, labels: [{ name: 'bug' }, { name: 'ui' }], assignees: [{ login: 'lea' }], body: null };

  it('tells issues from pull requests, and their states', () => {
    expect(fromGitHubApi({ ...base, state: 'open' })).toMatchObject({ kind: 'issue', state: 'open', labels: ['bug', 'ui'], author: 'kiki', assignees: ['lea'], body: '' });
    expect(fromGitHubApi({ ...base, state: 'closed' }).state).toBe('closed');
    expect(githubProperties(fromGitHubApi({ ...base, state: 'closed', closed_at: '2026-12-01T00:00:00Z' })).closed_at).toBe('2026-12-01T00:00:00Z');
    expect(githubProperties(fromGitHubApi({ ...base, state: 'open', closed_at: null })).closed_at).toBeNull();
    expect(fromGitHubApi({ ...base, state: 'open', draft: true, pull_request: { merged_at: null } })).toMatchObject({ kind: 'pull_request', state: 'draft' });
    expect(fromGitHubApi({ ...base, state: 'closed', pull_request: { merged_at: '2026-12-01T00:00:00Z' } }).state).toBe('merged');
    expect(fromGitHubApi({ ...base, state: 'closed', pull_request: { merged_at: null } }).state).toBe('closed');
  });

  it('finds the issues a pull request closes', () => {
    expect(closingRefs('Fixes #12 and closes #3.\nResolves: #12, see #99')).toEqual([12, 3]);
    expect(closingRefs('Related to #5')).toEqual([]);
  });
});

describe('importing', () => {
  const repo = { owner: 'KikitoBk', name: 'Alvea' };
  const item = (number: number, kind: 'issue' | 'pull_request', extra: object = {}) => ({
    kind,
    number,
    title: `#${number}`,
    state: 'open' as const,
    labels: [],
    author: 'kiki',
    assignees: [],
    url: `https://github.com/KikitoBk/Alvea/issues/${number}`,
    comments: 0,
    body: '',
    ...extra,
  });

  it('gives each issue a stable id per alvéole', () => {
    expect(githubObjectId('s1', repo, 4)).toBe('github:s1:kikitobk/alvea#4');
    expect(githubObjectId('s2', repo, 4)).not.toBe(githubObjectId('s1', repo, 4));
  });

  it('creates new items, links them to the repository, and PRs to the issues they close', () => {
    const plan = planGitHubImport({
      spaceId: 's1',
      repo,
      repositoryId: 'repoObj',
      items: [item(1, 'issue'), item(2, 'pull_request', { body: 'Fixes #1, closes #50' })],
      existing: new Map(),
    });
    expect(plan.create.map((c) => [c.typeKey, c.properties.number])).toEqual([
      ['issue', 1],
      ['pull_request', 2],
    ]);
    expect(plan.links).toContainEqual({ fromId: 'github:s1:kikitobk/alvea#1', toId: 'repoObj', key: 'belongs_to' });
    // #50 is unknown here: no link to nothing.
    expect(plan.links.filter((l) => l.key === 'implements')).toEqual([{ fromId: 'github:s1:kikitobk/alvea#2', toId: 'github:s1:kikitobk/alvea#1', key: 'implements' }]);
  });

  it('updates only what changed on GitHub, never Alvéa’s own properties', () => {
    const id = githubObjectId('s1', repo, 1);
    const existing: AlvObject = {
      id,
      spaceId: 's1',
      typeId: 'type.issue',
      title: '#1',
      properties: { state: 'open', number: 1, labels: null, author: 'kiki', assignees: null, url: 'https://github.com/KikitoBk/Alvea/issues/1', priority: 'high' },
      content: null,
      createdAt: '',
      updatedAt: '',
      deletedAt: null,
    };
    const same = planGitHubImport({ spaceId: 's1', repo, repositoryId: 'r', items: [item(1, 'issue')], existing: new Map([[id, existing]]) });
    expect(same.update).toEqual([]);
    const closed = planGitHubImport({ spaceId: 's1', repo, repositoryId: 'r', items: [item(1, 'issue', { state: 'closed', title: 'Renamed' })], existing: new Map([[id, existing]]) });
    expect(closed.update).toEqual([{ id, title: 'Renamed', properties: { state: 'closed' } }]);
  });
});

describe('writing to GitHub', () => {
  const repo = { owner: 'KikitoBk', name: 'Alvea' };

  it('reads an issue back from its object id', () => {
    expect(parseGitHubObjectId(githubObjectId('s1', repo, 12))).toEqual({ spaceId: 's1', repo: { owner: 'kikitobk', name: 'alvea' }, number: 12 });
    expect(parseGitHubObjectId('0193a-task')).toBeNull();
  });

  it('closes and reopens issues and pull requests, never a merged one', () => {
    expect(nextState('open')).toBe('closed');
    expect(nextState('draft')).toBe('closed');
    expect(nextState('closed')).toBe('open');
    expect(nextState('merged')).toBeNull();
  });

  it('builds the call for each change', () => {
    const issue = { kind: 'issue' as const, number: 3 };
    const pr = { kind: 'pull_request' as const, number: 4 };
    expect(githubRequest(repo, issue, { kind: 'state', state: 'closed' })).toEqual({
      method: 'PATCH',
      path: '/repos/KikitoBk/Alvea/issues/3',
      body: { state: 'closed', state_reason: 'completed' },
    });
    expect(githubRequest(repo, pr, { kind: 'state', state: 'open' })).toEqual({ method: 'PATCH', path: '/repos/KikitoBk/Alvea/pulls/4', body: { state: 'open' } });
    expect(githubRequest(repo, pr, { kind: 'comment', body: 'Merci' }).path).toBe('/repos/KikitoBk/Alvea/issues/4/comments');
    expect(githubRequest(repo, issue, { kind: 'title', title: 'Nouveau' }).body).toEqual({ title: 'Nouveau' });
    expect(githubRequest(repo, null, { kind: 'create_issue', title: 'T', body: 'B' })).toEqual({
      method: 'POST',
      path: '/repos/KikitoBk/Alvea/issues',
      body: { title: 'T', body: 'B' },
    });
  });

  it('leaves alone what a waiting change already shows', () => {
    const id = githubObjectId('s1', repo, 1);
    const existing = new Map([[id, { id, spaceId: 's1', typeId: 'type.issue', title: 'Renommée ici', properties: { state: 'closed', number: 1 } } as never]]);
    const item = { kind: 'issue' as const, number: 1, title: 'Ancien titre', state: 'open' as const, labels: ['bug'], author: 'k', assignees: [], url: 'u', body: '', comments: 2 };
    const plan = planGitHubImport({ spaceId: 's1', repo, repositoryId: 'r', items: [item], existing, held: new Map([[id, new Set(heldFields({ kind: 'state', state: 'closed' }).concat(heldFields({ kind: 'title', title: 'x' })))]]) });
    expect(plan.update[0]!.title).toBeUndefined();
    expect(plan.update[0]!.properties.state).toBeUndefined();
    expect(plan.update[0]!.properties.labels).toBe('bug');
  });
});

describe('labels, people and branches', () => {
  const repo = { owner: 'KikitoBk', name: 'Alvea' };

  it('keeps lists as readable text, and reads them back', () => {
    expect(changedField({ kind: 'labels', labels: ['bug', 'ui'] })).toEqual({ field: 'labels', value: 'bug, ui' });
    expect(changedField({ kind: 'assignees', assignees: [] })).toEqual({ field: 'assignees', value: null });
    expect(changedField({ kind: 'comment', body: 'x' })).toBeNull();
    expect(splitList('bug, ui ,')).toEqual(['bug', 'ui']);
    expect(splitList(null)).toEqual([]);
  });

  it('sets labels and assignees through the issue side, even for a pull request', () => {
    const pr = { kind: 'pull_request' as const, number: 4 };
    expect(githubRequest(repo, pr, { kind: 'labels', labels: ['ui'] })).toEqual({ method: 'PATCH', path: '/repos/KikitoBk/Alvea/issues/4', body: { labels: ['ui'] } });
    expect(githubRequest(repo, pr, { kind: 'assignees', assignees: ['kiki'] }).body).toEqual({ assignees: ['kiki'] });
  });

  it('names a pull request’s branch, and only overwrites it when known', () => {
    expect(branchOf({ head: { ref: 'graphe-stable' }, base: { ref: 'main' } })).toBe('graphe-stable → main');
    expect(branchOf({})).toBeUndefined();
    const id = githubObjectId('s1', repo, 2);
    const existing = new Map([[id, { id, spaceId: 's1', typeId: 'type.pull_request', title: 'PR', properties: { state: 'open', number: 2, branch: 'a → main' } } as never]]);
    const base = { kind: 'pull_request' as const, number: 2, title: 'PR', state: 'open' as const, labels: [], author: '', assignees: [], url: '', body: '', comments: 0 };
    expect(planGitHubImport({ spaceId: 's1', repo, repositoryId: 'r', items: [base], existing }).update[0]?.properties.branch).toBeUndefined();
    expect(planGitHubImport({ spaceId: 's1', repo, repositoryId: 'r', items: [{ ...base, branch: 'b → main' }], existing }).update[0]?.properties.branch).toBe('b → main');
  });
});

describe('branches', () => {
  const repo = { owner: 'KikitoBk', name: 'Alvea' };

  it('proposes a name after the issue, and finds the issue back from it', () => {
    const name = branchNameFor(12, 'Le graphe saute à l’ouverture : événement manqué ?');
    expect(name).toBe('12-le-graphe-saute-a-l-ouverture-evenement-manque');
    expect(isBranchName(name)).toBe(true);
    expect(issueOfBranch(name)).toBe(12);
    expect(issueOfBranch('fix/12-graphe')).toBe(12);
    expect(issueOfBranch('graphe-12')).toBeNull();
    expect(branchNameFor(3, '???')).toBe('3');
  });

  it('refuses the names git refuses', () => {
    for (const bad of ['', 'a b', 'a..b', '/a', 'a/', 'a//b', '-a', 'a.lock', '.a', 'a~1', 'a:b', 'a@{b', 'a.']) expect(isBranchName(bad)).toBe(false);
    for (const good of ['main', 'fix/12-graphe', 'é', 'v1.2']) expect(isBranchName(good)).toBe(true);
  });

  it('creates a branch from a commit, and a pull request from the branch', () => {
    const issue = { kind: 'issue' as const, number: 12 };
    const branch = { kind: 'create_branch' as const, name: '12-graphe', base: 'main' };
    expect(githubRequest(repo, issue, branch, 'abc')).toEqual({ method: 'POST', path: '/repos/KikitoBk/Alvea/git/refs', body: { ref: 'refs/heads/12-graphe', sha: 'abc' } });
    expect(() => githubRequest(repo, issue, branch)).toThrow();
    expect(heldFields(branch)).toEqual(['branch']);
    const pull = { kind: 'create_pull' as const, title: 'Graphe', body: 'Fixes #12', head: '12-graphe', base: 'main', draft: true };
    expect(githubRequest(repo, issue, pull)).toEqual({
      method: 'POST',
      path: '/repos/KikitoBk/Alvea/pulls',
      body: { title: 'Graphe', body: 'Fixes #12', head: '12-graphe', base: 'main', draft: true },
    });
  });

  it('reads a pull request on its own', () => {
    const pr = fromGitHubPull({ number: 13, title: 'Graphe', state: 'open', draft: true, merged_at: null, head: { ref: '12-graphe' }, base: { ref: 'main' } });
    expect(pr).toMatchObject({ kind: 'pull_request', number: 13, state: 'draft', branch: '12-graphe → main' });
  });

  it('keeps each issue’s branch in step with GitHub', () => {
    const branches = [
      { name: 'main', sha: 'a' },
      { name: '1-graphe', sha: 'b' },
      { name: 'libre', sha: 'c' },
    ];
    const issues = [
      { id: 'i1', number: 1, branch: null },
      { id: 'i2', number: 2, branch: 'libre' },
      { id: 'i3', number: 3, branch: '3-parti' },
    ];
    expect(planIssueBranches({ branches, complete: true, issues })).toEqual([
      { id: 'i1', branch: '1-graphe' },
      { id: 'i3', branch: null },
    ]);
    expect(planIssueBranches({ branches, complete: false, issues })).toEqual([{ id: 'i1', branch: '1-graphe' }]);
  });
});

describe('commits', () => {
  const repo = { owner: 'KikitoBk', name: 'Alvea' };
  const commit = (sha: string, message: string, date: string) => ({ sha, message, date, author: 'kiki', url: '' });

  it('reads a commit, with the GitHub account when there is one', () => {
    const json = { sha: 'abcdef1234', html_url: 'u', author: null, commit: { message: 'Titre\n\nDétail', author: { name: 'Kilian', date: 'd1' }, committer: { date: 'd2' } } };
    expect(fromGitHubCommit(json)).toEqual({ sha: 'abcdef1234', message: 'Titre\n\nDétail', author: 'Kilian', date: 'd2', url: 'u' });
    expect(fromGitHubCommit({ ...json, author: { login: 'kikitobk' } }).author).toBe('kikitobk');
  });

  it('finds the numbers a message names', () => {
    expect(mentionedNumbers('Corrige #12, voir (#14) et #12')).toEqual([12, 14]);
    expect(mentionedNumbers('couleur a#12 et #abc')).toEqual([]);
  });

  it('adds new commits only, oldest first, linked to what they are for', () => {
    const id = (sha: string) => githubCommitId('s1', repo, sha);
    expect(isGitHubCommitId(id('abc'))).toBe(true);
    expect(isGitHubCommitId(githubObjectId('s1', repo, 1))).toBe(false);
    const plan = planCommits({
      spaceId: 's1',
      repo,
      repositoryId: 'r',
      commits: [
        { ...commit('c3', 'Fusion (#2)', '2026-12-03'), number: undefined },
        { ...commit('c2', 'Corrige #1 et #99', '2026-12-02'), number: 2 },
        { ...commit('c2', 'Corrige #1 et #99', '2026-12-02') },
        { ...commit('c1', 'Ancien', '2026-12-01'), number: 1 },
      ],
      known: new Set([id('c1')]),
      kinds: new Map([
        [1, 'issue'],
        [2, 'pull_request'],
      ]),
    });
    expect(plan.create.map((c) => [c.id, c.title])).toEqual([
      [id('c2'), 'Corrige #1 et #99'],
      [id('c3'), 'Fusion (#2)'],
    ]);
    const issue = githubObjectId('s1', repo, 1);
    const pr = githubObjectId('s1', repo, 2);
    expect(plan.links).toEqual([
      { fromId: id('c1'), toId: issue, key: 'implements' },
      { fromId: id('c2'), toId: 'r', key: 'belongs_to' },
      { fromId: id('c2'), toId: issue, key: 'implements' },
      { fromId: id('c2'), toId: pr, key: 'belongs_to' },
      { fromId: id('c3'), toId: 'r', key: 'belongs_to' },
      { fromId: id('c3'), toId: pr, key: 'belongs_to' },
    ]);
  });
});
