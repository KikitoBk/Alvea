import { QUIET_TYPE_KEYS, TREE_TYPE, contentOf, coverOf, insideOf, isWritten, isPage, type AlvObject, type Id, type PropertyValues, type Space, type SpaceKind, type ViewDef } from '@alvea/model';
import { ArrowRight, ChevronRight, FolderInput, Hexagon as HexIcon, Plus, SlidersHorizontal, UserRound, UsersRound } from 'lucide-react';
import { Suspense, useCallback, useMemo, type ReactNode } from 'react';
import { DOOR_NAMES, doorStep, spaceStep, useHere, type Here, type Step } from '../data/places';
import type { TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { ViewBody } from '../views/ViewBody';
import { Arrive, Comb, type CombItem } from './Comb';
import { usePlaceDrop } from './MovePlace';
import { PageTree } from './PageTree';
import { Hexagon, TypeIcon } from './ui';

/**
 * Going through one's alvéoles (decision 0038): the Home and its two, the
 * groups, an alvéole with its projects and lists, one of these with what it
 * holds. Everything at once is one click away, in the views.
 */
export function PlaceScreen({ types, objects, onCreate }: { types: TypeIndex; objects: AlvObject[]; onCreate: CreateHere }) {
  const here = useHere();
  if (here.spaces.length === 0) return null;
  if (here.space) return <Inside key={here.inside?.id ?? here.space.id} here={here} space={here.space} types={types} objects={objects} onCreate={onCreate} />;
  if (here.door) return <Door key={here.door} here={here} kind={here.door} types={types} />;
  return <Home here={here} types={types} />;
}
type CreateHere = (properties?: PropertyValues, typeKey?: string, listId?: Id) => Promise<Id | undefined>;

// Room for a cell to grow under the pointer.
const SCROLL = '-ml-3 h-[calc(100%+12px)] -mt-3 overflow-x-hidden overflow-y-auto pt-3 pr-3 pb-10 pl-3';
const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** The glyph of a step, in a cell. */
export function Glyph({ of, size }: { of: Step['glyph']; size: number }) {
  if ('letter' in of) return <span className="font-display leading-none font-bold" style={{ fontSize: size }}>{of.letter}</span>;
  if ('icon' in of) return <TypeIcon name={of.icon} size={size} />;
  const Icon = of.door === 'personal' ? UserRound : UsersRound;
  return <Icon size={size} />;
}

const small = (children: ReactNode, key: string) => (
  <Hexagon key={key} size={30}>
    {children}
  </Hexagon>
);
/** At most five, then how many more. */
const some = (nodes: ReactNode[]) => (nodes.length > 5 ? [...nodes.slice(0, 4), small(<span className="text-[12px] tabular-nums">+{nodes.length - 4}</span>, 'more')] : nodes);

function useSpaceContent(here: Here, types: TypeIndex) {
  const quiet = useCallback((o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '') || o.typeId === 'type.component', [types]);
  return useMemo(() => new Map(here.spaces.map((s) => [s.id, contentOf(here.places, s.id, null, quiet)])), [here.spaces, here.places, quiet]);
}

function spaceHint(places: readonly AlvObject[]): string {
  const lists = places.filter((o) => o.typeId === 'type.collection').length;
  const projects = places.length - lists;
  return [projects > 0 && count(projects, 'projet', 'projets'), lists > 0 && count(lists, 'liste', 'listes')].filter(Boolean).join(', ') || 'rien dedans pour l’instant';
}

function Home({ here, types }: { here: Here; types: TypeIndex }) {
  const content = useSpaceContent(here, types);
  const items = (['personal', 'group'] as const).map((kind): CombItem => {
    const step = doorStep(kind, here.spaces);
    const spaces = here.spaces.filter((s) => s.kind === kind);
    // Through the door of the only one, one sees what is in it.
    const alone = spaces[0] && step.key === spaces[0].id ? content.get(spaces[0].id)!.places : null;
    return {
      key: step.key,
      name: step.name,
      hint: alone ? spaceHint(alone) : spaces.length > 0 ? count(spaces.length, kind === 'group' ? 'groupe' : 'alvéole', kind === 'group' ? 'groupes' : 'alvéoles') : 'à créer',
      glyph: <Glyph of={{ door: kind }} size={34} />,
      inside: some(alone ? alone.map((o) => small(<TypeIcon name={types.of(o)?.icon ?? 'box'} size={14} />, o.id)) : spaces.map((s) => small(<span className="font-display text-[13px] font-bold">{s.icon}</span>, s.id))),
      onClick: step.go,
    };
  });
  return (
    <Arrive className="grid h-full place-items-center overflow-y-auto" >
      <Comb label="Alvéoles" centered items={items} size={(w) => (w < 620 ? Math.min(132, (w - 12) / 2.6) : Math.min(196, (window.innerHeight - 210) / 2, (w - 20) / 3.6))} />
    </Arrive>
  );
}

const cellSize = (w: number) => (w < 620 ? Math.min(92, (w - 24) / 4.33) : 100);

function Door({ here, kind, types }: { here: Here; kind: SpaceKind; types: TypeIndex }) {
  const content = useSpaceContent(here, types);
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);
  const items = here.spaces
    .filter((s) => s.kind === kind)
    .map((s): CombItem => {
      const { places } = content.get(s.id)!;
      return {
        key: s.id,
        name: s.name,
        hint: spaceHint(places),
        glyph: <Glyph of={spaceStep(s).glyph} size={30} />,
        inside: some(places.map((o) => small(<TypeIcon name={types.of(o)?.icon ?? 'box'} size={14} />, o.id))),
        movable: true,
        onClick: () => useUi.getState().goToSpace(s.id),
      };
    });
  items.push({ key: 'new', name: kind === 'group' ? 'Nouveau groupe' : 'Nouvelle alvéole', glyph: <Plus size={26} />, empty: true, onClick: () => setSpaceDialog({ mode: 'create', kind }) });
  return (
    <Arrive className={SCROLL}>
      <Way here={here} />
      <Comb label={DOOR_NAMES[kind]} items={items} size={(w) => (w < 620 ? Math.min(124, (w - 12) / 2.8) : 138)} />
    </Arrive>
  );
}

const OTHERS = 12;
const WAY_BUTTON = 'grid size-10 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink';

function Inside({ here, space, types, objects, onCreate }: { here: Here; space: Space; types: TypeIndex; objects: AlvObject[]; onCreate: CreateHere }) {
  const { places, inside } = here;
  const { select, openPage, setSpaceDialog, setOverview } = useUi.getState();
  const quiet = useCallback((o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '') || o.typeId === 'type.component', [types]);
  const content = useMemo(() => contentOf(places, space.id, inside?.id ?? null, quiet), [places, space.id, inside?.id, quiet]);
  const list = inside?.typeId === 'type.collection';
  const spaceMap = useMemo(() => new Map(here.spaces.map((s) => [s.id, s])), [here.spaces]);

  const items = content.places.map((o): CombItem => {
    const held = [...insideOf(places, o.id)].map((id) => places.objects.get(id)!).filter((x) => !quiet(x));
    const covers = held.flatMap((x) => coverOf(x) ?? []);
    const pages = held.filter(isPage).length;
    return {
      key: o.id,
      name: o.title || 'Sans titre',
      hint: held.length === 0 ? 'vide' : o.typeId === 'type.project' && pages > 0 ? count(pages, 'page', 'pages') : count(held.length, 'élément', 'éléments'),
      glyph: covers.length > 0 ? null : <TypeIcon name={types.of(o)?.icon ?? 'box'} size={26} />,
      picture: covers.length > 0 ? <Covers urls={covers.slice(0, covers.length > 3 ? 4 : covers.length > 1 ? 2 : 1)} /> : undefined,
      movable: true,
      onClick: () => useUi.getState().enter(o),
    };
  });
  // One goes in a family tree too: it is a whole board, in Hestia (decision 0037).
  for (const o of content.others.filter(isTree)) {
    const people = Number(o.properties.people ?? 0);
    items.push({ key: o.id, name: o.title || 'Sans titre', hint: people > 0 ? count(people, 'personne', 'personnes') : 'vide', glyph: <TypeIcon name={types.of(o)?.icon ?? 'tree'} size={26} />, movable: true, onClick: () => openPage(o.id) });
  }
  const bare = Boolean(inside) && items.length === 0;
  const make = () => setSpaceDialog({ mode: 'create', kind: 'project' });
  items.push({ key: 'new', name: 'Nouvelle alvéole', glyph: <Plus size={24} />, empty: true, onClick: make });

  const pageIds = useMemo(() => new Set(content.pages.map((o) => o.id)), [content.pages]);
  const wanted = useCallback((o: AlvObject) => pageIds.has(o.id), [pageIds]);

  // Films, games, books: their covers. The rest: a few lines.
  const media = content.others.filter((o) => MEDIA.has(o.typeId));
  const rest = content.others.filter((o) => !MEDIA.has(o.typeId) && !isTree(o));
  // Given what to show, however deep it is held. In a project or a list, no other list is offered: that is for the whole alvéole.
  const gallery: ViewDef | null = list || media.length > 0 ? { id: `in:${inside?.id ?? space.id}`, spaceId: inside ? null : space.id, name: '', renderer: 'gallery', query: { typeKeys: ['media_item', 'video', 'link'] }, config: { groupBy: 'status' }, position: 0 } : null;
  const lines: ViewDef = { id: `also:${inside?.id ?? space.id}`, spaceId: space.id, name: '', renderer: 'list', query: { sort: [{ field: 'updatedAt', direction: 'desc' }] }, config: { columns: ['status', 'due'] }, position: 0 };
  const view = { types, spaces: spaceMap, showSpace: false, spaceId: space.id };

  const covers = gallery && (
    <div className="mb-8">
      <Suspense fallback={null}>
        <ViewBody view={gallery} objects={media} {...view} onCreate={onCreate} />
      </Suspense>
    </div>
  );

  return (
    <Arrive className={SCROLL}>
      <Way here={here}>
        <button type="button" onClick={() => useUi.getState().setMovingPlace({ id: inside?.id ?? space.id })} title="Déplacer cette alvéole" aria-label={`Déplacer ${here.name}`} className={WAY_BUTTON}>
          <FolderInput size={17} />
        </button>
        <button
          type="button"
          onClick={() => (inside ? select(inside.id) : setSpaceDialog({ mode: 'settings', spaceId: space.id }))}
          title={inside ? 'Propriétés, relations, historique' : 'Réglages et membres'}
          aria-label={`Réglages de ${here.name}`}
          className={WAY_BUTTON}
        >
          <SlidersHorizontal size={17} />
        </button>
      </Way>
      {inside && isPage(inside) && !isWritten(inside) && (
        <button type="button" onClick={() => openPage(inside.id)} className="mb-5 -mt-2 flex items-center gap-1.5 rounded-lg px-1 text-ink-muted hover:text-ink">
          Lire sa présentation <ArrowRight size={14} />
        </button>
      )}
      {list && covers}
      {/* A project or a list most often holds none: then a line is enough to make one. */}
      {bare ? (
        <button type="button" onClick={make} className="-mt-1 flex h-10 items-center gap-2.5 rounded-xl px-2 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted">
          <HexIcon size={17} /> Nouvelle alvéole dedans
        </button>
      ) : (
        <Comb label={`Alvéoles de ${here.name}`} items={items} size={cellSize} />
      )}
      {!list && covers && <div className="mt-9">{covers}</div>}
      <div className={`${bare ? 'mt-5' : 'mt-9'} grid gap-x-10 gap-y-8 ${rest.length > 0 ? 'lg:grid-cols-2' : 'max-w-[820px]'}`}>
        <section aria-label="Pages" className="min-w-0">
          <h2 className="font-display mb-2 px-2 text-[20px] font-bold">Pages</h2>
          <PageTree spaceId={space.id} root={inside?.id ?? null} types={types} wanted={wanted} />
        </section>
        {rest.length > 0 && (
          <section aria-label="Aussi ici" className="min-w-0">
            <h2 className="font-display mb-2 flex items-baseline gap-2 px-3 text-[20px] font-bold">
              Aussi ici <span className="text-[14px] font-medium text-ink-faint tabular-nums">{rest.length}</span>
            </h2>
            <Suspense fallback={null}>
              <ViewBody view={lines} objects={rest.slice(0, OTHERS)} {...view} onCreate={onCreate} />
            </Suspense>
            {rest.length > OTHERS && (
              <button type="button" onClick={() => setOverview(true)} className="-mt-9 ml-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-ink-muted hover:text-ink">
                Tout voir dans la vue d’ensemble <ArrowRight size={14} />
              </button>
            )}
          </section>
        )}
      </div>
    </Arrive>
  );
}
const isTree = (o: AlvObject) => o.typeId === TREE_TYPE;
const MEDIA = new Set(['type.media_item', 'type.video', 'type.link']);

function Covers({ urls }: { urls: string[] }) {
  return (
    <span className={`absolute inset-0 grid ${urls.length > 1 ? 'grid-cols-2' : ''} ${urls.length > 2 ? 'grid-rows-2' : ''}`}>
      {urls.map((url) => (
        <img key={url} src={url} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer" className="size-full min-h-0 object-cover" />
      ))}
    </span>
  );
}

/** One step up: a way there, and a place to let go what one carries. */
function Crumb({ step }: { step: Pick<Step, 'key' | 'name' | 'go'> }) {
  const drop = usePlaceDrop('way', step.key);
  return (
    <button ref={drop.ref} data-drop={drop.state} type="button" onClick={step.go} className="crumb max-w-48 truncate rounded-lg px-1.5 py-1 text-[15px] text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink">
      {step.name}
    </button>
  );
}

/** The way here from the Home, each step a way back up; the last one is here. */
function Way({ here, children }: { here: Here; children?: ReactNode }) {
  const up = [{ key: 'home', name: 'Accueil', go: () => useUi.getState().goToSpace(null) }, ...here.path.slice(0, -1)];
  return (
    <header className="mb-5 flex items-center gap-1 px-1">
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1">
        <nav aria-label="Chemin" className="flex min-w-0 flex-wrap items-baseline">
          {up.map((s) => (
            <span key={s.key} className="flex min-w-0 items-baseline">
              <Crumb step={s} />
              <ChevronRight size={14} className="shrink-0 self-center text-ink-faint" aria-hidden />
            </span>
          ))}
        </nav>
        <h1 className="font-display min-w-0 px-1.5 text-[32px] leading-[1.05] font-extrabold tracking-[-0.03em] [overflow-wrap:anywhere]">{here.name}</h1>
      </div>
      {children}
    </header>
  );
}

/** The way into a project or a list, from what is told of it. */
export function EnterPlace({ object }: { object: AlvObject }) {
  const here = useHere();
  if (here.inside?.id === object.id) return null;
  return (
    <p className="px-5 pb-4">
      <button type="button" onClick={() => useUi.getState().enter(object)} className="btn-amber inline-flex h-10 items-center gap-2 rounded-xl px-4 font-semibold">
        Ouvrir l’alvéole <ArrowRight size={16} />
      </button>
    </p>
  );
}
