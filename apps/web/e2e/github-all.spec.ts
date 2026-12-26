import { expect, test, type Page, type Route } from '@playwright/test';
import { EMAIL, USER_ID, fakeBackend, fakeJwt, signIn } from './fake-backend';
import { alveole, dock, goInto, look, openSettings } from './nav';

/** GitHub for someone who never opens it: repositories, a pull request to read, review and merge. */
function makeGitHub() {
  const repos = [
    { full_name: 'kilian/alvea', name: 'alvea', description: 'Mon environnement', private: true, pushed_at: '2026-12-20T10:00:00Z', default_branch: 'main', html_url: 'https://github.com/kilian/alvea' },
    { full_name: 'camille/orbites', name: 'orbites', description: null, private: false, pushed_at: '2026-12-01T10:00:00Z', default_branch: 'main', html_url: 'https://github.com/camille/orbites' },
  ];
  const issue = (number: number, title: string, login: string, extra: object = {}) => ({
    number, title, state: 'open', html_url: `https://github.com/x/${number}`, user: { login }, labels: [], assignees: [], body: '', comments: 0, ...extra,
  });
  const one = issue(1, 'Le graphe saute', 'kilian', { body: 'Au **premier** chargement.' });
  const pull: Record<string, unknown> = {
    ...issue(2, 'Corrige le graphe', 'camille', { body: 'Fixes #1' }),
    node_id: 'PR_2', draft: true, merged_at: null, mergeable: true, mergeable_state: 'clean', additions: 1, deletions: 1,
    head: { ref: '1-graphe', sha: 'abc', repo: { full_name: 'kilian/alvea' } }, base: { ref: 'main', repo: { full_name: 'kilian/alvea' } },
  };
  const comments: object[] = [{ id: 1, user: { login: 'camille' }, created_at: '2026-12-20T10:00:00Z', body: 'Regarde <script>alert(1)</script> *ici*' }];
  const reviews: object[] = [];
  const writes: Array<{ method: string; path: string; body: Record<string, unknown> | null }> = [];

  const handle = (route: Route) => {
    const req = route.request();
    const path = decodeURIComponent(new URL(req.url()).pathname);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const inRepo = path.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    if (req.method() === 'GET') {
      if (path === '/user') return json({ login: 'kilian' });
      if (path === '/user/repos') return json(repos);
      const repo = repos.find((r) => path.toLowerCase().startsWith(`/repos/${r.full_name.toLowerCase()}`));
      if (!repo) return json({}, 404);
      if (inRepo === '') return json(repo);
      const filled = repo.full_name === 'kilian/alvea';
      if (inRepo === '/issues') return json(filled ? [one, { ...pull, pull_request: { merged_at: pull.merged_at } }] : []);
      if (inRepo === '/pulls') return json(filled ? [pull] : []);
      if (inRepo === '/issues/1') return json(one);
      if (inRepo === '/pulls/2') return json(pull);
      if (inRepo === '/issues/2/comments') return json(comments);
      if (inRepo === '/pulls/2/reviews') return json(reviews);
      if (inRepo === '/pulls/2/files') return json([{ filename: 'src/graphe.ts', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-avant\n+après' }]);
      if (inRepo === '/commits/abc/check-runs') return json({ check_runs: [{ name: 'tests', status: 'completed', conclusion: 'success' }] });
      if (inRepo === '/commits/abc/status') return json({ statuses: [] });
      if (inRepo === '/pulls/2/merge') return json({}, pull.merged_at ? 204 : 404);
      return json([]);
    }
    const body = req.postDataJSON() as Record<string, unknown> | null;
    writes.push({ method: req.method(), path, body });
    if (path === '/user/repos') {
      const made = { full_name: `kilian/${String(body!.name)}`, name: String(body!.name), description: null, private: Boolean(body!.private), pushed_at: '2026-12-21T10:00:00Z', default_branch: 'main', html_url: 'x' };
      repos.push(made as (typeof repos)[number]);
      return json(made, 201);
    }
    if (path === '/graphql') {
      pull.draft = false;
      return json({ data: {} });
    }
    if (inRepo === '/issues/2/comments') comments.push({ id: 9, user: { login: 'kilian' }, created_at: '2026-12-21T10:00:00Z', body: body!.body });
    if (inRepo === '/pulls/2/reviews') reviews.push({ id: 5, user: { login: 'kilian' }, submitted_at: '2026-12-21T11:00:00Z', state: 'APPROVED', body: body!.body });
    if (inRepo === '/issues/1') one.body = String(body!.body);
    if (inRepo === '/pulls/2/merge') {
      Object.assign(pull, { state: 'closed', merged_at: '2026-12-21T12:00:00Z' });
      one.state = 'closed';
    }
    return json({});
  };
  return { writes, pull, one, handle };
}

/** Supabase with GitHub turned on: leaving for GitHub comes straight back, approved. */
async function fakeGitHubSignIn(page: Page, { identities = [] as string[], answer = 'ok' as 'ok' | 'denied' } = {}) {
  const asked: URL[] = [];
  const user = { id: USER_ID, email: EMAIL, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(), identities: identities.map((provider) => ({ id: provider, identity_id: provider, provider })) };
  const back = answer === 'ok' ? `access_token=${fakeJwt()}&refresh_token=r&expires_in=3600&token_type=bearer&provider_token=gho_test` : 'error=access_denied&error_description=The+user+denied';
  await page.route('https://supabase.test/auth/v1/settings', (r) => r.fulfill({ json: { external: { github: true } } }));
  await page.route('https://supabase.test/auth/v1/user', (r) => r.fulfill({ json: user }));
  await page.route(/supabase\.test\/auth\/v1\/user\/identities\/authorize/, (r) => {
    asked.push(new URL(r.request().url()));
    return r.fulfill({ json: { url: 'https://github.test/login' } });
  });
  await page.route(/supabase\.test\/auth\/v1\/authorize/, (r) => {
    asked.push(new URL(r.request().url()));
    return r.fulfill({ contentType: 'text/html', body: `<script>location.replace('http://localhost:4173/#${back}')</script>` });
  });
  await page.route('https://github.test/**', (r) => r.fulfill({ contentType: 'text/html', body: `<script>location.replace('http://localhost:4173/#${back}')</script>` }));
  return asked;
}

async function openProjects(page: Page) {
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('projet github');
  await page.getByRole('option', { name: /dépôt GitHub/ }).click();
}

test('connects with GitHub once, then adds a repository in its own alvéole', async ({ page }) => {
  await fakeBackend(page);
  const asked = await fakeGitHubSignIn(page);
  const github = makeGitHub();
  await page.route('https://api.github.com/**', github.handle);
  await page.goto('/?ensemble');
  await openProjects(page);
  await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();

  // Back, signed in: first what to do with this device's alvéoles, then the projects.
  await page.getByRole('button', { name: /Les ajouter à mon compte/ }).click();
  expect(asked[0]!.searchParams.get('scopes')).toBe('repo workflow');
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'account');
  const projects = page.getByTestId('github-projects');
  await expect(projects).toContainText('Connecté à GitHub : kilian');
  expect(page.url()).not.toContain('token');

  await projects.getByRole('button', { name: 'Ajouter kilian/alvea' }).click();
  await expect(projects).toHaveCount(0);
  await look(page, 'Tableau');
  await expect(page.getByTestId('table-row')).toHaveCount(3);

  // It is known where it went.
  await openPalette(page, 'projet github', /dépôt GitHub/);
  await expect(projects).toContainText('Déjà dans alvea');
});

async function openPalette(page: Page, search: string, option: RegExp) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(search);
  await page.getByRole('option', { name: option }).first().click();
}

test('joins GitHub to an account that already exists, and says when it was refused', async ({ page }) => {
  await fakeBackend(page);
  const asked = await fakeGitHubSignIn(page, { answer: 'denied' });
  await page.route('https://api.github.com/**', makeGitHub().handle);
  await page.goto('/?ensemble');
  await signIn(page);
  await openPalette(page, 'projet github', /dépôt GitHub/);
  await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();
  await expect(page.getByTestId('github-projects').getByRole('alert')).toContainText('Connexion annulée sur GitHub');
  expect(asked[0]!.pathname).toContain('/user/identities/authorize');
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'account');
});

test('an answer from GitHub nobody asked for is ignored', async ({ page }) => {
  await fakeBackend(page);
  await fakeGitHubSignIn(page);
  await page.goto(`/#access_token=${fakeJwt()}&refresh_token=r&expires_in=3600&token_type=bearer&provider_token=gho_piege`);
  await expect(page.getByTestId('alveole').first()).toBeVisible();
  await expect(page.getByTestId('sync-badge')).toHaveAttribute('data-mode', 'local');
  expect(await page.evaluate(() => localStorage.getItem('alvea.github.token'))).toBeNull();
});

test('creates a repository from Alvéa', async ({ page }) => {
  const github = makeGitHub();
  await page.route('https://api.github.com/**', github.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/?ensemble');
  await openProjects(page);
  const projects = page.getByTestId('github-projects');
  await projects.getByRole('button', { name: 'Nouveau dépôt' }).click();
  await projects.getByRole('textbox', { name: 'Nom du dépôt' }).fill('Été en orbite');
  await expect(projects).toContainText('« Ete-en-orbite »');
  await projects.getByRole('button', { name: 'Créer et ajouter' }).click();
  await expect(projects).toHaveCount(0);
  expect(github.writes[0]).toEqual({ method: 'POST', path: '/user/repos', body: { name: 'Ete-en-orbite', description: '', private: true, auto_init: true } });
  await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Ete-en-orbite', exact: true })).toBeVisible();
});

test('reads, reviews and merges a pull request without leaving Alvéa', async ({ page }) => {
  const github = makeGitHub();
  await page.route('https://api.github.com/**', github.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/?ensemble');
  await openProjects(page);
  await page.getByRole('button', { name: 'Ajouter kilian/alvea' }).click();
  await expect(page.getByTestId('github-projects')).toHaveCount(0);

  await openPalette(page, 'Corrige le graphe', /Corrige le graphe/);
  const panel = page.getByTestId('context-panel');
  const conversation = panel.getByTestId('github-conversation');
  // Markdown is rendered; HTML from others is dropped, not run.
  await expect(conversation.locator('em')).toHaveText('ici');
  await expect(conversation.locator('script')).toHaveCount(0);

  const files = panel.getByTestId('github-files');
  await files.getByRole('button', { name: /graphe\.ts/ }).click();
  await expect(files).toContainText('+ après');
  await expect(panel.getByLabel('Vérifications')).toContainText('1 vérification réussie');

  // Answer, then approve: it is someone else's.
  const reply = panel.getByRole('textbox', { name: 'Commentaire pour GitHub' });
  await reply.fill('Bien vu');
  await panel.getByRole('button', { name: 'Commenter' }).click();
  await expect(conversation).toContainText('Bien vu');
  await panel.getByRole('button', { name: 'Approuver' }).click();
  await expect(conversation).toContainText('a approuvé');

  await panel.getByRole('button', { name: 'Prête à relire' }).click();
  await panel.getByTestId('github-merge').getByRole('button', { name: 'Fusionner dans main' }).click();
  await panel.getByRole('combobox', { name: 'Façon de fusionner' }).selectOption('squash');
  await panel.getByRole('button', { name: 'Fusionner dans main' }).click();
  await expect(panel.locator('section').first()).toContainText('Fusionnée');
  await expect.poll(() => github.writes.filter((w) => w.method === 'PUT' || w.method === 'DELETE')).toEqual([
    { method: 'PUT', path: '/repos/kilian/alvea/pulls/2/merge', body: { merge_method: 'squash', sha: 'abc' } },
    { method: 'DELETE', path: '/repos/kilian/alvea/git/refs/heads/1-graphe', body: null },
  ]);

  // The issue it closes follows on its own.
  await panel.getByTestId('relations').getByRole('button', { name: 'Le graphe saute' }).click();
  await expect(panel.locator('section').first()).toContainText('Fermée', { timeout: 10_000 });
  await panel.getByRole('button', { name: 'Modifier la description' }).click();
  await panel.getByRole('textbox', { name: 'Description sur GitHub' }).fill('Réglé.');
  await panel.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => github.one.body).toBe('Réglé.');
});

const add = async (page: Page) => {
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Dépôt GitHub…' }).click();
  return page.getByTestId('github-projects');
};
const rows = (page: Page) =>
  page.evaluate(() => (window as unknown as { alveaTestDb: { getAll(sql: string): Promise<Array<{ id: string; space: string; kind: string }>> } }).alveaTestDb.getAll("SELECT o.id, s.name AS space, s.kind FROM objects o JOIN spaces s ON s.id = o.space_id WHERE o.type_id = 'type.repository' OR o.id LIKE 'github:%' ORDER BY o.id"));

test('a repository is added where one is, also when GitHub had to be asked first', async ({ page }) => {
  await fakeBackend(page);
  await fakeGitHubSignIn(page);
  await page.route('https://api.github.com/**', makeGitHub().handle);
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Projet Alvéa').click();
  await add(page);
  await page.getByRole('button', { name: 'Se connecter avec GitHub' }).click();

  // Back: in the alvéole one had left, and that is where it goes.
  await page.getByRole('button', { name: /Les ajouter à mon compte/ }).click();
  const projects = page.getByTestId('github-projects');
  await expect(projects.getByRole('combobox', { name: 'Ajouter dans' })).toHaveValue('here');
  await expect(projects.getByRole('combobox', { name: 'Ajouter dans' }).locator('option:checked')).toHaveText(/Alvéa › Projet Alvéa/);
  await projects.getByRole('button', { name: 'Ajouter kilian/alvea' }).click();
  await expect(projects).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Projet Alvéa', level: 1 })).toBeAttached();
  // One stays on the board, where its issues are; the repository has the first tab.
  await look(page, 'Alvéoles');
  await expect(alveole(page, '2 éléments')).toBeVisible();
  expect((await rows(page)).map((r) => r.space)).toEqual(['Alvéa', 'Alvéa', 'Alvéa']);
});

test('from what is shared, a repository of its own has its own members; from an alvéole, it is in it', async ({ page }) => {
  await page.route('https://api.github.com/**', makeGitHub().handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/');
  // Even when one was in one's own alvéole just before.
  await goInto(page, 'Personnel');
  await goInto(page, 'Alvéa');
  let projects = await add(page);
  await projects.getByRole('button', { name: 'Ajouter camille/orbites' }).click();
  await expect(projects).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Alvéa', level: 1 })).toBeVisible();
  await expect(alveole(page, 'orbites')).toBeVisible();

  await goInto(page, 'Personnel');
  await dock(page).getByRole('button', { name: 'Partagé', exact: true }).click();
  await page.getByRole('button', { name: 'Nouvelle alvéole' }).first().click();
  await page.getByRole('button', { name: 'Partir d’un dépôt GitHub' }).click();
  projects = page.getByTestId('github-projects');
  await expect(projects.getByRole('combobox', { name: 'Ajouter dans' }).locator('option:checked')).toHaveText(/une nouvelle alvéole partagée/);
  await projects.getByRole('button', { name: 'Ajouter kilian/alvea' }).click();
  await expect(page.getByRole('heading', { name: 'alvea', level: 1 })).toBeVisible();
  expect((await rows(page)).filter((r) => r.space === 'alvea').map((r) => r.kind)).toEqual(['group', 'group', 'group']);
});

test('a repository added in the wrong place comes here with its issues, and goes back the same way', async ({ page }) => {
  await page.route('https://api.github.com/**', makeGitHub().handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/');
  await goInto(page, 'Personnel');
  let projects = await add(page);
  await projects.getByRole('button', { name: 'Ajouter kilian/alvea' }).click();
  await expect(alveole(page, 'alvea')).toContainText('2 éléments');

  await goInto(page, 'Alvéa');
  projects = await add(page);
  await expect(projects).toContainText('Déjà dans Personnel');
  await projects.getByRole('button', { name: 'Déplacer kilian/alvea dans Alvéa' }).click();
  await expect(projects).toHaveCount(0);
  await expect(page.getByTestId('act-toast')).toContainText('« alvea » est dans Alvéa, avec ses 2 éléments.');
  await expect(alveole(page, '2 éléments').filter({ hasText: 'alvea' })).toBeVisible();
  const moved = await rows(page);
  expect(moved.map((r) => r.space)).toEqual(['Alvéa', 'Alvéa', 'Alvéa']);

  // GitHub read again finds them there, and makes none twice.
  await page.getByRole('button', { name: 'Réglages de Alvéa' }).click();
  await page.getByRole('dialog', { name: 'Réglages de l’alvéole' }).getByRole('button', { name: 'Mettre à jour' }).click();
  await page.waitForTimeout(1500);
  expect(await rows(page)).toEqual(moved);

  // And back the same way, from its settings this time.
  await page.keyboard.press('Escape');
  await alveole(page, /^alvea/).click();
  await openSettings(page);
  await page.getByRole('button', { name: 'Déplacer…' }).click();
  await page.getByRole('dialog', { name: /^Déplacer/ }).getByRole('button', { name: /Personnel/ }).first().click();
  await expect.poll(async () => (await rows(page)).map((r) => r.space)).toEqual(['Personnel', 'Personnel', 'Personnel']);
});
