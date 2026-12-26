import type { Route } from '@playwright/test';

/** A GitHub repository with code, that remembers: issues, branches that move, commits, pull requests. */
export function makeRepo() {
  const commit = (sha: string, message: string, day: number) => ({
    sha: sha.padEnd(40, '0'),
    html_url: `https://github.com/KikitoBk/Alvea/commit/${sha}`,
    author: { login: 'kikitobk' },
    commit: { message, author: { name: 'Kilian', date: `2026-12-0${day}T10:00:00Z` }, committer: { date: `2026-12-0${day}T10:00:00Z` } },
  });
  type Commit = ReturnType<typeof commit>;
  const branches = new Map<string, Commit[]>([['main', [commit('a1', 'Premier jet', 1), commit('a2', 'Prépare le graphe\n\nVoir #1', 2)]]]);
  const issues = new Map<number, Record<string, unknown>>();
  const pulls = new Map<number, { head: string; base: string; json: Record<string, unknown> }>();
  const item = (number: number, title: string, extra: object = {}) => ({
    number,
    title,
    state: 'open',
    html_url: `https://github.com/KikitoBk/Alvea/issues/${number}`,
    user: { login: 'kikitobk' },
    labels: [],
    assignees: [],
    body: '',
    comments: 0,
    created_at: new Date().toISOString(),
    ...extra,
  });
  issues.set(1, item(1, 'Le graphe saute à l’ouverture'));
  const openPull = (head: string, title: string, body = '', base = 'main', draft = false) => {
    const number = issues.size + 1;
    const pr = item(number, title, { body, draft, head: { ref: head, sha: branches.get(head)!.at(-1)!.sha }, base: { ref: base }, merged_at: null });
    pulls.set(number, { head, base, json: pr });
    issues.set(number, { ...pr, pull_request: { merged_at: null } });
    return pr;
  };
  /** Merged there: what it says it fixes is closed with it. */
  const merge = (number: number) => {
    const { head, base, json } = pulls.get(number)!;
    const merged_at = new Date().toISOString();
    Object.assign(json, { state: 'closed', merged_at });
    issues.set(number, { ...json, pull_request: { merged_at } });
    const into = branches.get(base)!;
    into.push(...branches.get(head)!.filter((c) => !into.includes(c)));
    for (const [, n] of String(json.body).matchAll(/Fixes #(\d+)/g)) Object.assign(issues.get(Number(n))!, { state: 'closed' });
  };
  const writes: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  const state = {
    codeForbidden: false,
    offline: false,
    /** The next issue is made, and its answer lost on the way. */
    loseAnswer: false,
    /** The labels the repository already has. */
    labels: [] as Array<{ name: string; color: string }>,
    /** GitHub asks to slow down, once. */
    tooFast: false,
    /** How long making an issue takes. */
    slow: 0,
    /** Reads count: an import that reads the issues while one is being made. */
    noWrite: false,
  };

  /** Labels and people, sent by name and answered whole; a label it has not seen yet is made. */
  const lists = ({ labels, assignees }: { labels?: unknown; assignees?: unknown }) => {
    for (const name of (labels ?? []) as string[]) if (!state.labels.some((l) => l.name === name)) state.labels.push({ name, color: 'ededed' });
    return {
      ...(labels ? { labels: (labels as string[]).map((name) => state.labels.find((l) => l.name === name)) } : {}),
      ...(assignees ? { assignees: (assignees as string[]).map((login) => ({ login })) } : {}),
    };
  };

  const handle = async (route: Route) => {
    if (state.offline) return route.abort('internetdisconnected');
    const req = route.request();
    const url = new URL(req.url());
    const path = decodeURIComponent(url.pathname).replace(/^\/repos\/kikitobk\/alvea/i, '');
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (req.method() === 'GET') {
      if (path === '') return json({ full_name: 'KikitoBk/Alvea', html_url: 'https://github.com/KikitoBk/Alvea', description: null, private: false, default_branch: 'main' });
      if (path === '/issues') return json([...issues.values()]);
      if (path === '/pulls') return json([...pulls.values()].map((p) => p.json));
      if (path === '/labels') return json(state.labels);
      if (path === '/assignees') return json([{ login: 'kikitobk' }, { login: 'a-friend' }]);
      if (state.codeForbidden) return json({ message: 'Resource not accessible by personal access token' }, 403);
      if (path === '/branches') return json([...branches].map(([name, list]) => ({ name, commit: { sha: list.at(-1)!.sha } })));
      if (path === '/commits') return json([...(branches.get(url.searchParams.get('sha')!) ?? [])].reverse());
      let m = path.match(/^\/git\/ref\/heads\/(.+)$/);
      if (m) return branches.has(m[1]!) ? json({ object: { sha: branches.get(m[1]!)!.at(-1)!.sha } }) : json({}, 404);
      m = path.match(/^\/compare\/(.+)\.\.\.(.+)$/);
      if (m) {
        const ahead = branches.get(m[2]!)!.filter((c) => !branches.get(m![1]!)!.includes(c));
        return json({ commits: ahead, ahead_by: ahead.length });
      }
      m = path.match(/^\/pulls\/(\d+)\/commits$/);
      if (m) {
        const p = pulls.get(Number(m[1]))!;
        return json(branches.get(p.head)!.filter((c) => !branches.get(p.base)!.includes(c)));
      }
      m = path.match(/^\/pulls\/(\d+)$/);
      if (m && pulls.has(Number(m[1]))) return json({ ...pulls.get(Number(m[1]))!.json, node_id: `PR_${m[1]}`, mergeable: true, mergeable_state: 'clean' });
      m = path.match(/^\/issues\/(\d+)$/);
      if (m) return json(issues.get(Number(m[1])));
      if (/^\/(issues|pulls)\/\d+\/(comments|reviews|files)$/.test(path)) return json([]);
      return json({}, 404);
    }
    const body = (req.postDataJSON() ?? {}) as Record<string, string>;
    writes.push({ method: req.method(), path, body });
    if (state.noWrite) return json({ message: 'Resource not accessible by personal access token' }, 403);
    if (state.tooFast) {
      state.tooFast = false;
      return route.fulfill({ status: 403, headers: { 'retry-after': '1', 'access-control-expose-headers': 'retry-after' }, json: { message: 'You have exceeded a secondary rate limit.' } });
    }
    if (path === '/issues') {
      const number = issues.size + 1;
      issues.set(number, item(number, body.title!, { body: body.body, ...lists(body) }));
      if (state.slow) await new Promise((r) => setTimeout(r, state.slow));
      if (state.loseAnswer) {
        state.loseAnswer = false;
        return route.abort('connectionreset');
      }
      return json(issues.get(number), 201);
    }
    let m = path.match(/^\/(?:issues|pulls)\/(\d+)$/);
    if (m && req.method() === 'PATCH') {
      for (const json of [issues.get(Number(m[1])), pulls.get(Number(m[1]))?.json]) if (json) Object.assign(json, body, lists(body));
      return json(issues.get(Number(m[1])));
    }
    m = path.match(/^\/pulls\/(\d+)\/merge$/);
    if (m) {
      const number = Number(m[1]);
      const pull = pulls.get(number)!;
      merge(number);
      return json({ merged: true, sha: branches.get(pull.base)!.at(-1)!.sha });
    }
    m = path.match(/^\/git\/refs\/heads\/(.+)$/);
    if (m && req.method() === 'DELETE') return branches.delete(m[1]!) ? route.fulfill({ status: 204 }) : json({ message: 'Reference does not exist' }, 422);
    if (path === '/git/refs') {
      const name = body.ref!.replace('refs/heads/', '');
      if (branches.has(name)) return json({ message: 'Reference already exists' }, 422);
      branches.set(name, [...[...branches.values()].find((l) => l.at(-1)!.sha === body.sha)!]);
      return json({ ref: body.ref }, 201);
    }
    if (path === '/pulls') {
      if ([...pulls.values()].some((p) => p.head === body.head && p.json.state === 'open')) return json({ message: 'Validation Failed', errors: [{ message: `A pull request already exists for KikitoBk:${body.head}.` }] }, 422);
      const ahead = branches.get(body.head!)!.length - branches.get(body.base!)!.length;
      if (ahead <= 0) return json({ message: 'Validation Failed', errors: [{ message: `No commits between ${body.base} and ${body.head}` }] }, 422);
      return json(openPull(body.head!, body.title!, body.body!, body.base, Boolean(body.draft)), 201);
    }
    return json({}, 404);
  };
  return { issues, pulls, branches, writes, state, handle, openPull, merge, push: (branch: string, sha: string, message: string, day: number) => branches.get(branch)!.push(commit(sha, message, day)) };
}
