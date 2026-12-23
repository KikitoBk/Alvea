import { expect, test, type Page } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';

/** Notifications with the app closed (decision 0032), up to the edge of the server. The rest is `pnpm test:backend`. */
test.setTimeout(90_000);
test.use({ timezoneId: 'Europe/Paris', locale: 'fr-FR' });

type TestDb = { alveaTestDb: { execute(sql: string, args?: unknown[]): Promise<unknown>; get<T>(sql: string, args?: unknown[]): Promise<T> } };
type Plan = Record<string, Array<{ id: string; title: string; at: string }>>;
const KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url');

/** Our server, and the browser's push service, which a test browser does not reach. */
async function server(page: Page, { push = true } = {}) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  await fakeBackend(page);
  await page.route('https://supabase.test/functions/v1/alvea', (r) => {
    const ask = r.request().postDataJSON() as { service: string; path?: string };
    if (ask.service === 'push' && ask.path === 'key') return r.fulfill({ json: { key: KEY } });
    return r.fulfill({ json: { tmdb: false, steam: false, steam_search: false, igdb: false, mal: null, ...(push ? { push: true } : {}) } });
  });
  await page.route('https://supabase.test/rest/v1/rpc/**', (r) => {
    const name = r.request().url().split('/rpc/')[1]!;
    const args = (r.request().postDataJSON() ?? {}) as Record<string, unknown>;
    calls.push({ name, args });
    return name === 'push_plan' ? r.fulfill({ json: Object.keys(args.spaces as object) }) : r.fulfill({ status: 204, body: '' });
  });
  await page.addInitScript(() => {
    let current: unknown = null;
    PushManager.prototype.getSubscription = () => Promise.resolve(current as PushSubscription | null);
    PushManager.prototype.subscribe = (options) => {
      const key = String(options!.applicationServerKey).replace(/-/g, '+').replace(/_/g, '/');
      current = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/test',
        options: { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer },
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'p', auth: 'a' } }),
        unsubscribe: () => Promise.resolve(((current = null), true)),
      };
      return Promise.resolve(current as PushSubscription);
    };
  });
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await signIn(page);
  const last = (name: string) => calls.filter((c) => c.name === name).at(-1)?.args;
  /** The agenda as the server has it, all calls put together. */
  const plan = () => Object.assign({}, ...calls.filter((c) => c.name === 'push_plan').map((c) => c.args.spaces)) as Plan;
  return { calls, last, plan };
}
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const inAnHour = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 16) + 'Z';

test('a signed-in device says where it is reached and what will ring, and stops when asked', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  const { calls, last, plan } = await server(page);
  await expect.poll(() => last('push_register')).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/test', p256dh: 'p', auth: 'a' });

  // Every alvéole is there, the empty ones too: what was planned in them goes.
  await expect.poll(() => Object.values(plan()).length).toBeGreaterThanOrEqual(2);
  const at = inAnHour();
  const space = await page.evaluate(async (at) => {
    const db = (window as unknown as TestDb).alveaTestDb;
    const { id } = await db.get<{ id: string }>("SELECT id FROM spaces WHERE name = 'Alvéa'");
    const now = new Date().toISOString();
    await db.execute('INSERT INTO objects (id, space_id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ['e1', id, 'type.event', 'Point d’équipe', JSON.stringify({ date: at, reminders: ['date@30'] }), now, now]);
    return id;
  }, at);
  const ringing = new Date(Date.parse(at) - 30 * 60_000).toISOString();
  await expect.poll(() => plan()[space]?.map((n) => [n.title, n.at])).toEqual([['Point d’équipe', ringing]]);

  // Told once: the same plan is not sent again and again.
  const sent = calls.filter((c) => c.name === 'push_plan').length;
  await page.evaluate(() => (window as unknown as TestDb).alveaTestDb.execute("UPDATE objects SET updated_at = updated_at || '' WHERE id = 'e1'"));
  await page.waitForTimeout(2500);
  expect(calls.filter((c) => c.name === 'push_plan').length).toBe(sent);

  // In the bin: nothing to say any more.
  await page.evaluate(() => (window as unknown as TestDb).alveaTestDb.execute('UPDATE objects SET deleted_at = updated_at WHERE id = ?', ['e1']));
  await expect.poll(() => plan()[space]).toEqual([]);

  await bell(page).click();
  const closed = page.getByTestId('when-closed');
  await closed.getByRole('button', { name: 'Essayer' }).click();
  await expect(closed).toContainText('dans la minute');
  expect(last('push_try')).toBeDefined();
  await page.getByRole('button', { name: 'Actives ici' }).click();
  await expect.poll(() => last('push_unregister')).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/test' });
});

test('with a server that does not do it, nothing is asked and the app says so', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  const { calls } = await server(page, { push: false });
  await bell(page).click();
  await expect(page.getByText('Alvéa fermée, elles attendent que tu l’ouvres.')).toBeVisible();
  await page.waitForTimeout(2500);
  expect(calls.filter((c) => c.name.startsWith('push_'))).toEqual([]);
});

test('what the server sends is shown with the app closed, and once', async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  await page.goto('/?ensemble');
  // Ready is not yet activated: a message that arrives in between is lost.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)).toBe('activated');
  const cdp = await context.newCDPSession(page);
  const id = new Promise<string>((resolve) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations[0] && resolve(e.registrations[0].registrationId)));
  await cdp.send('ServiceWorker.enable');
  const registrationId = await id;
  const origin = new URL(page.url()).origin;
  const deliver = (data: string) => cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.silent, (n.data as { objectId: string }).objectId]));

  const notice = JSON.stringify({ id: 'r1', objectId: 'o1', kind: 'reminder', title: 'Réunion', body: '22 déc. à 14:00', at: new Date().toISOString() });
  await deliver(notice);
  await expect.poll(shown).toEqual([['Réunion', '22 déc. à 14:00', false, 'o1']]);
  // The page had said it already, or the message comes twice: in the same place, without a sound.
  await deliver(notice);
  await expect.poll(shown).toEqual([['Réunion', '22 déc. à 14:00', true, 'o1']]);
  // Even unreadable, a message shows something: browsers insist.
  await deliver('');
  await expect.poll(async () => (await shown()).length).toBe(2);
});
