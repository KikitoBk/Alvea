/**
 * Alvéa's relay (decision 0019): the services that do not answer a website
 * directly, or ask for a key that must not be public. One file with no
 * dependency, so it can be pasted into Supabase's editor.
 *
 * Only signed-in people, only the calls listed here, and only with the keys
 * given as function secrets. A service without its key is simply off.
 *
 * Secrets, all optional: TMDB_KEY, STEAM_KEY, IGDB_CLIENT_ID,
 * IGDB_CLIENT_SECRET, MAL_CLIENT_ID, MAL_CLIENT_SECRET.
 */

export type Env = (name: string) => string | undefined;
type Fetch = typeof fetch;
interface Ask {
  service?: string;
  method?: string;
  path?: string;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  /** The person's own MyAnimeList token, kept on their device only. */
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

export async function handle(req: Request, env: Env, get: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return no('POST seulement', 405);

  // Checked here whatever the function's own settings say.
  const authorization = req.headers.get('authorization') ?? '';
  const who = await get(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: authorization, apikey: req.headers.get('apikey') ?? env('SUPABASE_ANON_KEY') ?? '' } });
  if (!who.ok) return no('Connecte-toi à Alvéa', 401);

  let ask: Ask;
  try {
    ask = (await req.json()) as Ask;
  } catch {
    return no('Demande illisible', 400);
  }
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
      });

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
  }
  return no('Service inconnu', 400);
}

declare const Deno: { env: { get: Env }; serve(handler: (req: Request) => Promise<Response>): void } | undefined;
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, (name) => Deno!.env.get(name)).catch(() => no('Le relais n’a pas pu répondre', 500)));
