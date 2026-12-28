import { expect, test, type Page } from '@playwright/test';
import { enter, look } from './nav';

/** GitHub's API, faked: a public repository with two issues and a merged pull request. */
async function fakeGitHub(page: Page, issues: () => object[]) {
  const calls: string[] = [];
  await page.route('https://api.github.com/**', (route) => {
    const url = new URL(route.request().url());
    calls.push(url.pathname + url.search);
    if (url.pathname === '/repos/KikitoBk/Alvea')
      return route.fulfill({ json: { full_name: 'KikitoBk/Alvea', html_url: 'https://github.com/KikitoBk/Alvea', description: 'Mon environnement', private: false } });
    if (url.pathname === '/repos/KikitoBk/Alvea/issues') return route.fulfill({ json: issues() });
    return route.fulfill({ status: 404, json: { message: 'Not Found' } });
  });
  return calls;
}

/** Table titles are text fields: open an object from search instead. */
async function openFromSearch(page: Page, title: string) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill(title);
  await page.getByRole('option', { name: new RegExp(`^${title}`) }).click();
}

const issue = (number: number, title: string, extra: object = {}) => ({
  number,
  title,
  state: 'open',
  html_url: `https://github.com/KikitoBk/Alvea/issues/${number}`,
  user: { login: 'kikitobk' },
  labels: [{ name: 'ui' }],
  assignees: [],
  body: '',
  ...extra,
});

test('a GitHub repository brings its issues and pull requests in, linked', async ({ page }) => {
  let firstIssueState = 'open';
  const calls = await fakeGitHub(page, () => [
    issue(1, 'Le graphe saute au chargement', { state: firstIssueState, closed_at: firstIssueState === 'closed' ? '2026-12-22T09:00:00Z' : null }),
    issue(2, 'Corrige le saut du graphe', { pull_request: { merged_at: '2026-12-20T10:00:00Z' }, state: 'closed', body: 'Fixes #1' }),
    issue(3, 'Thème clair', { state: 'closed', closed_at: '2026-12-18T16:30:00Z' }),
  ]);
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();

  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill('https://github.com/KikitoBk/Alvea');
  await section.getByRole('button', { name: 'Relier' }).click();
  await expect(section).toContainText('KikitoBk/Alvea');
  await page.keyboard.press('Escape');

  // The items are objects of the alvéole, like any other.
  await look(page, 'Tableau');
  await expect(page.getByTestId('table-row')).toHaveCount(24);
  await openFromSearch(page, 'Corrige le saut du graphe');
  const panel = page.getByTestId('context-panel');
  await expect(panel).toContainText('Fusionnée');
  await expect(panel).toContainText('#2');
  // GitHub's fields are read-only; the PR implements the issue it fixes, and belongs to the repository.
  await expect(panel.getByRole('button', { name: /État/ })).toHaveCount(0);
  const relations = page.getByTestId('relations');
  await expect(relations).toContainText('Le graphe saute au chargement');
  await expect(relations).toContainText('Alvea');

  // Closed on GitHub: the next import says so, and only that changes.
  firstIssueState = 'closed';
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await section.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(section).toContainText('0 ajouté, 1 mis à jour.');
  expect(calls.filter((c) => c.startsWith('/repos/KikitoBk/Alvea/issues')).at(-1)).toContain('since=');
  await page.keyboard.press('Escape');
  await openFromSearch(page, 'Le graphe saute au chargement');
  await expect(page.getByTestId('context-panel')).toContainText('Fermée');

  // Brought in before one kept the day an issue was closed: read whole once more, and nothing is said to have been done now.
  const db = () =>
    page.evaluate(async () => {
      const db = (window as unknown as { alveaTestDb: { get<T>(sql: string): Promise<T> } }).alveaTestDb;
      return db.get<{ days: string; lines: number }>("SELECT group_concat(properties ->> 'closed_at') AS days, (SELECT count(*) FROM activity) AS lines FROM (SELECT properties FROM objects WHERE type_id = 'type.issue' AND id LIKE 'github:%' ORDER BY id)");
    });
  const before = await db();
  expect(before.days).toBe('2026-12-22T09:00:00Z,2026-12-18T16:30:00Z');
  await page.evaluate(() => (window as unknown as { alveaTestDb: { execute(sql: string): Promise<unknown> } }).alveaTestDb.execute("UPDATE objects SET properties = json_remove(properties, '$.closed_at') WHERE type_id = 'type.issue'"));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  await section.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect.poll(db).toEqual(before);
  expect(calls.filter((c) => c.startsWith('/repos/KikitoBk/Alvea/issues')).at(-1)).not.toContain('since=');
});

test('an unknown or private repository is explained', async ({ page }) => {
  await fakeGitHub(page, () => []);
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await enter(page, 'Alvéa');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill('KikitoBk/Secret');
  await section.getByRole('button', { name: 'Relier' }).click();
  await expect(section.getByRole('alert')).toContainText('S’il est privé, ajoute un jeton');
});
