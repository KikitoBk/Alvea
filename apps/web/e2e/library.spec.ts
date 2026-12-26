import { expect, test, type Page, type Route } from '@playwright/test';
import { fakeBackend, signIn } from './fake-backend';
import { alveole, dock, enter, goInto, look, only, views, make as create, addTags, isIn } from './nav';

const SVG = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="${color}"/></svg>`;
const picture = (route: Route) => route.fulfill({ contentType: 'image/svg+xml', body: SVG(route.request().url().includes('mqdefault') ? '#822' : '#268') });

/** The public catalogues, answering like the real ones. */
async function catalogues(page: Page) {
  await page.route(/cdn\.cloudflare\.steamstatic\.com|i\.ytimg\.com|covers\.openlibrary\.org|s4\.anilist\.co|static\.tvmaze\.com|image\.tmdb\.org/, picture);
  await page.route('https://www.cheapshark.com/**', (r) => r.fulfill({ json: [{ gameID: '1', steamAppID: '1145360', external: 'Hades', thumb: '' }, { gameID: '2', steamAppID: null, external: 'Hades autre', thumb: '' }] }));
  await page.route('https://graphql.anilist.co/**', (r) => {
    const body = r.request().postDataJSON() as { query: string; variables: { t?: string } };
    if (body.query.includes('externalLinks')) return r.fulfill({ json: { data: { Media: { externalLinks: [{ site: 'Crunchyroll', url: 'https://www.crunchyroll.com/series/frieren', type: 'STREAMING' }, { site: 'Twitter', url: 'https://twitter.com/x', type: 'SOCIAL' }] } } } });
    return r.fulfill({ json: { data: { Page: { media: [{ id: 154587, idMal: 52991, title: { english: 'Frieren', romaji: 'Sousou no Frieren' }, startDate: { year: 2023 }, episodes: 28, coverImage: { large: 'https://s4.anilist.co/f.jpg' }, studios: { nodes: [{ name: 'MADHOUSE' }] }, genres: ['Adventure'] }] } } } });
  });
  await page.route('https://www.youtube.com/oembed**', (r) => r.fulfill({ json: { title: 'Comment marche un moteur ionique', author_name: 'Une chaîne' } }));
  await page.route('https://www.wikidata.org/**', (r) => r.fulfill({ json: { query: { search: [] }, entities: {} } }));
}

async function makeLibrary(page: Page) {
  await page.goto('/?ensemble');
  await expect(page.getByTestId('graph-node').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('nouvelle alvéole');
  await page.getByRole('option', { name: 'Nouvelle alvéole' }).click();
  await page.getByPlaceholder('Nom de l’alvéole').fill('Loisirs');
  await page.getByRole('button', { name: 'Créer l’alvéole' }).click();
  await look(page, 'Galerie');
  await expect(page.getByTestId('gallery-view')).toBeVisible();
}
const plus = async (page: Page) => {
  await create(page, 'Jeu');
};

test('a game and an anime are found, put in an alvéole, and followed', async ({ page }) => {
  await catalogues(page);
  await makeLibrary(page);
  await plus(page);
  const dialog = page.getByRole('dialog', { name: 'Ajouter un jeu, un film, un lien…' });
  await expect(dialog.getByRole('radio', { name: 'Jeu' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: /^Va dans/ }).click();
  const into = page.getByRole('dialog', { name: 'Où l’ajouter' });
  await into.getByRole('button', { name: 'Nouvelle alvéole' }).click();
  await into.getByLabel('Nom de la nouvelle alvéole').fill('Pour les vacances');
  await page.keyboard.press('Enter');
  await expect(into.getByRole('button', { name: 'Pour les vacances' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: 'Va dans Loisirs, Pour les vacances : changer' })).toBeVisible();
  await dialog.getByLabel('Titre ou adresse').fill('hades');
  await dialog.getByRole('button', { name: 'Ajouter Hades', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Ajouté' })).toBeVisible();

  await dialog.getByRole('radio', { name: 'Anime' }).click();
  await dialog.getByLabel('Titre ou adresse').fill('frieren');
  await dialog.getByRole('button', { name: 'Ajouter Frieren', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Ajouté' })).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.getByTestId('poster')).toHaveCount(2);
  await only(page, 'Animes');
  await expect(page.getByTestId('poster')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: /À découvrir/ })).toBeVisible();
  await page.getByTestId('poster').click();

  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('where-to-watch').getByRole('link', { name: /Crunchyroll/ })).toHaveAttribute('href', 'https://www.crunchyroll.com/series/frieren');
  await panel.getByRole('button', { name: 'Un épisode de plus' }).click();
  await expect(panel.getByTestId('media-work')).toContainText('épisode 1 sur 28');
  await expect(page.getByRole('heading', { name: /En cours/ })).toBeVisible();

  // The alvéole made on the way holds both, and is looked at in the same way.
  await dock(page).getByRole('button', { name: 'Loisirs', exact: true }).click();
  await look(page, 'Alvéoles');
  await alveole(page, 'Pour les vacances').click();
  await look(page, 'Galerie');
  await expect(page.getByTestId('poster')).toHaveCount(2);
  await page.getByTestId('poster').filter({ hasText: 'Frieren' }).click();
  await panel.getByRole('button', { name: /^Dans .* et 1 autre : changer d’alvéole$/ }).click();
  await page.getByRole('dialog', { name: 'Où c’est rangé' }).getByRole('button', { name: 'Retirer de Pour les vacances' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('poster')).toHaveCount(1);

  // Added again: the same object.
  await plus(page);
  await dialog.getByRole('radio', { name: 'Jeu' }).click();
  await dialog.getByLabel('Titre ou adresse').fill('hades');
  await dialog.getByRole('button', { name: 'Ajouter Hades', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Déjà là' })).toBeVisible();
});

test('videos and links come from a pasted or shared address, with alvéoles and tags', async ({ page }) => {
  await catalogues(page);
  await makeLibrary(page);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'https://youtu.be/dQw4w9WgXcQ?si=abc');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const dialog = page.getByRole('dialog', { name: 'Ajouter un jeu, un film, un lien…' });
  await expect(dialog.getByLabel('Titre', { exact: true })).toHaveValue('Comment marche un moteur ionique');
  await addTags(dialog, 'espace', 'moteurs');
  await dialog.getByRole('button', { name: 'Ajouter la vidéo' }).click();
  const panel = page.getByTestId('context-panel');
  await expect(panel.getByTestId('video')).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Tags' })).toContainText('#espace');
  await expect(panel.getByRole('group', { name: 'Tags' })).toContainText('#moteurs');
  // Two alvéoles, straight from the panel.
  await panel.getByRole('button', { name: /changer d’alvéole$/ }).click();
  const where = page.getByRole('dialog', { name: 'Où c’est rangé' });
  for (const name of ['Espace', 'À montrer à Papa']) {
    await where.getByRole('combobox').fill(name);
    await page.keyboard.press('Enter');
    await expect(where.getByRole('option', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
  }
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: 'Marquer comme vue' }).click();
  await expect(page.getByRole('heading', { name: /Vue/ })).toBeVisible();

  // Shared from the phone: title and address come in one text.
  await page.goto('/?partage&title=Doc%20Godot&text=Doc%20Godot%20https%3A%2F%2Fdocs.godotengine.org%2Ffr%2F%3Futm_source%3Dx');
  await expect(dialog.getByLabel('Titre', { exact: true })).toHaveValue('Doc Godot');
  expect(new URL(page.url()).search).toBe('');
  await dialog.getByRole('checkbox', { name: 'Lien important' }).check();
  await dialog.getByRole('button', { name: /^Va dans/ }).click();
  await page.getByRole('group', { name: 'Alvéoles' }).getByRole('button', { name: 'Loisirs', exact: true }).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Ajouter le lien' }).click();
  await expect(panel.getByRole('link', { name: 'Ouvrir le lien' })).toHaveAttribute('href', /docs\.godotengine\.org/);
  // Opened by the share, the app is at its Home.
  await dock(page).getByRole('button', { name: 'Personnel', exact: true }).click();
  await alveole(page, 'Loisirs').click();
  await look(page, 'Liste');
  await only(page, 'Liens');
  await expect(page.getByTestId('list-row')).toHaveCount(1);
});

test('Steam brings games, hours and achievements, and MyAnimeList goes both ways', async ({ page }) => {
  await catalogues(page);
  await fakeBackend(page);
  const asked: Array<Record<string, unknown>> = [];
  let watched = 3;
  let key = false;
  let open = false;
  let bought = false;
  await page.route('https://supabase.test/functions/v1/alvea', (route) => {
    const ask = route.request().postDataJSON() as { service: string; path?: string; method?: string; body?: Record<string, string> };
    asked.push(ask);
    const reply = (json: unknown) => route.fulfill({ json });
    if (ask.service === 'status') return reply({ tmdb: false, steam: key, steam_search: true, igdb: false, mal: 'client-public' });
    if (ask.service === 'steam') {
      if (ask.path === 'resolve') return reply({ response: { steamid: '76561197960435530', success: 1 } });
      if (ask.path === 'player') return reply({ response: { players: [{ personaname: 'Kikito' }] } });
      if (ask.path === 'games' && !open) return reply({ response: {} });
      if (ask.path === 'games') return reply({ response: { games: [{ appid: 1145360, name: 'Hades', playtime_forever: 2910, playtime_2weeks: 60 }, { appid: 504230, name: 'Celeste', playtime_forever: 0 }, ...(bought ? [{ appid: 2379780, name: 'Balatro', playtime_forever: 600 }] : [])] } });
      return reply({ achievements: [{ appid: 1145360, done: 31, total: 49 }] });
    }
    if (ask.path === 'token') return reply({ access_token: 'a', refresh_token: 'r', expires_in: 2_678_400 });
    if (ask.path === 'users/@me') return reply({ name: 'kiki' });
    if (ask.path === 'users/@me/animelist') return reply({ data: [{ node: { id: 52991, title: 'Frieren', num_episodes: 28 }, list_status: { status: 'watching', score: 7, num_episodes_watched: watched } }], paging: {} });
    if (ask.method === 'PATCH') {
      watched = Number(ask.body!.num_watched_episodes);
      return reply({});
    }
    return reply({ data: [], paging: {} });
  });
  // Steam's own page: refused once, then accepted.
  let accepts = false;
  await page.route('https://steamcommunity.com/openid/login**', (route) => {
    const back = new URL(new URL(route.request().url()).searchParams.get('openid.return_to')!);
    back.searchParams.set('openid.mode', accepts ? 'id_res' : 'cancel');
    if (accepts) back.searchParams.set('openid.claimed_id', 'https://steamcommunity.com/openid/id/76561197960435530');
    return route.fulfill({ status: 302, headers: { location: back.href } });
  });
  await page.route('https://myanimelist.net/v1/oauth2/authorize**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    return route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?code=le-code&state=${q.get('state')}` } });
  });

  await page.goto('/?ensemble');
  await signIn(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/Chercher/).fill('relier steam');
  await page.getByRole('option', { name: /Relier Steam/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Comptes reliés' });
  const steam = dialog.getByTestId('account-steam');
  // Without its key, the app says how to give it one.
  await expect(steam.getByRole('link', { name: 'ajoute un secret' })).toHaveAttribute('href', /supabase\.com\/dashboard\/project\/_\/functions\/secrets/);
  await steam.getByRole('button', { name: 'C’est fait' }).click();
  await expect(steam.getByRole('status')).toContainText('Pas encore de clé');
  key = true;
  await steam.getByRole('button', { name: 'C’est fait' }).click();

  await steam.getByLabel('Alvéole', { exact: true }).selectOption({ label: 'Personnel' });
  await steam.getByRole('button', { name: 'Se connecter avec Steam' }).click();
  await expect(steam.getByRole('alert')).toContainText('n’a pas confirmé');
  accepts = true;
  await steam.getByRole('button', { name: 'Se connecter avec Steam' }).click();
  await expect(steam).toContainText('Kikito dans Personnel');
  expect(new URL(page.url()).search).toBe('');
  // One came back where one was.
  await expect(views(page).getByRole('button', { name: 'Alvéoles', exact: true })).toBeVisible();
  // A profile that keeps its games to itself: where to change that, then again.
  await expect(steam.getByRole('link', { name: /Confidentialité/ })).toHaveAttribute('href', 'https://steamcommunity.com/my/edit/settings');
  open = true;
  await steam.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(steam).toContainText(', à jour'); // the games are here, and not only the button
  await expect(steam.getByRole('alert')).toHaveCount(0);
  // Which alvéole: what is here goes in at once, or back out, and what comes next follows.
  await expect(steam.getByLabel('Alvéole', { exact: true })).toHaveCount(0);
  const places = steam.getByRole('group', { name: 'Alvéoles des jeux' });
  const readings = places.getByRole('button', { name: 'Lectures' });
  await readings.click();
  await expect(page.getByTestId('act-toast')).toContainText('1 jeu de plus dans cette alvéole');
  await expect(readings).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('act-toast').getByRole('button', { name: 'Annuler' }).click();
  await expect(readings).toHaveAttribute('aria-pressed', 'false');
  await places.getByRole('button', { name: 'Jeux vidéo' }).click();
  await places.getByRole('button', { name: 'Nouvelle alvéole' }).click();
  await places.getByLabel('Nom de la nouvelle alvéole').fill('À trier');
  await page.keyboard.press('Enter');
  const sort = places.getByRole('button', { name: 'À trier' });
  await expect(sort).toHaveAttribute('aria-pressed', 'true');
  await sort.click();
  await expect(page.getByTestId('act-toast')).toContainText('1 jeu de moins dans cette alvéole');
  bought = true;
  // The address of a profile does as well.
  await steam.getByRole('button', { name: 'Déconnecter' }).click();
  await steam.getByRole('button', { name: 'ou avec l’adresse de ton profil' }).click();
  await steam.getByLabel('Profil Steam').fill('https://steamcommunity.com/id/kikito');
  await steam.getByRole('button', { name: 'Relier' }).click();
  await expect(steam).toContainText('à jour');
  await expect(dialog.getByTestId('account-tmdb')).toContainText('Pas encore activé');

  await dialog.getByRole('button', { name: 'Se connecter avec MyAnimeList' }).click();
  await expect(dialog.getByTestId('account-mal')).toContainText('kiki');
  await expect(dialog.getByTestId('account-mal')).toContainText('à jour');
  await expect(dialog.getByTestId('account-mal').getByRole('group', { name: 'Alvéoles des mangas' })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  await page.keyboard.press('Escape');

  await enter(page, 'Personnel');
  await look(page, 'Galerie');
  await expect(page.getByTestId('poster')).toHaveCount(5); // with the page and the task that were there; Celeste was never played
  await expect(page.getByTestId('poster').filter({ hasText: 'Hades' })).toContainText('49 h, 31 sur 49 succès');

  await page.getByTestId('poster').filter({ hasText: 'Frieren' }).click();
  await page.getByRole('button', { name: 'Un épisode de plus' }).click();
  await expect.poll(() => watched, { timeout: 15_000 }).toBe(4);
  // Only what changed: the 7/10 given there is not rounded to 8.
  expect(asked.find((a) => a.method === 'PATCH')).toMatchObject({ path: 'anime/52991/my_list_status', token: 'a', body: { num_watched_episodes: '4' } });
  expect((asked.find((a) => a.method === 'PATCH')!.body as object)).not.toHaveProperty('score');

  // The game bought since went in the alvéole by itself; the anime did not.
  await goInto(page, 'Personnel');
  await alveole(page, 'Jeux vidéo').click();
  await expect(page.getByRole('heading', { name: 'Jeux vidéo', level: 1 })).toBeAttached();
  await look(page, 'Galerie');
  await expect(page.getByTestId('poster')).toHaveCount(2);
  await expect(page.getByTestId('poster').filter({ hasText: 'Balatro' })).toBeVisible();
});
