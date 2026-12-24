import { describe, expect, it } from 'vitest';
import cases from './media-cases.json';
import type { PropertyValues } from './types';
import { aniListOffers, atProgress, findUrl, formatMinutes, fromAniList, fromCheapShark, fromIgdb, fromOpenLibrary, fromTmdb, fromTvMaze, fromWikidata, knownPages, linkRef, mediaProperties, oneMore, titleFromUrl, watchOffers, youtubeId } from './index';

describe('catalogues', () => {
  it('reads each into the same shape', () => {
    expect(fromAniList({ id: 1, idMal: 2, title: { english: 'Frieren', romaji: 'Sousou no Frieren' }, startDate: { year: 2023 }, episodes: 28, coverImage: { large: 'c' }, studios: { nodes: [{ name: 'Madhouse' }] }, genres: ['Drama'] }, 'anime')).toEqual({
      ref: 'mal:anime:2', kind: 'anime', title: 'Frieren', subtitle: 'Sousou no Frieren', year: 2023, creator: 'Madhouse', genres: ['Drama'], cover: 'c', total: 28, malId: 2,
    });
    expect(fromOpenLibrary({ key: '/works/OL1W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 9 })).toMatchObject({ ref: 'openlibrary:OL1W', creator: 'Frank Herbert', year: 1965, cover: 'https://covers.openlibrary.org/b/id/9-M.jpg' });
    expect(fromTvMaze({ id: 3, name: 'Dark', premiered: '2017-12-01', webChannel: { name: 'Netflix' }, image: null })).toEqual({ ref: 'tvmaze:3', kind: 'series', title: 'Dark', year: 2017, creator: 'Netflix' });
    expect(fromTmdb({ id: 5, title: 'Dune', original_title: 'Dune: Part One', release_date: '2021-09-15', poster_path: '/p.jpg' }, 'movie')).toMatchObject({ ref: 'tmdb:movie:5', tmdbId: 5, year: 2021, subtitle: 'Dune: Part One', cover: 'https://image.tmdb.org/t/p/w342/p.jpg' });
  });

  it('makes one object of a game found through IGDB or through Steam', () => {
    const a = fromCheapShark({ gameID: '1', steamAppID: '1145360', external: 'Hades', thumb: 't' });
    const b = fromIgdb({ id: 9, name: 'Hades', external_games: [{ external_game_source: 5, uid: 'x' }, { external_game_source: 1, uid: '1145360' }], first_release_date: 1600300800, cover: { image_id: 'co' } });
    expect(a.ref).toBe('steam:1145360');
    expect(b.ref).toBe(a.ref);
    expect(b.year).toBe(2020);
    expect(mediaProperties(a)).toEqual({ media_kind: 'game', url: 'https://store.steampowered.com/app/1145360', cover: a.cover, ref: a.ref, steam_id: 1145360 });
  });
});

describe('where to watch', () => {
  const claim = (value: unknown) => [{ mainsnak: { datavalue: { value } } }];
  const entity = { id: 'Q1', labels: { fr: { value: 'Dune' } }, claims: { P1874: claim('80'), P577: claim({ time: '+2021-09-15T00:00:00Z' }), P4947: claim('5') } };

  it('reads a name that Wikidata files under every language at once', () => {
    expect(fromWikidata({ id: 'Q2', labels: { mul: { language: 'mul', value: 'Shrek 5' } }, claims: {} }).title).toBe('Shrek 5');
  });
  it('links straight to the title when its page is known, else to a search, else to TMDB', () => {
    const country = { link: 'https://tmdb/watch', flatrate: [{ provider_name: 'Netflix' }, { provider_name: 'Amazon Prime Video' }, { provider_name: 'Canal+' }], rent: [{ provider_name: 'Netflix' }] };
    expect(watchOffers(country, entity, 'Dune', 'movie')).toEqual([
      { name: 'Netflix', how: 'subscription', direct: true, url: 'https://www.netflix.com/title/80' },
      { name: 'Amazon Prime Video', how: 'subscription', direct: false, url: 'https://www.primevideo.com/search/?phrase=Dune' },
      { name: 'Canal+', how: 'subscription', direct: false, url: 'https://tmdb/watch' },
    ]);
    expect(watchOffers(undefined, null, 'Dune', 'movie')).toEqual([]);
    expect(knownPages(entity, 'movie').map((o) => o.name)).toEqual(['Netflix']);
    expect(fromWikidata(entity)).toMatchObject({ ref: 'tmdb:movie:5', title: 'Dune', year: 2021 });
  });

  it('keeps the official streaming pages of an anime', () => {
    const links = [{ site: 'Crunchyroll', url: 'https://c/1', type: 'STREAMING' }, { site: 'Crunchyroll', url: 'https://c/2', type: 'STREAMING' }, { site: 'Twitter', url: 'https://t', type: 'SOCIAL' }, { site: 'X', url: 'javascript:1', type: 'STREAMING' }];
    expect(aniListOffers(links).map((o) => o.url)).toEqual(['https://c/1']);
  });
});

describe('addresses', () => {
  it('knows a YouTube video under all its addresses', () => {
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ']) {
      expect(youtubeId(u)).toBe('dQw4w9WgXcQ');
      expect(linkRef(u)).toBe('youtube:dQw4w9WgXcQ');
    }
    expect(youtubeId('https://www.youtube.com/playlist?list=PL1')).toBeNull();
    expect(youtubeId('https://pasyoutube.com.exemple.fr/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
  it('finds the address in what a phone shares', () => {
    expect(findUrl('Regarde ça : https://exemple.fr/a?b=1).')).toBe('https://exemple.fr/a?b=1');
    expect(findUrl('exemple.fr/page')).toBe('https://exemple.fr/page');
    expect(findUrl('pas une adresse')).toBeNull();
    expect(findUrl('javascript:alert(1)')).toBeNull();
  });

  it('starts a title from an address, whatever is in it', () => {
    expect(titleFromUrl('https://www.exemple.fr/blog/ma-page-utile.html')).toBe('Ma page utile');
    expect(titleFromUrl('https://exemple.fr/caf%C3%A9-du-coin')).toBe('Café du coin');
    expect(titleFromUrl('https://exemple.fr/caf%E9-du-coin')).toBe('exemple.fr');
    expect(titleFromUrl('https://www.exemple.fr/100%25')).toBe('exemple.fr');
    expect(titleFromUrl('https://exemple.fr/')).toBe('exemple.fr');
    expect(linkRef('https://www.exemple.fr/a/?utm_source=x&id=2#h')).toBe('url:exemple.fr/a?id=2');
  });
  it('writes playing time the way people say it', () => {
    expect([45, 210, 7700].map(formatMinutes)).toEqual(['45 min', '3,5 h', '128 h']);
  });
});

describe('at a chapter', () => {
  // The Android widget runs the same ones (apps/android/core).
  it.each(cases)('$say', ({ properties, at, patch }) => expect(atProgress(properties as unknown as PropertyValues, at)).toEqual(patch));
  it('one more is the next one', () => {
    expect(oneMore({ progress: 57, status: 'in_progress' })).toEqual({ progress: 58 });
    expect(oneMore({})).toEqual({ progress: 1, status: 'in_progress' });
  });
});
