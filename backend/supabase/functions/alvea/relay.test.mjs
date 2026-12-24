// The relay against fake services: node --test (Node 22 reads the TypeScript as is).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle, seal } from './index.ts';

const KEYS = { SUPABASE_URL: 'https://sb', SUPABASE_ANON_KEY: 'anon', TMDB_KEY: 'k'.repeat(32), STEAM_KEY: 'steamkey', IGDB_CLIENT_ID: 'i', IGDB_CLIENT_SECRET: 's', MAL_CLIENT_ID: 'mal', GOOGLE_CLIENT_ID: 'goo', GOOGLE_CLIENT_SECRET: 'gsecret' };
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
  assert.deepEqual(on.body, { tmdb: true, steam: true, steam_search: true, igdb: true, mal: 'mal', google: 'goo', push: false });
  // Google wants both.
  assert.equal((await ask({ service: 'status' }, { keys: { ...KEYS, GOOGLE_CLIENT_SECRET: undefined } })).body.google, null);
  const off = await ask({ service: 'status' }, { keys: { SUPABASE_URL: 'https://sb' } });
  assert.deepEqual(off.body, { tmdb: false, steam: false, steam_search: true, igdb: false, mal: null, google: null, push: false });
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
    { service: 'google', path: 'calendars/primary/events' },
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

test('Google: signs in, then stays signed in, with a secret nobody sees', async () => {
  const t = await ask({ service: 'google', path: 'token', body: { code: 'c', code_verifier: 'v', redirect_uri: 'https://a', client_secret: 'autre' } });
  assert.equal(t.calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(t.calls[0].body, 'grant_type=authorization_code&code=c&code_verifier=v&redirect_uri=https%3A%2F%2Fa&client_id=goo&client_secret=gsecret');
  const r = await ask({ service: 'google', path: 'token', body: { grant_type: 'refresh_token', refresh_token: 'r' } });
  assert.equal(r.calls[0].body, 'grant_type=refresh_token&refresh_token=r&client_id=goo&client_secret=gsecret');
  assert.equal((await ask({ service: 'google', path: 'token' }, { keys: { SUPABASE_URL: 'https://sb' } })).status, 501);
});

test('Steam: a release date needs no key, and only a game number', async () => {
  const r = await ask({ service: 'steam', path: 'release', query: { appid: 1245620 } }, { keys: { SUPABASE_URL: 'https://sb' } });
  assert.equal(r.status, 200);
  assert.equal(new URL(r.calls[0].url).searchParams.get('appids'), '1245620');
  assert.equal((await ask({ service: 'steam', path: 'release', query: { appid: '1,2' } })).status, 400);
});

// ---------------------------------------------------------------------------
// Notifications with the app closed (decision 0032)

const b64 = (b) => Buffer.from(b).toString('base64url');
const bytes = (s) => new Uint8Array(Buffer.from(s, 'base64url'));

test('a notification is sealed exactly as the standard’s own example (RFC 8291, appendix A)', async () => {
  const pub = bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', ext: true };
  const { d: _d, ...open } = jwk;
  const alg = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = { privateKey: await crypto.subtle.importKey('jwk', jwk, alg, true, ['deriveBits']), publicKey: await crypto.subtle.importKey('jwk', open, alg, true, []) };
  const out = await seal(new TextEncoder().encode('When I grow up, I want to be a watermelon'), 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', pair, bytes('DGv6ra1nlYgDCS1FRnbzlw'));
  assert.equal(b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

/** A browser: the pair it subscribes with, and how it opens what it receives. */
async function browser() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salt, secret, info, size) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), size * 8));
  const say = (s) => new TextEncoder().encode(s);
  return {
    p256dh: b64(pub),
    auth: b64(auth),
    async open(body) {
      const salt = body.slice(0, 16);
      const sender = body.slice(21, 86);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', sender, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256));
      const secret = await hkdf(auth, shared, Buffer.concat([say('WebPush: info\0'), pub, sender]), 32);
      const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, say('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
      const clear = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(salt, secret, say('Content-Encoding: nonce\0'), 12) }, key, body.slice(86)));
      assert.equal(clear.at(-1), 2);
      return JSON.parse(new TextDecoder().decode(clear.slice(0, -1)));
    },
  };
}

test('what is due reaches each browser, signed, and those that are gone are forgotten', async () => {
  const [phone, old] = [await browser(), await browser()];
  let vapid = null;
  const received = [];
  const gone = [];
  const auths = [];
  let busy = 1;
  const get = async (url, init = {}) => {
    const name = String(url).split('/rpc/')[1];
    if (String(url).startsWith('https://sb/auth')) return new Response('{}');
    if (name) auths.push([init.headers.apikey, init.headers.Authorization]);
    const args = name ? JSON.parse(init.body) : null;
    if (name === 'push_server') return Response.json((vapid ??= args.fresh));
    if (name === 'push_gone') return gone.push(...args.endpoints), new Response(null, { status: 204 });
    if (name === 'push_take') {
      if (args.token !== 'jeton') return Response.json({ message: 'wrong_token' }, { status: 400 });
      const n = { id: 'r1', object_id: 'o1', kind: 'reminder', title: 'Réunion', body: 'à 14:00', at: '2026-12-22T13:00:00Z' };
      return Response.json({ vapid, notices: [{ ...n, ...phone, endpoint: 'https://fcm.googleapis.com/fcm/send/1' }, { ...n, ...old, endpoint: 'https://web.push.apple.com/2' }, { ...n, ...old, endpoint: 'https://interne.local/3' }] });
    }
    if (String(url).includes('apple')) return new Response('', { status: 410 });
    // The push service is busy once: it is asked again.
    if (busy-- > 0) return new Response('', { status: 503 });
    received.push({ url: String(url), headers: init.headers, body: new Uint8Array(init.body) });
    return new Response('', { status: 201 });
  };
  const env = (n) => ({ SUPABASE_URL: 'https://sb', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' })[n];
  const call = (body) => handle(new Request('https://relay', { method: 'POST', body: JSON.stringify(body) }), env, get);

  const { key } = await (await call({ service: 'push', path: 'key' })).json();
  assert.equal(bytes(key).length, 65);
  assert.equal((await (await call({ service: 'push', path: 'key' })).json()).key, key, 'the key never changes');

  assert.equal((await call({ service: 'push', path: 'send', token: 'autre' })).status, 403);
  assert.deepEqual(await (await call({ service: 'push', path: 'send', token: 'jeton' })).json(), { sent: 1 });
  assert.deepEqual(await phone.open(received[0].body), { id: 'r1', objectId: 'o1', kind: 'reminder', title: 'Réunion', body: 'à 14:00', at: '2026-12-22T13:00:00Z' });
  assert.deepEqual(gone.sort(), ['https://interne.local/3', 'https://web.push.apple.com/2']);

  const [, t, k] = received[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(k, key);
  const [head, claims, signature] = t.split('.');
  const verify = await crypto.subtle.importKey('raw', bytes(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verify, bytes(signature), new TextEncoder().encode(`${head}.${claims}`)));
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://fcm.googleapis.com');
  // A key of the new kind is not a session.
  assert.ok(auths.every(([apikey, authorization]) => apikey === 'sb_secret_x' && authorization === undefined));
});

test('without the project’s key, notifications are simply off', async () => {
  assert.equal((await ask({ service: 'status' })).body.push, false);
  assert.equal((await ask({ service: 'status' }, { keys: { ...KEYS, SUPABASE_SERVICE_ROLE_KEY: 'eyJ' } })).body.push, true);
});
