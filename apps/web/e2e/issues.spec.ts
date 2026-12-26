import { expect, test, type Page } from '@playwright/test';
import { makeRepo } from './fake-github';
import { goInto, look, only } from './nav';

/** From a list of issues to their pull requests, without leaving the board (decision 0047). */

type Db = { getAll(sql: string): Promise<Array<Record<string, unknown>>>; execute(sql: string): Promise<unknown> };
const rows = (page: Page, sql: string) => page.evaluate((q) => (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll(q), sql);
const run = (page: Page, sql: string) => page.evaluate(async (q) => void (await (window as unknown as { alveaTestDb: Db }).alveaTestDb.execute(q)), sql);

const column = (page: Page, status: string) => page.locator(`[data-testid="kanban-column"][data-value="${status}"]`);
const card = (page: Page, title: string) => page.getByTestId('kanban-card').filter({ hasText: title });
const said = (page: Page) => page.getByTestId('act-toast');
const panel = (page: Page) => page.getByTestId('context-panel');
const FIRST = 'Le graphe saute';

async function linked(page: Page, { token = true, prepare }: { token?: boolean; prepare?: (repo: ReturnType<typeof makeRepo>) => void } = {}) {
  const repo = makeRepo();
  prepare?.(repo);
  await page.route('https://api.github.com/**', repo.handle);
  if (token) await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'github_pat_test'));
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill('KikitoBk/Alvea');
  await section.getByRole('button', { name: 'Relier' }).click();
  await expect(section).toContainText('ajouté');
  await page.keyboard.press('Escape');
  await look(page, 'Kanban');
  await only(page, 'Issues');
  return repo;
}

async function write(page: Page, ...titles: string[]) {
  await column(page, 'todo').getByRole('button', { name: 'Ajouter' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelles issues' });
  await dialog.getByRole('textbox', { name: 'Une issue par ligne' }).fill(titles.join('\n'));
  const n = titles.filter(Boolean).length;
  await dialog.getByRole('button', { name: n === 1 ? 'Créer l’issue' : `Créer ${n} issues` }).click();
  await expect(dialog).toHaveCount(0);
}

async function drag(page: Page, title: string, to: string) {
  await said(page).getByRole('button', { name: 'Fermer' }).click({ timeout: 300 }).catch(() => undefined);
  // The one carried just before has landed.
  await expect(card(page, title)).toHaveCount(1);
  const from = (await card(page, title).boundingBox())!;
  const there = (await column(page, to).boundingBox())!;
  // Under a loaded machine the press can be lost: it is carried only once it is lifted, seen twice.
  await expect(async () => {
    await page.mouse.up();
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
    await expect(card(page, title)).toHaveCount(2, { timeout: 2000 });
  }).toPass({ timeout: 10_000 });
  await page.mouse.move(there.x + 60, there.y + 90, { steps: 10 });
  await page.mouse.up();
}

async function refresh(page: Page) {
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(section).toContainText(/Déjà à jour|mis à jour\.|commit/);
  await expect(section.getByRole('button', { name: 'Mettre à jour' })).toBeEnabled();
  await page.keyboard.press('Escape');
}

test('a list written here becomes issues on GitHub, in order, all to do', async ({ page }) => {
  const repo = await linked(page);
  // One starts at the beginning: the two other columns are what becomes of it.
  await expect(page.getByTestId('kanban-column')).toHaveCount(3);
  await expect(page.getByTestId('kanban-view').getByRole('button', { name: 'Ajouter' })).toHaveCount(1);

  await write(page, '- Le saut double', '- Menu pause', '', '3. Sauvegarde');
  await expect(said(page)).toContainText('3 issues sont dans « À faire »');
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(4);
  await expect(card(page, 'Le saut double')).toContainText('#2');
  await expect(card(page, 'Menu pause')).toContainText('#3');
  await expect(card(page, 'Sauvegarde')).toContainText('#4');
  await expect(page.getByTestId('kanban-view')).not.toContainText('En route');
  expect(repo.writes.map((w) => [w.method, w.path, w.body.title])).toEqual([['POST', '/issues', 'Le saut double'], ['POST', '/issues', 'Menu pause'], ['POST', '/issues', 'Sauvegarde']]);

  // Read again from GitHub, they are the same ones; and each is in its repository.
  await refresh(page);
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(4);
  expect(await rows(page, "SELECT id FROM objects WHERE id LIKE '%#new-%'")).toEqual([]);
  expect(await rows(page, "SELECT count(*) AS n FROM relations WHERE from_id LIKE '%/alvea#4' AND type_id = 'relation.belongs_to'")).toEqual([{ n: 1 }]);
  // On GitHub nothing is taken back by Ctrl+Z, and it says so.
  await page.keyboard.press('Control+z');
  await expect(said(page)).toContainText('ferme-les plutôt');
});

test('moving a card makes its branch, then its pull request, and merging closes it', async ({ page }) => {
  const repo = await linked(page);
  await write(page, 'Le saut double');
  await expect(card(page, 'Le saut double')).toContainText('#2');
  await drag(page, 'Le saut double', 'in_progress');
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toContainText('2-le-saut-double');
  await expect.poll(() => repo.branches.has('2-le-saut-double')).toBe(true);

  // Nothing pushed yet: GitHub says no, the card is back where it was, and one knows why.
  await drag(page, 'Le saut double', 'done');
  await expect(said(page)).toContainText('Pousse ton travail');
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toContainText('Refusé par GitHub');

  repo.push('2-le-saut-double', 'b1', 'Compte les sauts', 3);
  await drag(page, 'Le saut double', 'done');
  await expect(column(page, 'done').getByTestId('kanban-card')).toContainText('Pull request #3');
  expect(repo.writes.at(-1)).toMatchObject({ path: '/pulls', body: { title: 'Le saut double', body: 'Fixes #2', head: '2-le-saut-double', base: 'main', draft: false } });
  await expect(card(page, 'Le saut double')).not.toContainText('Refusé');

  // Its pull request waits to be merged: the card does not go back meanwhile.
  await drag(page, 'Le saut double', 'in_progress');
  await expect(said(page)).toContainText('Sa pull request #3 est ouverte');
  await expect(column(page, 'done').getByTestId('kanban-card')).toHaveCount(1);

  repo.merge(3);
  await refresh(page);
  await expect(column(page, 'done').getByTestId('kanban-card')).toContainText('Fermée');
});

test('the panel does the same with a button for each step', async ({ page }) => {
  const repo = await linked(page);
  await card(page, FIRST).click();
  const work = panel(page).getByTestId('github-work');
  await work.getByRole('button', { name: 'Créer la branche' }).click();
  await expect(work).toContainText('1-le-graphe-saute-a-l-ouverture');
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toHaveCount(1);
  await expect(work.getByRole('button', { name: 'Copier la commande git' })).toBeVisible();
  await expect.poll(() => repo.branches.size).toBe(2);

  repo.push('1-le-graphe-saute-a-l-ouverture', 'b1', 'Attend le calcul', 3);
  await work.getByRole('button', { name: 'Ouvrir la pull request' }).click();
  await expect(column(page, 'done').getByTestId('kanban-card')).toHaveCount(1);
  await work.getByRole('button', { name: 'Voir la pull request #2' }).click();
  await expect(panel(page)).toContainText('Pull request');
});

test('a card moved back takes its branch back only when nothing is on it', async ({ page }) => {
  const repo = await linked(page);
  await drag(page, FIRST, 'in_progress');
  await expect.poll(() => repo.branches.size).toBe(2);
  await expect(card(page, FIRST)).not.toContainText('En route');
  await drag(page, FIRST, 'todo');
  await expect.poll(() => repo.branches.size).toBe(1);
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(1);

  await drag(page, FIRST, 'in_progress');
  await expect.poll(() => repo.branches.size).toBe(2);
  await expect(card(page, FIRST)).not.toContainText('En route');
  repo.push('1-le-graphe-saute-a-l-ouverture', 'b1', 'Du travail', 3);
  await drag(page, FIRST, 'todo');
  await expect(said(page)).toContainText('a déjà des commits');
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toContainText('1-le-graphe-saute');
  expect(repo.branches.size).toBe(2);
});

test('with no code to write, « Fait » closes the issue, and « À faire » opens it again', async ({ page }) => {
  const repo = await linked(page);
  await drag(page, FIRST, 'done');
  await expect(column(page, 'done').getByTestId('kanban-card')).toContainText('Fermée');
  await expect.poll(() => repo.issues.get(1)!.state).toBe('closed');
  await drag(page, FIRST, 'todo');
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(1);
  await expect.poll(() => repo.issues.get(1)!.state).toBe('open');
  expect(repo.branches.size).toBe(1);
});

test('without network, issues are written, started and written in; all goes when it comes back', async ({ page }) => {
  const repo = await linked(page);
  // The editor is loaded once: the app itself works offline from its second visit (offline.spec.ts).
  await card(page, FIRST).click();
  await panel(page).getByRole('button', { name: 'Écrire la page' }).click();
  await expect(page.locator('.bn-editor')).toBeVisible();
  await page.getByRole('button', { name: 'Retour' }).first().click();
  await panel(page).getByRole('button', { name: 'Fermer' }).first().click();

  repo.state.offline = true;
  await page.context().setOffline(true);
  await write(page, 'Le saut double', 'Menu pause');
  await expect(said(page)).toContainText('partiront sur GitHub avec le réseau');
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(3);
  await expect(card(page, 'Le saut double')).toContainText('En route');
  await drag(page, 'Le saut double', 'in_progress');
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toHaveCount(1);
  await drag(page, 'Menu pause', 'done');
  await expect(said(page)).toContainText('part encore vers GitHub');

  // It is an object like any other meanwhile: named again, with its page, that stays open as it gets its number.
  await card(page, 'Le saut double').click();
  await panel(page).getByRole('textbox', { name: 'Titre' }).fill('Le double saut');
  await panel(page).getByRole('textbox', { name: 'Titre' }).press('Enter');
  await panel(page).getByRole('button', { name: 'Écrire la page' }).click();
  const editor = page.locator('.bn-editor');
  await editor.click();
  await page.keyboard.type('Au milieu du premier saut.');

  repo.state.offline = false;
  await page.context().setOffline(false);
  await expect.poll(() => repo.branches.has('2-le-double-saut')).toBe(true);
  await expect(editor).toContainText('Au milieu du premier saut.');
  await page.keyboard.type(' Et après.');
  await expect.poll(async () => String((await rows(page, "SELECT content FROM objects WHERE id LIKE '%/alvea#2'"))[0]?.content)).toContain('Et après.');
  await page.getByRole('button', { name: 'Retour' }).first().click();
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toContainText('#2');
  await expect(card(page, 'Menu pause')).toContainText('#3');
  expect(repo.writes.map((w) => w.path)).toEqual(['/issues', '/issues', '/git/refs']);
  expect(repo.writes[0]!.body.title).toBe('Le double saut');
  expect(await rows(page, "SELECT count(*) AS n FROM objects WHERE type_id = 'type.issue'")).toEqual([{ n: 3 }]);
});

test('renamed while GitHub is making it, it keeps its new name there too', async ({ page }) => {
  const repo = await linked(page, { prepare: (r) => (r.state.slow = 1500) });
  await write(page, 'Le saut');
  await card(page, 'Le saut').click();
  const title = panel(page).getByRole('textbox', { name: 'Titre' });
  await title.fill('Le saut double');
  // It is still being typed when the number comes.
  await expect(card(page, 'Le saut')).toContainText('#2');
  await page.keyboard.press('Enter');
  await expect.poll(() => repo.issues.get(2)!.title).toBe('Le saut double');
  await expect(title).toHaveValue('Le saut double');
  expect(repo.issues.size).toBe(2);
});

test('an answer lost on the way does not make an issue twice, nor a long list too fast lose one', async ({ page }) => {
  await page.clock.install();
  const repo = await linked(page, { prepare: (r) => (r.state.loseAnswer = true) });
  await write(page, 'Le saut double');
  await expect.poll(() => repo.issues.size).toBe(2);
  await expect(card(page, 'Le saut double')).toContainText('En route');
  await page.clock.fastForward(31_000);
  await expect(card(page, 'Le saut double')).toContainText('#2');
  expect(repo.issues.size).toBe(2);

  repo.state.tooFast = true;
  await write(page, 'Menu pause', 'Sauvegarde');
  await expect.poll(() => repo.state.tooFast).toBe(false);
  await page.clock.fastForward(1500);
  await expect(card(page, 'Menu pause')).toContainText('#3');
  await expect(card(page, 'Sauvegarde')).toContainText('#4');
});

test('a pull request opened elsewhere from the branch settles its issue', async ({ page }) => {
  const repo = await linked(page);
  await drag(page, FIRST, 'in_progress');
  await expect.poll(() => repo.branches.size).toBe(2);
  repo.push('1-le-graphe-saute-a-l-ouverture', 'b1', 'Attend le calcul', 3);
  // Without a word of the issue in its text.
  repo.openPull('1-le-graphe-saute-a-l-ouverture', 'Graphe stable');
  await drag(page, FIRST, 'done');
  await expect(column(page, 'done').getByTestId('kanban-card')).toContainText('Pull request #2');
  expect(repo.pulls.size).toBe(1);
});

test('refused, an issue stays with its reason, and can be given up', async ({ page }) => {
  const repo = await linked(page);
  repo.state.noWrite = true;
  await write(page, 'Le saut double');
  await expect(said(page)).toContainText('Ce jeton ne peut pas écrire dans ce dépôt');
  await card(page, 'Le saut double').click();
  await expect(panel(page).getByTestId('github-waiting')).toContainText('Ce jeton ne peut pas écrire');
  await panel(page).getByTestId('github-waiting').getByRole('button', { name: 'Annuler' }).click();
  await expect(card(page, 'Le saut double')).toHaveCount(0);
  await drag(page, FIRST, 'in_progress');
  await expect(said(page)).toContainText('Ce jeton ne peut pas créer de branche');
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(1);
});

test('without a repository or a token, it says what is missing', async ({ page }) => {
  await page.goto('/');
  await goInto(page, 'Alvéa');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Issues GitHub…' }).click();
  await page.getByRole('dialog', { name: 'Nouvelles issues' }).getByRole('button', { name: 'Relier un dépôt' }).click();
  await expect(page.getByRole('dialog')).toContainText('Dépôts GitHub');
  await page.keyboard.press('Escape');
  await linked(page, { token: false });
  await drag(page, FIRST, 'in_progress');
  await expect(said(page)).toContainText('connecte d’abord ton compte GitHub');
  await expect(column(page, 'todo').getByTestId('kanban-card')).toHaveCount(1);
});

test('issues that came before there were columns find theirs', async ({ page }) => {
  const repo = await linked(page);
  await drag(page, FIRST, 'in_progress');
  await expect.poll(() => repo.branches.size).toBe(2);
  await expect(card(page, FIRST)).not.toContainText('En route');
  await run(page, "UPDATE objects SET properties = json_remove(properties, '$.status') WHERE type_id = 'type.issue'");
  await expect(column(page, 'in_progress').getByTestId('kanban-card')).toHaveCount(1);
});

test('coming back to Alvéa after a push or a merge, the board follows by itself', async ({ page }) => {
  await page.clock.install();
  const repo = await linked(page);
  await drag(page, FIRST, 'in_progress');
  await expect.poll(() => repo.branches.size).toBe(2);
  repo.push('1-le-graphe-saute-a-l-ouverture', 'b1', 'Attend le calcul', 3);
  const pull = repo.openPull('1-le-graphe-saute-a-l-ouverture', 'Graphe stable', 'Fixes #1');
  repo.merge(pull.number as number);
  await page.clock.fastForward(61_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(column(page, 'done').getByTestId('kanban-card')).toContainText('Fermée');
});

test('beside tasks on the same board, and from the Home, issues keep their way', async ({ page }) => {
  const repo = await linked(page);
  // A view of one's own, over both.
  await run(page, `INSERT INTO views (id, space_id, name, renderer, query, config, position) SELECT 'travail', id, 'Travail', 'kanban', '{"typeKeys":["task","issue"]}', '{"groupBy":"status"}', 50 FROM spaces WHERE name = 'Alvéa'`);
  await look(page, 'Travail');
  await expect(card(page, 'Fichiers et 3D')).toBeVisible();
  await expect(card(page, FIRST)).toBeVisible();
  // To be reviewed, with no code: nothing to ask GitHub, and above all not to close it.
  await drag(page, FIRST, 'review');
  await expect(said(page)).toContainText('Une issue GitHub va de');
  await drag(page, FIRST, 'in_progress');
  await expect.poll(() => repo.branches.size).toBe(2);
  // Tasks keep all their columns to add to.
  await expect(column(page, 'review').getByRole('button', { name: 'Ajouter' })).toBeVisible();
  await drag(page, 'Fichiers et 3D', 'review');
  await expect(column(page, 'review').getByTestId('kanban-card').filter({ hasText: 'Fichiers et 3D' })).toBeVisible();

  await look(page, 'Alvéoles');
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Accueil', exact: true }).click();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Issues GitHub…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelles issues' });
  await dialog.getByRole('textbox').fill('Depuis l’accueil');
  await dialog.getByRole('button', { name: 'Créer l’issue' }).click();
  await expect.poll(() => repo.issues.get(2)?.title).toBe('Depuis l’accueil');
  await expect.poll(() => rows(page, "SELECT id FROM objects WHERE title = 'Depuis l’accueil'")).toEqual([{ id: expect.stringContaining('#2') }]);
});

test('open in two tabs, a list goes to GitHub once', async ({ page, context }) => {
  const repo = await linked(page, { prepare: (r) => (r.state.slow = 300) });
  const other = await context.newPage();
  await other.route('https://api.github.com/**', repo.handle);
  await other.addInitScript(() => localStorage.setItem('alvea.github.token', 'github_pat_test'));
  await other.goto('/');
  await goInto(other, 'Alvéa');
  await look(other, 'Kanban');
  await only(other, 'Issues');
  await write(page, 'Le saut double', 'Menu pause', 'Sauvegarde');
  for (const tab of [page, other]) {
    await expect(card(tab, 'Sauvegarde')).toContainText('#4');
    await expect(column(tab, 'todo').getByTestId('kanban-card')).toHaveCount(4);
  }
  expect(repo.writes.map((w) => w.path)).toEqual(['/issues', '/issues', '/issues']);
});
