import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/**
 * The page of the Android widget (decision 0042). The app around it is played
 * here: what it answers is what Sheet.kt answers, tested on its side.
 */
test.use({ viewport: { width: 412, height: 892 }, hasTouch: true });

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const SITE = 'https://appassets.androidplatform.net/';

interface Phone {
  screen?: string;
  item?: string | null;
  account?: string;
  waiting?: number;
}

async function openSheet(page: Page, phone: Phone = {}) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.text().includes('Content Security Policy') && errors.push(m.text()));
  await page.route(`${SITE}**`, (r) => {
    const name = new URL(r.request().url()).pathname.slice(1);
    return r.fulfill({ body: readFileSync(join(import.meta.dirname, '../dist-widget', name)), contentType: TYPES[extname(name)] ?? 'application/octet-stream' });
  });
  await page.route('https://graphql.anilist.co/**', (r) =>
    r.fulfill({ json: { data: { Page: { media: [{ id: 1, idMal: 2, title: { english: 'Vinland Saga' }, startDate: { year: 2005 }, chapters: null, coverImage: { large: 'https://s4.anilist.co/x.jpg' } }] } } } }),
  );
  await page.route('https://s4.anilist.co/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="#7a4a2a"/></svg>' }));
  await page.addInitScript((phone) => {
    const item = (id: string, title: string, properties: Record<string, unknown>, type = 'type.media_item') => ({ id, type, title, properties });
    const items = [
      item('one', 'One Piece', { media_kind: 'manga', status: 'in_progress', progress: 1129, chapters_out: 1131, creator: 'Eiichiro Oda', year: 1997, cover: 'https://s4.anilist.co/one.jpg' }),
      item('dune', 'Dune', { media_kind: 'movie', status: 'wishlist' }),
      item('slime', 'Moi, quand je me réincarne en Slime', { media_kind: 'manga', status: 'in_progress', progress: 3, total: 24 }),
    ];
    const asked: Array<Record<string, unknown>> = [];
    let choice: Record<string, unknown> | null = phone.screen === 'home' ? null : { from: 'list:reading', kind: null, status: 'in_progress', theme: 'ambre' };
    let account = phone.account ?? 'in';
    const opening = () => ({
      screen: phone.screen ?? 'item',
      account,
      email: account === 'none' ? null : 'moi@exemple.fr',
      item: items.find((i) => i.id === (phone.item === undefined ? 'one' : phone.item)) ?? null,
      choice,
      lists: [{ id: 'reading', name: 'À lire', space: 'home' }, { id: 'epics', name: 'Épopées', space: 'home' }, { id: 'films', name: 'Soirées', space: 'club' }],
      spaces: [{ id: 'home', name: 'Perso' }, { id: 'club', name: 'Ciné-club' }],
      waiting: phone.waiting ?? 0,
      refused: null,
      canPlace: true,
      url: 'https://supabase.test',
      key: 'public',
    });
    const answers: Record<string, (a: Record<string, never>) => unknown> = {
      open: opening,
      item: (a) => items.find((i) => i.id === a.id) ?? null,
      state: (a) => Object.assign(items.find((i) => i.id === a.id)!, { properties: { ...items.find((i) => i.id === a.id)!.properties, status: a.status } }),
      progress: (a) => Object.assign(items.find((i) => i.id === a.id)!, { properties: { ...items.find((i) => i.id === a.id)!.properties, progress: a.at } }),
      add: (a) => (items.push(item('new', a.title, a.properties)), { id: 'new', existed: false }),
      choose: (a) => ((choice = a.choice), null),
      signIn: (a) => {
        if (a.password !== 'sesame') throw new Error('Adresse ou mot de passe incorrect.');
        account = 'in';
        return opening();
      },
      signOut: () => ((account = 'none'), opening()),
      token: () => null,
    };
    const alveaPhone = {
      onmessage: null as ((e: { data: string }) => void) | null,
      postMessage(message: string) {
        const { n, do: what, ...args } = JSON.parse(message);
        asked.push({ do: what, ...args });
        let answer: Record<string, unknown>;
        try {
          answer = { n, ok: structuredClone(answers[what]?.(args as Record<string, never>) ?? null) };
        } catch (e) {
          answer = { n, error: (e as Error).message };
        }
        setTimeout(() => alveaPhone.onmessage?.({ data: JSON.stringify(answer) }), 5);
      },
    };
    Object.assign(window, { alveaPhone, asked });
  }, phone);
  await page.goto(`${SITE}widget.html`);
  const asked = (what: string) => page.evaluate((what) => (window as unknown as { asked: Array<{ do: string }> }).asked.filter((a) => a.do === what), what);
  return { asked, errors };
}

test('a manga: one more chapter, another one, its state', async ({ page }) => {
  const { asked, errors } = await openSheet(page);
  await expect(page.getByRole('heading', { name: 'One Piece' })).toBeVisible();
  const at = page.getByLabel('Chapitre où j’en suis');
  await expect(at).toHaveValue('1129');
  await page.getByRole('button', { name: 'Un chapitre de plus' }).click();
  await expect(at).toHaveValue('1130');
  await page.getByRole('radio', { name: '1125', exact: true }).click();
  await expect(at).toHaveValue('1125');
  // Typed: written once one is done, not at each key.
  await at.fill('1131');
  await at.press('Enter');
  await expect(page.getByRole('radio', { name: '1131', exact: true })).toBeChecked();
  // Put away while one is typing: kept too.
  await at.fill('1100');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(() => asked('progress')).toEqual([1130, 1125, 1131, 1100].map((n) => ({ do: 'progress', id: 'one', at: n })));
  // Nonsense is not written.
  await at.fill('abc');
  await at.press('Enter');
  await expect(at).toHaveValue('1100');
  await page.getByRole('radio', { name: 'En pause' }).click();
  await expect(page.getByRole('radio', { name: 'En pause' })).toBeChecked();
  expect(await asked('state')).toEqual([{ do: 'state', id: 'one', status: 'paused' }]);
  await page.getByRole('button', { name: 'Fermer' }).click();
  await expect.poll(async () => (await asked('close')).length).toBe(1);
  expect(errors).toEqual([]);
});

test('a film has states, no chapters', async ({ page }) => {
  await openSheet(page, { item: 'dune' });
  await page.getByRole('radio', { name: 'Terminé' }).click();
  await expect(page.getByRole('radio', { name: 'Terminé' })).toBeChecked();
  await expect(page.getByLabel('Chapitre où j’en suis')).toHaveCount(0);
});

test('one that is gone since the widget was drawn says so', async ({ page }) => {
  await openSheet(page, { item: null });
  await expect(page.getByRole('heading', { name: 'Ce n’est plus là' })).toBeVisible();
});

test('adds a manga to the list of the widget, and starts it', async ({ page }) => {
  const { asked, errors } = await openSheet(page, { screen: 'add' });
  await expect(page.getByRole('button', { name: 'À lire' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('radio', { name: 'Manga' })).toBeChecked();
  await page.getByLabel('Titre').fill('vinland');
  await page.getByRole('button', { name: 'Ajouter Vinland Saga' }).click();
  await page.getByRole('button', { name: 'Ajouté' }).click();
  await expect(page.getByRole('heading', { name: 'Vinland Saga' })).toBeVisible();
  await page.getByRole('radio', { name: 'En cours' }).click();
  expect(await asked('add')).toMatchObject([{ space: 'home', type: 'type.media_item', title: 'Vinland Saga', lists: ['reading'], properties: { status: 'wishlist', media_kind: 'manga', ref: 'mal:manga:2', mal_id: 2 } }]);
  // Back to the search, as it was, for the next one.
  await page.getByRole('button', { name: 'Revenir à l’ajout' }).click();
  await expect(page.getByLabel('Titre')).toHaveValue('vinland');
  await page.getByLabel('Dans quelle alvéole').selectOption('Ciné-club');
  await expect(page.getByRole('button', { name: 'Soirées' })).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('chooses what the widget shows, in both themes', async ({ page }) => {
  const { asked } = await openSheet(page, { screen: 'choose' });
  await page.getByRole('radio', { name: 'Mangas' }).click();
  await page.getByRole('radio', { name: 'Perso' }).click();
  await expect(page.getByRole('radio', { name: 'À lire' })).not.toBeChecked();
  await page.getByRole('radio', { name: 'Miel brut' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'miel');
  expect((await asked('choose')).at(-1)).toEqual({ do: 'choose', choice: { from: 'space:home', kind: 'manga', status: 'in_progress', theme: 'miel' } });
});

test('signs in, and warns before losing what is not sent', async ({ page }) => {
  const { asked } = await openSheet(page, { screen: 'home', account: 'none', waiting: 2 });
  await page.getByLabel('Adresse e-mail').fill('moi@exemple.fr');
  await page.getByLabel('Mot de passe').fill('faux');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Adresse ou mot de passe incorrect.');
  await page.getByLabel('Mot de passe').fill('sesame');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByText('Connecté avec moi@exemple.fr.')).toBeVisible();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  expect(await asked('signOut')).toEqual([]);
  await page.getByRole('button', { name: 'Se déconnecter et perdre 2 changements' }).click();
  await expect(page.getByRole('heading', { name: 'Connecte ton compte Alvéa' })).toBeVisible();
});
