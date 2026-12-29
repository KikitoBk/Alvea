import { formatWhen, sayPoint, type GeoPoint, type Id, type Where } from '@alvea/model';
import { findKnown, knownAt, knownPlaces, nearestName, type Found, type Known, type Lettered } from '@alvea/model/atlas';
import { History, LocateFixed, MapPin, Search } from 'lucide-react';
import type { Map } from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog } from '../components/Dialog';
import { searchPlaces, useAtlas, whereAmI } from '../data/atlas';
import { useMembers, useObjectIndex, useSpaces } from '../data/hooks';
import { Consent } from './Consent';
import { FRANCE, NoMap, Pinned, useMap } from './useMap';

export interface Picking {
  title: string;
  /** Where it is said to be. */
  where: Where | null;
  /** Looked for at once: an address that is not on the map yet. */
  ask?: string;
  /** Written elsewhere (Google): only the point is chosen. */
  named?: string;
  /** Whose members will see it. */
  spaceId: Id | null;
  /** How many things it is for. */
  count?: number;
  /** When it was taken: kept with the place, unless one says no. */
  taken?: string;
  onKeep(where: Where, taken: boolean): void;
  onRemove?(): void;
  onClose(): void;
}

/** What is written on the map, where it is loaded. */
export function lettersOf(map: Map): Lettered[] {
  if (!map.getSource('tiles')) return [];
  return map.querySourceFeatures('tiles', { sourceLayer: 'place' }).flatMap((f) => {
    const p = f.properties as Record<string, unknown>;
    const name = p['name:fr'] ?? p['name:latin'] ?? p.name;
    if (f.geometry.type !== 'Point' || typeof name !== 'string') return [];
    const [lon, lat] = f.geometry.coordinates as [number, number];
    return [{ name, class: String(p.class), at: { lat, lon } }];
  });
}
/** What one would call a point: as one did before, else by the town it is in. */
export const nameAt = (map: Map, known: readonly Known[], at: GeoPoint): string => knownAt(known, at)?.name ?? nearestName(lettersOf(map), at);

type Line = { key: string; name: string; label: string; at: GeoPoint; known: boolean; near: number };
const lineOf = (f: Found | Known): Line => ({ key: `${f.name} ${f.at.lat} ${f.at.lon}`, name: f.name, label: 'label' in f ? f.label : f.count > 1 ? `${f.count} éléments` : 'déjà utilisé', at: f.at, known: 'count' in f, near: 'people' in f && f.people > 0 ? 11 : 15 });

/**
 * Where something is (decision 0060): one name, looked for among one's own places
 * first, then outside if one said yes; or a touch on the map, or « Ici ».
 */
export default function PlacePicker({ title, where, ask, named, spaceId, count = 1, taken, onKeep, onRemove, onClose }: Picking) {
  const yes = useAtlas((s) => s.yes);
  const index = useObjectIndex();
  const known = useMemo(() => knownPlaces(index.values()), [index]);
  const others = useMembers(spaceId).length;
  const space = useSpaces().find((s) => s.id === spaceId);

  const [text, setText] = useState(where?.name || (named ? '' : (ask ?? '')));
  const [at, setAt] = useState<GeoPoint | null>(where?.at ?? null);
  const [withDate, setWithDate] = useState(true);
  /** What is looked for; null: one has chosen. */
  const [wanted, setWanted] = useState<string | null>(where?.at ? null : (ask ?? null));
  const [found, setFound] = useState<{ for: string; lines: Line[]; failed: boolean } | null>(null);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The name comes from the point: another point gives another. */
  const auto = useRef(false);

  const box = useRef<HTMLDivElement>(null);
  const { map, failed } = useMap(box, () => (where?.at ? { center: [where.at.lon, where.at.lat], zoom: 12 } : known[0] ? { center: [known[0].at.lon, known[0].at.lat], zoom: 5 } : FRANCE), 'Carte');
  const go = (to: GeoPoint, zoom: number) => map?.easeTo({ center: [to.lon, to.lat], zoom: Math.max(zoom, map.getZoom() > zoom + 3 ? zoom : map.getZoom()), duration: 500 });

  // One's own, at once; then what the services answer, when one stops writing.
  const query = wanted?.trim() ?? '';
  const mine = useMemo(() => (query ? findKnown(known, query).slice(0, 4).map(lineOf) : []), [known, query]);
  const proposing = useRef(ask);
  useEffect(() => {
    if (yes !== true || query.length < 3) return;
    let here = true;
    const t = window.setTimeout(
      () =>
        void searchPlaces(query, map && map.getZoom() > 5 ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : (known[0]?.at ?? null)).then(
          (all) => here && setFound({ for: query, lines: all.map(lineOf), failed: false }),
          () => here && setFound({ for: query, lines: [], failed: true }),
        ),
      query === ask ? 0 : 350,
    );
    return () => {
      here = false;
      window.clearTimeout(t);
    };
  }, [query, yes]); // eslint-disable-line react-hooks/exhaustive-deps
  const theirs = found?.for === query ? found.lines.filter((l) => !mine.some((m) => m.name === l.name && Math.abs(m.at.lat - l.at.lat) + Math.abs(m.at.lon - l.at.lon) < 0.05)) : [];
  const lines = query ? [...mine, ...theirs] : [];
  const looking = yes === true && query.length >= 3 && found?.for !== query;

  // An address one came to place: the first answer is shown on the map, and nothing is kept.
  const first = lines[0];
  useEffect(() => {
    if (!proposing.current || !map || !first || looking) return;
    proposing.current = undefined;
    setAt(first.at);
    go(first.at, first.near);
  }, [map, first, looking]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (l: Line) => {
    auto.current = false;
    proposing.current = undefined;
    if (!named) setText(l.name);
    setAt(l.at);
    setWanted(null);
    setProblem(null);
    go(l.at, l.near);
  };
  const put = (to: GeoPoint) => {
    proposing.current = undefined;
    setAt(to);
    setWanted(null);
    setProblem(null);
    if (!named && map && (auto.current || !text.trim())) {
      setText(nameAt(map, known, to));
      auto.current = true;
    }
  };
  // A photo knows where, not how that is called: what is written there on the map is offered.
  useEffect(() => {
    if (!map || named || !where?.at || where.name) return;
    const to = where.at;
    const name = () => setText((said) => {
      const found = said ? '' : nameAt(map, known, to);
      if (found) auto.current = true;
      return found || said;
    });
    name();
    map.once('idle', name);
    return () => {
      map.off('idle', name);
    };
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef(put);
  latest.current = put;
  useEffect(() => {
    if (!map) return;
    const onClick = (e: { lngLat: { lat: number; lng: number } }) => latest.current({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, [map]);
  const here = () => {
    setLocating(true);
    setProblem(null);
    void whereAmI()
      .then((to) => {
        latest.current(to);
        go(to, 15);
      }, (e: Error) => setProblem(e.message))
      .finally(() => setLocating(false));
  };

  const name = named ?? text.trim();
  const can = at !== null || (!named && name !== '');
  const keep = () => {
    if (!can) return;
    onKeep({ name, at }, Boolean(taken) && withDate);
    onClose();
  };
  return createPortal(
    <Dialog title={title} onClose={onClose}>
      <form
        data-testid="place-picker"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (wanted !== null && lines[0]) choose(lines[0]);
          else keep();
        }}
      >
        {named && <p className="-mt-1 leading-snug text-ink-muted">{named}</p>}
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute top-3 left-3 text-ink-faint" aria-hidden />
            <input
              autoFocus={!at && !ask && !window.matchMedia('(pointer: coarse)').matches}
              aria-label={named ? 'Chercher un lieu' : 'Nom du lieu'}
              placeholder={named ? 'Chercher autre chose' : 'Une ville, une adresse, un nom à toi'}
              value={text}
              autoComplete="off"
              enterKeyHint="search"
              onChange={(e) => {
                auto.current = false;
                proposing.current = undefined;
                setText(e.target.value);
                setWanted(e.target.value);
              }}
              className="h-10 w-full rounded-xl bg-field pr-3 pl-9 text-[16px] ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber"
            />
          </label>
          <button type="button" onClick={here} disabled={locating} title="Là où je suis" className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 font-medium text-ink-muted ring-1 ring-line ring-inset hover:bg-ink/[0.06] hover:text-ink disabled:opacity-60">
            <LocateFixed size={16} className={locating ? 'animate-pulse' : ''} /> Ici
          </button>
        </div>
        {problem && (
          <p role="alert" className="px-1 text-[13.5px] leading-snug text-danger">
            {problem}
          </p>
        )}
        {query !== '' && (
          <div className="-mt-1">
            <ul aria-label="Lieux trouvés" className="max-h-52 overflow-y-auto overscroll-contain">
              {lines.map((l) => (
                <li key={l.key}>
                  <button type="button" onClick={() => choose(l)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-ink/[0.07] focus-visible:bg-ink/[0.09]">
                    <span className="shrink-0 text-ink-faint">{l.known ? <History size={16} /> : <MapPin size={16} />}</span>
                    <span className="min-w-0 truncate font-medium">{l.name}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-ink-faint">{l.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            {yes === true && !looking && lines.length === 0 && query.length >= 3 && <p className="px-2.5 py-1.5 text-ink-muted">{found?.failed ? 'Pas de réseau pour chercher : touche la carte à cet endroit.' : 'Rien de ce nom : touche la carte à cet endroit.'}</p>}
            {looking && <p className="px-2.5 py-1.5 text-ink-faint">Recherche…</p>}
          </div>
        )}
        {yes !== true && <Consent small />}
        <div className="map-ground relative h-64 overflow-hidden rounded-2xl ring-1 ring-line max-sm:h-60">
          <div ref={box} className="isolate h-full w-full" />
          {failed && <NoMap />}
          {map && at && (
            <Pinned map={map} at={at} anchor="bottom">
              <span className="map-drop" data-testid="picked-point" aria-hidden />
            </Pinned>
          )}
          <p className="menu-solid pointer-events-none absolute top-2.5 left-2.5 max-w-[80%] rounded-full px-3 py-1 text-[12.5px]">{at ? sayPoint(at) : 'Touche la carte pour y poser le lieu'}</p>
        </div>
        {taken && (
          <label className="flex items-center gap-2.5 px-1">
            <input type="checkbox" checked={withDate} onChange={(e) => setWithDate(e.target.checked)} className="size-4 accent-amber" />
            <span>
              Garder aussi {count > 1 ? 'les dates de prise de vue' : 'la date'} <span className="text-ink-faint">{count > 1 ? `à partir du ${formatWhen(taken)}` : formatWhen(taken)}</span>
            </span>
          </label>
        )}
        {others > 1 && space && (
          <p className="px-1 text-[13.5px] leading-snug text-ink-muted" data-testid="who-sees">
            Les {others} membres de « {space.name} » verront ce lieu.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onRemove && (
            <button
              type="button"
              onClick={() => {
                onRemove();
                onClose();
              }}
              className="mr-auto h-11 rounded-xl px-3 font-medium text-ink-muted hover:bg-danger/10 hover:text-danger"
            >
              Retirer le lieu
            </button>
          )}
          <button type="button" onClick={keep} disabled={!can} className="btn-amber h-11 rounded-xl px-5 font-semibold disabled:opacity-50">
            {count > 1 ? `Garder pour les ${count}` : 'Garder'}
          </button>
        </div>
      </form>
    </Dialog>,
    document.body,
  );
}
