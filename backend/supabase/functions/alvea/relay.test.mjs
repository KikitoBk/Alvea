// The relay against fake services: node --test (Node 22 reads the TypeScript as is).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle } from './index.ts';

const KEYS = { SUPABASE_URL: 'https://sb', SUPABASE_ANON_KEY: 'anon', TMDB_KEY: 'k'.repeat(32), STEAM_KEY: 'steamkey', IGDB_CLIENT_ID: 'i', IGDB_CLIENT_SECRET: 's', MAL_CLIENT_ID: 'mal' };
async function ask(body, { keys = KEYS, signedIn = true, answer = () => ({}) } = {}) {
  const calls = [];
  const get = async (url, init = {}) => {
    if (String(url).startsWith('https://sb/auth')) return new Response('{}', { status: signedIn ? 200 : 401 });
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body == null ? null : String(init.body), headers: init.headers ?? {} });
    return new Response(JSON.stringify(answer(String(url))));
  };
  const res = await handle(new Request('https://relay', { method: 'POST', headers: { authorization: 'Bearer u' }, body: JSON.stringify(body) }), (n) => keys[n], get);
  return { status: res.status, body: await res.json(), calls };
}

test('only signed-in people', async () => {
  const r = await ask({ service: 'tmdb', path: 'search/movie' }, { signedIn: false });
  assert.equal(r.status, 401);
  assert.equal(r.calls.length, 0);
});

test('says which services are on, never their keys', async () => {
  const on = await ask({ service: 'status' });
  assert.deepEqual(on.body, { tmdb: true, steam: true, steam_search: true, igdb: true, mal: 'mal' });
  const off = await ask({ service: 'status' }, { keys: { SUPABASE_URL: 'https://sb' } });
  assert.deepEqual(off.body, { tmdb: false, steam: false, steam_search: true, igdb: false, mal: null });
  assert.equal((await ask({ service: 'tmdb', path: 'search/movie' }, { keys: { SUPABASE_URL: 'https://sb' } })).status, 501);
});

test('only the calls Alvéa makes', async () => {
  for (const bad of [
    { service: 'tmdb', path: 'account/1/lists' },
    { service: 'tmdb', path: '../4/list/1' },
    { service: 'tmdb', path: 'movie/1', method: 'DELETE' },
    { service: 'mal', path: 'users/@me' },
    { service: 'mal', path: 'anime/1', token: 't' },
    { service: 'steam', path: 'games', query: { steamid: '1&key=x' } },
    { service: 'autre', path: 'https://exemple.fr' },
  ]) {
    const r = await ask(bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.calls.length, 0);
  }
});

test('TMDB: the key is added here, whatever the caller sends', async () => {
  const r = await ask({ service: 'tmdb', path: 'search/movie', query: { query: 'Dune & co', api_key: 'autre' } });
  const url = new URL(r.calls[0].url);
  assert.equal(url.searchParams.get('api_key'), KEYS.TMDB_KEY);
  assert.equal(url.searchParams.get('query'), 'Dune & co');
  assert.equal(url.searchParams.get('language'), 'fr-FR');
});

test('IGDB: a search cannot carry another query', async () => {
  const r = await ask({ service: 'igdb', query: { term: 'a"; fields *; where id=1' } }, { answer: (u) => (u.includes('twitch') ? { access_token: 't', expires_in: 5000 } : []) });
  assert.match(r.calls.at(-1).body, /^search "a {3}fields \*  where id=1"; fields name/);
});

test('Steam: counts achievements, none when the game has none', async () => {
  const r = await ask({ service: 'steam', path: 'achievements', query: { steamid: '76561197960435530', appids: [1, 2] } }, { answer: (u) => (u.includes('appid=1&') ? { playerstats: { achievements: [{ achieved: 1 }, { achieved: 0 }] } } : { playerstats: { success: false } }) });
  assert.deepEqual(r.body.achievements, [{ appid: 1, done: 1, total: 2 }, { appid: 2, done: 0, total: 0 }]);
});

test('MyAnimeList: signs in and updates with the person’s token', async () => {
  const t = await ask({ service: 'mal', path: 'token', body: { code: 'c', code_verifier: 'v', redirect_uri: 'https://a' } });
  assert.equal(t.calls[0].body, 'grant_type=authorization_code&code=c&code_verifier=v&redirect_uri=https%3A%2F%2Fa&client_id=mal');
  const u = await ask({ service: 'mal', path: 'anime/1/my_list_status', method: 'PATCH', token: 'moi', body: { status: 'completed' } });
  assert.deepEqual([u.calls[0].method, u.calls[0].body, u.calls[0].headers.Authorization], ['PATCH', 'status=completed', 'Bearer moi']);
});

test('Steam: a release date needs no key, and only a game number', async () => {
  const r = await ask({ service: 'steam', path: 'release', query: { appid: 1245620 } }, { keys: { SUPABASE_URL: 'https://sb' } });
  assert.equal(r.status, 200);
  assert.equal(new URL(r.calls[0].url).searchParams.get('appids'), '1245620');
  assert.equal((await ask({ service: 'steam', path: 'release', query: { appid: '1,2' } })).status, 400);
});
