import { contentOf, formatWhen, isAgendaOnly, tickOf, todayItems, type AlvObject, type SpaceKind, type TodayItem } from '@alvea/model';
import { ArrowRight, Plus } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useMyRecent, useViews, type TypeIndex } from '../data/hooks';
import { openObject } from '../data/open';
import type { Here } from '../data/places';
import { useUi } from '../state/ui';
import { Arrive, Comb, type CombItem } from './Comb';
import { useCarryObject } from './MovePlace';
import { SCROLL, cellSize, count, quietIn, tell, useSpaceContent } from './cells';
import { Tick } from './Tick';
import { Glyph, TypeIcon, typeColor } from './ui';

const KINDS: readonly SpaceKind[] = ['personal', 'group'];
/** Lines of the day, and of what one worked on. */
const DAY = 7;
const RECENT = 6;

/**
 * The Home (decisions 0038, 0052): its two alvéoles, each with those that are
 * behind it, so that any is one click away; then what waits today, and what
 * one was doing.
 */
export function HomeScreen({ here, types }: { here: Here; types: TypeIndex }) {
  return (
    <Arrive className={SCROLL}>
      <div className="mx-auto grid max-w-[1280px] gap-x-12 gap-y-8 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        <div className="flex min-w-0 flex-col gap-7">
          {KINDS.map((kind) => (
            <Side key={kind} here={here} kind={kind} types={types} />
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-7">
          <Today here={here} types={types} />
          <Recent here={here} types={types} />
        </div>
      </div>
    </Arrive>
  );
}

function Side({ here, kind, types }: { here: Here; kind: SpaceKind; types: TypeIndex }) {
  const content = useSpaceContent(here, types);
  const quiet = useMemo(() => quietIn(types), [types]);
  const step = here.doors[KINDS.indexOf(kind)]!;
  const spaces = here.spaces.filter((s) => s.kind === kind);
  // Through the door of the only one, one is in it: beside it, what it holds.
  const only = spaces[0] && step.key === spaces[0].id ? spaces[0] : null;
  const cells: CombItem[] = [
    { key: step.key, name: step.name, hint: only ? content.get(only.id)!.hint : spaces.length > 0 ? count(spaces.length, 'alvéole', 'alvéoles') : 'vide', glyph: <Glyph of={{ door: kind }} size={26} />, lead: true, onClick: step.go },
    ...(only ? contentOf(here.places, only.id, null, quiet).places : spaces).map((p): CombItem => {
      const { key, name, glyph, go } = here.step(p);
      const held = 'typeId' in p ? contentOf(here.places, p.spaceId, p.id, quiet) : null;
      return { key, name, hint: held ? tell(types, held.places, [...held.pages, ...held.others]).hint : content.get(key)?.hint, glyph: <Glyph of={glyph} size={24} />, movable: true, onClick: go };
    }),
    { key: `new:${kind}`, name: 'Nouvelle alvéole', glyph: <Plus size={24} />, empty: true, onClick: () => useUi.getState().setSpaceDialog({ mode: 'create', kind, within: only?.id }) },
  ];
  return <Comb label={step.name} items={cells} size={cellSize} />;
}

function Today({ here, types }: { here: Here; types: TypeIndex }) {
  const objects = here.places.objects;
  const minute = Math.floor(Date.now() / 60_000);
  const items = useMemo(() => {
    const quiet = quietIn(types);
    return todayItems([...objects.values()].filter((o) => !o.deletedAt && !quiet(o)), (o) => types.of(o), new Date(minute * 60_000));
  }, [objects, types, minute]);
  const calendar = useViews(null).find((v) => v.config.way && v.renderer === 'calendar');
  const more = items.length - DAY;
  return (
    <section aria-label="Aujourd’hui">
      <Title>Aujourd’hui</Title>
      <ul>
        {items.slice(0, DAY).map((i) => (
          <Line key={i.id} object={i.object} title={i.title} types={types} meta={<span className={i.late ? 'text-danger' : ''}>{whenOf(i)}</span>} />
        ))}
      </ul>
      {items.length === 0 && <p className="px-3 py-1.5 text-ink-faint">Rien de prévu, rien en retard.</p>}
      {calendar && (
        <button type="button" onClick={() => useUi.getState().openView(null, calendar.id)} className="ml-1 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ink-muted hover:text-ink">
          {more > 0 ? `Et ${more} de plus, dans le calendrier` : 'Tout le calendrier'} <ArrowRight size={14} />
        </button>
      )}
    </section>
  );
}
/** The day goes without saying: its time, or since when it is late. */
const whenOf = (i: TodayItem) => (i.late ? formatWhen(i.value) : i.allDay ? '' : new Intl.DateTimeFormat('fr', { hour: '2-digit', minute: '2-digit' }).format(i.start));

function Recent({ here, types }: { here: Here; types: TypeIndex }) {
  const recent = useMyRecent();
  const { objects, parents } = here.places;
  const shown = useMemo(() => {
    const quiet = quietIn(types);
    return recent.map((id) => objects.get(id)).filter((o): o is AlvObject => o !== undefined && !o.deletedAt && !quiet(o) && !isAgendaOnly(o) && o.typeId !== 'type.project' && o.typeId !== 'type.repository').slice(0, RECENT);
  }, [recent, objects, types]);
  if (shown.length === 0) return null;
  const where = (o: AlvObject) => objects.get(parents.get(o.id) ?? '')?.title || here.spaces.find((s) => s.id === o.spaceId)?.name;
  return (
    <section aria-label="Reprendre">
      <Title>Reprendre</Title>
      <ul>
        {shown.map((o) => (
          <Line key={o.id} object={o} types={types} meta={where(o)} />
        ))}
      </ul>
    </section>
  );
}

const Title = ({ children }: { children: string }) => <h2 className="font-display mb-1.5 px-3 text-[20px] font-bold">{children}</h2>;

function Line({ object, title, types, meta }: { object: AlvObject; title?: string; types: TypeIndex; meta: ReactNode }) {
  const type = types.of(object);
  const selected = useUi((s) => s.selectedId === object.id);
  const carry = useCarryObject(object, type?.icon);
  return (
    <li data-object={object.id} className={`flex items-center rounded-xl pl-3 transition-colors ${selected ? 'ui-active' : 'hover:bg-ink/[0.06]'} ${carry.taken ? 'opacity-40' : ''}`}>
      <span className="grid w-5 shrink-0 place-items-center" style={{ color: typeColor(type) }}>
        {tickOf(type) ? <Tick object={object} type={type} /> : <TypeIcon name={type?.icon ?? 'box'} size={16} />}
      </span>
      <button ref={carry.ref} {...carry.listeners} type="button" onClick={() => openObject(object, type)} className="flex min-w-0 flex-1 touch-manipulation items-center gap-3 px-3 py-2.5 text-left select-none [-webkit-touch-callout:none]">
        <span className="min-w-0 flex-1 truncate font-medium">{title || object.title || 'Sans titre'}</span>
        <span className="max-w-[45%] shrink-0 truncate text-[13px] text-ink-muted tabular-nums">{meta}</span>
      </button>
    </li>
  );
}
