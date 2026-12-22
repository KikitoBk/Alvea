import {
  aniListOffers,
  fromAniList,
  fromCheapShark,
  fromIgdb,
  fromOpenLibrary,
  fromSteamStore,
  fromTmdb,
  fromTvMaze,
  fromWikidata,
  gameFromWikidata,
  knownPages,
  watchOffers,
  youtubeId,
  type AlvObject,
  type CatalogItem,
  type MediaKind,
  type WatchOffer,
} from '@alvea/model';
import { relay, services } from './relay';

/**
 * The public catalogues (decision 0018). Each kind has one that needs no key;
 * a better one takes over when the relay offers it. Nothing here is stored:
 * what is added becomes an object like any other.
 */
type Json = Record<string, unknown>;
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

export async function get(url: string, signal?: AbortSignal): Promise<Json> {
  // These free services drop a request now and then: asked once more.
  let res = await fetch(url, { signal }).catch((e: unknown) => {
    if (signal?.aborted) throw e;
    return null;
  });
  if (!res || res.status >= 500) {
    await new Promise((r) => setTimeout(r, 700));
    res = await fetch(url, { signal });
  }
  if (!res.ok) throw new Error(res.status === 429 ? 'Trop de recherches d’un coup : réessaie dans un instant.' : `Le catalogue a répondu ${res.status}.`);
  const body = (await res.json()) as unknown;
  return Array.isArray(body) ? { list: body } : (body as Json);
}

export async function searchCatalog(kind: MediaKind, term: string, signal: AbortSignal): Promise<CatalogItem[]> {
  const q = encodeURIComponent(term);
  switch (kind) {
    case 'game': {
      const on = await services();
      if (on.igdb) return arr(await relay({ service: 'igdb', query: { term } })).map(fromIgdb);
      if (on.steam_search) return arr((await relay<Json>({ service: 'steam', path: 'search', query: { term } })).items).map(fromSteamStore);
      // CheapShark knows what is on sale; Wikidata, what is not out yet.
      const [sold, known] = await Promise.all([
        get(`https://www.cheapshark.com/api/1.0/games?title=${q}&limit=20`, signal).then((r) => arr(r.list).map(fromCheapShark)),
        find(`${term} haswbstatement:P31=Q7889`, 6, signal).then((ids) => entities(ids, signal)).then((all) => all.map(gameFromWikidata)).catch(() => []),
      ]);
      const thisYear = new Date().getFullYear();
      const coming = known.filter((g) => (g.year === undefined || g.year >= thisYear) && !sold.some((s) => s.ref === g.ref));
      return [...coming, ...sold];
    }
    case 'movie':
    case 'series': {
      if ((await services()).tmdb)
        return arr((await relay<Json>({ service: 'tmdb', path: `search/${kind === 'movie' ? 'movie' : 'tv'}`, query: { query: term } })).results).map((r) => fromTmdb(r, kind));
      if (kind === 'series') return arr((await get(`https://api.tvmaze.com/search/shows?q=${q}`, signal)).list).map((r) => fromTvMaze(r.show as Json));
      return searchFilms(term, signal);
    }
    case 'anime':
    case 'manga':
      return aniList(
        `query($q:String,$t:MediaType){Page(perPage:20){media(search:$q,type:$t,isAdult:false,sort:SEARCH_MATCH){id idMal title{romaji english native} startDate{year} episodes chapters genres siteUrl coverImage{large} studios(isMain:true){nodes{name}} staff(perPage:1){nodes{name{full}}}}}}`,
        { q: term, t: kind.toUpperCase() },
        signal,
      ).then((data) => arr((data.Page as Json | undefined)?.media).map((m) => fromAniList(m, kind)));
    case 'book':
      return arr((await get(`https://openlibrary.org/search.json?q=${q}&lang=fr&limit=20&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median`, signal)).docs).map(fromOpenLibrary);
  }
}

/** Says which catalogue answered: their terms ask for it, and it tells why a result is missing. */
export async function sourceOf(kind: MediaKind): Promise<string> {
  const on = await services();
  if (kind === 'game') return on.igdb ? 'IGDB' : on.steam_search ? 'Steam' : 'CheapShark';
  if (kind === 'movie') return on.tmdb ? 'TMDB' : 'Wikidata';
  if (kind === 'series') return on.tmdb ? 'TMDB' : 'TVmaze';
  return kind === 'book' ? 'Open Library' : 'AniList';
}

export async function aniList(query: string, variables: Json, signal?: AbortSignal): Promise<Json> {
  const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }), signal });
  if (!res.ok) throw new Error(res.status === 429 ? 'Trop de recherches d’un coup : réessaie dans une minute.' : `AniList a répondu ${res.status}.`);
  return ((await res.json()) as { data?: Json }).data ?? {};
}

// ---------------------------------------------------------------------------
// Wikidata

const WIKIDATA = 'https://www.wikidata.org/w/api.php?format=json&origin=*';

export async function entities(ids: string[], signal?: AbortSignal): Promise<Json[]> {
  if (ids.length === 0) return [];
  const all = ((await get(`${WIKIDATA}&action=wbgetentities&props=labels|claims&languages=fr|en|mul&ids=${ids.join('|')}`, signal)).entities ?? {}) as Record<string, Json>;
  return ids.map((id) => all[id]).filter((e): e is Json => e !== undefined);
}

export async function find(search: string, limit: number, signal?: AbortSignal): Promise<string[]> {
  const found = await get(`${WIKIDATA}&action=query&list=search&srlimit=${limit}&srsearch=${encodeURIComponent(search)}`, signal);
  return arr((found.query as Json | undefined)?.search).map((r) => String(r.title));
}

async function searchFilms(term: string, signal: AbortSignal): Promise<CatalogItem[]> {
  // Q11424: film; Q202866: animated film.
  return (await entities(await find(`${term} haswbstatement:P31=Q11424|P31=Q202866`, 15, signal), signal)).map(fromWikidata);
}

/** The Wikidata entry of a film or a series, from an id it holds. */
async function entityOf(object: AlvObject, kind: 'movie' | 'series'): Promise<Json | null> {
  const ref = String(object.properties.ref ?? '');
  const tmdb = object.properties.tmdb_id;
  const search = tmdb ? `haswbstatement:${kind === 'movie' ? 'P4947' : 'P4983'}=${String(tmdb)}` : ref.startsWith('tvmaze:') ? `haswbstatement:P8600=${ref.slice(7)}` : null;
  const id = ref.startsWith('wikidata:') ? ref.slice(9) : search ? (await find(search, 1))[0] : undefined;
  return id ? ((await entities([id]))[0] ?? null) : null;
}

// ---------------------------------------------------------------------------
// Where to watch

export interface Watch {
  offers: WatchOffer[];
  /** Who says so. */
  source: 'JustWatch' | 'Wikidata' | 'AniList';
  country: string | null;
}

/** The country whose offers count: that of the device's language. */
export const country = () => new Intl.Locale(navigator.language).region ?? 'FR';

const watched = new Map<string, Promise<Watch>>();
export function whereToWatch(object: AlvObject): Promise<Watch> {
  const key = `${String(object.properties.ref ?? object.id)}:${country()}`;
  let work = watched.get(key);
  if (!work) {
    work = lookUp(object);
    watched.set(key, work);
    work.catch(() => watched.delete(key));
  }
  return work;
}

async function lookUp(object: AlvObject): Promise<Watch> {
  const kind = object.properties.media_kind;
  if (kind === 'anime') {
    const ref = String(object.properties.ref ?? '');
    const byMal = object.properties.mal_id;
    if (!byMal && !ref.startsWith('anilist:')) return { offers: [], source: 'AniList', country: null };
    const data = await aniList(`query($id:Int){Media(${byMal ? 'idMal' : 'id'}:$id,type:ANIME){externalLinks{site url type}}}`, { id: byMal ? Number(byMal) : Number(ref.slice(8)) });
    return { offers: aniListOffers((data.Media as Json | undefined)?.externalLinks), source: 'AniList', country: null };
  }
  if (kind !== 'movie' && kind !== 'series') return { offers: [], source: 'Wikidata', country: null };
  const entity = await entityOf(object, kind).catch(() => null);
  const tmdb = object.properties.tmdb_id;
  if (tmdb && (await services()).tmdb) {
    const { results } = await relay<{ results?: Record<string, unknown> }>({ service: 'tmdb', path: `${kind === 'movie' ? 'movie' : 'tv'}/${String(tmdb)}/watch/providers` });
    return { offers: watchOffers(results?.[country()], entity, object.title, kind), source: 'JustWatch', country: country() };
  }
  return { offers: entity ? knownPages(entity, kind) : [], source: 'Wikidata', country: null };
}

// ---------------------------------------------------------------------------
// Videos

export interface VideoFacts {
  title?: string;
  creator?: string;
  cover?: string;
}

export async function videoFacts(url: string): Promise<VideoFacts> {
  const id = youtubeId(url);
  if (!id) return {};
  // The picture always exists; the rest needs the network, and a public video.
  const cover = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  try {
    const o = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
    return { title: String(o.title ?? ''), creator: String(o.author_name ?? ''), cover };
  } catch {
    return { cover };
  }
}
