import { rankFound, readIgn, readMeteo, townsIn, type Found } from '@alvea/model/atlas';
import type { GeoPoint } from '@alvea/model';
import { create } from 'zustand';

/**
 * What the map asks outside (decision 0060), free and without a key: its
 * drawing from OpenFreeMap, the places one looks for from the IGN and Open-Meteo
 * (GeoNames). Nothing leaves before one has said yes, on this device; then only
 * the words one looks for and the part of the world one looks at.
 */
export const TILES = 'https://tiles.openfreemap.org/planet';
const IGN = 'https://data.geopf.fr/geocodage/search';
const METEO = 'https://geocoding-api.open-meteo.com/v1/search';

const KEY = 'alvea.map';
/** null: not asked yet. */
type Yes = boolean | null;
const read = (): Yes => {
  const said = localStorage.getItem(KEY);
  return said === 'oui' ? true : said === 'non' ? false : null;
};
export const useAtlas = create<{ yes: Yes }>(() => ({ yes: read() }));
export function allowMap(yes: boolean) {
  localStorage.setItem(KEY, yes ? 'oui' : 'non');
  useAtlas.setState({ yes });
}

async function ask(url: string, params: Record<string, string>): Promise<unknown> {
  const answer = await fetch(`${url}?${new URLSearchParams(params)}`, { credentials: 'omit', referrerPolicy: 'origin', signal: AbortSignal.timeout(12_000) });
  if (!answer.ok) throw new Error(`${answer.status}`);
  return answer.json();
}

/** What was looked for since the app opened: the same words are not sent twice. */
const asked = new Map<string, Promise<Found[]>>();

async function lookUp(text: string): Promise<Found[]> {
  const towns = townsIn(text);
  const calls = await Promise.allSettled([
    ask(IGN, { q: text.slice(0, 180), index: 'address', limit: '6' }).then(readIgn),
    ask(IGN, { q: text.slice(0, 180), index: 'poi', limit: '10' }).then(readIgn),
    ...towns.map((name) => ask(METEO, { name, count: '6', language: 'fr', format: 'json' }).then(readMeteo)),
  ]);
  const found = calls.flatMap((c) => (c.status === 'fulfilled' ? [c.value] : []));
  if (found.length === 0) throw new Error('offline');
  return found.flat();
}

/** Where that is, the most likely first. Throws when nobody answers. */
export async function searchPlaces(text: string, near: GeoPoint | null): Promise<Found[]> {
  const key = text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
  let answer = asked.get(key);
  if (!answer) {
    answer = lookUp(key);
    asked.set(key, answer);
    answer.catch(() => asked.delete(key));
  }
  return rankFound(text, await answer, near);
}

/** Where the device is: asked the moment one touches « Ici », and never kept. */
export function whereAmI(): Promise<GeoPoint> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Cet appareil ne sait pas dire où il est.'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'L’accès à la position est refusé : il se change dans les réglages du navigateur, pour ce site.' : 'La position n’a pas pu être trouvée. Réessaie, ou touche la carte.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  });
}
