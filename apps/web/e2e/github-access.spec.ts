import { expect, test, type Page, type Route } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';

/** A repository of `owner`, seen by whoever holds the token (`me`). */
function makeRepo({ me = 'kilian', owner = 'kilian', type = 'User' } = {}) {
  const people = new Map<string, object>([[owner, { admin: true, push: true, pull: true }]]);
  const invitations: Array<{ id: number; invitee: { login: string }; expired?: boolean }> = [];
  const received: object[] = [];
  const writes: string[] = [];
  const handle = (route: Route) => {
    const req = route.request();
    const path = decodeURIComponent(new URL(req.url()).pathname);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const inRepo = path.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    if (req.method() === 'GET') {
      if (path === '/user') return json({ login: me });
      if (path === '/user/repos') return json([]);
      if (path === '/user/repository_invitations') return json(received);
      if (inRepo === '') return json({ full_name: `${owner}/alvea`, html_url: 'x', default_branch: 'main', owner: { login: owner, type }, permissions: people.get(me) ?? { pull: true } });
      if (inRepo === '/collaborators') return people.has(me) ? json([...people].map(([login, permissions]) => ({ login, permissions }))) : json({}, 403);
      if (inRepo === '/invitations') return json(invitations);
      return json([]);
    }
    const body = req.postDataJSON() as { permission?: string } | null;
    writes.push(`${req.method()} ${inRepo || path}${body?.permission ? ` ${body.permission}` : ''}`);
    const login = inRepo.match(/^\/collaborators\/(.+)$/)?.[1];
    if (login && req.method() === 'PUT') {
      if (login === 'personne-ici') return json({ message: 'Not Found' }, 404);
      invitations.push({ id: 100 + invitations.length, invitee: { login } });
      return json({ id: 1 }, 201);
    }
    if (login) people.delete(login);
    const invitation = inRepo.match(/^\/invitations\/(\d+)$/)?.[1];
    if (invitation) invitations.splice(invitations.findIndex((i) => i.id === Number(invitation)), 1);
    if (path.startsWith('/user/repository_invitations/')) {
      received.length = 0;
      if (req.method() === 'PATCH') people.set(me, { push: true, pull: true });
    }
    return route.fulfill({ status: 204, body: '' });
  };
  return { people, invitations, received, writes, handle };
}

/** Other people in the alvéole « Alvéa », as sync would bring them. */
async function addMembers(page: Page, members: Array<{ id: string; name: string; github?: string }>) {
  await page.evaluate(async (list) => {
    const db = (window as unknown as { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown>; get<T>(sql: string): Promise<T> } }).alveaTestDb;
    const space = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    for (const m of list) {
      await db.execute('INSERT INTO profiles (id, name) VALUES (?, ?)', [m.id, m.name]);
      await db.execute("INSERT INTO space_members (id, space_id, user_id, role) VALUES (?, ?, ?, 'member')", [`m-${m.id}`, space.id, m.id]);
      if (m.github)
        await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, 'type.person', ?, ?, '2026-12-01', '2026-12-01')", [
          `person:${space.id}:${m.id}`,
          space.id,
          m.name,
          JSON.stringify({ github: m.github }),
        ]);
    }
  }, members);
}

async function openAccess(page: Page, repo: string) {
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Alvéa', exact: true }).click();
  await page.getByRole('button', { name: 'Réglages', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Réglages et membres' }).click();
  const section = page.getByTestId('github-section');
  await section.getByRole('textbox', { name: 'Dépôt GitHub à relier' }).fill(repo);
  await section.getByRole('button', { name: 'Relier' }).click();
  await section.getByRole('button', { name: 'Qui a accès à ce dépôt' }).click();
  return page.getByTestId('github-access');
}

test('invites the members of the alvéole into its repository', async ({ page }) => {
  const github = makeRepo();
  github.people.set('dehors', { pull: true });
  await fakeBackend(page);
  await page.route('https://api.github.com/**', github.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await signIn(page);
  await addMembers(page, [
    { id: 'u-camille', name: 'Camille', github: 'camille-b' },
    { id: 'u-noa', name: 'Noa', github: 'noa' },
    { id: 'u-sam', name: 'Sam' },
  ]);
  const access = await openAccess(page, 'kilian/alvea');
  const row = (name: string) => access.getByRole('listitem').filter({ hasText: name });
  await expect(row('(toi)')).toContainText('propriétaire du dépôt');
  await expect(row('Camille')).toContainText('camille-b, pas dans le dépôt');
  await expect(row('Sam')).toContainText('GitHub pas encore relié');

  // Everyone whose name is known, in one go.
  await access.getByRole('button', { name: 'Inviter les 2 absents' }).click();
  await expect(row('Camille')).toContainText('invitation envoyée');
  await expect(row('Noa')).toContainText('invitation envoyée');
  expect(github.writes).toEqual(['PUT /collaborators/camille-b', 'PUT /collaborators/noa']);

  // Sam has not connected GitHub: their name can be given, and a wrong one is not kept.
  await row('Sam').getByRole('button', { name: 'Donner le nom GitHub de Sam' }).click();
  const name = access.getByRole('textbox', { name: 'Nom GitHub de Sam' });
  await name.fill('sam@mail.fr');
  await expect(row('Sam')).toContainText('Ce n’est pas un nom GitHub');
  await name.fill('personne-ici');
  await name.press('Enter');
  await expect(access.getByRole('alert')).toContainText('GitHub ne connaît pas « personne-ici »');
  await expect(row('Sam')).toContainText('GitHub pas encore relié');
  await name.fill('@sam-d');
  await expect(row('Sam').getByRole('button', { name: 'Inviter', exact: true })).toBeEnabled();
  await name.press('Enter');
  await expect(access).toContainText('sam-d, invitation envoyée');
  await expect(row('Sam')).toHaveCount(1);

  // Changing one's mind, and closing the door to someone.
  await access.getByRole('button', { name: 'Annuler l’invitation de Noa' }).click();
  await expect(row('Noa')).toContainText('pas dans le dépôt');
  page.once('dialog', (d) => void d.accept());
  await access.getByRole('button', { name: 'Retirer dehors du dépôt' }).click();
  await expect(row('dehors')).toHaveCount(0);

  // The repository remembers.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('alvea dépôt');
  await page.getByRole('option', { name: /Dépôt/ }).first().click();
  await expect(page.getByTestId('activity')).toContainText('camille-b invité(e) sur GitHub');
  await expect(page.getByTestId('activity')).toContainText('dehors retiré(e) du dépôt GitHub');
});

test('my GitHub name reaches the others as soon as I connect', async ({ page }) => {
  await fakeBackend(page);
  await page.route('https://api.github.com/**', makeRepo().handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await signIn(page);
  await addMembers(page, [{ id: 'u-camille', name: 'Camille' }]);
  const mine = () =>
    page.evaluate(() =>
      (window as unknown as { alveaTestDb: { getAll<T>(sql: string): Promise<T[]> } }).alveaTestDb.getAll<{ properties: string }>("SELECT properties FROM objects WHERE type_id = 'type.person'"),
    );
  // Only in the shared alvéole.
  await expect.poll(async () => (await mine()).map((p) => JSON.parse(p.properties) as unknown)).toEqual([{ github: 'kilian' }]);
});

test('accepts an invitation without opening GitHub', async ({ page }) => {
  const github = makeRepo({ me: 'camille', owner: 'kilian' });
  github.received.push({ id: 42, repository: { full_name: 'kilian/alvea' }, inviter: { login: 'kilian' }, html_url: 'https://github.com/kilian/alvea/invitations' });
  await page.route('https://api.github.com/**', github.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  const access = await openAccess(page, 'kilian/alvea');
  await expect(access).toContainText('Seul un administrateur du dépôt peut y inviter');
  await expect(access.getByRole('list', { name: 'Invitations reçues' })).toContainText('kilian t’invite dans kilian/alvea');
  await access.getByRole('button', { name: 'Accepter l’invitation dans kilian/alvea' }).click();
  await expect(access.getByRole('listitem').filter({ hasText: '(toi)' })).toContainText('a accès');
  expect(github.writes).toEqual(['PATCH /user/repository_invitations/42']);
});

test('in an organisation, one chooses what the invited can do', async ({ page }) => {
  const github = makeRepo({ owner: 'agence', type: 'Organization' });
  github.people.set('kilian', { admin: true, push: true, pull: true });
  github.people.delete('agence');
  await page.route('https://api.github.com/**', github.handle);
  await page.addInitScript(() => localStorage.setItem('alvea.github.token', 'gho_test'));
  await page.goto('/');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  const access = await openAccess(page, 'agence/alvea');
  await access.getByRole('combobox', { name: 'Droits des personnes invitées' }).selectOption('pull');
  await access.getByRole('textbox', { name: 'Inviter quelqu’un d’autre' }).fill('lou');
  await access.getByRole('textbox', { name: 'Inviter quelqu’un d’autre' }).press('Enter');
  await expect(access.getByRole('listitem').filter({ hasText: 'lou' })).toContainText('invitation envoyée');
  expect(github.writes).toEqual(['PUT /collaborators/lou pull']);
});
