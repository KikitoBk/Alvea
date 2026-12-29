import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';
import { alveole, enter, goInto, look, openSettings, make as create } from './nav';

/** One test for each thing that was found broken, in the words of who meets it. */

type Row = Record<string, string | null>;
type Db = { getAll(sql: string, params: unknown[]): Promise<Row[]>; execute(sql: string, params: unknown[]): Promise<unknown> };
const sql = (page: Page, text: string, params: unknown[] = []) => page.evaluate(([t, p]) => (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll(t as string, p as unknown[]), [text, params] as const);
const run = (page: Page, text: string, params: unknown[] = []) => page.evaluate(async ([t, p]) => void (await (window as unknown as { alveaTestDb: Db }).alveaTestDb.execute(t as string, p as unknown[])), [text, params] as const);
const spaceId = async (page: Page, name: string) => (await sql(page, 'SELECT id FROM spaces WHERE name = ?', [name]))[0]!.id!;
const add = (page: Page, id: string, space: string, type: string, title: string, properties: object = {}) =>
  run(page, "INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')", [id, space, `type.${type}`, title, JSON.stringify(properties)]);
const put = (page: Page, space: string, from: string, to: string) =>
  run(page, "INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, 'relation.belongs_to', '2026-01-01T00:00:00.000Z')", [`${from}>${to}`, space, from, to]);
const parentsOf = async (page: Page, id: string) => (await sql(page, "SELECT to_id FROM relations WHERE from_id = ? AND type_id = 'relation.belongs_to'", [id])).map((r) => r.to_id);
const said = (page: Page) => page.getByTestId('act-toast');
const panel = (page: Page) => page.getByTestId('context-panel');

async function start(page: Page, address = '/') {
  await page.goto(address);
  await expect(page.getByTestId(address === '/' ? 'alveole' : 'graph-node').first()).toBeVisible();
}

/** The same repository in both alvéoles: what holds one cannot go where the other is. */
async function twoRepositories(page: Page, holder: string) {
  const [alvea, mine] = [await spaceId(page, 'Alvéa'), await spaceId(page, 'Personnel')];
  await add(page, 'repo-a', alvea, 'repository', 'a/b', { repo: 'a/b' });
  await add(page, 'repo-b', mine, 'repository', 'a/b', { repo: 'a/b' });
  await add(page, 'dossier', alvea, holder, 'Dossier');
  await put(page, alvea, 'repo-a', 'dossier');
  return { alvea, mine };
}

test('a page that cannot go to another alvéole stays where it is, and says why', async ({ page }) => {
  await start(page);
  const { alvea, mine } = await twoRepositories(page, 'document');
  await add(page, 'la-bas', mine, 'document', 'Page de là-bas');
  await goInto(page, 'Alvéa');
  await page.getByTestId('page-row').filter({ hasText: 'Dossier' }).hover();
  await page.getByRole('button', { name: 'Actions sur Dossier' }).click();
  await page.getByRole('menuitem', { name: 'Ranger dans…' }).click();
  await page.getByRole('dialog', { name: /^Ranger/ }).getByRole('button', { name: /Page de là-bas/ }).click();
  await expect(said(page)).toContainText('Le dépôt a/b est déjà dans Personnel.');
  expect(await parentsOf(page, 'dossier')).toEqual([]);
  expect(await sql(page, "SELECT space_id FROM objects WHERE id = 'dossier'")).toEqual([{ space_id: alvea }]);
});

test('an alvéole that cannot go to another alvéole says why, and there is nothing to take back', async ({ page }) => {
  await start(page);
  const { alvea } = await twoRepositories(page, 'project');
  await add(page, 'boite', alvea, 'project', 'Boîte');
  await put(page, alvea, 'dossier', 'boite');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Boîte').click();
  await alveole(page, 'Dossier').click();
  await openSettings(page);
  await page.getByRole('button', { name: 'Déplacer…' }).click();
  await page.getByRole('dialog', { name: /^Déplacer/ }).getByRole('button', { name: /Personnel/ }).first().click();
  await expect(said(page)).toContainText('Le dépôt a/b est déjà dans Personnel.');
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Réglages et membres' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Annuler/ })).toHaveCount(0);
  expect(await parentsOf(page, 'dossier')).toEqual(['boite']);
});

test('a page sent in a page of another alvéole says so, and comes back in one go', async ({ page }) => {
  await start(page);
  const [alvea, mine] = [await spaceId(page, 'Alvéa'), await spaceId(page, 'Personnel')];
  await add(page, 'mere', alvea, 'document', 'Page mère');
  await add(page, 'fille', alvea, 'document', 'Page fille');
  await put(page, alvea, 'fille', 'mere');
  await add(page, 'la-bas', mine, 'document', 'Page de là-bas');
  await goInto(page, 'Alvéa');
  await page.getByTestId('page-row').filter({ hasText: 'Page fille' }).hover();
  await page.getByRole('button', { name: 'Actions sur Page fille' }).click();
  await page.getByRole('menuitem', { name: 'Ranger dans…' }).click();
  await page.getByRole('dialog', { name: /^Ranger/ }).getByRole('button', { name: /Page de là-bas/ }).click();
  await expect(said(page)).toContainText('« Page fille » est dans Personnel.');
  expect(await parentsOf(page, 'fille')).toEqual(['la-bas']);
  await said(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(said(page)).toContainText('Annulé : déplacement de « Page fille » vers « Page de là-bas »');
  expect(await parentsOf(page, 'fille')).toEqual(['mere']);
  expect(await sql(page, "SELECT space_id FROM objects WHERE id = 'fille'")).toEqual([{ space_id: alvea }]);
});

test('what waits for GitHub is not forgotten when one signs in', async ({ page }) => {
  await fakeBackend(page);
  await start(page);
  await run(page, "INSERT INTO github_outbox (id, repo, object_id, item_kind, change, created_at) VALUES ('attend', 'a/b', 'x', 'issue', '{\"kind\":\"state\",\"state\":\"closed\"}', '2026-01-01T00:00:00.000Z')");
  await signIn(page);
  await expect.poll(() => sql(page, 'SELECT id FROM github_outbox')).toEqual([{ id: 'attend' }]);
});

test('a notification opened from a page: Back returns to that page', async ({ page }) => {
  await start(page);
  await add(page, 'page-lue', await spaceId(page, 'Alvéa'), 'document', 'Page lue');
  await goInto(page, 'Alvéa');
  await page.getByTestId('page-row').filter({ hasText: 'Page lue' }).getByRole('button', { name: 'Page lue', exact: true }).click();
  await expect(page.getByTestId('page-view')).toBeVisible();
  const [task] = await sql(page, "SELECT id, title FROM objects WHERE type_id = 'type.task' LIMIT 1");
  await page.evaluate((objectId) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'alvea.open', objectId } })), task!.id);
  await expect(page.getByTestId('page-view')).toBeHidden();
  await expect(panel(page).getByRole('textbox', { name: 'Titre' })).toHaveValue(task!.title!);
  await page.goBack();
  await expect(page.getByTestId('page-view')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Titre de la page' })).toHaveValue('Page lue');
});

test('a film held by a page of an alvéole is seen in it', async ({ page }) => {
  await start(page);
  const alvea = await spaceId(page, 'Alvéa');
  await add(page, 'projet', alvea, 'project', 'Ciné-club');
  await add(page, 'seance', alvea, 'document', 'Séance de mars');
  await add(page, 'film', alvea, 'media_item', 'Le Voyage de Chihiro', { media_kind: 'movie', status: 'todo' });
  await put(page, alvea, 'seance', 'projet');
  await put(page, alvea, 'film', 'seance');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Ciné-club').click();
  await look(page, 'Documents');
  await expect(page.getByTestId('page-row').filter({ hasText: 'Séance de mars' })).toBeVisible();
  await look(page, 'Galerie');
  await expect(page.getByTestId('poster').filter({ hasText: 'Chihiro' })).toBeVisible();
});

test('from the Home, a page at the top of an alvéole is dropped at the top of another', async ({ page }) => {
  await start(page, '/?ensemble');
  const [alvea, mine] = [await spaceId(page, 'Alvéa'), await spaceId(page, 'Personnel')];
  await add(page, 'a-ranger', alvea, 'document', 'Page à ranger');
  await add(page, 'autre', mine, 'document', 'Page perso');
  await look(page, 'Documents');
  const row = page.getByTestId('page-row').filter({ hasText: 'Page à ranger' });
  await expect(row).toBeVisible();
  const from = (await row.boundingBox())!;
  await page.mouse.move(from.x + 80, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 100, from.y + from.height / 2 + 14, { steps: 4 });
  const zone = page.locator('section', { has: page.getByRole('tree', { name: 'Documents de Personnel' }) }).getByTestId('page-top');
  await expect(zone).toContainText('Mettre tout en haut', { timeout: 3000 });
  const to = (await zone.boundingBox())!;
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await sql(page, "SELECT space_id FROM objects WHERE id = 'a-ranger'"))[0]!.space_id).toBe(mine);
});

test('an address with an accent written the old way can be added', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await start(page);
  await goInto(page, 'Personnel');
  await create(page, 'Lien');
  const dialog = page.getByRole('dialog', { name: 'Ajouter un jeu, un film, un lien…' });
  await dialog.getByLabel('Titre ou adresse').fill('https://exemple.fr/caf%E9-du-coin');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Lien important' })).toBeVisible();
  expect(errors).toEqual([]);
});

/** An empty canvas that shows only what is in an alvéole, one written when there were lists. */
async function listCanvas(page: Page) {
  const alvea = await spaceId(page, 'Alvéa');
  await add(page, 'liste', alvea, 'collection', 'Idées');
  await add(page, 'dedans', alvea, 'task', 'Déjà dedans');
  await put(page, alvea, 'dedans', 'liste');
  await run(page, "INSERT INTO views (id, space_id, name, renderer, query, config, position) VALUES ('canvas-liste', ?, 'Canvas des idées', 'canvas', ?, '{}', 99)", [alvea, JSON.stringify({ within: 'liste' })]);
  await enter(page, 'Alvéa');
  await look(page, 'Canvas des idées');
  await expect(page.locator('[data-testid="canvas-view"][data-ready="true"]')).toBeVisible();
}

test('what is made or dropped on the canvas of an alvéole goes in it', async ({ page }) => {
  await start(page);
  await listCanvas(page);
  await page.getByRole('toolbar', { name: 'Ajouter au canvas' }).getByRole('button', { name: 'Note' }).click();
  const area = page.getByRole('textbox', { name: 'Texte de la note' });
  await expect(area).toBeFocused();
  await area.fill('Une idée');
  await area.press('Escape');
  await expect(page.getByTestId('canvas-note')).toContainText('Une idée');
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['bonjour'], 'plan.txt', { type: 'text/plain' }));
    document.querySelector('.react-flow__pane')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: 700, clientY: 600, dataTransfer: data }));
  });
  await expect(page.getByTestId('canvas-card').filter({ hasText: 'plan' })).toBeVisible();
});

test('a file dropped on the canvas of an alvéole in another goes in it', async ({ page }) => {
  await start(page);
  const alvea = await spaceId(page, 'Alvéa');
  await add(page, 'projet', alvea, 'project', 'Maquette');
  await add(page, 'dedans', alvea, 'task', 'Déjà dedans');
  await put(page, alvea, 'dedans', 'projet');
  await goInto(page, 'Alvéa');
  await alveole(page, 'Maquette').click();
  await look(page, 'Canvas');
  await expect(page.getByTestId('canvas-card').filter({ hasText: 'Déjà dedans' })).toBeVisible();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['bonjour'], 'plan.txt', { type: 'text/plain' }));
    document.querySelector('.react-flow__pane')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: 700, clientY: 600, dataTransfer: data }));
  });
  await expect.poll(async () => (await sql(page, "SELECT r.to_id FROM relations r JOIN objects o ON o.id = r.from_id WHERE o.title LIKE 'plan%'")).map((r) => r.to_id)).toEqual(['projet']);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a card of the board follows the finger that holds it, and a quick swipe still scrolls', async ({ page }) => {
    await start(page, '/?ensemble');
    await enter(page, 'Alvéa');
    await look(page, 'Kanban');
    const card = page.getByTestId('kanban-column').first().getByTestId('kanban-card').first();
    await expect(card).toBeVisible();
    const title = (await card.innerText()).split('\n')[0]!;
    const status = async () => (await sql(page, "SELECT json_extract(properties, '$.status') AS s FROM objects WHERE title = ?", [title]))[0]!.s;
    const before = await status();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    const board = page.getByTestId('kanban-view');
    await page.waitForTimeout(500);
    const a = (await card.boundingBox())!;
    const from = { x: a.x + a.width - 30, y: a.y + a.height / 2 };
    // A quick swipe is for looking further.
    await touch('touchStart', from);
    for (let i = 1; i <= 8; i++) await touch('touchMove', { x: from.x - i * 25, y: from.y });
    await touch('touchEnd');
    await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(60);
    // It goes on by itself for a while.
    await expect.poll(() => board.evaluate((el) => ((el.scrollLeft = 0), new Promise((r) => setTimeout(() => r(el.scrollLeft), 200))))).toBe(0);
    // Held, it comes along.
    await touch('touchStart', from);
    await page.waitForTimeout(400);
    for (let i = 1; i <= 8; i++) await touch('touchMove', { x: from.x + i * 5, y: from.y });
    await expect(page.locator('body > div').getByTestId('kanban-card').filter({ hasText: title }).last()).toBeVisible();
    // Held at the edge, the board comes to it.
    await touch('touchMove', { x: 384, y: from.y });
    await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(250);
    await touch('touchMove', { x: 200, y: from.y });
    await page.waitForTimeout(200);
    await touch('touchEnd');
    await expect.poll(status).not.toBe(before);
  });
});

test('what one asks for as the app opens, before it has read its alvéoles, is made', async ({ page }) => {
  await start(page);
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Créer', exact: true })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('nouveau document');
  await page.getByRole('option', { name: 'Nouveau document' }).first().click();
  await expect(page.getByTestId('page-editor')).toBeVisible({ timeout: 20_000 });
});

test('a relation is begun, then left: the screen stays', async ({ page }) => {
  await start(page);
  const mine = await spaceId(page, 'Personnel');
  await add(page, 'un', mine, 'task', 'Premier');
  await add(page, 'deux', mine, 'task', 'Second');
  await goInto(page, 'Personnel');
  await look(page, 'Liste');
  await page.getByText('Second', { exact: true }).first().click();
  const begin = panel(page).getByRole('button', { name: 'Ajouter une relation' });
  await begin.click();
  await panel(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(begin).toBeVisible();
  // And made: the same way out.
  await begin.click();
  await panel(page).getByRole('textbox', { name: 'Chercher un objet' }).fill('Premier');
  await panel(page).getByRole('button', { name: /Premier/ }).click();
  await expect(begin).toBeVisible();
  await expect.poll(() => sql(page, "SELECT id FROM relations WHERE from_id = 'deux' AND to_id = 'un'")).toHaveLength(1);
});
