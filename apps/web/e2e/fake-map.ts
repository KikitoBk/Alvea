import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { BrowserContext } from '@playwright/test';
import type { FeatureCollection } from 'geojson';

/** Towns of the made-up map, as OpenFreeMap writes them. */
const TOWNS: Array<[name: string, kind: string, lat: number, lon: number]> = [
  ['Paris', 'city', 48.8566, 2.3522],
  ['Poitiers', 'city', 46.5802, 0.3404],
  ['Saint-Benoît', 'village', 46.5513, 0.3425],
  ['Lyon', 'city', 45.764, 4.8357],
  ['Bordeaux', 'city', 44.8378, -0.5792],
  ['Lisbonne', 'city', 38.7223, -9.1393],
  ['Porto', 'city', 41.1496, -8.6109],
  ['Coimbra', 'town', 40.2033, -8.4103],
];
const places: FeatureCollection = { type: 'FeatureCollection', features: TOWNS.map(([name, kind, lat, lon]) => ({ type: 'Feature', properties: { name, class: kind }, geometry: { type: 'Point', coordinates: [lon, lat] } })) };

const ANSWERS: Record<string, { ign?: Array<[name: string, city: string, dept: string, lat: number, lon: number]>; meteo?: Array<Record<string, unknown>> }> = {
  'musée sainte-croix, poitiers': { ign: [['Musée Sainte-Croix', 'Poitiers', '86', 46.5789, 0.3465]] },
  lisbonne: { meteo: [{ name: 'Lisbonne', latitude: 38.7223, longitude: -9.1393, country_code: 'PT', country: 'Portugal', admin1: 'Lisbonne', population: 545923 }] },
};

/** The services of the map, answered here: no test depends on them, and what they are told is kept. */
export async function mapServices(context: BrowserContext, { layers = {} }: { layers?: Record<string, FeatureCollection> } = {}) {
  const asked: URL[] = [];
  const service = { asked, down: false, searched: () => asked.filter((u) => u.pathname.endsWith('/search')).map((u) => u.searchParams.get('q') ?? u.searchParams.get('name')!) };
  const cut = Object.entries({ place: places, ...layers }).map(([name, data]) => [name, new GeoJSONVT(data, { maxZoom: 14, buffer: 256, tolerance: 2 })] as const);
  await context.route(/^https:\/\/(tiles\.openfreemap\.org|data\.geopf\.fr|geocoding-api\.open-meteo\.com)\//, async (route) => {
    const url = new URL(route.request().url());
    asked.push(url);
    if (service.down) return route.abort();
    const headers = { 'access-control-allow-origin': '*' };
    if (url.pathname === '/planet') return route.fulfill({ headers, json: { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/planet/v1/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14, attribution: 'OpenFreeMap © OpenMapTiles, données OpenStreetMap' } });
    const [, z, x, y] = /(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(url.pathname) ?? [];
    if (z) {
      const tiles = Object.fromEntries(cut.flatMap(([name, index]) => { const t = index.getTile(Number(z), Number(x), Number(y)); return t ? [[name, t]] : []; }));
      return route.fulfill({ headers: { ...headers, 'content-type': 'application/x-protobuf' }, body: Buffer.from(fromGeojsonVt(tiles, { version: 2, extent: 4096 })) });
    }
    const words = (url.searchParams.get('q') ?? url.searchParams.get('name') ?? '').toLowerCase();
    if (url.hostname === 'data.geopf.fr') {
      const found = url.searchParams.get('index') === 'poi' ? (ANSWERS[words]?.ign ?? []) : [];
      return route.fulfill({ headers, json: { type: 'FeatureCollection', features: found.map(([toponym, city, dept, lat, lon]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { toponym, name: [toponym], city: [city], depcode: [dept], score: 0.9, _score: 0.9 } })) } });
    }
    return route.fulfill({ headers, json: { results: ANSWERS[words]?.meteo } });
  });
  return service;
}
