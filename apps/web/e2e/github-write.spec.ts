import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * A small GitHub that remembers: issues change when Alvéa writes to them.
 * `refuse` makes the next write fail with that status.
 */
function makeGitHub() {
  const issues = new Map<number, Record<string, unknown>>();
  const add = (number: number, title: string, extra: object = {}) =>
    issues.set(number, {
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
  add(1, 'Le graphe saute au chargement');
  add(2, 'Corrige le saut du graphe', { pull_request: { merged_at: null }, body: 'Fixes #1' });
  const writes: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  const state = { refuse: 0, offline: false, slowRead: 0 };

  const handle = async (route: Route) => {
    if (state.offline) return route.abort('internetdisconnected');
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() === 'GET') {
      if (path === '/repos/KikitoBk/Alvea')
        return route.fulfill({ json: { full_name: 'KikitoBk/Alvea', html_url: 'https://github.com/KikitoBk/Alvea', description: null, private: false } });
      if (path === '/repos/kikitobk/alvea/labels')
        return route.fulfill({ json: [{ name: 'bug', color: 'd73a4a', description: 'Quelque chose ne marche pas' }, { name: 'ui', color: '0e8a16', description: null }] });
      if (path === '/repos/kikitobk/alvea/assignees') return route.fulfill({ json: [{ login: 'kikitobk' }, { login: 'camille' }] });
      if (path === '/repos/KikitoBk/Alvea/pulls')
        return route.fulfill({ json: [{ number: 2, head: { ref: 'graphe-stable' }, base: { ref: 'main' } }] });
      if (path === '/repos/KikitoBk/Alvea/issues') {
        // The answer is what GitHub held when asked, even if it arrives late.
        const snapshot = JSON.parse(JSON.stringify([...issues.values()]));
        if (state.slowRead) await new Promise((r) => setTimeout(r, state.slowRead));
        return route.fulfill({ json: snapshot });
      }
      return route.fulfill({ status: 404, json: {} });
    }
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    writes.push({ method: req.method(), path, body });
    if (state.refuse) {
      const status = state.refuse;
      state.refuse = 0;
      return route.fulfill({ status, json: { message: 'Resource not accessible by personal access token' } });
    }
    let m = path.match(/\/(issues|pulls)\/(\d+)$/);
    if (m && req.method() === 'PATCH') {
      const issue = issues.get(Number(m[2]))!;
      const { labels, assignees, ...rest } = body as { labels?: string[]; assignees?: string[] };
      Object.assign(issue, rest);
      if (labels) issue.labels = labels.map((name) => ({ name }));
      if (assignees) issue.assignees = assignees.map((login) => ({ login }));
      return route.fulfill({ json: issue });
    }
    m = path.match(/\/issues\/(\d+)\/comments$/);
    if (m) {
      const issue = issues.get(Number(m[1]))!;
      issue.comments = Number(issue.comments) + 1;
      return route.fulfill({ status: 201, json: { id: 1, body: body.body } });
    }
    if (path === '/repos/KikitoBk/Alvea/issues') {
      const number = issues.size + 1;
      add(number, String(body.title), { body: body.body });
      return route.fulfill({ status: 201, json: issues.get(number) });
    }
    return route.fulfill({ status: 404, json: {} });
  };
  return { issues, writes, state, handle };
}

async function setup(page: Page, { token = true } = {}) {
  const github = makeGitHub();
  await page.route('https://api.github.com/**', github.handle);
  if (token) await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'github_pat_test'));
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill('KikitoBk/Alvea');
  await section.getByRole('button', { name: 'Relier' }).click();
  await expect(section).toContainText('2 ajoutés');
  await page.keyboard.press('Escape');
  return github;
}

async function open(page: Page, title: string) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(title);
  await page.getByRole('option', { name: new RegExp(title) }).first().click();
}

test('closes, comments and renames an issue on GitHub from its panel', async ({ page }) => {
  const github = await setup(page);
  await open(page, 'Le graphe saute au chargement');
  const panel = page.getByTestId('context-panel');
  const actions = panel.getByTestId('github-actions');

  await actions.getByRole('button', { name: 'Fermer l’issue' }).click();
  await expect(panel.locator('section').first()).toContainText('Fermée');
  await expect(actions.getByRole('button', { name: 'Rouvrir l’issue' })).toBeVisible();
  await expect.poll(() => github.issues.get(1)!.state).toBe('closed');
  expect(github.writes.at(-1)).toEqual({ method: 'PATCH', path: '/repos/kikitobk/alvea/issues/1', body: { state: 'closed', state_reason: 'completed' } });
  // Gone to GitHub: Ctrl+Z says so, rather than taking back something else.
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('act-toast')).toContainText('Ce changement part sur GitHub');
  expect(github.issues.get(1)!.state).toBe('closed');

  await actions.getByRole('textbox', { name: 'Commentaire pour GitHub' }).fill('Réglé par la PR #2.');
  await actions.getByRole('button', { name: 'Commenter' }).click();
  await expect(page.getByTestId('activity')).toContainText('Commenté sur GitHub : « Réglé par la PR #2. »');
  expect(github.writes.at(-1)!.body).toEqual({ body: 'Réglé par la PR #2.' });
  await expect(page.getByTestId('github-waiting')).toHaveCount(0);

  const title = panel.getByRole('textbox', { name: 'Titre' });
  await title.fill('Le graphe saute au premier chargement');
  await title.press('Enter');
  await expect.poll(() => github.issues.get(1)!.title).toBe('Le graphe saute au premier chargement');

  // A refresh brings nothing back: GitHub now says what Alvéa says.
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await page.getByTestId('github-section').getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(page.getByTestId('github-section')).toContainText(/Déjà à jour|0 ajouté/);
});

test('turns a task into a GitHub issue that follows it', async ({ page }) => {
  const github = await setup(page);
  await open(page, 'Fichiers et 3D');
  const create = page.getByTestId('github-create');
  await create.getByRole('button', { name: 'Créer une issue sur GitHub' }).click();
  await expect(create.getByRole('textbox', { name: 'Titre de l’issue' })).toHaveValue(/Fichiers et 3D/);
  await create.getByRole('textbox', { name: 'Description de l’issue' }).fill('À faire après le graphe.');
  await create.getByRole('button', { name: 'Créer l’issue' }).click();

  await expect.poll(() => github.issues.size).toBe(3);
  expect(github.writes.at(-1)).toMatchObject({ method: 'POST', path: expect.stringMatching(/^\/repos\/kikitobk\/alvea\/issues$/i), body: { body: 'À faire après le graphe.' } });
  const relations = page.getByTestId('relations');
  await expect(relations).toContainText(/suivi dans/i);
  await expect(relations).toContainText('Fichiers et 3D');
  await expect(create).toHaveCount(0);
});

test('a change made offline waits, then leaves once the network is back', async ({ page, context }) => {
  const github = await setup(page);
  await open(page, 'Corrige le saut du graphe');
  const actions = page.getByTestId('github-actions');
  await context.setOffline(true);
  github.state.offline = true;
  await actions.getByRole('button', { name: 'Fermer la pull request' }).click();
  await expect(page.getByTestId('github-waiting')).toContainText('Attend le réseau');
  expect(github.issues.get(2)!.state).toBe('open');
  github.state.offline = false;
  await context.setOffline(false);
  await expect(page.getByTestId('github-waiting')).toHaveCount(0);
  expect(github.writes.at(-1)).toEqual({ method: 'PATCH', path: '/repos/kikitobk/alvea/pulls/2', body: { state: 'closed' } });
});

test('a refused change says why, and can be cancelled', async ({ page }) => {
  const github = await setup(page);
  github.state.refuse = 403;
  await open(page, 'Le graphe saute au chargement');
  const panel = page.getByTestId('context-panel');
  await panel.getByTestId('github-actions').getByRole('button', { name: 'Fermer l’issue' }).click();
  const waiting = page.getByTestId('github-waiting');
  await expect(waiting.getByRole('alert')).toContainText('Ce jeton ne peut pas écrire');
  await waiting.getByRole('button', { name: 'Annuler' }).click();
  await expect(waiting).toHaveCount(0);
  await expect(panel.locator('section').first()).toContainText('Ouverte');
  await expect(page.getByTestId('activity')).toContainText('État : Fermée → Ouverte');
});

test('without a token, the panel says what is missing', async ({ page }) => {
  await setup(page, { token: false });
  await open(page, 'Le graphe saute au chargement');
  const actions = page.getByTestId('github-actions');
  await expect(actions).toContainText('il faut un jeton qui peut écrire');
  await expect(actions.getByRole('button', { name: 'Fermer l’issue' })).toHaveCount(0);
  await actions.getByRole('button', { name: 'Ajouter un jeton' }).click();
  await expect(page.getByRole('textbox', { name: 'Jeton GitHub' })).toBeFocused();
});

test('a refresh already reading GitHub does not undo a change sent meanwhile', async ({ page }) => {
  const github = await setup(page);
  github.state.slowRead = 6000;
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await page.getByTestId('github-section').getByRole('button', { name: 'Mettre à jour' }).click();
  await page.keyboard.press('Escape');
  await open(page, 'Le graphe saute au chargement');
  const panel = page.getByTestId('context-panel');
  await panel.getByTestId('github-actions').getByRole('button', { name: 'Fermer l’issue' }).click();
  await expect(page.getByTestId('github-section')).toHaveCount(0);
  // Once the slow read has landed and the change has left, the issue is still closed, here and on GitHub.
  await expect.poll(() => github.issues.get(1)!.state, { timeout: 15_000 }).toBe('closed');
  await page.waitForTimeout(7000);
  await expect(panel.locator('section').first()).toContainText('Fermée');
});

test('sets labels and people from the repository’s own lists, and shows a pull request’s branch', async ({ page }) => {
  const github = await setup(page);
  await open(page, 'Le graphe saute au chargement');
  const panel = page.getByTestId('context-panel');
  const actions = panel.getByTestId('github-actions');

  await actions.getByRole('button', { name: 'Étiquettes' }).click();
  const labels = actions.getByTestId('github-pick-labels');
  await labels.getByRole('button', { name: 'ui' }).click();
  await labels.getByRole('button', { name: 'bug' }).click();
  await labels.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel.locator('section').first()).toContainText('ui, bug');
  await expect.poll(() => (github.issues.get(1)!.labels as Array<{ name: string }>).map((l) => l.name)).toEqual(['ui', 'bug']);
  expect(github.writes.at(-1)).toEqual({ method: 'PATCH', path: '/repos/kikitobk/alvea/issues/1', body: { labels: ['ui', 'bug'] } });

  await actions.getByRole('button', { name: 'Personnes' }).click();
  const people = actions.getByTestId('github-pick-assignees');
  await people.getByRole('button', { name: 'camille' }).click();
  await people.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => (github.issues.get(1)!.assignees as Array<{ login: string }>).map((a) => a.login)).toEqual(['camille']);
  await expect(page.getByTestId('activity')).toContainText('Assignée à : — → camille');

  // GitHub now agrees: a refresh changes nothing back.
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await page.getByTestId('github-section').getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(page.getByTestId('github-section')).toContainText(/Déjà à jour|1 mis à jour/);
  await page.keyboard.press('Escape');
  await expect(panel.locator('section').first()).toContainText('ui, bug');

  await open(page, 'Corrige le saut du graphe');
  await expect(panel.locator('section').first()).toContainText('graphe-stable → main');
});
