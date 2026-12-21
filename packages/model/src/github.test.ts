import { describe, expect, it } from 'vitest';
import {
  branchOf,
  changedField,
  githubRequest,
  splitList,
  heldFields,
  nextState,
  parseGitHubObjectId, closingRefs, fromGitHubApi, githubObjectId, parseRepo, planGitHubImport, type AlvObject } from './index';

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
