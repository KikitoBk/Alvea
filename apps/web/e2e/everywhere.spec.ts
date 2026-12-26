import { expect, test, type Locator, type Page } from '@playwright/test';
import { alveole, dock, goInto, look, looking, make as create, newPlace, openSettings, views } from './nav';

/** What an alvéole is for, what goes in it by hand, and the Home (decision 0052). */

type Db = { get<T>(sql: string, args?: unknown[]): Promise<T>; getAll<T>(sql: string, args?: unknown[]): Promise<T[]>; execute(sql: string, args?: unknown[]): Promise<unknown> };
type Thing = [type: string, title: string, properties?: object];
/** An alvéole in what is mine, with these things in it. */
const fill = (page: Page, name: string, things: Thing[]) =>
  page.evaluate(
    async ([name, things]) => {
      const db = (window as unknown as { alveaTestDb: Db }).alveaTestDb;
      const { id: space } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE kind = 'personal'");
      const at = new Date().toISOString();
      const add = async (type: string, title: string, properties: object) => {
        const id = crypto.randomUUID();
        await db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, space, `type.${type}`, title, JSON.stringify(properties), at, at]);
        return id;
      };
      const place = await add('project', name, {});
      for (const [type, title, properties = {}] of things) {
        const id = await add(type, title, properties);
        await db.execute("INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES (?, ?, ?, ?, 'relation.belongs_to', ?)", [crypto.randomUUID(), space, id, place, at]);
      }
    },
    [name, things] as const,
  );
/** The alvéole a thing is in. */
const whereIs = (page: Page, title: string) =>
  page.evaluate(
    async (t) => (await (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll<{ name: string }>("SELECT p.title AS name FROM objects o JOIN relations r ON r.from_id = o.id AND r.type_id = 'relation.belongs_to' JOIN objects p ON p.id = r.to_id WHERE o.title = ?", [t])).map((r) => r.name),
    title,
  );
const mine = async (page: Page) => {
  await page.goto('/');
  await goInto(page, 'Personnel');
};
const middle = async (el: Locator) => {
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const tray = (page: Page) => page.getByTestId('carry-tray');
const spot = (page: Page, name: string) => tray(page).locator('[data-place]').filter({ hasText: name });
async function carry(page: Page, what: Locator, to: () => Locator) {
  // What arrives is moving: one takes it once it is still.
  await page.waitForTimeout(450);
  const from = await middle(what);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 14, from.y + 14, { steps: 4 });
  await expect(tray(page)).toBeVisible();
  const at = await middle(to());
  await page.mouse.move(at.x, at.y, { steps: 8 });
  await expect(to()).toHaveAttribute('data-drop', 'over');
  await page.mouse.up();
  await expect(tray(page)).toHaveCount(0);
}

test('an alvéole is for something: said when making it, changed later, and it holds anything', async ({ page }) => {
  await mine(page);
  const dialog = await newPlace(page);
  await dialog.getByRole('textbox').first().fill('Recettes');
  await dialog.getByRole('radio', { name: 'Carnet' }).click();
  await dialog.getByRole('button', { name: 'Créer l’alvéole' }).click();
  // Empty, it is a notebook already.
  await looking(page, 'Pages');
  await expect(page.getByTestId('notebook-view')).toBeVisible();
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Créer' }).getByRole('menuitem').first()).toHaveText(/^Page de carnet/);
  await page.keyboard.press('Escape');
  await page.reload();
  await looking(page, 'Pages');

  // Something else goes in it all the same.
  await look(page, 'Liste');
  await create(page, 'Tâche');
  await page.getByTestId('context-panel').getByRole('textbox', { name: 'Titre' }).fill('Acheter du beurre');
  await page.getByTestId('context-panel').getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByTestId('list-row')).toHaveText([/Acheter du beurre/]);
  await expect(views(page).getByRole('button')).toHaveText(['Pages', 'Kanban', 'Liste']);

  // Of another type from then on: how it opens, and nothing of what is in it.
  await openSettings(page);
  await page.getByRole('radio', { name: 'Tâches' }).click();
  await page.keyboard.press('Escape');
  await goInto(page, 'Personnel');
  await alveole(page, 'Recettes').click();
  await looking(page, 'Kanban');
  await expect(page.getByTestId('kanban-card')).toHaveText([/Acheter du beurre/]);
});

test('from each view, a thing is let go on an alvéole, and that is taken back', async ({ page }) => {
  await mine(page);
  await fill(page, 'Voyage', []);
  await fill(page, 'Cuisine', [['sheet', 'Tarte'], ['task', 'Trier les bocaux', { status: 'todo' }], ['media_item', 'Ratatouille', { media_kind: 'movie' }], ['document', 'Ma méthode'], ['event', 'Le marché', { date: new Date().toISOString().slice(0, 10) }]]);
  await alveole(page, 'Cuisine').click();
  await look(page, 'Pages');
  await carry(page, page.getByTestId('leaf').filter({ hasText: 'Tarte' }).getByRole('button').first(), () => spot(page, 'Voyage'));
  await expect.poll(() => whereIs(page, 'Tarte')).toEqual(['Voyage']);
  await expect(page.getByTestId('leaf').filter({ hasText: 'Tarte' })).toHaveCount(0);
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => whereIs(page, 'Tarte')).toEqual(['Cuisine']);

  await look(page, 'Kanban');
  await page.getByRole('button', { name: /^Tâches/ }).click();
  await carry(page, page.getByTestId('kanban-card').filter({ hasText: 'Trier les bocaux' }), () => spot(page, 'Voyage'));
  await expect.poll(() => whereIs(page, 'Trier les bocaux')).toEqual(['Voyage']);
  // It kept its column: the view did nothing of its own.
  expect(await page.evaluate(async () => (await (window as unknown as { alveaTestDb: Db }).alveaTestDb.get<{ s: string }>("SELECT json_extract(properties, '$.status') AS s FROM objects WHERE title = 'Trier les bocaux'")).s)).toBe('todo');

  await look(page, 'Galerie');
  await carry(page, page.getByTestId('poster').filter({ hasText: 'Ratatouille' }), () => spot(page, 'Voyage'));
  await expect.poll(() => whereIs(page, 'Ratatouille')).toEqual(['Voyage']);

  await look(page, 'Documents');
  await carry(page, page.getByTestId('page-row').filter({ hasText: 'Ma méthode' }).getByText('Ma méthode'), () => spot(page, 'Voyage'));
  await expect.poll(() => whereIs(page, 'Ma méthode')).toEqual(['Voyage']);

  await look(page, 'Calendrier');
  await carry(page, page.locator('.calendar-chip').filter({ hasText: 'Le marché' }), () => spot(page, 'Voyage'));
  await expect.poll(() => whereIs(page, 'Le marché')).toEqual(['Voyage']);

  // The comb takes it too: out of any alvéole but the one that holds all.
  await look(page, 'Liste');
  await carry(page, page.getByTestId('list-row').filter({ hasText: 'Tarte' }), () => dock(page).getByRole('button', { name: 'Personnel', exact: true }));
  await expect.poll(() => whereIs(page, 'Tarte')).toEqual([]);
});

test('a right click says what one can do, the same from every view', async ({ page }) => {
  await mine(page);
  await fill(page, 'Travaux', [['task', 'Peindre', { status: 'todo' }], ['task', 'Poncer', { status: 'todo' }]]);
  await alveole(page, 'Travaux').click();
  await page.getByTestId('kanban-card').filter({ hasText: 'Peindre' }).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Peindre' });
  await menu.getByRole('menuitemradio', { name: 'En cours' }).click();
  await expect(page.locator('[data-testid="kanban-column"][data-value="in_progress"]')).toContainText('Peindre');
  await look(page, 'Liste');
  const row = page.getByTestId('list-row').filter({ hasText: 'Peindre' });
  await row.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Déplacer vers une alvéole…' }).click();
  await expect(page.getByRole('dialog', { name: /^Déplacer/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await row.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click();
  await expect(row).toHaveCount(0);
  // Of an alvéole, what is about it.
  await goInto(page, 'Personnel');
  await alveole(page, 'Travaux').click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Travaux' }).getByRole('menuitem')).toHaveText(['Ouvrir', 'Réglages et membres', 'Déplacer…', 'Mettre à la corbeille']);
});

test('names one after the other in a list, and what is done is ticked there', async ({ page }) => {
  await mine(page);
  await fill(page, 'Courses', [['task', 'Du pain', { status: 'todo' }]]);
  await alveole(page, 'Courses').click();
  await look(page, 'Liste');
  await page.getByTestId('list-view').getByRole('button', { name: 'Ajouter' }).first().click();
  for (const name of ['Du lait', 'Des œufs']) {
    await page.getByPlaceholder('Un nom, puis Entrée').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('list-row').filter({ hasText: name })).toBeVisible();
  }
  // Left with a name on it, that one is made too.
  await page.getByPlaceholder('Un nom, puis Entrée').fill('Du sel');
  await page.getByTestId('list-view').click({ position: { x: 400, y: 600 } });
  await expect(page.getByTestId('list-row')).toHaveCount(4);
  await expect(page.getByTestId('context-panel')).toHaveCount(0);
  const tick = page.getByRole('checkbox', { name: 'Du lait : fait' });
  await tick.click();
  await expect(tick).toBeChecked();
  await tick.click();
  await expect(tick).not.toBeChecked();
});

test('the Home: any alvéole in one click, what waits today, and what one was doing', async ({ page }) => {
  await mine(page);
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await fill(page, 'Maison', [['task', 'Payer la facture', { status: 'todo', due: day(-2) }], ['task', 'Dans un mois', { status: 'todo', due: day(30) }], ['event', 'Dîner', { date: day(0) }]]);
  await dock(page).getByRole('button', { name: 'Accueil', exact: true }).click();
  const today = page.getByRole('region', { name: 'Aujourd’hui' });
  await expect(today.getByRole('listitem')).toHaveCount(2);
  await expect(today).toContainText('Dîner');
  await today.getByRole('checkbox', { name: 'Payer la facture : fait' }).click();
  await expect(today.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Reprendre' }).getByRole('listitem').first()).toContainText('Payer la facture');
  await alveole(page, 'Maison').click();
  await expect(page.getByRole('heading', { name: 'Maison', level: 1 })).toBeAttached();
  await page.goBack();
  await expect(today).toBeVisible();
});

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('held still, the menu; held then moved, it is carried', async ({ page }) => {
    await mine(page);
    await fill(page, 'Voyage', []);
    await fill(page, 'Films', [['media_item', 'Chihiro', { media_kind: 'movie' }]]);
    await alveole(page, 'Films').click();
    const poster = page.getByTestId('poster').filter({ hasText: 'Chihiro' });
    await page.waitForTimeout(450);
    const at = await middle(poster);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    await touch('touchStart', at);
    await page.waitForTimeout(500);
    await touch('touchEnd');
    const menu = page.getByRole('menu', { name: 'Chihiro' });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    await touch('touchStart', at);
    await expect(tray(page)).toBeVisible();
    const to = await middle(spot(page, 'Voyage'));
    for (const t of [0.3, 0.6, 1]) await touch('touchMove', { x: at.x + (to.x - at.x) * t, y: at.y + (to.y - at.y) * t });
    await expect(spot(page, 'Voyage')).toHaveAttribute('data-drop', 'over');
    await touch('touchEnd');
    await expect.poll(() => whereIs(page, 'Chihiro')).toEqual(['Voyage']);
    await expect(menu).toHaveCount(0);
  });
});
