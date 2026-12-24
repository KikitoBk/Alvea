/**
 * Outside accounts (decision 0020): Steam is read, MyAnimeList and TMDB go
 * both ways. Pure: what to write here and what to send there, from the two
 * sides and what they last agreed on, kept on the object itself so every
 * device starts from the same point.
 */
import { ACCOUNT_KEYS, mediaObjectId, mediaProperties, steamCover, type CatalogItem, type MediaKind } from './media';
import type { AlvObject, Id, PropertyValues } from './types';

export interface TrackState {
  status: string | null;
  progress: number | null;
  rating: number | null;
}

export interface AccountEntry {
  item: CatalogItem;
  state: TrackState;
}

export interface AccountPush {
  objectId: Id;
  kind: MediaKind;
  /** Its id in the account. */
  entryId: number;
  /** All it should say there, and which part of it is new. */
  state: TrackState;
  changed: Array<keyof TrackState>;
}

export interface AccountPlan {
  create: Array<{ id: Id; title: string; properties: PropertyValues }>;
  update: Array<{ id: Id; properties: PropertyValues }>;
  push: AccountPush[];
}

const FIELDS = ['status', 'progress', 'rating'] as const;

/** The kinds each account brings. */
export const BROUGHT: Record<keyof typeof ACCOUNT_KEYS, readonly MediaKind[]> = { steam: ['game'], mal: ['anime', 'manga'], tmdb: ['movie', 'series'] };

/** Whether an account brought this, or has it too: Steam said its hours, the others agreed on where one is. */
export const isBrought = (p: PropertyValues): boolean => (p.media_kind === 'game' ? p.steam_id != null && p.playtime != null : p.agreed != null);

/** A list says itself which kinds it takes from the accounts (decision 0044): the same on every device, whoever connected them. */
export const takesKind = (list: PropertyValues, kind: unknown): boolean => Array.isArray(list.takes) && (list.takes as unknown[]).includes(kind);

/** What an account can say: which fields it keeps, and when two statuses are the same to it. */
export interface AccountWords {
  fields: ReadonlyArray<keyof TrackState>;
  sameStatus: (a: string | null, b: string | null) => boolean;
}
const MAL_WORDS: AccountWords = { fields: FIELDS, sameStatus: (a, b) => a === b };
/** TMDB only knows whether something is to be seen, not where one is at. */
export const TMDB_WORDS: AccountWords = { fields: ['status', 'rating'], sameStatus: (a, b) => (a === 'wishlist') === (b === 'wishlist') };
const num = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);

export const trackState = (p: PropertyValues): TrackState => ({ status: typeof p.status === 'string' ? p.status : null, progress: num(p.progress), rating: num(p.rating) });

export const writeAgreed = (s: TrackState) => JSON.stringify([s.status, s.progress, s.rating]);
export function readAgreed(value: unknown): TrackState | null {
  try {
    const v = JSON.parse(String(value ?? '')) as unknown;
    return Array.isArray(v) && v.length === 3 ? trackState({ status: v[0] as string, progress: v[1] as number, rating: v[2] as number }) : null;
  } catch {
    return null;
  }
}

/**
 * Field by field: what changed here since the last agreement is sent, what
 * changed there is taken. Changed on both sides, the choice made here stays.
 * Never agreed before (first connection): the account is the reference, except
 * progress, where the furthest wins. Nothing is deleted on either side.
 */
export function planAccountSync(
  account: 'mal' | 'tmdb',
  entries: readonly AccountEntry[],
  objects: readonly AlvObject[],
  spaceId: Id,
  { sameStatus, fields }: AccountWords = MAL_WORDS,
): AccountPlan {
  const plan: AccountPlan = { create: [], update: [], push: [] };
  const same = (f: keyof TrackState, a: TrackState, b: TrackState) => (f === 'status' ? sameStatus(a.status, b.status) : a[f] === b[f]);
  const kinds = BROUGHT[account];
  const key = (kind: unknown, id: unknown) => `${String(kind)}:${String(id)}`;
  const here = new Map<string, AlvObject>();
  for (const o of objects)
    if (o.spaceId === spaceId && !o.deletedAt && o.properties[ACCOUNT_KEYS[account]] && kinds.includes(o.properties.media_kind as MediaKind)) here.set(key(o.properties.media_kind, o.properties[ACCOUNT_KEYS[account]]), o);

  for (const { item, state } of entries) {
    const entryId = account === 'mal' ? item.malId : item.tmdbId;
    const k = key(item.kind, entryId);
    const object = here.get(k);
    if (!object) {
      const { status, progress, rating } = state;
      const own = Object.fromEntries(Object.entries({ status, progress, rating }).filter(([, v]) => v !== null));
      plan.create.push({ id: mediaObjectId(spaceId, item.ref), title: item.title, properties: { ...mediaProperties(item), ...own, agreed: writeAgreed(state) } });
      continue;
    }
    here.delete(k);
    const local = trackState(object.properties);
    const base = readAgreed(object.properties.agreed);
    const next: TrackState = { ...local };
    for (const f of fields) {
      const pick = base ? (same(f, local, base) ? state[f] : local[f]) : f === 'progress' ? num(Math.max(local.progress ?? 0, state.progress ?? 0)) : (state[f] ?? local[f]);
      // Equal in the account's eyes: Alvéa's finer word stays ("en pause" is not "à découvrir").
      if (!same(f, { ...local, [f]: pick }, local)) Object.assign(next, { [f]: pick });
    }
    const patch: PropertyValues = Object.fromEntries(FIELDS.filter((f) => next[f] !== local[f]).map((f) => [f, next[f]]));
    const changed = fields.filter((f) => !same(f, next, state));
    if (changed.length > 0) plan.push.push({ objectId: object.id, kind: item.kind, entryId: entryId!, state: next, changed });
    // Agreed only once sent: a push that fails is found again next time.
    else if (writeAgreed(next) !== object.properties.agreed) patch.agreed = writeAgreed(next);
    if (Object.keys(patch).length > 0) plan.update.push({ id: object.id, properties: patch });
  }

  // Only here: new for the account. Agreed on once: taken off there since, and
  // left so until it changes here.
  for (const object of here.values()) {
    const state = trackState(object.properties);
    const base = readAgreed(object.properties.agreed);
    const changed = fields.filter((f) => (base ? !same(f, state, base) : state[f] !== null));
    if (!state.status || changed.length === 0) continue;
    plan.push.push({ objectId: object.id, kind: object.properties.media_kind as MediaKind, entryId: Number(object.properties[ACCOUNT_KEYS[account]]), state, changed });
  }
  return plan;
}

// ---------------------------------------------------------------------------
// MyAnimeList

type Json = Record<string, unknown>;
const MAL_STATUS: Record<string, string> = { watching: 'in_progress', reading: 'in_progress', completed: 'done', on_hold: 'paused', dropped: 'dropped', plan_to_watch: 'wishlist', plan_to_read: 'wishlist' };

export function malEntry(json: Json, kind: 'anime' | 'manga'): AccountEntry {
  const node = (json.node ?? {}) as Json;
  const s = (json.list_status ?? {}) as Json;
  const picture = (node.main_picture ?? {}) as Json;
  const id = Number(node.id);
  const item: CatalogItem = { ref: `mal:${kind}:${id}`, kind, title: String(node.title ?? 'Sans titre'), url: `https://myanimelist.net/${kind}/${id}`, malId: id };
  const cover = picture.large ?? picture.medium;
  if (typeof cover === 'string') item.cover = cover;
  const total = num(kind === 'anime' ? node.num_episodes : node.num_chapters);
  if (total) item.total = total;
  const year = Number(String(node.start_date ?? '').slice(0, 4));
  if (year) item.year = year;
  return {
    item,
    state: {
      status: s.is_rewatching || s.is_rereading ? 'in_progress' : (MAL_STATUS[String(s.status)] ?? null),
      progress: num(kind === 'anime' ? s.num_episodes_watched : s.num_chapters_read),
      rating: num(Math.round(Number(s.score ?? 0) / 2)),
    },
  };
}

/** What MyAnimeList is told: only what changed, so a 7/10 given there is not rounded. */
export function malUpdate(push: AccountPush): Record<string, string> {
  const anime = push.kind === 'anime';
  const words: Record<string, string> = { in_progress: anime ? 'watching' : 'reading', done: 'completed', paused: 'on_hold', dropped: 'dropped', wishlist: anime ? 'plan_to_watch' : 'plan_to_read' };
  const out: Record<string, string> = {};
  if (push.changed.includes('status') && push.state.status) out.status = words[push.state.status] ?? words.wishlist!;
  if (push.changed.includes('progress')) out[anime ? 'num_watched_episodes' : 'num_chapters_read'] = String(Math.floor(push.state.progress ?? 0));
  if (push.changed.includes('rating')) out.score = String((push.state.rating ?? 0) * 2);
  return out;
}

// ---------------------------------------------------------------------------
// Steam

/** The account in what one pastes: its page's address, its number, or its custom name. */
export function parseSteamProfile(input: string): { id: string } | { vanity: string } | null {
  const text = input.trim();
  const id = text.match(/^(?:.*steamcommunity\.com\/profiles\/)?(7656\d{13})\/?(?:\?.*)?$/i);
  if (id) return { id: id[1]! };
  const vanity = text.match(/^(?:.*steamcommunity\.com\/id\/)?([\w-]{2,32})\/?(?:\?.*)?$/i);
  return vanity ? { vanity: vanity[1]! } : null;
}

/**
 * Steam's own sign-in page (OpenID 2.0, decision 0043): the person says yes
 * there, and comes back to `back` with their id. `state` proves that the
 * answer is to this very request.
 */
export function steamSignIn(back: string, state: string): string {
  const any = 'http://specs.openid.net/auth/2.0/identifier_select';
  const to = new URL(back);
  to.searchParams.set('state', state);
  const ask = { ns: 'http://specs.openid.net/auth/2.0', mode: 'checkid_setup', return_to: to.href, realm: to.origin, identity: any, claimed_id: any };
  return `https://steamcommunity.com/openid/login?${new URLSearchParams(Object.entries(ask).map(([k, v]) => [`openid.${k}`, v]))}`;
}

/** The account that came back from there; null when the person said no, or for an answer to something else. */
export function steamSignedIn(answer: URLSearchParams, state: string): string | null {
  if (answer.get('openid.mode') !== 'id_res' || answer.get('state') !== state) return null;
  return answer.get('openid.claimed_id')?.match(/^https?:\/\/steamcommunity\.com\/openid\/id\/(7656\d{13})$/)?.[1] ?? null;
}

export interface SteamGame {
  appid: number;
  name: string;
  playtime_forever: number;
  playtime_2weeks?: number;
}

const readable = (done: number, total: number) => `${done} sur ${total}`;

/**
 * Hours and achievements are Steam's to say. The status is only guessed for a
 * new game (played these two weeks: en cours; never: à découvrir): after that
 * it is the person's.
 */
export function planSteam(
  games: readonly SteamGame[],
  achievements: ReadonlyMap<number, { done: number; total: number }>,
  objects: readonly AlvObject[],
  spaceId: Id,
  withUnplayed: boolean,
): Omit<AccountPlan, 'push'> {
  const here = new Map(objects.filter((o) => o.spaceId === spaceId && !o.deletedAt && o.properties.steam_id).map((o) => [Number(o.properties.steam_id), o]));
  const plan: Omit<AccountPlan, 'push'> = { create: [], update: [] };
  for (const g of games) {
    const a = achievements.get(g.appid);
    const facts: PropertyValues = { playtime: g.playtime_forever };
    if (a && a.total > 0) facts.achievements = readable(a.done, a.total);
    const object = here.get(g.appid);
    if (object) {
      const patch = Object.fromEntries(Object.entries(facts).filter(([k, v]) => object.properties[k] !== v));
      if (Object.keys(patch).length > 0) plan.update.push({ id: object.id, properties: patch });
    } else if (g.playtime_forever > 0 || withUnplayed) {
      const item: CatalogItem = { ref: `steam:${g.appid}`, kind: 'game', title: g.name, cover: steamCover(g.appid), url: `https://store.steampowered.com/app/${g.appid}`, steamId: g.appid };
      const status: PropertyValues = g.playtime_2weeks ? { status: 'in_progress' } : g.playtime_forever === 0 ? { status: 'wishlist' } : {};
      plan.create.push({ id: mediaObjectId(spaceId, item.ref), title: g.name, properties: { ...mediaProperties(item), ...status, ...facts } });
    }
  }
  return plan;
}

/** Games whose achievements are worth asking for: played since the last time, or never asked. */
export function achievementsToRead(games: readonly SteamGame[], objects: readonly AlvObject[], spaceId: Id): number[] {
  const known = new Map(objects.filter((o) => o.spaceId === spaceId && !o.deletedAt).map((o) => [Number(o.properties.steam_id), o.properties.playtime]));
  return games.filter((g) => g.playtime_forever > 0 && known.get(g.appid) !== g.playtime_forever).map((g) => g.appid);
}
