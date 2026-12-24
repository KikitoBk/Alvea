import {
  achievementsToRead,
  fromTmdb,
  malEntry,
  malUpdate,
  parseSteamProfile,
  planAccountSync,
  planSteam,
  steamSignedIn,
  steamSignIn,
  TMDB_WORDS,
  type AccountEntry,
  type AccountPush,
  type Id,
  type SteamGame,
} from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect } from 'react';
import { create } from 'zustand';
import { keepPlace } from '../state/ui';
import { useAccount } from './account';
import { useDb, useObjects } from './hooks';
import { relay, RelayError } from './relay';
import { applyAccountPlan, setAgreed } from './repo';
import { toObject } from './rows';
import type { ObjectRow } from './schema';

/**
 * The person's own Steam, MyAnimeList and TMDB accounts (decision 0020), all
 * optional. What connects them stays on this device; what they hold becomes
 * objects of one alvéole. Every call goes through the relay.
 */
export type AccountName = 'steam' | 'mal' | 'tmdb';

interface Linked {
  spaceId: Id;
  name: string;
  /** When it was last brought up to date. */
  at?: string;
}
interface Saved {
  steam?: Linked & { steamid: string; withUnplayed: boolean };
  mal?: Linked & { access: string; refresh: string; until: number };
  tmdb?: Linked & { session: string; accountId: number };
}

interface State extends Saved {
  busy: Partial<Record<AccountName, boolean>>;
  error: Partial<Record<AccountName, string>>;
  /** Back from a consent page: the dialog opens on it. */
  returned: boolean;
  /** The alvéole chosen before leaving. */
  chosen: Id | null;
}

const KEY = 'alvea.accounts';
const NAMES = ['steam', 'mal', 'tmdb'] as const;

function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

export const useMediaAccounts = create<State>(() => ({ ...load(), busy: {}, error: {}, returned: false, chosen: null }));

function save(patch: Partial<Saved>) {
  useMediaAccounts.setState(patch);
  const s = useMediaAccounts.getState();
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(NAMES.map((n) => [n, s[n]]))));
  } catch {
    // Kept until the page closes.
  }
}

/** Forgets the account here. What it brought stays. */
export function disconnect(name: AccountName) {
  save({ [name]: undefined });
  useMediaAccounts.setState((s) => ({ error: { ...s.error, [name]: undefined } }));
}

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------
// Connecting

export async function connectSteam(db: PowerSyncDatabase, input: string, spaceId: Id, withUnplayed: boolean): Promise<void> {
  const profile = parseSteamProfile(input);
  if (!profile) throw new Error('Colle l’adresse de ton profil Steam, ou ton nom personnalisé.');
  let steamid = 'id' in profile ? profile.id : '';
  if ('vanity' in profile) {
    const { response } = await relay<{ response?: { steamid?: string } }>({ service: 'steam', path: 'resolve', query: { vanity: profile.vanity } });
    if (!response?.steamid) throw new Error(`Steam ne connaît pas « ${profile.vanity} ». Colle plutôt l’adresse complète de ton profil.`);
    steamid = response.steamid;
  }
  await linkSteam(db, steamid, spaceId, withUnplayed);
}

async function linkSteam(db: PowerSyncDatabase, steamid: string, spaceId: Id, withUnplayed: boolean): Promise<void> {
  const { response } = await relay<{ response?: { players?: Array<{ personaname?: string }> } }>({ service: 'steam', path: 'player', query: { steamid } }).catch((e: unknown) => {
    // A key Steam does not know is answered with a page, not with data.
    throw e instanceof RelayError && e.status === 502 ? new Error('Steam n’a pas répondu comme prévu. Si ça dure, il refuse sans doute la clé STEAM_KEY.') : e;
  });
  const player = response?.players?.[0];
  if (!player) throw new Error('Steam ne trouve pas ce profil.');
  save({ steam: { steamid, spaceId, withUnplayed, name: player.personaname ?? steamid } });
  await syncAccount(db, 'steam');
}

const LEAVING = 'alvea.accounts.leaving';
const here = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;
interface Leaving {
  account: AccountName;
  spaceId: Id;
  state: string;
  verifier?: string;
  withUnplayed?: boolean;
}
/** Goes to the service's own page, in this tab. One comes back where one was. */
function leave(leaving: Leaving, page: string) {
  sessionStorage.setItem(LEAVING, JSON.stringify(leaving));
  keepPlace();
  window.location.assign(page);
}
const secret = () => [...crypto.getRandomValues(new Uint8Array(48))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function signInSteam(spaceId: Id, withUnplayed: boolean) {
  const leaving: Leaving = { account: 'steam', spaceId, state: secret(), withUnplayed };
  leave(leaving, steamSignIn(here(), leaving.state));
}

export function connectMal(clientId: string, spaceId: Id) {
  const leaving: Leaving = { account: 'mal', spaceId, state: secret(), verifier: secret() };
  // MyAnimeList only knows the "plain" challenge: the verifier itself.
  leave(leaving, `https://myanimelist.net/v1/oauth2/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, state: leaving.state, code_challenge: leaving.verifier!, redirect_uri: here() })}`);
}

export async function connectTmdb(spaceId: Id): Promise<void> {
  const { request_token: token } = await relay<{ request_token?: string }>({ service: 'tmdb', path: 'authentication/token/new' });
  if (!token) throw new Error('TMDB n’a pas répondu.');
  leave({ account: 'tmdb', spaceId, state: token }, `https://www.themoviedb.org/authenticate/${encodeURIComponent(token)}?redirect_to=${encodeURIComponent(here())}`);
}

/** Read before anything else can: the answer in the address bar is used once. */
const answer = (() => {
  try {
    const raw = sessionStorage.getItem(LEAVING);
    const q = new URLSearchParams(window.location.search);
    if (!raw || !(q.has('code') || q.has('error') || q.has('request_token') || q.has('denied') || q.has('openid.mode'))) return null;
    sessionStorage.removeItem(LEAVING);
    window.history.replaceState(window.history.state, '', window.location.pathname);
    return { leaving: JSON.parse(raw) as Leaving, q };
  } catch {
    return null;
  }
})();

let arrived = false;
async function arrive(db: PowerSyncDatabase): Promise<void> {
  if (!answer || arrived) return;
  arrived = true;
  const { leaving, q } = answer;
  const name = leaving.account;
  useMediaAccounts.setState((s) => ({ returned: true, chosen: leaving.spaceId, busy: { ...s.busy, [name]: true } }));
  try {
    if (q.has('error') || q.get('denied') === 'true') throw new Error('La connexion a été refusée ou annulée.');
    if (name === 'steam') {
      // Not checked with Steam a second time: it opens nothing here, it only says whose public profile to read.
      const steamid = steamSignedIn(q, leaving.state);
      if (!steamid) throw new Error('Steam n’a pas confirmé la connexion : recommence.');
      return await linkSteam(db, steamid, leaving.spaceId, leaving.withUnplayed ?? false);
    }
    if (name === 'mal') {
      if (q.get('state') !== leaving.state) throw new Error('Cette réponse ne correspond pas à ta demande : recommence.');
      const t = await relay<MalToken>({ service: 'mal', path: 'token', body: { code: q.get('code'), code_verifier: leaving.verifier, redirect_uri: here() } });
      const me = await relay<{ name?: string }>({ service: 'mal', path: 'users/@me', token: t.access_token });
      save({ mal: { spaceId: leaving.spaceId, name: me.name ?? 'MyAnimeList', ...malToken(t) } });
    } else {
      if (q.get('request_token') !== leaving.state) throw new Error('Cette réponse ne correspond pas à ta demande : recommence.');
      const { session_id: session } = await relay<{ session_id: string }>({ service: 'tmdb', path: 'authentication/session/new', method: 'POST', body: { request_token: leaving.state } });
      const me = await relay<{ id: number; username?: string }>({ service: 'tmdb', path: 'account', query: { session_id: session } });
      save({ tmdb: { spaceId: leaving.spaceId, name: me.username ?? 'TMDB', session, accountId: me.id } });
    }
    useMediaAccounts.setState((s) => ({ busy: { ...s.busy, [name]: false } }));
    await syncAccount(db, name);
  } catch (e) {
    useMediaAccounts.setState((s) => ({ busy: { ...s.busy, [name]: false }, error: { ...s.error, [name]: words(e) } }));
  }
}

// ---------------------------------------------------------------------------
// Bringing up to date

const running = new Map<AccountName, Promise<void>>();

/** Brings an account and its alvéole to the same point. One at a time per account. */
export function syncAccount(db: PowerSyncDatabase, name: AccountName): Promise<void> {
  const already = running.get(name);
  if (already) return already;
  const work = (async () => {
    useMediaAccounts.setState((s) => ({ busy: { ...s.busy, [name]: true }, error: { ...s.error, [name]: undefined } }));
    try {
      await { steam: syncSteam, mal: syncMal, tmdb: syncTmdb }[name](db);
      const linked = useMediaAccounts.getState()[name];
      if (linked) save({ [name]: { ...linked, at: new Date().toISOString() } });
    } catch (e) {
      useMediaAccounts.setState((s) => ({ error: { ...s.error, [name]: words(e) } }));
    } finally {
      running.delete(name);
      useMediaAccounts.setState((s) => ({ busy: { ...s.busy, [name]: false } }));
    }
  })();
  running.set(name, work);
  return work;
}

const read = async (db: PowerSyncDatabase, spaceId: Id) =>
  (await db.getAll<ObjectRow & { id: string }>("SELECT * FROM objects WHERE space_id = ? AND type_id = 'type.media_item' AND deleted_at IS NULL", [spaceId])).map(toObject);

/** The one thing Steam's sign-in does not give: what the profile keeps to itself. */
export const STEAM_HIDDEN = 'Steam garde tes jeux pour toi. Dans « Confidentialité », mets « Détails des jeux » sur Public, puis reviens mettre à jour.';

async function syncSteam(db: PowerSyncDatabase): Promise<void> {
  const { steam } = useMediaAccounts.getState();
  if (!steam) return;
  const { response } = await relay<{ response?: { games?: SteamGame[] } }>({ service: 'steam', path: 'games', query: { steamid: steam.steamid } });
  if (!response?.games) throw new Error(STEAM_HIDDEN);
  const found = new Map<number, { done: number; total: number }>();
  const ask = achievementsToRead(response.games, await read(db, steam.spaceId), steam.spaceId);
  // The games first: achievements take a moment on a large library.
  if (ask.length > 40) await applyAccountPlan(db, steam.spaceId, planSteam(response.games, found, await read(db, steam.spaceId), steam.spaceId, steam.withUnplayed));
  for (let i = 0; i < ask.length; i += 20) {
    const { achievements } = await relay<{ achievements: Array<{ appid: number; done: number; total: number }> }>({ service: 'steam', path: 'achievements', query: { steamid: steam.steamid, appids: ask.slice(i, i + 20) } });
    for (const a of achievements) found.set(a.appid, a);
  }
  await applyAccountPlan(db, steam.spaceId, planSteam(response.games, found, await read(db, steam.spaceId), steam.spaceId, steam.withUnplayed));
}

interface MalToken {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}
const malToken = (t: MalToken) => ({ access: t.access_token, refresh: t.refresh_token, until: Date.now() + (t.expires_in - 3600) * 1000 });

async function malAccess(): Promise<string> {
  const { mal } = useMediaAccounts.getState();
  if (!mal) throw new Error('MyAnimeList n’est pas connecté.');
  if (mal.until > Date.now()) return mal.access;
  try {
    const next = malToken(await relay<MalToken>({ service: 'mal', path: 'token', body: { grant_type: 'refresh_token', refresh_token: mal.refresh } }));
    save({ mal: { ...mal, ...next } });
    return next.access;
  } catch (e) {
    throw e instanceof RelayError && e.status < 500 ? new Error('MyAnimeList demande de te reconnecter.') : e;
  }
}

async function syncMal(db: PowerSyncDatabase): Promise<void> {
  const { mal } = useMediaAccounts.getState();
  if (!mal) return;
  const token = await malAccess();
  const entries: AccountEntry[] = [];
  for (const kind of ['anime', 'manga'] as const)
    for (let offset = 0; ; offset += 1000) {
      const page = await relay<{ data?: Array<Record<string, unknown>>; paging?: { next?: string } }>({
        service: 'mal',
        path: `users/@me/${kind}list`,
        token,
        query: { fields: `list_status,${kind === 'anime' ? 'num_episodes' : 'num_chapters'},start_date`, limit: 1000, offset, nsfw: true },
      });
      entries.push(...(page.data ?? []).map((d) => malEntry(d, kind)));
      if (!page.paging?.next) break;
    }
  const plan = planAccountSync('mal', entries, await read(db, mal.spaceId), mal.spaceId);
  await applyAccountPlan(db, mal.spaceId, plan);
  await sendAll(db, plan.push, (p) => relay({ service: 'mal', path: `${p.kind}/${p.entryId}/my_list_status`, method: 'PATCH', token, body: malUpdate(p) }));
}

async function syncTmdb(db: PowerSyncDatabase): Promise<void> {
  const { tmdb } = useMediaAccounts.getState();
  if (!tmdb) return;
  const session = { session_id: tmdb.session };
  const entries = new Map<string, AccountEntry>();
  // Watchlist last: something rated and to be seen again is to be seen.
  for (const which of ['rated', 'watchlist'] as const)
    for (const kind of ['movie', 'series'] as const)
      for (let page = 1; ; page++) {
        const got = await relay<{ results?: Array<Record<string, unknown>>; total_pages?: number }>({ service: 'tmdb', path: `account/${tmdb.accountId}/${which}/${kind === 'movie' ? 'movies' : 'tv'}`, query: { ...session, page } });
        for (const r of got.results ?? []) {
          const item = fromTmdb(r, kind);
          const before = entries.get(item.ref)?.state;
          entries.set(item.ref, {
            item,
            state: { status: which === 'watchlist' ? 'wishlist' : 'done', progress: null, rating: which === 'rated' ? Math.max(1, Math.round(Number(r.rating ?? 0) / 2)) : (before?.rating ?? null) },
          });
        }
        if (page >= (got.total_pages ?? 1)) break;
      }
  const plan = planAccountSync('tmdb', [...entries.values()], await read(db, tmdb.spaceId), tmdb.spaceId, TMDB_WORDS);
  await applyAccountPlan(db, tmdb.spaceId, plan);
  await sendAll(
    db,
    // TMDB has no word for how far one is in a series.
    plan.push,
    async (p) => {
      const path = p.kind === 'movie' ? 'movie' : 'tv';
      if (p.changed.includes('status')) await relay({ service: 'tmdb', path: `account/${tmdb.accountId}/watchlist`, method: 'POST', query: session, body: { media_type: path, media_id: p.entryId, watchlist: p.state.status === 'wishlist' } });
      if (p.changed.includes('rating'))
        await relay(p.state.rating ? { service: 'tmdb', path: `${path}/${p.entryId}/rating`, method: 'POST', query: session, body: { value: p.state.rating * 2 } } : { service: 'tmdb', path: `${path}/${p.entryId}/rating`, method: 'DELETE', query: session });
    },
  );
}

/** One refused does not hold the others back; all are tried again next time. */
async function sendAll(db: PowerSyncDatabase, pushes: readonly AccountPush[], send: (p: AccountPush) => Promise<unknown>): Promise<void> {
  let failed: unknown = null;
  for (const p of pushes) {
    try {
      await send(p);
      await setAgreed(db, p.objectId, p.state);
    } catch (e) {
      if (e instanceof RelayError && (e.status === 401 || e.status === 429)) throw e;
      failed = e;
    }
  }
  if (failed) throw failed;
}

// ---------------------------------------------------------------------------

const STALE: Record<AccountName, number> = { steam: 6 * 3_600_000, mal: 30 * 60_000, tmdb: 30 * 60_000 };
const SETTLE = 6_000;

/** Keeps the connected accounts up to date: at the start, now and then, and after a change here. */
export function useMediaAccountSync() {
  const db = useDb();
  const signedIn = useAccount((s) => s.mode === 'account');
  const mal = useMediaAccounts((s) => s.mal?.spaceId ?? null);
  const tmdb = useMediaAccounts((s) => s.tmdb?.spaceId ?? null);

  useEffect(() => {
    if (signedIn) void arrive(db);
  }, [db, signedIn]);

  useEffect(() => {
    if (!signedIn) return;
    const check = () => {
      if (!navigator.onLine || document.hidden) return;
      const s = useMediaAccounts.getState();
      for (const name of NAMES) if (s[name] && Date.now() - Date.parse(s[name].at ?? '1970') > STALE[name]) void syncAccount(db, name);
    };
    check();
    const timer = setInterval(check, 5 * 60_000);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [db, signedIn]);

  useSendAfterChange('mal', mal, signedIn);
  useSendAfterChange('tmdb', tmdb, signedIn);
}

/** A status, a progress or a rating changed in the account's alvéole, from any view: it is sent a moment later. */
function useSendAfterChange(name: 'mal' | 'tmdb', spaceId: Id | null, signedIn: boolean) {
  const db = useDb();
  const id = name === 'mal' ? 'mal_id' : 'tmdb_id';
  const objects = useObjects(spaceId ?? '');
  const key = objects
    .filter((o) => {
      const p = o.properties;
      if (!p[id]) return false;
      if (!p.agreed) return Boolean(p.status);
      const mine = JSON.stringify([p.status ?? null, p.progress || null, p.rating || null]);
      return mine !== p.agreed;
    })
    .map((o) => `${o.id}:${o.updatedAt}`)
    .join('|');
  useEffect(() => {
    if (!key || !signedIn || !spaceId || !navigator.onLine) return;
    const timer = setTimeout(() => void syncAccount(db, name), SETTLE);
    return () => clearTimeout(timer);
  }, [db, key, name, signedIn, spaceId]);
}
