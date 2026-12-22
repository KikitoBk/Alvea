import { expect, test, type Page, type Route } from '@playwright/test';

/** A GitHub repository with code: branches that move, commits, pull requests. */
function makeRepo() {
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
    ...extra,
  });
  issues.set(1, item(1, 'Le graphe saute à l’ouverture'));
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  const state = { codeForbidden: false };

  const handle = (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = decodeURIComponent(url.pathname).replace(/^\/repos\/kikitobk\/alvea/i, '');
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (req.method() === 'GET') {
      if (path === '') return json({ full_name: 'KikitoBk/Alvea', html_url: 'https://github.com/KikitoBk/Alvea', description: null, private: false, default_branch: 'main' });
      if (path === '/issues') return json([...issues.values()]);
      if (path === '/pulls') return json([...pulls.values()].map((p) => p.json));
      if (path === '/labels' || path === '/assignees') return json([]);
      if (state.codeForbidden) return json({ message: 'Resource not accessible by personal access token' }, 403);
      if (path === '/branches') return json([...branches].map(([name, list]) => ({ name, commit: { sha: list.at(-1)!.sha } })));
      if (path === '/commits') return json([...(branches.get(url.searchParams.get('sha')!) ?? [])].reverse());
      let m = path.match(/^\/git\/ref\/heads\/(.+)$/);
      if (m) return branches.has(m[1]!) ? json({ object: { sha: branches.get(m[1]!)!.at(-1)!.sha } }) : json({}, 404);
      m = path.match(/^\/compare\/(.+)\.\.\.(.+)$/);
      if (m) return json({ commits: branches.get(m[2]!)!.filter((c) => !branches.get(m![1]!)!.includes(c)) });
      m = path.match(/^\/pulls\/(\d+)\/commits$/);
      if (m) {
        const p = pulls.get(Number(m[1]))!;
        return json(branches.get(p.head)!.filter((c) => !branches.get(p.base)!.includes(c)));
      }
      return json({}, 404);
    }
    const body = req.postDataJSON() as Record<string, string>;
    writes.push({ path, body });
    if (path === '/git/refs') {
      const name = body.ref!.replace('refs/heads/', '');
      if (branches.has(name)) return json({ message: 'Reference already exists' }, 422);
      branches.set(name, [...[...branches.values()].find((l) => l.at(-1)!.sha === body.sha)!]);
      return json({ ref: body.ref }, 201);
    }
    if (path === '/pulls') {
      const ahead = branches.get(body.head!)!.length - branches.get(body.base!)!.length;
      if (ahead <= 0) return json({ message: 'Validation Failed', errors: [{ message: `No commits between ${body.base} and ${body.head}` }] }, 422);
      const number = issues.size + 1;
      const pr = item(number, body.title!, { body: body.body, draft: body.draft, head: { ref: body.head }, base: { ref: body.base }, merged_at: null });
      pulls.set(number, { head: body.head!, base: body.base!, json: pr });
      issues.set(number, { ...pr, pull_request: { merged_at: null } });
      return json(pr, 201);
    }
    return json({}, 404);
  };
  return { branches, writes, state, handle, push: (branch: string, sha: string, message: string, day: number) => branches.get(branch)!.push(commit(sha, message, day)) };
}

async function setup(page: Page, prepare?: (repo: ReturnType<typeof makeRepo>) => void) {
  const repo = makeRepo();
  prepare?.(repo);
  await page.route('https://api.github.com/**', repo.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'github_pat_test'));
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill('KikitoBk/Alvea');
  await section.getByRole('button', { name: 'Relier' }).click();
  await expect(section).toContainText('1 ajouté, 0 mis à jour');
  return repo;
}

async function refresh(page: Page, expected: string | RegExp) {
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(section).toContainText(expected);
  await page.keyboard.press('Escape');
}

async function open(page: Page, title: string) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(title);
  await page.getByRole('option', { name: new RegExp(title) }).first().click();
}

const BRANCH = '1-le-graphe-saute-a-l-ouverture';

test('from an issue to its branch, its commits and its pull request', async ({ page }) => {
  const repo = await setup(page);
  await expect(page.getByTestId('github-section')).toContainText('2 nouveaux commits');
  await page.keyboard.press('Escape');

  await open(page, 'Le graphe saute');
  const panel = page.getByTestId('context-panel');
  const work = panel.getByTestId('github-work');
  await expect(panel.getByTestId('commits')).toContainText('Prépare le graphe');

  // The branch: named after the issue, started from the main one.
  await work.getByRole('button', { name: 'Créer une branche' }).click();
  const name = work.getByRole('textbox', { name: 'Nom de la branche' });
  await expect(name).toHaveValue(BRANCH);
  await name.fill('1 graphe');
  await expect(work.getByRole('button', { name: 'Créer la branche' })).toBeDisabled();
  await name.fill(BRANCH);
  await work.getByRole('button', { name: 'Créer la branche' }).click();
  await expect.poll(() => repo.branches.has(BRANCH)).toBe(true);
  expect(repo.writes.at(-1)!.body).toEqual({ ref: `refs/heads/${BRANCH}`, sha: 'a2'.padEnd(40, '0') });
  await expect(panel.locator('section').first()).toContainText(BRANCH);
  await expect(page.getByTestId('github-waiting')).toHaveCount(0);

  // Too early for a pull request: GitHub says no, in words; it can be tried again after a push.
  await work.getByRole('button', { name: 'Ouvrir une pull request' }).click();
  await expect(work.getByRole('textbox', { name: 'Description de la pull request' })).toHaveValue('Fixes #1');
  await work.getByRole('button', { name: 'Ouvrir la pull request' }).click();
  await expect(page.getByTestId('github-waiting').getByRole('alert')).toContainText('Pousse ton travail');

  repo.push(BRANCH, 'b1', 'Attend la fin du calcul', 3);
  await refresh(page, '1 nouveau commit');
  await expect(panel.getByTestId('commits')).toContainText('Attend la fin du calcul');

  await page.getByTestId('github-waiting').getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByTestId('github-waiting')).toHaveCount(0);
  await expect(page.getByTestId('relations')).toContainText(/implémenté par/i);
  await expect(work.getByRole('button', { name: 'Ouvrir une pull request' })).toHaveCount(0);

  // The pull request has the branch, and its commits after the next import.
  await refresh(page, /Déjà à jour|mis à jour/);
  await page.getByTestId('relations').getByRole('button', { name: 'Le graphe saute à l’ouverture' }).click();
  await expect(panel).toContainText('Pull request');
  await expect(panel.locator('section').first()).toContainText(`${BRANCH} → main`);
  await expect(panel.getByTestId('commits')).toContainText('Attend la fin du calcul');
});

test('commits stay out of the views that do not ask for them, and cannot be renamed', async ({ page }) => {
  await setup(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Tous les objets', exact: true }).click();
  // 21 seeded objects, the repository and its issue.
  await expect(page.getByTestId('table-row')).toHaveCount(23);

  await open(page, 'Premier jet');
  const panel = page.getByTestId('context-panel');
  await expect(panel).toContainText('Commit');
  await expect(panel.getByRole('textbox', { name: 'Titre' })).not.toBeEditable();
  await expect(panel.getByTestId('github-create')).toHaveCount(0);

  await page.getByTestId('relations').getByRole('button', { name: 'Alvea' }).click();
  await expect(panel.getByTestId('commits')).toContainText('2 commits');
});

test('without access to the code, issues still arrive and the reason is said', async ({ page }) => {
  const repo = await setup(page, (r) => (r.state.codeForbidden = true));
  await expect(page.getByTestId('github-section')).toContainText('Commits et branches non lus');
  repo.state.codeForbidden = false;
  await page.getByTestId('github-section').getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(page.getByTestId('github-section')).toContainText('2 nouveaux commits');
});
