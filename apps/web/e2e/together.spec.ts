import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';

/**
 * Two people in one page (decision 0033): two browsers, each with its own
 * database, one server between them, faked at the network level. There is no
 * PowerSync here: what the sync would bring is written by the test.
 */

const ID = 'page-ecrite-a-deux';
const FIRST = [{ id: 'b1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'Bonjour le monde', styles: {} }], children: [] }];
const BEGAN = '2026-01-01T10:00:00.000Z';

type Row = Record<string, unknown> & { id: string };
interface TestDb {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
  getAll<T>(sql: string, params?: unknown[]): Promise<T[]>;
  getUploadQueueStats(): Promise<{ count: number }>;
}
const sql = (page: Page, text: string, params: unknown[] = []) =>
  page.evaluate(([t, p]) => (window as unknown as { alveaTestDb: TestDb }).alveaTestDb.getAll<Row>(t as string, p as unknown[]), [text, params] as const);

/** Supabase Realtime, as little of it as it takes: whoever joins hears the others. */
class Hub {
  allowed = true;
  joins = 0;
  spoken = 0;
  private readonly members = new Map<WebSocketRoute, Map<string, string>>();

  async on(page: Page) {
    await page.routeWebSocket(/supabase\.test\/realtime/, (ws) => {
      this.members.set(ws, new Map());
      ws.onClose(() => this.members.delete(ws));
      ws.onMessage((data) => (typeof data === 'string' ? this.text(ws, data) : this.bytes(ws, data)));
    });
  }
  /** Everyone loses the connection. */
  cut() {
    for (const ws of this.members.keys()) void ws.close();
    this.members.clear();
  }
  private text(ws: WebSocketRoute, data: string) {
    const [join, ref, topic, event, payload] = JSON.parse(data) as [string, string, string, string, { config?: { private?: boolean } }];
    let reply: object = { status: 'ok', response: {} };
    if (event === 'phx_join') {
      this.joins++;
      expect(payload.config?.private).toBe(true);
      if (this.allowed) this.members.get(ws)?.set(topic, join);
      else reply = { status: 'error', response: { reason: 'Unauthorized: You do not have permissions to read from this Channel topic' } };
    }
    if (event === 'phx_leave') this.members.get(ws)?.delete(topic);
    ws.send(JSON.stringify([join, ref, topic, 'phx_reply', reply]));
  }
  private bytes(from: WebSocketRoute, data: Buffer) {
    this.spoken++;
    const [, join, ref, topic, event, meta] = data;
    const start = 7 + join! + ref!;
    const name = data.subarray(start, start + topic!).toString();
    const payload = JSON.parse(data.subarray(start + topic! + event! + meta!).toString()) as unknown;
    for (const [ws, topics] of this.members) {
      if (ws !== from && topics.has(name)) ws.send(JSON.stringify([topics.get(name), null, name, 'broadcast', { type: 'broadcast', event: 'page', payload }]));
    }
  }
}

/** The objects table of the server: enough of PostgREST to read, write, and be refused. */
async function objectsOf(page: Page, server: Map<string, Row>) {
  await page.route('https://supabase.test/rest/v1/objects**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const is = (column: string) => url.searchParams.get(column)?.replace(/^eq\./, '');
    const row = server.get(is('id') ?? '');
    if (request.method() === 'GET') return route.fulfill({ json: row ? [row] : [] });
    if (request.method() === 'PATCH') {
      const matches = row && (is('updated_at') === undefined || is('updated_at') === row.updated_at);
      if (matches) Object.assign(row, request.postDataJSON());
      return route.fulfill({ json: matches ? [{ id: row.id }] : [] });
    }
    for (const r of [request.postDataJSON()].flat() as Row[]) if (!server.has(r.id)) server.set(r.id, r);
    return route.fulfill({ status: 201, body: '' });
  });
}

async function person(browser: Browser, name: string, server: Map<string, Row>, hub: Hub) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
  await fakeBackend(page);
  await objectsOf(page, server);
  await hub.on(page);
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await signIn(page);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(async () => (await (window as unknown as { alveaTestDb: TestDb }).alveaTestDb.getUploadQueueStats()).count), { timeout: 40_000 }).toBe(0);
  const [space] = await sql(page, 'SELECT space_id AS id FROM objects LIMIT 1');
  await sql(page, "UPDATE profiles SET name = ? RETURNING id", [name]).catch(() => []);
  await page.evaluate(
    async ([id, space, content, at]) => {
      const db = (window as unknown as { alveaTestDb: TestDb }).alveaTestDb;
      await db.execute("INSERT INTO objects (id, space_id, type_id, title, properties, content, created_at, updated_at) VALUES (?, ?, 'type.document', 'Écrite à deux', '{}', ?, ?, ?)", [id, space, content, at, at]);
    },
    [ID, space!.id, JSON.stringify(FIRST), BEGAN] as const,
  );
  return page;
}
async function open(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('Écrite à deux');
  await page.getByRole('option', { name: /Écrite à deux/ }).first().click();
  await expect(page.getByTestId('page-editor')).toContainText('monde');
}
const editor = (page: Page) => page.getByTestId('page-editor');
/** What the page says, without the cursors' names. */
const said = (page: Page) => editor(page).locator('.bn-inline-content').evaluateAll((els) => els.map((el) => { const c = el.cloneNode(true) as HTMLElement; c.querySelectorAll('.bn-collaboration-cursor__base, .collaboration-cursor__base, .ProseMirror-widget').forEach((x) => x.remove()); return (c.textContent ?? '').replace(/[\u2060\u200b\ufeff]/g, ''); }).filter(Boolean).join('|'));
async function type(page: Page, at: 'Home' | 'End', text: string) {
  await editor(page).getByText('monde').first().click();
  // For a moment after a click, the editor puts the caret back where it was clicked: no hand is that quick.
  await page.waitForTimeout(250);
  await page.keyboard.press(at);
  await page.keyboard.type(text, { delay: 25 });
}
const saved = async (page: Page) => (await sql(page, 'SELECT content, updated_at FROM objects WHERE id = ?', [ID]))[0]!;

test('two people write in one page at once, each seeing the other', async ({ browser }) => {
  test.setTimeout(180_000);
  const server = new Map<string, Row>();
  const hub = new Hub();
  const a = await person(browser, 'Kilian', server, hub);
  const b = await person(browser, 'Camille', server, hub);
  await open(a);
  await a.waitForTimeout(1500);
  // Opening writes nothing; alone, nothing is said but hello.
  expect((await saved(a)).updated_at).toBe(BEGAN);
  await expect(a.getByTestId('people')).toHaveCount(0);
  await open(b);
  await expect(a.getByTestId('people').getByRole('listitem')).toHaveCount(1);
  await expect(b.getByTestId('people').getByRole('listitem')).toHaveCount(1);

  // At the same moment, in the same line.
  await Promise.all([type(a, 'Home', 'Ah. '), type(b, 'End', ' entier')]);
  await expect.poll(() => said(a)).toBe('Ah. Bonjour le monde entier');
  await expect.poll(() => said(b)).toBe('Ah. Bonjour le monde entier');
  await expect(a.locator('[class*="collaboration-cursor"]').first()).toBeAttached();

  // Undoing takes back one's own words only.
  await a.keyboard.press('Control+z');
  await expect.poll(() => said(b)).not.toContain('Ah. ');
  await expect.poll(() => said(b)).toContain('monde entier');
  await a.keyboard.press('Control+Shift+z');
  await expect.poll(() => said(b)).toBe('Ah. Bonjour le monde entier');

  // The connection drops: each goes on, and it comes together again after.
  hub.cut();
  await type(a, 'End', ' et vaste');
  await expect.poll(() => said(b), { timeout: 40_000 }).toBe('Ah. Bonjour le monde entier et vaste');

  // Each device has all of it, whoever wrote it.
  for (const page of [a, b]) await expect.poll(async () => String((await saved(page)).content), { timeout: 30_000 }).toContain('entier et vaste');
  // Who leaves is no longer shown.
  await b.keyboard.press('Escape');
  await b.close();
  await expect(a.getByTestId('people')).toHaveCount(0, { timeout: 45_000 });
});

test('without the live channel, two versions written apart are put together', async ({ browser }) => {
  test.setTimeout(180_000);
  const server = new Map<string, Row>();
  const hub = new Hub();
  hub.allowed = false;
  const a = await person(browser, 'Kilian', server, hub);
  const b = await person(browser, 'Camille', server, hub);
  await open(a);
  await type(a, 'Home', 'Ah. ');
  await expect.poll(() => String(server.get(ID)?.content), { timeout: 30_000 }).toContain('Ah. ');
  await expect(a.getByTestId('people')).toHaveCount(0);
  const joins = hub.joins;

  // B has not received it, and writes from the first version: the server keeps both.
  await open(b);
  await type(b, 'End', ' entier');
  await sql(b, "UPDATE objects SET properties = '{\"tags\":[\"b\"]}', updated_at = ? WHERE id = ? RETURNING id", [new Date().toISOString(), ID]);
  await expect.poll(() => String(server.get(ID)?.content), { timeout: 30_000 }).toContain('Ah. Bonjour le monde entier');
  await expect.poll(() => String(server.get(ID)?.properties), { timeout: 30_000 }).toContain('"b"');

  // What an app fills in by itself, without a new date, does not take away the rest.
  await sql(b, 'UPDATE objects SET properties = ? WHERE id = ? RETURNING id', ['{"tags":["b"],"position":"p.12"}', ID]);
  await expect.poll(() => String(server.get(ID)?.properties), { timeout: 30_000 }).toContain('p.12');
  server.get(ID)!.properties = '{"tags":["b","c"],"position":"p.12"}';
  await sql(b, 'UPDATE objects SET properties = ? WHERE id = ? RETURNING id', ['{"tags":["b"],"position":"p.40"}', ID]);
  await expect.poll(() => JSON.parse(String(server.get(ID)?.properties)) as unknown, { timeout: 30_000 }).toEqual({ tags: ['b', 'c'], position: 'p.40' });

  // It comes back by the sync, under the hands of A, who loses nothing.
  await type(a, 'End', ' !');
  const row = server.get(ID)!;
  await sql(a, 'UPDATE objects SET content = ?, updated_at = ? WHERE id = ? RETURNING id', [row.content, row.updated_at, ID]);
  await expect.poll(() => said(a)).toMatch(/^Ah\. Bonjour le monde( entier !| ! entier)$/);
  // And its own words, over which that was written, are saved again.
  await expect.poll(async () => String((await saved(a)).content), { timeout: 30_000 }).toMatch(/monde( entier !| ! entier)/);

  // Refused once is refused: it does not insist.
  await a.waitForTimeout(3000);
  expect(hub.joins - joins).toBeLessThanOrEqual(1);
});
