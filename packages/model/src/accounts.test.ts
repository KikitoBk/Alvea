import { describe, expect, it } from 'vitest';
import { BASE_OBJECT_TYPES, BROUGHT, achievementsToRead, isBrought, malEntry, malUpdate, parseSteamProfile, planAccountSync, planSteam, runQuery, steamSignedIn, steamSignIn, takesKind, TMDB_WORDS, writeAgreed, type AccountEntry, type AlvObject, type PropertyValues, type TrackState } from './index';

const object = (id: string, properties: PropertyValues): AlvObject => ({ id, spaceId: 's', typeId: 'type.media_item', title: id, properties, content: null, createdAt: '2026-01-01', updatedAt: '2026-01-01', deletedAt: null });
const state = (status: string | null, progress: number | null = null, rating: number | null = null): TrackState => ({ status, progress, rating });
const entry = (s: TrackState): AccountEntry => ({ item: { ref: 'mal:anime:1', kind: 'anime', title: 'Frieren', malId: 1 }, state: s });
const here = (s: TrackState, agreed: TrackState | null) => object('a', { media_kind: 'anime', mal_id: 1, ...s, ...(agreed ? { agreed: writeAgreed(agreed) } : {}) });
const plan = (remote: TrackState | null, ...objects: AlvObject[]) => planAccountSync('mal', remote ? [entry(remote)] : [], objects, 's');

describe('an account that goes both ways', () => {
  it('brings in what is only there', () => {
    const { create, push } = plan(state('in_progress', 4));
    expect(create).toMatchObject([{ id: 'media:s:mal:anime:1', title: 'Frieren', properties: { mal_id: 1, status: 'in_progress', progress: 4 } }]);
    expect(push).toEqual([]);
  });
  it('sends what changed here, takes what changed there, and settles', () => {
    const base = state('in_progress', 4);
    expect(plan(base, here(state('in_progress', 5), base)).push).toMatchObject([{ entryId: 1, state: { progress: 5 }, changed: ['progress'] }]);
    expect(plan(state('in_progress', 9), here(base, base)).update).toEqual([{ id: 'a', properties: { progress: 9, agreed: writeAgreed(state('in_progress', 9)) } }]);
    expect(plan(base, here(base, base))).toEqual({ create: [], update: [], push: [] });
  });
  it('merges field by field when both sides moved', () => {
    const { push, update } = plan(state('in_progress', 9), here(state('in_progress', 4, 5), state('in_progress', 4)));
    expect(update).toEqual([{ id: 'a', properties: { progress: 9 } }]);
    expect(push).toMatchObject([{ state: state('in_progress', 9, 5), changed: ['rating'] }]);
  });
  it('the first time, follows the account but never goes back in progress', () => {
    const { push, update } = plan(state('paused', 3), here(state('in_progress', 7, 4), null));
    expect(update).toEqual([{ id: 'a', properties: { status: 'paused' } }]);
    expect(push).toMatchObject([{ state: state('paused', 7, 4), changed: ['progress', 'rating'] }]);
  });
  it('adds there what is only here, but not what was taken off there', () => {
    expect(plan(null, here(state('wishlist'), null)).push).toHaveLength(1);
    expect(plan(null, here(state('wishlist'), state('wishlist'))).push).toEqual([]);
    expect(plan(null, here(state(null), null)).push).toEqual([]);
    expect(plan(null, here(state('done'), state('wishlist'))).push).toMatchObject([{ changed: ['status'] }]);
  });
  it('keeps the finer status where the account has only a watchlist', () => {
    const film = object('f', { media_kind: 'movie', tmdb_id: 2, status: 'paused', progress: 2, agreed: writeAgreed(state('paused', 2)) });
    const seen: AccountEntry = { item: { ref: 'tmdb:movie:2', kind: 'movie', title: 'Dune', tmdbId: 2 }, state: state('done') };
    expect(planAccountSync('tmdb', [seen], [film], 's', TMDB_WORDS)).toEqual({ create: [], update: [], push: [] });
  });
  it('speaks MyAnimeList', () => {
    const e = malEntry({ node: { id: 1, title: 'Frieren', num_episodes: 28, main_picture: { large: 'c' } }, list_status: { status: 'on_hold', score: 7, num_episodes_watched: 3 } }, 'anime');
    expect(e).toEqual({ item: { ref: 'mal:anime:1', kind: 'anime', title: 'Frieren', url: 'https://myanimelist.net/anime/1', malId: 1, cover: 'c', total: 28 }, state: state('paused', 3, 4) });
    expect(malUpdate({ objectId: 'a', kind: 'manga', entryId: 1, state: state('in_progress', 12, 4), changed: ['status', 'progress'] })).toEqual({ status: 'reading', num_chapters_read: '12' });
  });
});

describe('steam', () => {
  it('finds the account in what is pasted', () => {
    expect(parseSteamProfile('https://steamcommunity.com/profiles/76561197960435530/')).toEqual({ id: '76561197960435530' });
    expect(parseSteamProfile('https://steamcommunity.com/id/kiki_to')).toEqual({ vanity: 'kiki_to' });
    expect(parseSteamProfile('kikito')).toEqual({ vanity: 'kikito' });
    expect(parseSteamProfile('https://exemple.fr/kikito')).toBeNull();
  });

  it('signs in on Steam’s own page, and only takes the answer to its request', () => {
    const asked = new URL(steamSignIn('https://exemple.fr/Alvea/', 'secret'));
    expect(asked.origin + asked.pathname).toBe('https://steamcommunity.com/openid/login');
    expect(asked.searchParams.get('openid.return_to')).toBe('https://exemple.fr/Alvea/?state=secret');
    expect(asked.searchParams.get('openid.realm')).toBe('https://exemple.fr');
    const back = (values: Record<string, string>) => new URLSearchParams({ state: 'secret', 'openid.mode': 'id_res', 'openid.claimed_id': 'https://steamcommunity.com/openid/id/76561197960435530', ...values });
    expect(steamSignedIn(back({}), 'secret')).toBe('76561197960435530');
    expect(steamSignedIn(back({}), 'another')).toBeNull();
    expect(steamSignedIn(back({ 'openid.mode': 'cancel' }), 'secret')).toBeNull();
    expect(steamSignedIn(back({ 'openid.claimed_id': 'https://steamcommunity.com.exemple.fr/openid/id/76561197960435530' }), 'secret')).toBeNull();
  });
  it('updates hours and achievements, and leaves the status alone', () => {
    const games = [{ appid: 1, name: 'Hades', playtime_forever: 90 }, { appid: 2, name: 'Celeste', playtime_forever: 30, playtime_2weeks: 30 }, { appid: 3, name: 'Tunic', playtime_forever: 0 }];
    const hades = object('h', { media_kind: 'game', steam_id: 1, status: 'done', playtime: 60 });
    expect(achievementsToRead(games, [hades], 's')).toEqual([1, 2]);
    const { create, update } = planSteam(games, new Map([[1, { done: 3, total: 49 }]]), [hades], 's', false);
    expect(update).toEqual([{ id: 'h', properties: { playtime: 90, achievements: '3 sur 49' } }]);
    expect(create.map((c) => [c.title, c.properties.status])).toEqual([['Celeste', 'in_progress']]);
    expect(planSteam(games, new Map(), [hades], 's', true).create).toHaveLength(2);
  });
});

it('a list takes what the accounts brought, not what was only added by hand', () => {
  const [game] = planSteam([{ appid: 1, name: 'Hades', playtime_forever: 0 }], new Map(), [], 's', true).create;
  const [anime] = plan(state('in_progress', 4)).create;
  expect([game, anime].map((c) => isBrought(c!.properties))).toEqual([true, true]);
  const byHand: PropertyValues[] = [{ media_kind: 'game', steam_id: 1 }, { media_kind: 'game', playtime: 5 }, { media_kind: 'anime', mal_id: 1 }, {}];
  expect(byHand.some(isBrought)).toBe(false);
  expect(takesKind({ takes: ['game'] }, 'game')).toBe(true);
  const others: PropertyValues[] = [{ takes: ['anime'] }, {}, { takes: 'game' }];
  expect(others.some((p) => takesKind(p, 'game'))).toBe(false);
  // Every kind an account brings can be written on a list.
  const takes = BASE_OBJECT_TYPES.find((t) => t.key === 'collection')!.properties.find((d) => d.key === 'takes')!;
  for (const kind of Object.values(BROUGHT).flat()) expect(takes.options!.map((o) => o.value)).toContain(kind);
});

it('a view can show only what belongs to a list', () => {
  const types = new Map(BASE_OBJECT_TYPES.map((t) => [t.id, t]));
  const objects = [object('a', {}), object('b', {})];
  expect(runQuery(objects, { within: 'l' }, types, new Set(['b'])).map((o) => o.id)).toEqual(['b']);
  expect(runQuery(objects, { within: 'l' }, types)).toEqual([]);
});
