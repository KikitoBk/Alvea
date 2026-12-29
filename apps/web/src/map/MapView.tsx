import { dayOf, formatWhen, hasPicture, PLACE_KEY, placedAt, QUIET_TYPE_KEYS, TREE_TYPE, whereIs, writeWhere, type AlvObject, type GeoPoint, type Id, type ObjectType, type PropertyValues, type Space, type ViewConfig, type ViewDef, type Where } from '@alvea/model';
import { boundsOf, flat, gather, knownPlaces, lineOf, NEAREST_ZOOM, placesIn, sayPlaces, shortPlace, spotsOf, timeSteps, unplacedIn, visitsOf, wayOf, withNames, type Group, type Pin, type TreePlace, type Unplaced } from '@alvea/model/atlas';
import { Clock, Layers, Maximize, Minus, Pause, Play, Plus, X } from 'lucide-react';
import type { Map } from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Cover } from '../components/Cover';
import { MenuAt, MenuItem, Popover } from '../components/Menu';
import { useCarryObject } from '../components/MovePlace';
import { TypeIcon, typeColor } from '../components/ui';
import { asOne } from '../data/acts';
import { allowMap, useAtlas } from '../data/atlas';
import { useDb, useMembers, useObjectIndex, type TypeIndex } from '../data/hooks';
import { patchObject } from '../data/repo';
import { useUi } from '../state/ui';
import { stagePadding } from '../views/stage';
import { useViewObjects } from '../views/viewModel';
import { Consent } from './Consent';
import { drawLine } from './ground';
import { usePhotoFacts } from './photos';
import PlacePicker, { nameAt, type Picking } from './PlacePicker';
import { PUT_ON_MAP, useMapUi } from './state';
import { useTreePlaces } from './trees';
import { FRANCE, NoMap, Pinned, useMap, type Sight } from './useMap';

/** Where one was on each map, for as long as the app is open. */
const sights = new globalThis.Map<Id, Sight>();
/** Points nearer than this, on the screen, are one. */
const REACH = 60;
const NAMES = { pin: 50, width: 128, height: 22 };
/** Kept on each side of what one sees: nothing comes in late. */
const BESIDE = 0.4;

interface Thing extends Pin {
  object: AlvObject;
  name: string;
}
interface Holding extends Pin {
  place: TreePlace;
}

/** Room for what floats over the map, the panel of a thing included. */
const room = (map: Map) => {
  const p = stagePadding();
  const panel = useUi.getState().selectedId !== null && window.innerWidth >= 768 ? 424 : 0;
  // The bar, the days, the question asked first: as high as they are now.
  const low = map.getContainer().parentElement?.querySelector('.map-controls')?.getBoundingClientRect();
  const under = low ? window.innerHeight - low.top : parseFloat(p.bottom);
  // A name goes under a point, and half of it on each side.
  const [top, bottom] = [parseFloat(p.top) + 26, under + 58];
  const [left, right] = [parseFloat(p.left) + 34, Math.max(parseFloat(p.right), panel) + 40];
  // On a phone laid on its side they would leave nothing: a third of it stays for the map.
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const [x, y] = [Math.min(1, (w * 0.66) / (left + right)), Math.min(1, (h * 0.66) / (top + bottom))];
  return { top: top * y, left: left * x, right: right * x, bottom: bottom * y };
};

function fitTo(map: Map, points: readonly GeoPoint[], maxZoom: number, duration = 650) {
  const b = boundsOf(points);
  const pad = room(map);
  if (b) map.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: pad, maxZoom, duration });
}

/** How near one is, by quarters, and which part is around what one sees. */
function useSight(map: Map | null) {
  const [seen, setSeen] = useState<{ zoom: number; x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!map) return;
    const read = () => {
      const zoom = Math.round(map.getZoom() * 4) / 4;
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      const size = 512 * 2 ** zoom;
      const { lat, lng } = map.getCenter();
      const c = flat({ lat, lon: lng });
      // By steps: a point is drawn a little before one comes to it.
      const step = (v: number, by: number) => Math.round((v * size) / by) * by;
      setSeen((old) => {
        const next = { zoom, x: step(c.x, w * (BESIDE / 2)), y: step(c.y, h * (BESIDE / 2)), w, h };
        return old && (Object.keys(next) as Array<keyof typeof next>).every((k) => old[k] === next[k]) ? old : next;
      });
    };
    read();
    map.on('move', read);
    map.on('resize', read);
    return () => {
      map.off('move', read);
      map.off('resize', read);
    };
  }, [map]);
  return seen;
}
/** Those in sight: the others are not drawn. Once round the world is the same place. */
function inSight<T extends Pin>(groups: readonly Group<T>[], seen: NonNullable<ReturnType<typeof useSight>>): Group<T>[] {
  const size = 512 * 2 ** seen.zoom;
  const [halfW, halfH] = [seen.w * (0.5 + BESIDE), seen.h * (0.5 + BESIDE)];
  return groups.filter((g) => {
    const { x, y } = flat(g.at);
    const dx = Math.abs(((x * size - seen.x) % size + size * 1.5) % size - size / 2);
    return dx < halfW && Math.abs(y * size - seen.y) < halfH;
  });
}

/**
 * All that is somewhere, on a map (decision 0060). It is read from the place each
 * thing has: where one looks is the only thing of its own, and it is not kept.
 */
export default function MapView({
  view,
  objects,
  types,
  spaceId,
  onConfig,
  onCreate,
}: {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: globalThis.Map<string, Space>;
  showSpace: boolean;
  /** Where what is added goes. */
  spaceId: Id | null;
  onConfig?(config: Partial<ViewConfig>): Promise<void>;
  onCreate(properties: PropertyValues, typeKey?: string): Promise<Id | undefined>;
}) {
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const index = useObjectIndex();
  const known = useMemo(() => knownPlaces(index.values()), [index]);
  const yes = useAtlas((s) => s.yes);
  const box = useRef<HTMLDivElement>(null);
  const { map, failed } = useMap(box, () => sights.get(view.id) ?? FRANCE, 'Carte de ce qui est ici');
  const seen = useSight(map);
  // Shown as one asked at once, while it is written.
  const kept = view.config.map ?? NO_SETTINGS;
  const [trying, setTrying] = useState<NonNullable<ViewConfig['map']> | null>(null);
  const settings = trying ?? kept;
  const set = (patch: NonNullable<ViewConfig['map']>) => {
    const next = { ...settings, ...patch };
    setTrying(next);
    void onConfig?.({ map: next });
  };
  useEffect(() => {
    if (!trying) return;
    if (JSON.stringify(trying) === JSON.stringify(kept)) return setTrying(null);
    // Should it never come back as it was asked: someone else set it at the same time.
    const t = window.setTimeout(() => setTrying(null), 4000);
    return () => window.clearTimeout(t);
  }, [trying, kept]);

  // ------------------------------------------------ what is somewhere, and when
  const things = useMemo(
    () =>
      rows.flatMap((object): Thing[] => {
        const where = whereIs(object);
        return where?.at ? [{ id: object.id, ...where.at, weight: hasPicture(object) ? 1 : 0, object, name: where.name }] : [];
      }),
    [rows],
  );
  const today = dayOf(new Date());
  const visits = useMemo(() => visitsOf(things.map((t) => t.object), types.of), [things, types, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const steps = useMemo(() => timeSteps(visits), [visits]);
  /** The day reached; null: all of it, dated or not. */
  const [reached, setReached] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const step = reached === null || steps.length === 0 ? null : Math.min(reached, steps.length - 1);
  const until = useMemo(() => (step === null ? null : new Set(steps.slice(0, step + 1).flatMap((s) => s.ids))), [steps, step]);
  const now = useMemo(() => new Set(step === null ? [] : steps[step]!.ids), [steps, step]);
  const shown = useMemo(() => (until ? things.filter((t) => until.has(t.id)) : things), [things, until]);

  const trees = useTreePlaces();
  const theirs = useMemo(() => {
    const here = new Set(rows.filter((o) => o.typeId === TREE_TYPE).map((o) => o.id));
    return trees.filter((p) => here.has(p.tree)).map((place): Holding => ({ id: place.id, ...place.at, weight: place.events.length, place }));
  }, [trees, rows]);
  const family = settings.trees === true ? theirs : NONE;

  // ------------------------------------------------ what is drawn
  const zoom = seen?.zoom ?? 0;
  const groups = useMemo(() => gather(shown, zoom, REACH), [shown, zoom]);
  const old = useMemo(() => gather(family, zoom, 44), [family, zoom]);
  const inView = useMemo(() => (seen ? inSight(groups, seen) : []), [groups, seen]);
  const oldInView = useMemo(() => (seen ? inSight(old, seen) : []), [old, seen]);
  const named = useMemo(() => withNames([...inView, ...oldInView] as Group<Pin>[], zoom, NAMES), [inView, oldInView, zoom]);

  const inTime = useMemo(() => (step === null ? visits : visits.filter((v) => until!.has(v.id))), [visits, step, until]);
  useEffect(() => {
    if (!map) return;
    const [whole, done] = settings.route ? [lineOf(wayOf(visits)), lineOf(wayOf(inTime))] : [[], []];
    drawLine(map, 'way', step === null ? [] : whole);
    drawLine(map, 'done', done);
  }, [map, settings.route, visits, inTime, step]);

  // ------------------------------------------------ where one looks
  const all = [...shown, ...family];
  const latest = useRef(all);
  latest.current = all;
  const moved = useRef(sights.has(view.id));
  useEffect(() => {
    if (!map) return;
    const onMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) moved.current = true;
    };
    const keep = () => {
      const { lng, lat } = map.getCenter();
      if (moved.current) sights.set(view.id, { center: [lng, lat], zoom: map.getZoom() });
    };
    map.on('movestart', onMove);
    map.on('moveend', keep);
    return () => {
      map.off('movestart', onMove);
      map.off('moveend', keep);
    };
  }, [map, view.id]);
  const any = all.length > 0;
  // Everything in sight the first time; after that, one looks where one likes.
  useEffect(() => {
    if (map && any && !moved.current) fitTo(map, latest.current, 12, 0);
  }, [map, any]);
  const reveal = (points: readonly GeoPoint[]) => {
    if (!map || points.length === 0) return;
    const pad = room(map);
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const inside = points.every((p) => {
      const { x, y } = map.project([p.lon, p.lat]);
      return x >= pad.left - 30 && x <= w - pad.right + 10 && y >= pad.top - 20 && y <= h - pad.bottom + 20;
    });
    if (!inside) fitTo(map, points, Math.max(map.getZoom(), 5));
  };
  const nearer = (points: readonly GeoPoint[]) => {
    moved.current = true;
    if (map) fitTo(map, points, NEAREST_ZOOM);
  };
  const selected = useUi((s) => s.selectedId);
  useEffect(() => {
    const it = selected && things.find((t) => t.id === selected);
    if (it) reveal([it]);
  }, [selected, map]); // eslint-disable-line react-hooks/exhaustive-deps
  // Going through the days, one stays with what comes.
  const timed = useRef(false);
  useEffect(() => {
    if (step === null) timed.current = false;
    // Coming to them, all that has a date is in sight: a journey is seen whole.
    else if (!timed.current) {
      timed.current = true;
      nearer(visits.map((v) => v.at));
    } else reveal(things.filter((t) => now.has(t.id)));
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => {
      if (step === null || step >= steps.length - 1) setPlaying(false);
      else setReached(step + 1);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [playing, step, steps.length]);

  // ------------------------------------------------ adding there
  const adding = useMapUi((s) => s.adding);
  const members = useMembers(spaceId).length;
  useEffect(() => () => useMapUi.setState({ adding: null }), []);
  const make = useRef((_at: GeoPoint) => {});
  make.current = (at) => {
    useMapUi.setState({ adding: null });
    moved.current = true;
    void onCreate({ [PLACE_KEY]: writeWhere({ name: nameAt(map!, known, at), at }) }, adding ?? undefined).then((id) => id && useUi.getState().select(id));
  };
  useEffect(() => {
    if (!map || adding === null) return;
    const onClick = (e: { lngLat: { lat: number; lng: number } }) => make.current({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && useMapUi.setState({ adding: null });
    map.on('click', onClick);
    window.addEventListener('keydown', onKey);
    return () => {
      map.off('click', onClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [map, adding]);
  // Where no map can be drawn, it is made all the same.
  useEffect(() => {
    if (!failed || adding === null) return;
    useMapUi.setState({ adding: null });
    void onCreate({}, adding);
  }, [failed, adding]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------ what could be there
  const loose = useMemo(() => unplacedIn(rows), [rows]);
  const placeless = useMemo(() => rows.filter((o) => o.typeId === 'type.file' && !whereIs(o)), [rows]);
  const facts = usePhotoFacts(placeless);
  const photos = useMemo(() => spotsOf(placeless.flatMap((object): Thing[] => { const at = facts.get(object.id)?.at; return at ? [{ id: object.id, ...at, weight: 0, object, name: '' }] : []; })), [placeless, facts]);
  const [picking, setPicking] = useState<Omit<Picking, 'onClose'> | null>(null);
  /** As they are when one keeps the place: a window can stay open while something changes. */
  const latestRows = useRef(rows);
  latestRows.current = rows;
  const write = (what: string, objects: readonly AlvObject[], patch: (o: AlvObject) => PropertyValues) =>
    void asOne(what, async () => {
      for (const given of objects) {
        const o = latestRows.current.find((r) => r.id === given.id) ?? given;
        await patchObject(db, o.id, { properties: patch(o) }, types.of(o));
      }
    });
  const placeAddress = ({ name, objects }: Unplaced) =>
    setPicking({ title: 'Où est-ce ?', where: null, ask: name, named: name, spaceId: objects[0]!.spaceId, count: objects.length, onKeep: (to) => write(`lieu « ${name} »`, objects, (o) => placedAt(o, to)) });
  const placePhotos = (spot: Thing[]) => {
    const at: GeoPoint = { lat: spot[0]!.lat, lon: spot[0]!.lon };
    const taken = spot.flatMap((p) => (p.object.properties.date ? [] : (facts.get(p.id)?.taken ?? []))).sort()[0];
    setPicking({
      title: spot.length > 1 ? 'Prises ici ?' : 'Prise ici ?',
      where: { name: '', at },
      taken,
      spaceId: spot[0]!.object.spaceId,
      count: spot.length,
      // Each where it was taken, unless one pointed elsewhere.
      onKeep: (to: Where, dated) => {
        const same = to.at?.lat === at.lat && to.at.lon === at.lon;
        const own = new globalThis.Map(spot.map((p) => [p.id, { lat: p.lat, lon: p.lon }]));
        write(spot.length > 1 ? `lieu de ${spot.length} photos` : 'lieu d’une photo', spot.map((p) => p.object), (o) => ({ ...placedAt(o, { name: to.name, at: same ? own.get(o.id)! : to.at }), ...(dated && !o.properties.date ? { date: facts.get(o.id)?.taken ?? null } : {}) }));
      },
    });
  };
  const waiting = loose.length + photos.length;

  // ------------------------------------------------ what one touches
  const [open, setOpen] = useState<{ x: number; y: number; things?: Thing[]; places?: TreePlace[] } | null>(null);
  /** Where the finger went down: a map that was dragged by a point does not open it. */
  const down = useRef({ x: 0, y: 0 });
  const touched = (e: React.MouseEvent) => Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) < 8 || e.detail === 0;
  const under = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 6 };
  };
  const shut = () => setOpen(null);
  const undated = things.length - visits.length;

  return (
    <div className={`map-view map-ground absolute inset-0 ${adding !== null ? 'is-adding' : ''}`} data-testid="map-view" data-ready={map ? 'true' : undefined} onPointerDownCapture={(e) => (down.current = { x: e.clientX, y: e.clientY })}>
      {/* The points pile up among themselves, under what floats. */}
      <div ref={box} className="isolate h-full w-full" />
      {failed && <NoMap />}
      {map &&
        oldInView.map((g) => {
          const events = g.pins.reduce((n, p) => n + p.place.events.length, 0);
          const name = sayPlaces(g.pins.map((p) => p.place.name));
          return (
            <Pinned key={`tree.${g.id}`} map={map} at={g.at} z={5}>
              <button
                type="button"
                data-testid="map-tree"
                aria-label={`${name}, ${events} événement${events > 1 ? 's' : ''} de famille`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (touched(e)) setOpen({ ...under(e), places: g.pins.map((p) => p.place) });
                }}
                className="map-old"
              >
                <span className="map-old-dot">{events}</span>
                {named.has(g.id) && <span className="map-name">{placesIn(g.pins.map((p) => p.place.name))[0]}</span>}
              </button>
            </Pinned>
          );
        })}
      {map &&
        inView.map((g) => (
          <PinHere
            key={g.id}
            map={map}
            group={g}
            type={types.of(g.pins[0]!.object)}
            named={named.has(g.id)}
            on={g.pins.some((p) => p.id === selected)}
            isNow={g.pins.some((p) => now.has(p.id))}
            touched={touched}
            onOpen={(e) => (g.together ? setOpen({ ...under(e), things: [...g.pins] }) : nearer(g.pins))}
          />
        ))}

      {open && (
        <MenuAt label={open.things ? 'Au même endroit' : 'Ce qui s’y est passé'} x={open.x} y={open.y} width={320} onClose={shut}>
          {open.things?.map(({ object }) => (
            <MenuItem key={object.id} icon={<TypeIcon name={types.of(object)?.icon ?? 'box'} size={16} />} color={typeColor(types.of(object))} hint={typeof object.properties.date === 'string' ? formatWhen(object.properties.date) : undefined} onClick={() => (shut(), useUi.getState().select(object.id))}>
              {object.title || 'Sans titre'}
            </MenuItem>
          ))}
          {open.places?.flatMap((p) =>
            p.events.map((e, i) => (
              <MenuItem key={`${p.id} ${i}`} icon={<TypeIcon name={types.byId.get(TREE_TYPE)?.icon ?? 'box'} size={16} />} hint={e.when || undefined} onClick={() => (shut(), useUi.getState().openPage(p.tree))}>
                {e.title}
              </MenuItem>
            )),
          )}
        </MenuAt>
      )}

      <div className="timeline-controls map-controls">
        {adding !== null ? (
          <div className="liquid liquid-dense flex items-center gap-3 rounded-full py-1 pr-1 pl-5">
            <p role="status">
              Touche l’endroit voulu
              {members > 1 && <span className="text-ink-muted max-md:hidden">, que verront les {members} membres</span>}
            </p>
            <button type="button" onClick={() => useMapUi.setState({ adding: null })} className="h-11 rounded-full px-4 font-medium text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
              Annuler
            </button>
          </div>
        ) : (
          <>
            {map && yes === null && <Consent />}
            {map && yes !== null && !any && <p className="menu-solid max-w-[min(440px,calc(100vw-32px))] rounded-2xl px-4 py-2.5 text-center leading-snug text-ink-muted">Rien n’a encore de lieu ici. Donne-en un depuis la fiche d’un élément, ou avec « Ajouter ici ».</p>}
            {step !== null && (
              <div role="group" aria-label="Dans le temps" className="liquid liquid-dense flex w-[min(560px,calc(100vw-24px))] items-center gap-2 rounded-full p-1">
                <button type="button" aria-label={playing ? 'Pause' : 'Suivre dans l’ordre'} title={playing ? 'Pause' : 'Suivre dans l’ordre'} onClick={() => (playing ? setPlaying(false) : (step >= steps.length - 1 && setReached(0), setPlaying(true)))} className={ROUND}>
                  {playing ? <Pause size={17} /> : <Play size={17} />}
                </button>
                <input type="range" aria-label="Jour" aria-valuetext={steps[step]!.say} min={0} max={steps.length - 1} value={step} onChange={(e) => (setPlaying(false), setReached(Number(e.target.value)))} className="h-11 min-w-0 flex-1 accent-amber" />
                <span data-testid="map-day" className="min-w-[8.5em] shrink-0 truncate text-center font-semibold tabular-nums">{steps[step]!.say}</span>
                <button type="button" aria-label="Quitter le temps" title="Tout montrer" onClick={() => (setPlaying(false), setReached(null))} className={ROUND}>
                  <X size={17} />
                </button>
              </div>
            )}
            {step !== null && undated > 0 && <p className="menu-solid rounded-full px-3 py-1 text-[12.5px] text-ink-muted">{undated > 1 ? `${undated} éléments sans date ne sont pas montrés` : 'Un élément sans date n’est pas montré'}</p>}
            <div className="flex items-center gap-2 max-md:gap-1.5">
              <div className="liquid liquid-dense flex items-center rounded-full p-1">
                <button type="button" onClick={() => map?.zoomOut()} aria-label="Plus loin" title="Plus loin" className={`${ROUND} max-md:hidden`}>
                  <Minus size={17} />
                </button>
                <button type="button" onClick={() => map?.zoomIn()} aria-label="Plus près" title="Plus près" className={`${ROUND} max-md:hidden`}>
                  <Plus size={17} />
                </button>
                <button type="button" disabled={!any} onClick={() => map && fitTo(map, all, 13)} aria-label="Tout voir" title="Tout voir" className={ROUND}>
                  <Maximize size={16} />
                </button>
                <button type="button" disabled={steps.length < 2} aria-pressed={step !== null} onClick={() => (setPlaying(false), setReached(step === null ? steps.length - 1 : null))} aria-label="Dans le temps" title={steps.length < 2 ? 'Dans le temps : il faut deux éléments avec un lieu et une date' : 'Dans le temps'} className={`${ROUND} ${step !== null ? 'ui-active' : ''}`}>
                  <Clock size={17} />
                </button>
                <Popover label="Réglages de la carte" buttonTitle="Trajet, fond de carte" buttonClass={ROUND} width={320} align="right" button={<Layers size={17} />}>
                  {() => (
                    <div className="flex flex-col p-2.5">
                      <Toggle on={settings.route === true} disabled={!onConfig || (visits.length < 2 && !settings.route)} hint={visits.length < 2 ? 'il faut deux lieux avec une date' : 'dans l’ordre des dates'} onChange={(route) => set({ route })}>
                        Trajet
                      </Toggle>
                      {theirs.length > 0 && (
                        <Toggle on={settings.trees === true} disabled={!onConfig} hint="naissances, mariages, décès : à lire seulement" onChange={(to) => set({ trees: to })}>
                          Lieux des arbres
                        </Toggle>
                      )}
                      <Toggle on={yes === true} hint="OpenFreeMap, IGN et Open-Meteo voient la zone regardée et les mots cherchés" onChange={allowMap}>
                        Villes et rues
                      </Toggle>
                    </div>
                  )}
                </Popover>
              </div>
              {waiting > 0 && (
                <div className="liquid liquid-dense flex items-center rounded-full p-1">
                  <Popover
                    label="À placer"
                    buttonClass="flex h-11 items-center gap-2 rounded-full px-4 font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink max-md:px-3"
                    width={340}
                    button={
                      <>
                        À placer <span className="rounded-full bg-ink/10 px-2 text-[13px] leading-6 tabular-nums">{waiting}</span>
                      </>
                    }
                  >
                    {(close) => (
                      <div className="p-2.5">
                        <p className="px-2.5 pt-1 pb-2 text-[13px] leading-snug text-ink-muted">Ils ont une adresse, ou une photo qui sait où elle a été prise. Rien n’est gardé sans toi.</p>
                        {photos.map((spot) => (
                          <Row key={spot[0]!.id} title={spot.length > 1 ? `${spot.length} photos` : spot[0]!.object.title} hint={whenOf(spot.map((p) => facts.get(p.id)?.taken))} onClick={() => (close(), placePhotos(spot))}>
                            <Cover object={spot[0]!.object} type={types.of(spot[0]!.object)} named className="size-10 shrink-0 rounded-xl" />
                          </Row>
                        ))}
                        {loose.map((l) => {
                          const o = l.objects[0]!;
                          return (
                            <Row key={l.name} title={l.name} hint={l.objects.length > 1 ? `${l.objects.length} éléments` : o.title} onClick={() => (close(), placeAddress(l))}>
                              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink/[0.06]" style={{ color: typeColor(types.of(o)) }}>
                                <TypeIcon name={types.of(o)?.icon ?? 'box'} size={18} />
                              </span>
                            </Row>
                          );
                        })}
                      </div>
                    )}
                  </Popover>
                </div>
              )}
              <div className="liquid liquid-dense flex items-center rounded-full p-1">
                <button type="button" onClick={() => useMapUi.setState({ adding: addsOf(view, types) })} aria-label="Ajouter ici" className="flex h-11 items-center gap-2 rounded-full pr-4 pl-3 font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink max-md:gap-1.5">
                  <Plus size={17} />
                  <span>
                    Ajouter<span className="max-md:hidden"> ici</span>
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      {picking && <PlacePicker {...picking} onClose={() => setPicking(null)} />}
    </div>
  );
}

const NO_SETTINGS: NonNullable<ViewConfig['map']> = {};
const NONE: Holding[] = [];
const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent';

/** One thing, or several that are too near each other to have a point each. */
function PinHere({ map, group, type, named, on, isNow, touched, onOpen }: { map: Map; group: Group<Thing>; type: ObjectType | undefined; named: boolean; on: boolean; isNow: boolean; touched(e: React.MouseEvent): boolean; onOpen(e: React.MouseEvent): void }) {
  const [first] = group.pins as [Thing];
  const n = group.pins.length;
  // One of them goes to an alvéole as from any other view: held, it no longer takes the map along.
  const carry = useCarryObject(first.object, type?.icon);
  useEffect(() => {
    if (!carry.taken) return;
    map.dragPan.disable();
    return () => map.dragPan.enable();
  }, [carry.taken, map]);
  const picture = first.weight > 0;
  const names = placesIn(group.pins.map((p) => p.name));
  const title = n === 1 ? first.object.title || 'Sans titre' : sayPlaces(group.pins.map((p) => p.name)) || `${n} éléments`;
  // A photograph is known by its picture: the name of its file says nothing.
  const written = n > 1 || type?.key === 'file' ? names[0] : title;
  return (
    <Pinned map={map} at={group.at} z={on ? 1000 : isNow ? 900 : 10 + Math.min(800, n)} held={n === 1}>
      <button
        ref={n === 1 ? carry.ref : undefined}
        {...(n === 1 ? carry.listeners : {})}
        type="button"
        data-testid="map-pin"
        data-object={n === 1 ? first.id : undefined}
        data-count={n}
        aria-label={n === 1 ? `${title}${first.name ? `, ${shortPlace(first.name)}` : ''}` : `${title}, ${n} éléments`}
        onClick={(e) => {
          e.stopPropagation();
          if (!touched(e)) return;
          if (n === 1) useUi.getState().select(first.id);
          else onOpen(e);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (n === 1) useUi.getState().openPage(first.id);
        }}
        style={{ '--chip': typeColor(type) } as React.CSSProperties}
        className={`map-pin ${picture ? 'has-picture' : ''} ${on ? 'is-selected' : ''} ${isNow ? 'is-now' : ''} ${carry.taken ? 'opacity-30' : ''}`}
      >
        <span className="map-face">{picture ? <Cover object={first.object} type={type} named className="size-full rounded-[inherit]" /> : n > 1 ? <span className="map-number">{n}</span> : <TypeIcon name={type?.icon ?? 'box'} size={19} />}</span>
        {picture && n > 1 && <span className="map-count">{n}</span>}
        {named && written && <span className="map-name">{written}</span>}
      </button>
    </Pinned>
  );
}

/** What one adds by touching the map: what the view is about, if one can make it there. */
function addsOf(view: ViewDef, types: TypeIndex): string {
  const key = view.query.typeKeys?.length === 1 ? view.query.typeKeys[0]! : 'document';
  const type = types.byKey.get(key);
  return type && !QUIET_TYPE_KEYS.has(key) && (type.spaceId !== null || PUT_ON_MAP.has(key)) ? key : 'document';
}

const whenOf = (dates: ReadonlyArray<string | null | undefined>): string => {
  const [first, last] = [dates.filter(Boolean).sort()[0], dates.filter(Boolean).sort().at(-1)];
  if (!first || !last) return '';
  const [a, b] = [dayOf(new Date(first)), dayOf(new Date(last))];
  return formatWhen(a === b ? a : `${a}/${b}`);
};

function Row({ title, hint, onClick, children }: { title: string; hint: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-ink/[0.07] focus-visible:bg-ink/[0.09]">
      {children}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {hint && <span className="block truncate text-[12.5px] text-ink-faint">{hint}</span>}
      </span>
    </button>
  );
}

function Toggle({ on, disabled = false, hint, onChange, children }: { on: boolean; disabled?: boolean; hint: string; onChange(on: boolean): void; children: React.ReactNode }) {
  return (
    <label className={`flex items-start gap-3 rounded-xl px-2.5 py-2 ${disabled ? 'opacity-50' : 'hover:bg-ink/[0.06]'}`}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 shrink-0 accent-amber" />
      <span className="min-w-0">
        <span className="block font-medium">{children}</span>
        <span className="block text-[12.5px] leading-snug text-ink-faint">{hint}</span>
      </span>
    </label>
  );
}
