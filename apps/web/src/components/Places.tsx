import { QUIET_TYPE_KEYS, TREE_TYPE, addDays, calendarItems, contentOf, coverOf, dayOf, formatWhen, insideOf, isAgendaOnly, isPage, isPlace, isWritten, kindsIn, seeThrough, tellInside, type AlvObject, type Id, type PropertyValues, type Space, type SpaceKind } from '@alvea/model';
import { ArrowRight, CalendarDays, ChevronRight, Clapperboard, FileText, Hexagon as HexIcon, Paperclip, Plus, SlidersHorizontal, SquareCheck } from 'lucide-react';
import { Suspense, useCallback, useMemo, type ReactNode } from 'react';
import { DOOR_NAMES, doorStep, glyphOf, spaceStep, useHere, type Here, type Step } from '../data/places';
import { useViews, type TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { libraryKind } from '../views/useCreate';
import { ViewBody } from '../views/ViewBody';
import { defaultTypeFor } from '../views/viewModel';
import { Arrive, Comb, type CombItem } from './Comb';
import { Covers } from './Cover';
import { usePlaceDrop } from './MovePlace';
import { PageTree } from './PageTree';
import { Glyph, Hexagon, TypeIcon } from './ui';

/**
 * Going through one's alvéoles (decision 0038): the Home and its two, then any
 * other, always the same screen whatever is in it (decision 0045). It is the
 * first of the ways to look at where one is; the others are in the bar.
 */
export function PlaceScreen({ types, onCreate, onMake, onFiles }: { types: TypeIndex } & Making) {
  const here = useHere();
  if (here.spaces.length === 0) return null;
  if (here.space) return <Inside key={here.inside?.id ?? here.space.id} here={here} space={here.space} types={types} onCreate={onCreate} onMake={onMake} onFiles={onFiles} />;
  if (here.door) return <Door key={here.door} here={here} kind={here.door} types={types} />;
  return <Home here={here} types={types} />;
}
interface Making {
  onCreate(properties?: PropertyValues, typeKey?: string): Promise<Id | undefined>;
  /** Makes one and opens it where it is worked on. */
  onMake(typeKey: string): void;
  onFiles(): void;
}

// Room for a cell to grow under the pointer.
const SCROLL = '-ml-3 h-[calc(100%+12px)] -mt-3 overflow-x-hidden overflow-y-auto pt-3 pr-3 pb-10 pl-3';
const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

const small = (children: ReactNode, key: string) => (
  <Hexagon key={key} size={30}>
    {children}
  </Hexagon>
);
/** At most five, then how many more. */
const some = (nodes: ReactNode[]) => (nodes.length > 5 ? [...nodes.slice(0, 4), small(<span className="text-[12px] tabular-nums">+{nodes.length - 4}</span>, 'more')] : nodes);

const quietIn = (types: TypeIndex) => (o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '') || o.typeId === 'type.component';
/** What a cell says, and shows, of what is in it. */
function tell(types: TypeIndex, places: readonly AlvObject[], objects: readonly AlvObject[]): Pick<CombItem, 'hint' | 'inside'> {
  return {
    hint: tellInside(places.length, kindsIn(objects, (o) => types.of(o))),
    inside: some(places.map((o) => small(<Glyph of={glyphOf(o, types.of(o)?.icon ?? 'box')} size={13} />, o.id))),
  };
}

function useSpaceContent(here: Here, types: TypeIndex) {
  return useMemo(() => {
    const quiet = quietIn(types);
    return new Map(here.spaces.map((s) => [s.id, tell(types, contentOf(here.places, s.id, null, quiet).places, [...here.places.objects.values()].filter((o) => o.spaceId === s.id && !o.deletedAt && !isPlace(o)))]));
  }, [here.spaces, here.places, types]);
}

function Home({ here, types }: { here: Here; types: TypeIndex }) {
  const content = useSpaceContent(here, types);
  const items = (['personal', 'group'] as const).map((kind): CombItem => {
    const step = doorStep(kind, here.spaces);
    const spaces = here.spaces.filter((s) => s.kind === kind);
    // Through the door of the only one, one sees what is in it.
    const alone = spaces[0] && step.key === spaces[0].id ? content.get(spaces[0].id)! : null;
    return {
      key: step.key,
      name: step.name,
      hint: spaces.length > 0 ? count(spaces.length, 'alvéole', 'alvéoles') : 'vide',
      inside: some(spaces.map((s) => small(<span className="font-display text-[13px] font-bold">{s.icon}</span>, s.id))),
      ...alone,
      glyph: <Glyph of={{ door: kind }} size={34} />,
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
    .map((s): CombItem => ({ key: s.id, name: s.name, ...content.get(s.id)!, glyph: <Glyph of={spaceStep(s).glyph} size={30} />, movable: true, onClick: () => useUi.getState().goToSpace(s.id) }));
  items.push({ key: 'new', name: 'Nouvelle alvéole', glyph: <Plus size={26} />, empty: true, onClick: () => setSpaceDialog({ mode: 'create', kind }) });
  return (
    <Arrive className={SCROLL}>
      <Way here={here} />
      <Comb label={DOOR_NAMES[kind]} items={items} size={(w) => (w < 620 ? Math.min(124, (w - 12) / 2.8) : 138)} />
    </Arrive>
  );
}

const OTHERS = 12;
const COMING = 5;
const WAY_BUTTON = 'grid size-10 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink';

function Inside({ here, space, types, onCreate, onMake, onFiles }: { here: Here; space: Space; types: TypeIndex } & Making) {
  const { places, inside } = here;
  const { openPage, openView, setKind, setSpaceDialog, setAddDialog } = useUi.getState();
  const quiet = useMemo(() => quietIn(types), [types]);
  const content = useMemo(() => contentOf(places, space.id, inside?.id ?? null, quiet), [places, space.id, inside?.id, quiet]);
  const spaceMap = useMemo(() => new Map(here.spaces.map((s) => [s.id, s])), [here.spaces]);
  const views = useViews(space.id, inside?.id ?? null);
  const id = inside?.id ?? space.id;

  const items = content.places.map((o): CombItem => {
    const held = [...insideOf(places, o.id)].map((x) => places.objects.get(x)!).filter((x) => !quiet(x));
    const covers = held.flatMap((x) => coverOf(x) ?? []);
    return {
      key: o.id,
      name: o.title || 'Sans titre',
      hint: tell(types, held.filter(isPlace), held.filter((x) => !isPlace(x))).hint,
      glyph: covers.length > 0 ? null : <Glyph of={glyphOf(o, types.of(o)?.icon ?? 'box')} size={26} />,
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
  const bare = items.length === 0;
  const make = () => setSpaceDialog({ mode: 'create' });
  items.push({ key: 'new', name: 'Nouvelle alvéole', glyph: <Plus size={24} />, empty: true, onClick: make });

  const pageIds = useMemo(() => new Set(content.pages.map((o) => o.id)), [content.pages]);
  const wanted = useCallback((o: AlvObject) => pageIds.has(o.id), [pageIds]);

  // Films, games, books: their covers. The rest: a few lines. The hundreds an agenda brings: what comes next.
  const media = content.others.filter((o) => MEDIA.has(o.typeId));
  const rest = content.others.filter((o) => !MEDIA.has(o.typeId) && !isTree(o) && !isAgendaOnly(o));
  const hasAgenda = content.others.some(isAgendaOnly);
  const coming = useMemo(() => {
    if (!hasAgenda) return [];
    const now = new Date();
    const today = dayOf(now);
    const until = addDays(today, 60);
    return calendarItems(content.others.filter((o) => o.typeId === 'type.event'), (o) => types.of(o), undefined, { first: today, last: until }).filter((i) => i.last >= today && i.first <= until && (i.allDay || i.end >= now)).slice(0, COMING);
  }, [hasAgenda, content.others, types]);
  const nothing = bare && media.length === 0 && rest.length === 0 && content.pages.length === 0 && !hasAgenda;
  const beside = [content.pages.length > 0, hasAgenda, rest.length > 0].filter(Boolean).length > 1;
  const view = { types, spaces: spaceMap, showSpace: false, spaceId: space.id };
  const kindsOf = (objects: AlvObject[]) => kindsIn(objects, (o) => types.of(o));
  const gallery = seeThrough({ id: `in:${id}`, spaceId: space.id, name: '', renderer: 'gallery', query: {}, config: { groupBy: 'status' }, position: 0 }, kindsOf(media), null).view;
  const lines = seeThrough({ id: `also:${id}`, spaceId: space.id, name: '', renderer: 'list', query: { sort: [{ field: 'updatedAt', direction: 'desc' }] }, config: { columns: ['status', 'due'] }, position: 0 }, kindsOf(rest), null).view;
  const add = async () => {
    setAddDialog({ kind: libraryKind(gallery, types) ?? undefined, spaceId: space.id, placeId: inside?.id });
    return undefined;
  };

  return (
    <Arrive className={SCROLL}>
      <Way here={here}>
        <button type="button" onClick={() => setSpaceDialog({ mode: 'settings', id })} title="Réglages et membres" aria-label={`Réglages de ${here.name}`} className={WAY_BUTTON}>
          <SlidersHorizontal size={17} />
        </button>
      </Way>
      {inside && isPage(inside) && !isWritten(inside) && (
        <button type="button" onClick={() => openPage(inside.id)} className="mb-5 -mt-2 flex items-center gap-1.5 rounded-lg px-1 text-ink-muted hover:text-ink">
          Lire sa présentation <ArrowRight size={14} />
        </button>
      )}
      {nothing ? (
        <section aria-label="Rien ici pour l’instant" className="max-w-[640px] px-1 pt-2">
          <p className="mb-4 text-[17px] text-ink-muted">Rien ici pour l’instant. Mets-y ce que tu veux :</p>
          <div className="flex flex-wrap gap-2.5">
            <Start icon={<FileText size={18} />} onClick={() => onMake('document')}>Une page</Start>
            <Start icon={<SquareCheck size={18} />} onClick={() => onMake('task')}>Une tâche</Start>
            <Start icon={<Clapperboard size={18} />} onClick={() => void add()}>Un jeu, un film, un livre…</Start>
            <Start icon={<Paperclip size={18} />} onClick={onFiles}>Un fichier</Start>
            <Start icon={<HexIcon size={18} />} onClick={make}>Une alvéole</Start>
          </div>
        </section>
      ) : (
        <>
          {!bare && (
            <div className="mb-9">
              <Comb label={`Alvéoles de ${here.name}`} items={items} size={cellSize} />
            </div>
          )}
          {media.length > 0 && (
            <div className="mb-6">
              <Suspense fallback={null}>
                <ViewBody view={gallery} objects={media} {...view} onCreate={add} />
              </Suspense>
            </div>
          )}
          <div className={`grid gap-x-10 gap-y-8 ${beside ? 'lg:grid-cols-2' : 'max-w-[820px]'}`}>
            {content.pages.length > 0 && (
              <section aria-label="Pages" className="min-w-0">
                <h2 className="font-display mb-2 px-2 text-[20px] font-bold">Pages</h2>
                <PageTree spaceId={space.id} root={inside?.id ?? null} types={types} wanted={wanted} />
              </section>
            )}
            {hasAgenda && (
              <section aria-label="À venir" className="min-w-0">
                <h2 className="font-display mb-2 px-3 text-[20px] font-bold">À venir</h2>
                <ul>
                  {coming.map((i) => (
                    <li key={i.id}>
                      <button type="button" onClick={() => useUi.getState().select(i.object.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-ink/[0.06]">
                        <span className="min-w-0 flex-1 truncate font-medium">{i.title || i.object.title || 'Sans titre'}</span>
                        <span className="shrink-0 text-[13px] text-ink-muted tabular-nums">{formatWhen(i.value)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {coming.length === 0 && <p className="px-3 py-1.5 text-ink-faint">Rien dans les deux mois qui viennent.</p>}
                <button type="button" onClick={() => openView(space.id, views.find((v) => v.renderer === 'calendar')!.id)} className="ml-1 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ink-muted hover:text-ink">
                  <CalendarDays size={15} /> Tout voir dans le calendrier <ArrowRight size={14} />
                </button>
              </section>
            )}
            {rest.length > 0 && (
              <section aria-label="Aussi ici" className="min-w-0">
                <h2 className="font-display mb-2 flex items-baseline gap-2 px-3 text-[20px] font-bold">
                  {kindsOf(rest).length === 1 ? kindsOf(rest)[0]!.label : 'Aussi ici'} <span className="text-[14px] font-medium text-ink-faint tabular-nums">{rest.length}</span>
                </h2>
                <Suspense fallback={null}>
                  <ViewBody view={lines} objects={rest.slice(0, OTHERS)} {...view} onCreate={(p) => onCreate(p, defaultTypeFor(lines, types)?.key)} />
                </Suspense>
                {rest.length > OTHERS && (
                  <button
                    type="button"
                    onClick={() => {
                      setKind(id, null);
                      openView(space.id, views[0]!.id);
                    }}
                    className="-mt-9 ml-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-ink-muted hover:text-ink"
                  >
                    Tout voir en liste <ArrowRight size={14} />
                  </button>
                )}
              </section>
            )}
          </div>
          {/* What there is none of yet is one line away. */}
          {(bare || content.pages.length === 0) && (
            <div className="mt-2 flex flex-wrap gap-1">
              {content.pages.length === 0 && (
                <button type="button" onClick={() => onMake('document')} className={MORE_LINE}>
                  <FileText size={16} /> Nouvelle page
                </button>
              )}
              {bare && (
                <button type="button" onClick={make} className={MORE_LINE}>
                  <HexIcon size={16} /> Nouvelle alvéole
                </button>
              )}
            </div>
          )}
        </>
      )}
    </Arrive>
  );
}
const MORE_LINE = 'flex h-10 items-center gap-2 rounded-xl px-3 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted';

function Start({ icon, onClick, children }: { icon: ReactNode; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="glass-lite flex h-12 items-center gap-2.5 rounded-2xl px-4 font-medium text-ink-muted transition-colors hover:text-ink">
      {icon} {children}
    </button>
  );
}

const isTree = (o: AlvObject) => o.typeId === TREE_TYPE;
const MEDIA = new Set(['type.media_item', 'type.video', 'type.link']);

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

/** The way into an alvéole, from what is told of it. */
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
