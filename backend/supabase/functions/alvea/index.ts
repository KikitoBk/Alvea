/**
 * Alvéa's relay (decision 0019): the services that do not answer a website
 * directly, or ask for a key that must not be public. One file with no
 * dependency, so it can be pasted into Supabase's editor.
 *
 * Only signed-in people, only the calls listed here, and only with the keys
 * given as function secrets. A service without its key is simply off.
 *
 * It also sends the notifications of closed apps (decision 0032), woken by the
 * database when something is due. That part needs no secret of ours.
 *
 * Secrets, all optional: TMDB_KEY, STEAM_KEY, IGDB_CLIENT_ID,
 * IGDB_CLIENT_SECRET, MAL_CLIENT_ID, MAL_CLIENT_SECRET, GOOGLE_CLIENT_ID,
 * GOOGLE_CLIENT_SECRET.
 */

export type Env = (name: string) => string | undefined;
type Fetch = typeof fetch;
interface Ask {
  service?: string;
  method?: string;
  path?: string;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  /** The person's own MyAnimeList token, kept on their device only. For « push/send »: the database's. */
  token?: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const no = (error: string, status: number) => json({ error }, status);

const TMDB_READ = [
  /^search\/(movie|tv)$/,
  /^(movie|tv)\/\d+$/,
  /^(movie|tv)\/\d+\/watch\/providers$/,
  /^authentication\/token\/new$/,
  /^account$/,
  /^account\/\d+\/(watchlist|rated)\/(movies|tv)$/,
];
const TMDB_WRITE = [/^authentication\/session\/new$/, /^account\/\d+\/watchlist$/, /^(movie|tv)\/\d+\/rating$/];
const MAL_READ = [/^users\/@me$/, /^users\/@me\/(animelist|mangalist)$/];
const MAL_WRITE = [/^(anime|manga)\/\d+\/my_list_status$/];
const allowed = (list: RegExp[], path: string) => list.some((r) => r.test(path));

const params = (values: Record<string, unknown> = {}) => {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out.set(k, String(v));
  return out;
};

/** Passes an answer on: its status and its body, none of its headers. */
async function pass(res: Response): Promise<Response> {
  const text = await res.text();
  try {
    return json(text ? JSON.parse(text) : {}, res.status);
  } catch {
    return no('Réponse illisible du service', 502);
  }
}

let igdbToken: { value: string; until: number } | null = null;
async function igdb(id: string, secret: string, body: string, get: Fetch): Promise<Response> {
  if (!igdbToken || igdbToken.until < Date.now()) {
    const res = await get('https://id.twitch.tv/oauth2/token', { method: 'POST', body: params({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }) });
    if (!res.ok) return no('Twitch refuse la clé IGDB', 502);
    const t = (await res.json()) as { access_token: string; expires_in: number };
    igdbToken = { value: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 };
  }
  return pass(await get('https://api.igdb.com/v4/games', { method: 'POST', headers: { 'Client-ID': id, Authorization: `Bearer ${igdbToken.value}`, 'Content-Type': 'text/plain' }, body }));
}

async function steam(ask: Ask, key: string | undefined, get: Fetch): Promise<Response> {
  const q = ask.query ?? {};
  if (ask.path === 'search') return pass(await get(`https://store.steampowered.com/api/storesearch/?${params({ term: String(q.term ?? '').slice(0, 100), l: 'french', cc: 'FR' })}`));
  if (ask.path === 'release') {
    const appid = Number(q.appid);
    if (!Number.isInteger(appid) || appid <= 0) return no('Jeu inconnu', 400);
    return pass(await get(`https://store.steampowered.com/api/appdetails?${params({ appids: appid, filters: 'release_date', l: 'english' })}`));
  }
  if (!key) return no('Steam n’est pas activé', 501);
  const api = (path: string, values: Record<string, unknown>) => get(`https://api.steampowered.com/${path}/?${params({ ...values, key, format: 'json' })}`);
  if (ask.path === 'resolve') return pass(await api('ISteamUser/ResolveVanityURL/v1', { vanityurl: String(q.vanity ?? '') }));
  const steamid = String(q.steamid ?? '');
  if (!/^7656\d{13}$/.test(steamid)) return no('Compte Steam inconnu', 400);
  if (ask.path === 'player') return pass(await api('ISteamUser/GetPlayerSummaries/v2', { steamids: steamid }));
  if (ask.path === 'games') return pass(await api('IPlayerService/GetOwnedGames/v1', { steamid, include_appinfo: 1, include_played_free_games: 1 }));
  if (ask.path === 'achievements') {
    const ids = (Array.isArray(q.appids) ? q.appids : []).map(Number).filter(Number.isInteger).slice(0, 20);
    const all = await Promise.all(
      ids.map(async (appid) => {
        // A game without achievements answers with an error: it has none.
        const res = await api('ISteamUserStats/GetPlayerAchievements/v1', { steamid, appid });
        const body = (await res.json().catch(() => null)) as { playerstats?: { achievements?: Array<{ achieved: number }> } } | null;
        const list = body?.playerstats?.achievements ?? [];
        return { appid, done: list.filter((a) => a.achieved === 1).length, total: list.length };
      }),
    );
    return json({ achievements: all });
  }
  return no('Demande inconnue', 400);
}

// ---------------------------------------------------------------------------
// Notifications: Web Push (RFC 8030), sealed for one browser (RFC 8291) and
// signed (RFC 8292). Nobody on the way, the push service included, reads them.

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const toB64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, size: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, size * 8));
}

/** `own` and `salt` are only given by the test that follows the standard's example. */
export async function seal(message: Bytes, p256dh: string, auth: string, own?: CryptoKeyPair, salt: Bytes = crypto.getRandomValues(new Uint8Array(16))): Promise<Bytes> {
  const theirs = fromB64(p256dh);
  const pair = own ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const reader = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: reader }, pair.privateKey, 256));
  const secret = await hkdf(fromB64(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(message, new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

/** Who sends, for the push service: valid twelve hours, for that service only. */
async function sign(vapid: JsonWebKey, endpoint: string, subject: string): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: vapid.x, y: vapid.y, d: vapid.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const text = `${toB64(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${toB64(utf8(JSON.stringify(claims)))}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(text)));
  return `vapid t=${text}.${toB64(signature)}, k=${publicOf(vapid)}`;
}
const publicOf = (vapid: JsonWebKey) => toB64(join(new Uint8Array([4]), fromB64(vapid.x!), fromB64(vapid.y!)));

/** The project's own key, which Supabase gives its functions. Two generations of them exist. */
function serverKey(env: Env): string | undefined {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return key;
  } catch {
    // The older one, then.
  }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}
async function database<T>(name: string, args: Record<string, unknown>, env: Env, get: Fetch): Promise<T> {
  const key = serverKey(env) ?? '';
  const res = await get(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    // Only the older key is also a session.
    headers: { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('ey') ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name}: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** The public half of the key browsers subscribe with. The pair is made on first use. */
async function pushKey(env: Env, get: Fetch): Promise<Response> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const { x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const kept = await database<string>('push_server', { url: env('SUPABASE_URL'), fresh: JSON.stringify({ x, y, d }) }, env, get);
  return json({ key: publicOf(JSON.parse(kept) as JsonWebKey) });
}

interface Due {
  id: string;
  object_id: string | null;
  kind: string;
  title: string;
  body: string;
  at: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
const PUSH_SERVICE = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;

/** Sends what is due. The database hands each thing out once, and only to who knows its token. */
async function pushSend(token: string, env: Env, get: Fetch): Promise<Response> {
  let work: { vapid: string | null; notices: Due[] };
  try {
    work = await database('push_take', { token }, env, get);
  } catch (e) {
    return /wrong_token/.test(String(e)) ? no('Demande inconnue', 403) : no('Base injoignable', 502);
  }
  if (!work.vapid) return json({ sent: 0 });
  const vapid = JSON.parse(work.vapid) as JsonWebKey;
  const gone = new Set<string>();
  let sent = 0;
  const one = async (n: Due) => {
    if (!PUSH_SERVICE.test(n.endpoint)) return void gone.add(n.endpoint);
    const message = utf8(JSON.stringify({ id: n.id, objectId: n.object_id, kind: n.kind, title: n.title, body: n.body, at: n.at }));
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, attempt * 1000));
      const res = await get(n.endpoint, {
        method: 'POST',
        headers: { Authorization: await sign(vapid, n.endpoint, env('SUPABASE_URL')!), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '7200', Urgency: 'high' },
        body: await seal(message, n.p256dh, n.auth),
      }).catch(() => null);
      if (res?.ok) return void sent++;
      if (res && (res.status === 404 || res.status === 410)) return void gone.add(n.endpoint);
      if (res && res.status < 500 && res.status !== 429) return console.error('push refused', res.status, (await res.text()).slice(0, 200));
    }
  };
  // One browser that cannot be reached does not keep the others waiting.
  await Promise.all(work.notices.map((n) => one(n).catch((e) => console.error('push failed', e))));
  if (gone.size > 0) await database('push_gone', { endpoints: [...gone] }, env, get);
  return json({ sent });
}

export async function handle(req: Request, env: Env, get: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return no('POST seulement', 405);

  let ask: Ask;
  try {
    ask = (await req.json()) as Ask;
  } catch {
    return no('Demande illisible', 400);
  }
  // The database, not a person: it has a token of its own.
  if (ask.service === 'push' && ask.path === 'send') return pushSend(String(ask.token ?? ''), env, get);

  // Checked here whatever the function's own settings say.
  const authorization = req.headers.get('authorization') ?? '';
  const who = await get(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: authorization, apikey: req.headers.get('apikey') ?? env('SUPABASE_ANON_KEY') ?? '' } });
  if (!who.ok) return no('Connecte-toi à Alvéa', 401);

  const path = String(ask.path ?? '');
  const write = ask.method === 'POST' || ask.method === 'PATCH' || ask.method === 'DELETE';

  switch (ask.service) {
    case 'status':
      return json({
        tmdb: Boolean(env('TMDB_KEY')),
        steam: Boolean(env('STEAM_KEY')),
        steam_search: true,
        igdb: Boolean(env('IGDB_CLIENT_ID') && env('IGDB_CLIENT_SECRET')),
        // Public by design: it names the app on MyAnimeList's consent page.
        mal: env('MAL_CLIENT_ID') ?? null,
        // The same for Google, which wants its secret too.
        google: (env('GOOGLE_CLIENT_SECRET') && env('GOOGLE_CLIENT_ID')?.trim()) || null,
        push: Boolean(serverKey(env)),
      });

    case 'push':
      return path === 'key' ? pushKey(env, get) : no('Demande inconnue', 400);

    case 'tmdb': {
      const key = env('TMDB_KEY');
      if (!key) return no('TMDB n’est pas activé', 501);
      if (!allowed(write ? TMDB_WRITE : TMDB_READ, path)) return no('Demande inconnue', 400);
      // Either of TMDB's two keys works: the short one, or the long read token.
      const long = key.length > 40;
      const query = params({ language: 'fr-FR', ...ask.query, ...(long ? {} : { api_key: key }) });
      return pass(
        await get(`https://api.themoviedb.org/3/${path}?${query}`, {
          method: write ? ask.method : 'GET',
          headers: { 'Content-Type': 'application/json', ...(long ? { Authorization: `Bearer ${key}` } : {}) },
          ...(write && ask.body ? { body: JSON.stringify(ask.body) } : {}),
        }),
      );
    }

    case 'igdb': {
      const id = env('IGDB_CLIENT_ID');
      const secret = env('IGDB_CLIENT_SECRET');
      if (!id || !secret) return no('IGDB n’est pas activé', 501);
      const term = String(ask.query?.term ?? '').replace(/["\\;]/g, ' ').slice(0, 100);
      return igdb(id, secret, `search "${term}"; fields name,url,first_release_date,cover.image_id,genres.name,external_games.uid,external_games.external_game_source,involved_companies.developer,involved_companies.company.name; limit 20;`, get);
    }

    case 'steam':
      return steam(ask, env('STEAM_KEY'), get);

    case 'mal': {
      const id = env('MAL_CLIENT_ID');
      if (!id) return no('MyAnimeList n’est pas activé', 501);
      if (path === 'token') {
        const b = ask.body ?? {};
        const secret = env('MAL_CLIENT_SECRET');
        const form =
          b.grant_type === 'refresh_token'
            ? { grant_type: 'refresh_token', refresh_token: b.refresh_token }
            : { grant_type: 'authorization_code', code: b.code, code_verifier: b.code_verifier, redirect_uri: b.redirect_uri };
        return pass(await get('https://myanimelist.net/v1/oauth2/token', { method: 'POST', body: params({ ...form, client_id: id, ...(secret ? { client_secret: secret } : {}) }) }));
      }
      if (!ask.token || !allowed(write ? MAL_WRITE : MAL_READ, path)) return no('Demande inconnue', 400);
      return pass(
        await get(`https://api.myanimelist.net/v2/${path}?${params(ask.query)}`, {
          method: write ? 'PATCH' : 'GET',
          headers: { Authorization: `Bearer ${ask.token}` },
          ...(write ? { body: params(ask.body) } : {}),
        }),
      );
    }

    // Google Agenda (decision 0046): only the sign-in passes here, for the secret. Agendas are read by the device itself.
    case 'google': {
      const id = env('GOOGLE_CLIENT_ID')?.trim();
      const secret = env('GOOGLE_CLIENT_SECRET')?.trim();
      if (!id || !secret) return no('Google Agenda n’est pas activé', 501);
      if (path !== 'token') return no('Demande inconnue', 400);
      const b = ask.body ?? {};
      const form =
        b.grant_type === 'refresh_token'
          ? { grant_type: 'refresh_token', refresh_token: b.refresh_token }
          : { grant_type: 'authorization_code', code: b.code, code_verifier: b.code_verifier, redirect_uri: b.redirect_uri };
      return pass(await get('https://oauth2.googleapis.com/token', { method: 'POST', body: params({ ...form, client_id: id, client_secret: secret }) }));
    }
  }
  return no('Service inconnu', 400);
}

declare const Deno: { env: { get: Env }; serve(handler: (req: Request) => Promise<Response>): void } | undefined;
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, (name) => Deno!.env.get(name)).catch(() => no('Le relais n’a pas pu répondre', 500)));
