import { expect, test, type Page } from '@playwright/test';
import { alveole, dock, goInto, look, openSettings } from './nav';

/** An alvéole changes place (decision 0039): carried, or sent from the list. */

type Db = { getAll<T>(sql: string, args?: unknown[]): Promise<T[]> };
const rows = <T>(page: Page, sql: string, args: unknown[] = []) => page.evaluate(([q, a]) => (window as unknown as { alveaTestDb: Db }).alveaTestDb.getAll<T>(q as string, a as unknown[]), [sql, args] as const) as Promise<T[]>;
const here = (page: Page, name: string) => expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
const said = (page: Page, text: string | RegExp) => expect(page.getByRole('status').filter({ hasText: text }).first()).toBeVisible();
const home = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByTestId('alveole')).toHaveCount(2);
};
/** Where one is, unless one says otherwise. */
async function make(page: Page, name: string, where?: string) {
  await dock(page).getByRole('button', { name: 'Nouvelle alvéole', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle alvéole' });
  if (where) await dialog.getByLabel('Dans').selectOption({ label: where });
  await dialog.getByRole('textbox').first().fill(name);
  await dialog.getByRole('button', { name: 'Créer l’alvéole' }).click();
  await here(page, name);
}
async function carry(page: Page, from: ReturnType<typeof alveole>, to: ReturnType<typeof alveole>) {
  // The way in is an animation: nothing holds still before its end.
  await page.waitForTimeout(450);
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 12, { steps: 3 });
  const b = (await to.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await expect(to).toHaveAttribute('data-drop', 'over');
  await page.mouse.up();
}
/** From its settings. */
const move = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `Réglages de ${name}` }).click();
  await page.getByRole('button', { name: 'Déplacer…' }).click();
};
const choose = (page: Page) => page.getByRole('dialog', { name: /^Déplacer/ });

test('an alvéole is carried in another, back out by the way, and to another alvéole by the comb', async ({ page }) => {
  await home(page);
  await goInto(page, 'Alvéa');
  await make(page, 'Suite');
  await goInto(page, 'Alvéa');

  await carry(page, alveole(page, 'Suite'), alveole(page, 'Projet Alvéa'));
  await said(page, 'est dans Projet Alvéa');
  await expect(alveole(page, 'Suite')).toHaveCount(0);
  // Nothing was opened by letting it go.
  await here(page, 'Alvéa');
  await page.keyboard.press('Control+z');
  await expect(alveole(page, 'Suite')).toBeVisible();
  await carry(page, alveole(page, 'Suite'), alveole(page, 'Projet Alvéa'));
  await expect(alveole(page, 'Suite')).toHaveCount(0);

  await alveole(page, 'Projet Alvéa').click();
  await here(page, 'Projet Alvéa');
  await carry(page, alveole(page, 'Suite'), page.getByRole('navigation', { name: 'Chemin' }).getByRole('button', { name: 'Alvéa', exact: true }));
  await expect(alveole(page, 'Suite')).toHaveCount(0);
  await goInto(page, 'Alvéa');
  await expect(alveole(page, 'Suite')).toBeVisible();

  // Personnel is a single alvéole: straight in it.
  await carry(page, alveole(page, 'Projet Alvéa'), dock(page).getByRole('button', { name: 'Personnel', exact: true }));
  await said(page, 'est dans Personnel');
  await goInto(page, 'Personnel');
  await expect(alveole(page, 'Projet Alvéa')).toContainText('16 éléments');
  await page.keyboard.press('Control+z');
  await expect(alveole(page, 'Projet Alvéa')).toHaveCount(0);
});

test('from the list: where one can put it, and nowhere in itself', async ({ page }) => {
  await home(page);
  await goInto(page, 'Alvéa');
  await alveole(page, 'Projet Alvéa').click();
  await make(page, 'Dedans');
  await page.getByRole('navigation', { name: 'Chemin' }).getByRole('button', { name: 'Projet Alvéa' }).click();
  await move(page, 'Projet Alvéa');
  const list = choose(page);
  await expect(list.getByRole('button', { name: /Dedans/ })).toHaveCount(0);
  await expect(list.getByRole('button', { name: /^A? ?Alvéa.*elle y est/ })).toBeDisabled();
  await list.getByRole('button', { name: /Jeux/ }).click();
  await said(page, /est dans/);
  // One is still in it, wherever it is.
  await here(page, 'Projet Alvéa');
  await expect(page.getByRole('navigation', { name: 'Chemin' })).toContainText('Personnel');
  await expect(alveole(page, 'Dedans')).toBeVisible();
});

test('a group goes in another one, and comes back out as a group', async ({ page }) => {
  await home(page);
  const before = await rows<{ title: string }>(page, "SELECT title FROM objects WHERE space_id = (SELECT id FROM spaces WHERE name = 'Alvéa') AND deleted_at IS NULL AND id NOT LIKE 'person:%' ORDER BY title");
  await alveole(page, 'Partagé').click();
  await make(page, 'Studio');
  await dock(page).getByRole('button', { name: 'Partagé', exact: true }).click();
  await carry(page, alveole(page, 'Alvéa'), alveole(page, 'Studio'));
  const ask = page.getByRole('dialog', { name: /Mettre .*Alvéa.* dans Studio/ });
  await expect(ask).toContainText('Tout ce qu’elle contient va dans Studio');
  // Nothing before the answer.
  expect(await rows(page, "SELECT id FROM spaces WHERE name = 'Alvéa'")).toHaveLength(1);
  await ask.getByRole('button', { name: 'Déplacer', exact: true }).click();
  await here(page, 'Alvéa');
  await expect(page.getByRole('navigation', { name: 'Chemin' })).toHaveText('AccueilPartagéStudio');
  await expect(alveole(page, 'Projet Alvéa')).toBeVisible();
  expect(await rows(page, "SELECT id FROM spaces WHERE name = 'Alvéa'")).toHaveLength(0);
  const inStudio = "SELECT title FROM objects WHERE space_id = (SELECT id FROM spaces WHERE name = 'Studio') AND deleted_at IS NULL AND id NOT LIKE 'person:%' ORDER BY title";
  expect((await rows<{ title: string }>(page, inStudio)).map((r) => r.title).sort()).toEqual([...before.map((r) => r.title), 'Alvéa'].sort());

  // Not half taken back.
  await page.keyboard.press('Control+z');
  await said(page, 'déplace-la de nouveau');
  await page.keyboard.press('Control+z');
  expect(await rows(page, inStudio)).toHaveLength(before.length + 1);

  await move(page, 'Alvéa');
  await choose(page).getByRole('button', { name: /À part, dans Partagé/ }).click();
  await page.getByRole('dialog', { name: /alvéole à part/ }).getByRole('button', { name: 'Déplacer', exact: true }).click();
  await here(page, 'Alvéa');
  await expect(page.getByRole('navigation', { name: 'Chemin' })).toHaveText('AccueilPartagé');
  await expect(alveole(page, 'Projet Alvéa')).toBeVisible();
  expect(await rows(page, inStudio)).toHaveLength(0);
  expect((await rows<{ title: string }>(page, "SELECT title FROM objects WHERE space_id = (SELECT id FROM spaces WHERE name = 'Alvéa') AND deleted_at IS NULL AND id NOT LIKE 'person:%'")).map((r) => r.title).sort()).toEqual(before.map((r) => r.title).sort());
});

test('a group becomes one’s own, unless others are in it', async ({ page }) => {
  await home(page);
  await alveole(page, 'Partagé').click();
  await page.evaluate(() => (window as unknown as { alveaTestDb: { execute(sql: string): Promise<unknown> } }).alveaTestDb.execute("INSERT INTO space_members (id, space_id, user_id, role) SELECT 'm-ami', id, 'ami', 'member' FROM spaces WHERE name = 'Alvéa'"));
  const door = dock(page).getByRole('button', { name: 'Personnel', exact: true });
  await carry(page, alveole(page, 'Alvéa'), door);
  await said(page, 'a d’autres membres');
  await expect(alveole(page, 'Alvéa')).toBeVisible();
  await page.evaluate(() => (window as unknown as { alveaTestDb: { execute(sql: string): Promise<unknown> } }).alveaTestDb.execute("DELETE FROM space_members WHERE id = 'm-ami'"));
  await carry(page, alveole(page, 'Alvéa'), door);
  await said(page, 'est dans Personnel');
  await expect(alveole(page, 'Alvéa')).toHaveCount(0);
  await door.click();
  await expect(alveole(page, 'Alvéa')).toBeVisible();
});

test('an alvéole made for a repository goes in the group: the repository itself, with what GitHub says of it', async ({ page }) => {
  await home(page);
  await alveole(page, 'Partagé').click();
  await make(page, 'Jeu');
  await page.evaluate(async () => {
    const db = (window as unknown as { alveaTestDb: Db & { execute(sql: string, args?: unknown[]): Promise<unknown> } }).alveaTestDb;
    const space = (await db.getAll<{ id: string }>("SELECT id FROM spaces WHERE name = 'Jeu'"))[0]!.id;
    const at = new Date().toISOString();
    const add = (id: string, type: string, title: string, properties: object) => db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, space, type, title, JSON.stringify(properties), at, at]);
    await add('depot', 'type.repository', 'Jeu', { repo: 'kilian/jeu' });
    await add(`github:${space}:kilian/jeu#1`, 'type.issue', 'Un bug', { repo: 'kilian/jeu', number: 1 });
    await db.execute("INSERT INTO relations (id, space_id, from_id, to_id, type_id, created_at) VALUES ('lien', ?, ?, 'depot', 'relation.belongs_to', ?)", [space, `github:${space}:kilian/jeu#1`, at]);
  });
  // It opens on its issues; the repository is in the first tab.
  await look(page, 'Alvéoles');
  await expect(alveole(page, 'Jeu')).toBeVisible();
  await move(page, 'Jeu');
  await choose(page).getByRole('button', { name: /^A? ?Alvéa/ }).click();
  await page.getByRole('dialog', { name: /Mettre/ }).getByRole('button', { name: 'Déplacer', exact: true }).click();
  await expect.poll(() => rows(page, "SELECT id FROM spaces WHERE name = 'Jeu'")).toHaveLength(0);
  await here(page, 'Jeu');
  await expect(dock(page).getByRole('button', { name: 'Jeu', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(dock(page).getByRole('button', { name: 'Alvéa', exact: true })).toBeVisible();
  const kept = await rows<{ id: string; space: string }>(page, "SELECT o.id, s.name AS space FROM objects o JOIN spaces s ON s.id = o.space_id WHERE o.title IN ('Jeu', 'Un bug')");
  expect(kept.map((k) => k.space)).toEqual(['Alvéa', 'Alvéa']);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a finger that waits takes the cell', async ({ page }) => {
    await home(page);
    await goInto(page, 'Alvéa');
    await make(page, 'Suite');
    await goInto(page, 'Alvéa');
    await page.waitForTimeout(450);
    const middle = async (l: ReturnType<typeof alveole>) => {
      const b = (await l.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const [a, b] = [await middle(alveole(page, 'Suite')), await middle(alveole(page, 'Projet Alvéa'))];
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    await touch('touchStart', a);
    await page.waitForTimeout(350);
    for (let i = 1; i <= 6; i++) await touch('touchMove', { x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 });
    await expect(alveole(page, 'Projet Alvéa')).toHaveAttribute('data-drop', 'over');
    await touch('touchEnd');
    await said(page, 'est dans Projet Alvéa');
    await here(page, 'Alvéa');
  });
});

test('where its files go stays its own choice, in another alvéole and out of it', async ({ page }) => {
  await home(page);
  await alveole(page, 'Partagé').click();
  await make(page, 'Studio');
  const link = (space: string, repo: string) =>
    page.evaluate(
      ([s, r]) => (window as unknown as { alveaTestDb: { execute(sql: string, args: unknown[]): Promise<unknown> } }).alveaTestDb.execute("INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) SELECT ?, id, 'type.repository', ?, ?, '2026-12-01', '2026-12-01' FROM spaces WHERE name = ?", [`depot-${r}`, r, JSON.stringify({ repo: `kilian/${r}`, is_private: true, stores_files: true }), s]),
      [space, repo] as const,
    );
  await link('Studio', 'photos');
  await link('Alvéa', 'maison');
  const picked = () => page.getByLabel('Où ranger les images et les fichiers').evaluate((s: HTMLSelectElement) => s.selectedOptions[0]!.textContent);

  await look(page, 'Alvéoles');
  await move(page, 'Studio');
  await choose(page).getByRole('button', { name: /^A? ?Alvéa/ }).click();
  await page.getByRole('dialog', { name: /Mettre .*Studio.* dans Alvéa/ }).getByRole('button', { name: 'Déplacer', exact: true }).click();
  await said(page, 'est dans Alvéa');
  await openSettings(page);
  await expect.poll(picked).toBe('GitHub : kilian/photos');
  await page.keyboard.press('Escape');
  await goInto(page, 'Alvéa');
  await openSettings(page);
  await expect.poll(picked).toBe('GitHub : kilian/maison');
  await page.keyboard.press('Escape');

  await look(page, 'Alvéoles');
  await alveole(page, 'Studio').click();
  await look(page, 'Alvéoles');
  await move(page, 'Studio');
  await choose(page).getByRole('button', { name: /À part, dans Partagé/ }).click();
  await page.getByRole('dialog', { name: /alvéole à part/ }).getByRole('button', { name: 'Déplacer', exact: true }).click();
  await said(page, 'est une alvéole à part');
  await openSettings(page);
  await expect.poll(picked).toBe('GitHub : kilian/photos');
});
