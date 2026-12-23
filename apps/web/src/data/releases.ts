import {
  aniListReleases,
  askAgainAfter,
  claims,
  followedKind,
  mangaBakaChapters,
  steamRelease,
  tmdbReleases,
  tvMazeReleases,
  wikidataRelease,
  type AlvObject,
  type FollowedKind,
  type Found,
  type Id,
} from '@alvea/model';
import type { PowerSyncDatabase } from '@powersync/web';
import { useEffect } from 'react';
import { aniList, entities, find, get } from './catalog';
import { relay, services } from './relay';
import { applyReleases } from './repo';

/**
 * Keeps an eye on what comes out for the library (decision 0031): asks the
 * same public catalogues it was filled from, no more often than things move.
 */
type Json = Record<string, unknown>;
type Answers = Map<Id, Found | null>;

const KEY = 'alvea.releases';
/** Object → when to ask about it again. This device's own memory. */
function agenda(): Record<Id, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<Id, number>;
  } catch {
    return {};
  }
}
function remember(next: Record<Id, number>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Asked again next time.
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const refOf = (o: AlvObject) => String(o.properties.ref ?? '');
const malId = (o: AlvObject) => Number(o.properties.mal_id) || Number(refOf(o).match(/^mal:\w+:(\d+)$/)?.[1]) || null;
const aniListId = (o: AlvObject) => Number(refOf(o).match(/^anilist:(\d+)$/)?.[1]) || null;

/** One question for up to fifty animes. */
async function askAnimes(objects: AlvObject[], answers: Answers) {
  const FIELDS = 'id idMal status startDate{year month day} nextAiringEpisode{airingAt episode}';
  for (const [arg, idOf, key] of [['idMal_in', malId, 'idMal'], ['id_in', (o: AlvObject) => (malId(o) ? null : aniListId(o)), 'id']] as const) {
    const known = objects.filter(idOf);
    for (let i = 0; i < known.length; i += 50) {
      const some = known.slice(i, i + 50);
      const data = await aniList(`query($ids:[Int]){Page(perPage:50){media(${arg}:$ids,type:ANIME){${FIELDS}}}}`, { ids: some.map(idOf) });
      const media = ((data.Page as Json | undefined)?.media ?? []) as Json[];
      for (const o of some) {
        const m = media.find((x) => x[key] === idOf(o));
        if (m) answers.set(o.id, aniListReleases(m));
      }
    }
  }
}

/** Films and games by what Wikidata knows of them, fifty at a time. */
async function askWikidata(objects: AlvObject[], kind: 'movie' | 'game', answers: Answers) {
  const [property, field] = kind === 'movie' ? (['P4947', 'tmdb_id'] as const) : (['P1733', 'steam_id'] as const);
  for (let i = 0; i < objects.length; i += 20) {
    const some = objects.slice(i, i + 20);
    const direct = some.flatMap((o) => refOf(o).match(/^wikidata:(Q\d+)$/)?.[1] ?? []);
    const ids = some.flatMap((o) => (typeof o.properties[field] === 'number' ? [o.properties[field] as number] : []));
    const found = ids.length > 0 ? await find(`haswbstatement:${ids.map((id) => `${property}=${id}`).join('|')}`, 40) : [];
    const all = await entities([...new Set([...direct, ...found])]);
    for (const o of some) {
      const e = all.find((x) => refOf(o) === `wikidata:${String(x.id)}` || claims(x, property).includes(String(o.properties[field])));
      const said = e ? wikidataRelease(e, kind) : null;
      answers.set(o.id, said && (said.next || said.last || said.over) ? said : { next: null, over: false, unknown: true });
    }
  }
}

/** One by one, without hurry: these answer about a single thing. */
async function askEach(objects: AlvObject[], answers: Answers, one: (o: AlvObject) => Promise<Found | null>) {
  for (const o of objects) {
    answers.set(o.id, await one(o).catch(() => null));
    await wait(300);
  }
}

async function ask(objects: AlvObject[]): Promise<Answers> {
  const answers: Answers = new Map();
  const of = (kind: FollowedKind) => objects.filter((o) => followedKind(o) === kind);
  const on = await services();
  const quietly = (work: Promise<unknown>) => work.catch(() => undefined);

  await Promise.all([
    quietly(askAnimes(of('anime'), answers)),
    quietly(
      askEach(of('manga'), answers, async (o) => {
        const [site, id] = malId(o) ? ['my-anime-list', malId(o)] : ['anilist', aniListId(o)];
        if (!id) return { next: null, over: true };
        const { data } = (await get(`https://api.mangabaka.org/v1/source/${site}/${id}`)) as { data?: { series?: Json[] } };
        return data?.series?.[0] ? mangaBakaChapters(data.series[0]) : { next: null, over: false, unknown: true };
      }),
    ),
    quietly(
      askEach(of('series'), answers, async (o) => {
        const maze = refOf(o).match(/^tvmaze:(\d+)$/)?.[1];
        if (maze) return tvMazeReleases(await get(`https://api.tvmaze.com/shows/${maze}?embed[]=nextepisode&embed[]=previousepisode`));
        const tmdb = o.properties.tmdb_id;
        return tmdb && on.tmdb ? tmdbReleases(await relay<Json>({ service: 'tmdb', path: `tv/${String(tmdb)}` }), 'series') : null;
      }),
    ),
    quietly(
      (async () => {
        const films = of('movie');
        const byTmdb = on.tmdb ? films.filter((o) => o.properties.tmdb_id) : [];
        await askEach(byTmdb, answers, async (o) => tmdbReleases(await relay<Json>({ service: 'tmdb', path: `movie/${String(o.properties.tmdb_id)}`, query: { append_to_response: 'release_dates' } }), 'movie'));
        await askWikidata(films.filter((o) => !answers.get(o.id)), 'movie', answers);
        const games = of('game');
        // The shop itself says it best, when our relay is there to ask.
        const byShop = on.steam_search ? games.filter((o) => o.properties.steam_id) : [];
        await askEach(byShop, answers, async (o) => {
          const id = String(o.properties.steam_id);
          const shop = await relay<Record<string, { success?: boolean; data?: Json }>>({ service: 'steam', path: 'release', query: { appid: Number(id) } });
          return shop[id]?.success && shop[id].data ? steamRelease(shop[id].data) : null;
        });
        await askWikidata(games.filter((o) => !answers.get(o.id)), 'game', answers);
      })(),
    ),
  ]);
  return answers;
}

const AT_ONCE = 60;
let running = false;

/** Asks about what is due to be asked about. Returns whether some is left. */
async function refresh(db: PowerSyncDatabase, objects: readonly AlvObject[]): Promise<boolean> {
  const plan = agenda();
  const now = Date.now();
  const due = objects.filter((o) => followedKind(o) && (plan[o.id] ?? 0) <= now);
  if (due.length === 0) return false;
  // What one is in the middle of comes first.
  const first = (o: AlvObject) => (o.properties.status === 'in_progress' ? 0 : o.properties.status === 'wishlist' ? 1 : 2);
  const some = [...due].sort((a, b) => first(a) - first(b) || (plan[a.id] ?? 0) - (plan[b.id] ?? 0)).slice(0, AT_ONCE);
  const answers = await ask(some);
  const at = new Date();
  const found = new Map([...answers].flatMap(([id, f]) => (f ? [[id, f] as const] : [])));
  await applyReleases(db, found, at);
  // Forget what is gone, or this would only grow.
  const alive = new Set(objects.map((o) => o.id));
  const next = Object.fromEntries(Object.entries(plan).filter(([id]) => alive.has(id)));
  for (const o of some) next[o.id] = at.getTime() + askAgainAfter(followedKind(o)!, found.get(o.id) ?? null, at);
  remember(next);
  return due.length > some.length;
}

/** Looks a moment after the app opens, after something is added, then every half hour. */
export function useReleaseKeeper(db: PowerSyncDatabase, objects: readonly AlvObject[]) {
  const followed = objects.filter((o) => followedKind(o));
  const key = followed.map((o) => o.id).sort().join('|');
  useEffect(() => {
    if (!key) return;
    let timer = 0;
    let alive = true;
    const look = async () => {
      window.clearTimeout(timer);
      // Another round is not over: this one, which knows what was just added, comes right after.
      let more = running;
      if (navigator.onLine && !running) {
        running = true;
        try {
          more = await refresh(db, followed);
        } finally {
          running = false;
        }
      }
      if (alive) timer = window.setTimeout(() => void look(), more ? 20_000 : 30 * 60_000);
    };
    timer = window.setTimeout(() => void look(), 4000);
    const back = () => void look();
    window.addEventListener('online', back);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', back);
    };
    // The objects themselves change often; what is followed, seldom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key]);
}
