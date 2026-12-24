import { describe, expect, it } from 'vitest';
import {
  BASE_OBJECT_TYPES,
  changedField,
  draftIssueId,
  githubRequest,
  idThere,
  issueMove,
  issueStatus,
  issueTitles,
  parseDraftIssueId,
  parseGitHubObjectId,
  planGitHubImport,
  seeThrough,
  staysPut,
  viewsHere,
  withIssues,
  type AlvObject,
  type GitHubChange,
  type IssueAt,
  type IssueStatus,
  type Kind,
} from './index';

const repo = { owner: 'KikitoBk', name: 'Alvea' };

describe('a list of issues', () => {
  it('is one issue a line, without what makes it a list', () => {
    expect(issueTitles('- Le saut double\n\n  2. Menu   pause \n* [ ] Sauvegarde\n• Le son\n1) Intro\n[x] Fin')).toEqual(['Le saut double', 'Menu pause', 'Sauvegarde', 'Le son', 'Intro', 'Fin']);
  });

  it('keeps what only looks like a list, says each once, and fits GitHub’s limit', () => {
    expect(issueTitles('-5 points de vie\n2D ou 3D ?\n2D ou 3D ?\n')).toEqual(['-5 points de vie', '2D ou 3D ?']);
    expect(issueTitles('a'.repeat(400))[0]).toHaveLength(256);
    expect(issueTitles('\n  \n- \n')).toEqual([]);
  });

  it('goes by an id of its own until GitHub numbers it, which follows its repository', () => {
    const id = draftIssueId('s1', repo, 'a1b2-c3');
    expect(id).toBe('github:s1:kikitobk/alvea#new-a1b2-c3');
    expect(parseDraftIssueId(id)).toEqual({ spaceId: 's1', repo: { owner: 'kikitobk', name: 'alvea' } });
    expect(parseGitHubObjectId(id)).toBeNull();
    expect(parseDraftIssueId('github:s1:kikitobk/alvea#12')).toBeNull();
    expect(staysPut(id)).toBe(true);
    expect(parseDraftIssueId(idThere(id, 's2'))?.spaceId).toBe('s2');
  });
});

describe('where an issue stands', () => {
  const at = (state: string, branch: boolean, ...pulls: string[]) => issueStatus({ state, branch, pulls });
  it('follows from its branch and its pull request', () => {
    expect(at('open', false)).toBe('todo');
    expect(at('open', true)).toBe('in_progress');
    expect(at('open', true, 'draft')).toBe('in_progress');
    expect(at('open', true, 'open')).toBe('done');
    expect(at('open', false, 'open')).toBe('done');
    // Turned down, or merged without closing it: there is work left.
    expect(at('open', true, 'closed')).toBe('in_progress');
    expect(at('open', false, 'merged')).toBe('todo');
    expect(at('closed', false)).toBe('done');
    expect(at('closed', true, 'merged')).toBe('done');
  });

  it('is said as soon as it is imported', () => {
    const item = { kind: 'issue' as const, number: 3, title: 'T', state: 'closed' as const, labels: [], author: '', assignees: [], url: '', body: '', comments: 0 };
    const plan = planGitHubImport({ spaceId: 's', repo, repositoryId: 'r', items: [item, { ...item, number: 4, state: 'open' }, { ...item, number: 5, kind: 'pull_request' }], existing: new Map() });
    expect(plan.create.map((c) => c.properties.status)).toEqual(['done', 'todo', undefined]);
  });
});

describe('moving an issue', () => {
  const issue = (over: Partial<IssueAt> = {}): IssueAt => ({ title: 'Le saut double', number: 12, state: 'open', branch: null, pull: null, base: 'main', ...over });
  const branch = '12-le-saut-double';
  const changes = (i: IssueAt, to: IssueStatus): GitHubChange[] => {
    const move = issueMove(i, to);
    if ('why' in move) throw new Error(move.why);
    return move.steps.map((s) => s.change);
  };

  it('to « en cours » gives it its branch', () => {
    expect(changes(issue(), 'in_progress')).toEqual([{ kind: 'create_branch', name: branch, base: 'main' }]);
    // Its number, and so the name of the branch, come later.
    expect(changes(issue({ number: null }), 'in_progress')).toEqual([{ kind: 'create_branch', name: '', base: 'main' }]);
    expect(changedField({ kind: 'create_branch', name: '', base: 'main' })).toBeNull();
  });

  it('to « fait » opens its pull request, or closes it when there is no code', () => {
    expect(changes(issue({ branch }), 'done')).toEqual([{ kind: 'create_pull', title: 'Le saut double', body: 'Fixes #12', head: branch, base: 'main', draft: false }]);
    expect(changes(issue(), 'done')).toEqual([{ kind: 'state', state: 'closed' }]);
    expect(issueMove(issue({ branch, pull: { id: 'pr', number: 14, state: 'draft' } }), 'done')).toEqual({ steps: [{ on: 'pr', change: { kind: 'ready', nodeId: null } }] });
    expect(issueMove(issue({ number: null }), 'done')).toHaveProperty('why');
  });

  it('back never throws work away', () => {
    expect(changes(issue({ branch }), 'todo')).toEqual([{ kind: 'delete_branch', name: branch, base: 'main' }]);
    expect(changes(issue({ state: 'closed' }), 'todo')).toEqual([{ kind: 'state', state: 'open' }]);
    expect(changes(issue({ state: 'closed', branch }), 'in_progress')).toEqual([{ kind: 'state', state: 'open' }]);
    expect(changes(issue({ state: 'closed' }), 'in_progress').map((c) => c.kind)).toEqual(['state', 'create_branch']);
    for (const to of ['todo', 'in_progress'] as const) expect(issueMove(issue({ branch, pull: { id: 'pr', number: 14, state: 'open' } }), to)).toHaveProperty('why');
    expect(issueMove(issue({ branch, pull: { id: 'pr', number: 14, state: 'draft' } }), 'todo')).toHaveProperty('why');
  });

  it('to where it is asks nothing', () => {
    expect(changes(issue(), 'todo')).toEqual([]);
    expect(changes(issue({ branch }), 'in_progress')).toEqual([]);
    expect(changes(issue({ state: 'closed' }), 'done')).toEqual([]);
  });

  /** What GitHub would hold once it has taken them all. */
  it('leads there, from wherever it is', () => {
    for (const state of ['open', 'closed'])
      for (const b of [null, branch])
        for (const pull of [null, { id: 'pr', number: 14, state: 'draft' as const }, { id: 'pr', number: 14, state: 'open' as const }])
          for (const to of ['todo', 'in_progress', 'done'] as const) {
            const start = issue({ state, branch: b, pull });
            const move = issueMove(start, to);
            if ('why' in move) {
              expect(pull).not.toBeNull();
              continue;
            }
            const now = { state, branch: b !== null, pulls: pull ? [pull.state as string] : [] };
            for (const { change } of move.steps) {
              if (change.kind === 'state') now.state = change.state;
              if (change.kind === 'create_branch') now.branch = true;
              if (change.kind === 'delete_branch') now.branch = false;
              if (change.kind === 'create_pull') now.pulls = ['open'];
              if (change.kind === 'ready') now.pulls = ['open'];
            }
            expect([state, b, pull?.state, to, issueStatus(now)]).toEqual([state, b, pull?.state, to, to]);
          }
  });

  it('takes a branch back by its name, whatever is in it', () => {
    expect(githubRequest(repo, { kind: 'issue', number: 12 }, { kind: 'delete_branch', name: 'fix/12-a#b', base: 'main' })).toEqual({ method: 'DELETE', path: '/repos/KikitoBk/Alvea/git/refs/heads/fix/12-a%23b' });
    expect(changedField({ kind: 'delete_branch', name: 'x', base: 'main' })).toEqual({ field: 'branch', value: null });
  });
});

describe('the board of a repository', () => {
  const type = (key: string) => BASE_OBJECT_TYPES.find((t) => t.key === key)!;
  const kind = (key: string, count: number): Kind => ({ key, label: type(key).pluralName ?? key, one: type(key).name, type: type(key), count });
  const repository = { typeId: 'type.repository', deletedAt: null, properties: { repo: 'a/b' } } as unknown as AlvObject;
  const board = viewsHere([], { spaceId: 's', placeId: null }, 'me').find((v) => v.renderer === 'kanban')!;

  it('has its three columns before the first issue', () => {
    const there = withIssues([], [repository], type('issue'));
    expect(there).toMatchObject([{ key: 'issue', count: 0 }]);
    expect(seeThrough(board, there, null).view).toMatchObject({ query: { typeKeys: ['issue'] }, config: { groupBy: 'status' } });
    expect(type('issue').properties.find((d) => d.key === 'status')!.options!.map((o) => o.label)).toEqual(['À faire', 'En cours', 'Fait']);
    expect(withIssues([], [], type('issue'))).toEqual([]);
    expect(withIssues([kind('issue', 2)], [repository], type('issue'))).toHaveLength(1);
  });

  it('makes issues where there is nothing made here, tasks where there are some', () => {
    const list = viewsHere([], { spaceId: 's', placeId: null }, 'me').find((v) => v.renderer === 'list')!;
    expect(seeThrough(list, [kind('pull_request', 9), kind('repository', 1), kind('issue', 2)], null).view.query.typeKeys![0]).toBe('issue');
    expect(seeThrough(list, [kind('issue', 9), kind('task', 2)], null).view.query.typeKeys).toEqual(['task', 'issue']);
  });
});
