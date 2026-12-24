/**
 * The media library (decision 0018): one shape for what the catalogues know,
 * whichever answers, and what a pasted address is. Pure: fetching is the
 * app's job (apps/web/src/data/catalog.ts).
 */
import type { Id, PropertyValues } from './types';

export type MediaKind = 'game' | 'movie' | 'series' | 'anime' | 'manga' | 'book';

export const MEDIA_KINDS: ReadonlyArray<{ kind: MediaKind; label: string; plural: string; unit: string | null }> = [
  { kind: 'game', label: 'Jeu', plural: 'Jeux', unit: null },
  { kind: 'movie', label: 'Film', plural: 'Films', unit: null },
  { kind: 'series', label: 'Série', plural: 'Séries', unit: 'épisode' },
  { kind: 'anime', label: 'Anime', plural: 'Animes', unit: 'épisode' },
  { kind: 'manga', label: 'Manga', plural: 'Mangas', unit: 'chapitre' },
  { kind: 'book', label: 'Livre', plural: 'Livres', unit: 'page' },
];

export interface CatalogItem {
  /** "anilist:154587": the catalogue and its id. */
  ref: string;
  kind: MediaKind;
  title: string;
  /** Another title people may know it by. */
  subtitle?: string;
  year?: number;
  creator?: string;
  genres?: string[];
  cover?: string;
  url?: string;
  /** Episodes, chapters or pages. */
  total?: number;
  steamId?: number;
  malId?: number;
  tmdbId?: number;
}

/** The property that says which entry of an outside account an object is. */
export const ACCOUNT_KEYS = { steam: 'steam_id', mal: 'mal_id', tmdb: 'tmdb_id' } as const;

/** Derived from the catalogue's id: added from two devices, it is still one object. */
export const mediaObjectId = (spaceId: Id, ref: string): Id => `media:${spaceId}:${ref}`;

export function mediaProperties(item: CatalogItem): PropertyValues {
  const all: PropertyValues = {
    media_kind: item.kind,
    year: item.year ?? null,
    creator: item.creator ?? null,
    genres: item.genres?.join(', ') || null,
    total: item.total ?? null,
    url: item.url ?? null,
    cover: item.cover ?? null,
    ref: item.ref,
    steam_id: item.steamId ?? null,
    mal_id: item.malId ?? null,
    tmdb_id: item.tmdbId ?? null,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null));
}

type Json = Record<string, unknown>;
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const count = (v: unknown) => (typeof v === 'number' && v > 0 ? v : undefined);
const yearOf = (v: unknown) => {
  const y = Number(String(v ?? '').slice(0, 4));
  return y > 1000 ? y : undefined;
};
/** Drops what is unknown, so an item only says what its catalogue said. */
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))) as T;

/** The tall picture Steam keeps of each game. */
export const steamCover = (id: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`;

export function fromAniList(json: Json, kind: 'anime' | 'manga'): CatalogItem {
  const t = (json.title ?? {}) as Json;
  const title = text(t.english) ?? text(t.romaji) ?? text(t.native) ?? 'Sans titre';
  const people = kind === 'anime' ? list(((json.studios ?? {}) as Json).nodes).map((n) => text(n.name)) : list(((json.staff ?? {}) as Json).nodes).map((n) => text(((n.name ?? {}) as Json).full));
  return clean({
    // The same work found through AniList or MyAnimeList is the same object.
    ref: count(json.idMal) ? `mal:${kind}:${String(json.idMal)}` : `anilist:${String(json.id)}`,
    kind,
    title,
    subtitle: text(t.romaji) !== title ? text(t.romaji) : undefined,
    year: yearOf(((json.startDate ?? {}) as Json).year),
    creator: people.find(Boolean),
    genres: Array.isArray(json.genres) ? (json.genres as string[]) : undefined,
    cover: text(((json.coverImage ?? {}) as Json).large),
    url: text(json.siteUrl),
    total: count(kind === 'anime' ? json.episodes : json.chapters),
    malId: count(json.idMal),
  });
}

export function fromOpenLibrary(json: Json): CatalogItem {
  return clean({
    ref: `openlibrary:${String(json.key).split('/').at(-1)}`,
    kind: 'book' as const,
    title: text(json.title) ?? 'Sans titre',
    year: yearOf(json.first_publish_year),
    creator: Array.isArray(json.author_name) ? (json.author_name as string[]).slice(0, 2).join(', ') || undefined : undefined,
    cover: count(json.cover_i) ? `https://covers.openlibrary.org/b/id/${String(json.cover_i)}-M.jpg` : undefined,
    url: `https://openlibrary.org${String(json.key)}`,
    total: count(json.number_of_pages_median),
  });
}

export function fromTvMaze(json: Json): CatalogItem {
  return clean({
    ref: `tvmaze:${String(json.id)}`,
    kind: 'series' as const,
    title: text(json.name) ?? 'Sans titre',
    year: yearOf(json.premiered),
    creator: text(((json.network ?? json.webChannel ?? {}) as Json).name),
    genres: Array.isArray(json.genres) ? (json.genres as string[]) : undefined,
    cover: text(((json.image ?? {}) as Json).medium),
    url: text(json.url),
  });
}

export function fromCheapShark(json: Json): CatalogItem {
  const steamId = Number(json.steamAppID) || undefined;
  return clean({
    ref: steamId ? `steam:${steamId}` : `cheapshark:${String(json.gameID)}`,
    kind: 'game' as const,
    title: text(json.external) ?? 'Sans titre',
    cover: steamId ? steamCover(steamId) : text(json.thumb),
    url: steamId ? `https://store.steampowered.com/app/${steamId}` : undefined,
    steamId,
  });
}

export function fromSteamStore(json: Json): CatalogItem {
  const id = Number(json.id);
  return { ref: `steam:${id}`, kind: 'game', title: text(json.name) ?? 'Sans titre', cover: steamCover(id), url: `https://store.steampowered.com/app/${id}`, steamId: id };
}

export function fromIgdb(json: Json): CatalogItem {
  // 1 is Steam in IGDB's list of stores.
  const steam = list(json.external_games).find((e) => e.external_game_source === 1 || e.category === 1);
  const steamId = Number(steam?.uid) || undefined;
  const image = text(((json.cover ?? {}) as Json).image_id);
  const released = count(json.first_release_date);
  return clean({
    // The same game found through Steam or IGDB is the same object.
    ref: steamId ? `steam:${steamId}` : `igdb:${String(json.id)}`,
    kind: 'game' as const,
    title: text(json.name) ?? 'Sans titre',
    year: released ? new Date(released * 1000).getUTCFullYear() : undefined,
    creator: list(json.involved_companies).filter((c) => c.developer !== false).map((c) => text(((c.company ?? {}) as Json).name)).find(Boolean),
    genres: list(json.genres).flatMap((g) => text(g.name) ?? []),
    cover: image ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${image}.jpg` : steamId ? steamCover(steamId) : undefined,
    url: steamId ? `https://store.steampowered.com/app/${steamId}` : text(json.url),
    steamId,
  });
}

export function fromTmdb(json: Json, kind: 'movie' | 'series'): CatalogItem {
  const path = kind === 'movie' ? 'movie' : 'tv';
  const title = text(json.title) ?? text(json.name) ?? 'Sans titre';
  const original = text(json.original_title) ?? text(json.original_name);
  return clean({
    ref: `tmdb:${path}:${String(json.id)}`,
    kind,
    title,
    subtitle: original !== title ? original : undefined,
    year: yearOf(json.release_date ?? json.first_air_date),
    cover: text(json.poster_path) ? `https://image.tmdb.org/t/p/w342${String(json.poster_path)}` : undefined,
    url: `https://www.themoviedb.org/${path}/${String(json.id)}`,
    total: kind === 'series' ? count(json.number_of_episodes) : undefined,
    tmdbId: count(json.id),
  });
}

/** Values of a Wikidata property. */
export function claims(entity: Json, property: string): string[] {
  return list(((entity.claims ?? {}) as Json)[property])
    .map((c) => (((c.mainsnak ?? {}) as Json).datavalue as Json | undefined)?.value)
    .flatMap((v) => (typeof v === 'string' ? v : typeof (v as Json | undefined)?.time === 'string' ? String((v as Json).time).replace(/^\+/, '') : []));
}

/** In French, else in English, else what Wikidata files under « every language » (names that never change). */
function titleOf(entity: Json): string {
  const labels = (entity.labels ?? {}) as Record<string, Json>;
  return text(labels.fr?.value) ?? text(labels.en?.value) ?? text(labels.mul?.value) ?? String(entity.id);
}

/** Films without TMDB: Wikidata knows them all, without a poster. */
export function fromWikidata(entity: Json): CatalogItem {
  const tmdbId = Number(claims(entity, 'P4947')[0]) || undefined;
  return clean({
    ref: tmdbId ? `tmdb:movie:${tmdbId}` : `wikidata:${String(entity.id)}`,
    kind: 'movie' as const,
    title: titleOf(entity),
    year: claims(entity, 'P577').map(yearOf).filter((y) => y !== undefined).sort()[0],
    url: tmdbId ? `https://www.themoviedb.org/movie/${tmdbId}` : `https://www.wikidata.org/wiki/${String(entity.id)}`,
    tmdbId,
  });
}

/** Games not on sale yet, which the shops do not list. */
export function gameFromWikidata(entity: Json): CatalogItem {
  const steamId = Number(claims(entity, 'P1733')[0]) || undefined;
  return clean({
    ref: steamId ? `steam:${steamId}` : `wikidata:${String(entity.id)}`,
    kind: 'game' as const,
    title: titleOf(entity),
    year: claims(entity, 'P577').map(yearOf).filter((y) => y !== undefined).sort()[0],
    cover: steamId ? steamCover(steamId) : undefined,
    url: steamId ? `https://store.steampowered.com/app/${steamId}` : `https://www.wikidata.org/wiki/${String(entity.id)}`,
    steamId,
  });
}

// ---------------------------------------------------------------------------
// Where to watch

export interface WatchOffer {
  name: string;
  url: string;
  /** Straight to the title, rather than to a search or a page that leads there. */
  direct: boolean;
  how: 'subscription' | 'free' | 'rent' | 'buy' | 'unknown';
  logo?: string;
}

const encoded = encodeURIComponent;
/** What each service calls a title on Wikidata, its page, and its search. */
const SERVICES: ReadonlyArray<{ match: RegExp; property?: { movie?: string; series?: string }; page?: (id: string, kind: 'movie' | 'series') => string; search?: (q: string) => string }> = [
  { match: /netflix/i, property: { movie: 'P1874', series: 'P1874' }, page: (id) => `https://www.netflix.com/title/${id}`, search: (q) => `https://www.netflix.com/search?q=${encoded(q)}` },
  { match: /prime video|amazon/i, property: { movie: 'P8055', series: 'P8055' }, page: (id) => `https://www.primevideo.com/detail/${id}`, search: (q) => `https://www.primevideo.com/search/?phrase=${encoded(q)}` },
  { match: /apple tv/i, property: { movie: 'P9586', series: 'P9751' }, page: (id, kind) => `https://tv.apple.com/${kind === 'movie' ? 'movie' : 'show'}/${id}` },
  { match: /crunchyroll/i, search: (q) => `https://www.crunchyroll.com/search?q=${encoded(q)}` },
  { match: /arte/i, search: (q) => `https://www.arte.tv/fr/search/?q=${encoded(q)}` },
  { match: /youtube/i, search: (q) => `https://www.youtube.com/results?search_query=${encoded(q)}` },
];

/** Offers of one country, from TMDB (JustWatch data), each with the most direct link known. */
export function watchOffers(country: unknown, entity: Json | null, title: string, kind: 'movie' | 'series'): WatchOffer[] {
  const c = (country ?? {}) as Json;
  const fallback = text(c.link) ?? 'https://www.themoviedb.org';
  const out = new Map<string, WatchOffer>();
  const groups: Array<[string, WatchOffer['how']]> = [['free', 'free'], ['ads', 'free'], ['flatrate', 'subscription'], ['rent', 'rent'], ['buy', 'buy']];
  for (const [key, how] of groups)
    for (const p of list(c[key])) {
      const name = text(p.provider_name) ?? '';
      if (!name || out.has(name)) continue;
      const service = SERVICES.find((s) => s.match.test(name));
      const id = entity && service?.property?.[kind] ? claims(entity, service.property[kind]!)[0] : undefined;
      out.set(name, clean({ name, how, direct: Boolean(id), url: id && service?.page ? service.page(id, kind) : (service?.search?.(title) ?? fallback), logo: text(p.logo_path) ? `https://image.tmdb.org/t/p/w92${String(p.logo_path)}` : undefined }));
    }
  return [...out.values()];
}

/** Without TMDB: pages known to exist, though not in which country. */
export function knownPages(entity: Json, kind: 'movie' | 'series'): WatchOffer[] {
  const names = ['Netflix', 'Prime Video', 'Apple TV'];
  return names.flatMap((name) => {
    const service = SERVICES.find((s) => s.match.test(name))!;
    const id = claims(entity, service.property![kind]!)[0];
    return id ? [{ name, url: service.page!(id, kind), direct: true, how: 'unknown' as const }] : [];
  });
}

/** Official streaming pages AniList lists for an anime. */
export function aniListOffers(links: unknown): WatchOffer[] {
  const seen = new Set<string>();
  return list(links)
    .filter((l) => l.type === 'STREAMING' && /^https:/.test(String(l.url)) && !seen.has(String(l.site)) && seen.add(String(l.site)))
    .map((l) => ({ name: String(l.site), url: String(l.url), direct: true, how: 'unknown' as const }));
}

// ---------------------------------------------------------------------------
// Addresses

/** The id of a YouTube video, from any of its addresses. */
export function youtubeId(url: string): string | null {
  const m = url.match(/^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i);
  return m ? m[1]! : null;
}

/** The first web address in a text: phones share "title + address" in one go. */
export function findUrl(input: string): string | null {
  const m = input.match(/https?:\/\/[^\s<>"']+/i) ?? input.trim().match(/^(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i);
  if (!m) return null;
  const candidate = m[0].replace(/[),.;!?]+$/, '');
  try {
    const url = new URL(/^https?:/i.test(candidate) ? candidate : `https://${candidate}`);
    return url.href;
  } catch {
    return null;
  }
}

export const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** "exemple.fr/ma-page-utile" → "Ma page utile": a title to start from. */
export function titleFromUrl(url: string): string {
  let last = new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '';
  try {
    last = decodeURIComponent(last);
  } catch {
    // Accents written before UTF-8 ("caf%E9"): the site's name says more than these.
    return siteOf(url);
  }
  last = last.replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').trim();
  return last && /[a-z]{3}/i.test(last) && last.length < 80 ? last.charAt(0).toLocaleUpperCase('fr') + last.slice(1) : siteOf(url);
}

/** One link, one object: the same address with or without its trackers. */
export function linkRef(url: string): string {
  const id = youtubeId(url);
  if (id) return `youtube:${id}`;
  const u = new URL(url);
  for (const key of [...u.searchParams.keys()]) if (/^(?:utm_|fbclid$|gclid$|si$|mc_|igsh)/i.test(key)) u.searchParams.delete(key);
  u.hash = '';
  return `url:${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`;
}

/** Only an https picture is ever loaded. */
export function coverOf(object: { properties: PropertyValues }): string | null {
  const { cover } = object.properties;
  return typeof cover === 'string' && /^https:\/\//.test(cover) ? cover : null;
}

/** How far along, from 0 to 1, when there is an end to it. */
export function progressOf(properties: PropertyValues): number | null {
  const { progress, total } = properties;
  if (typeof progress !== 'number' || typeof total !== 'number' || progress <= 0 || total <= 0) return null;
  return Math.min(1, progress / total);
}

/**
 * At this episode or chapter: being in it says "en cours", at the last one
 * "terminé". Back before the first, the state stays what one said it was.
 * The Android widget follows the same rule (decision 0042, media-cases.json).
 */
export function atProgress(properties: PropertyValues, at: number): PropertyValues {
  const total = typeof properties.total === 'number' && properties.total > 0 ? properties.total : null;
  if (total !== null && at >= total) return { progress: total, status: 'done' };
  if (at <= 0) return { progress: 0 };
  return { progress: at, ...(properties.status === 'in_progress' ? {} : { status: 'in_progress' }) };
}

/** One more episode or chapter. */
export const oneMore = (properties: PropertyValues): PropertyValues => atProgress(properties, (typeof properties.progress === 'number' ? properties.progress : 0) + 1);
