import { MEDIA_KINDS, formatMinutes, formatPropertyValue, groupBySelect, progressOf, type AlvObject, type Group, type ObjectType, type Space, type ViewDef } from '@alvea/model';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Cover } from '../components/Cover';
import { NewList } from '../components/Lists';
import { useAllRelations, type TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { useViewObjects, viewTypes } from './viewModel';

/** Beyond this many in a group, the rest waits for a click. */
const FIRST = 36;

/**
 * Covers first: games, films, books, videos, models. What is in progress
 * comes before the rest, and larger: that is what one is looking for.
 */
export function GalleryView({ view, objects, types, onCreate }: { view: ViewDef; objects: AlvObject[]; types: TypeIndex; spaces: Map<string, Space>; showSpace: boolean; onCreate(listId?: string): void }) {
  const all = useViewObjects(view, objects, types);
  const relations = useAllRelations();
  const [listId, setListId] = useState<string | null>(null);

  const lists = useMemo(() => {
    const shown = new Set(all.map((o) => o.id));
    const byList = new Map<string, Set<string>>();
    for (const r of relations) if (r.typeId === 'relation.belongs_to' && shown.has(r.fromId)) byList.set(r.toId, (byList.get(r.toId) ?? new Set()).add(r.fromId));
    const filled = new Set(relations.filter((r) => r.typeId === 'relation.belongs_to').map((r) => r.toId));
    // One with nothing in it yet has its place too, or it would seem lost.
    return objects
      .filter((o) => o.typeId === 'type.collection' && (byList.has(o.id) || !filled.has(o.id)))
      .map((o) => ({ id: o.id, title: o.title || 'Sans titre', members: byList.get(o.id) ?? new Set<string>() }))
      .sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  }, [all, relations, objects]);
  const list = lists.find((l) => l.id === listId);
  const ofLists = view.query.typeKeys?.includes('collection') ?? false;
  const rows = list ? all.filter((o) => list.members.has(o.id)) : all;

  const groupDef = view.config.groupBy
    ? viewTypes(view, types)
        .flatMap((t) => t.properties)
        .find((d) => d.key === view.config.groupBy && d.kind === 'select')
    : undefined;
  const rank = (g: Group) => (g.value === 'in_progress' ? 0 : g.value === null ? 2 : 1);
  const groups: Group[] = groupDef ? groupBySelect(rows, groupDef).filter((g) => g.objects.length > 0).sort((a, b) => rank(a) - rank(b)) : [{ value: null, option: null, objects: rows }];

  return (
    <div className="mx-auto h-full max-w-[1240px] overflow-y-auto px-1 pb-10" data-testid="gallery-view">
      {!view.query.within && !ofLists && (lists.length > 0 || view.spaceId !== null) && (
        <div className="sticky top-0 z-10 -mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none]" role="group" aria-label="Listes">
          {(lists.length > 0 ? [{ id: null as string | null, title: 'Tout', members: null }, ...lists] : []).map((l) => (
            <button
              key={l.id ?? 'all'}
              type="button"
              aria-pressed={listId === l.id}
              onClick={() => setListId(l.id)}
              className={`glass-lite shrink-0 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${listId === l.id ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}
            >
              {l.title}
              {l.members && <span className="ml-1.5 tabular-nums opacity-60">{l.members.size}</span>}
            </button>
          ))}
          {view.spaceId !== null && <NewList spaceId={view.spaceId} className="rounded-full px-3 py-1.5 text-[13.5px] text-ink-faint hover:text-ink" onMade={(id) => setListId(id)} />}
        </div>
      )}
      {groups.map((g) => (
        <Shelf key={g.value ?? 'none'} group={g} title={groupDef ? (g.option?.label ?? `Sans ${groupDef.label.toLowerCase()}`) : null} types={types} large={g.value === 'in_progress'} />
      ))}
      {rows.length === 0 ? (
        <div className="grid h-[60%] place-items-center text-center">
          <div>
            <p className="font-display text-[26px] font-bold">{list ? `${list.title} est vide` : 'Rien ici pour l’instant'}</p>
            <button type="button" onClick={() => onCreate(list?.id)} className="btn-amber mt-4 inline-flex h-11 items-center gap-2 rounded-2xl px-5 font-semibold">
              <Plus size={17} /> Ajouter
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => onCreate(list?.id)} className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted">
          <Plus size={15} /> Ajouter
        </button>
      )}
    </div>
  );
}

function Shelf({ group, title, types, large }: { group: Group; title: string | null; types: TypeIndex; large: boolean }) {
  const [whole, setWhole] = useState(false);
  const shown = whole ? group.objects : group.objects.slice(0, FIRST);
  return (
    <section className="mb-9">
      {title && (
        <h2 className="font-display mb-3 flex items-baseline gap-2 text-[24px] font-bold tracking-[-0.02em]">
          {title}
          <span className="text-[14px] font-medium text-ink-faint tabular-nums">{group.objects.length}</span>
        </h2>
      )}
      <PosterGrid objects={shown} types={types} large={large} />
      {shown.length < group.objects.length && (
        <button type="button" onClick={() => setWhole(true)} className="mt-3 rounded-xl px-3 py-2 text-[13.5px] font-medium text-amber-strong hover:bg-ink/[0.05]">
          Afficher les {group.objects.length}
        </button>
      )}
    </section>
  );
}

export function PosterGrid({ objects, types, large = false }: { objects: AlvObject[]; types: TypeIndex; large?: boolean }) {
  return (
    <ul className={`grid grid-flow-dense items-end gap-x-3.5 gap-y-5 ${large ? 'grid-cols-[repeat(auto-fill,minmax(132px,1fr))] md:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(100px,1fr))] md:grid-cols-[repeat(auto-fill,minmax(124px,1fr))]'}`}>
      {objects.map((o) => (
        <Poster key={o.id} object={o} type={types.of(o)} />
      ))}
    </ul>
  );
}

const LOW = new Set(['video', 'link']);

function Poster({ object, type }: { object: AlvObject; type: ObjectType | undefined }) {
  const selected = useUi((s) => s.selectedId === object.id);
  const select = useUi((s) => s.select);
  const openPage = useUi((s) => s.openPage);
  const p = object.properties;
  const done = progressOf(p);
  const unit = MEDIA_KINDS.find((k) => k.kind === p.media_kind)?.unit ?? '';
  const status = type?.properties.find((d) => d.key === 'status');
  const facts = [
    typeof p.playtime === 'number' && p.playtime > 0 ? formatMinutes(p.playtime) : null,
    typeof p.achievements === 'string' ? `${p.achievements} succès` : null,
    typeof p.progress === 'number' && p.progress > 0 ? `${unit} ${p.progress}${p.total ? ` sur ${String(p.total)}` : ''}` : null,
  ].filter(Boolean);
  const wide = LOW.has(type?.key ?? '');
  const under = facts.length > 0 ? facts.join(', ') : typeof p.creator === 'string' ? p.creator : typeof p.site === 'string' ? p.site : (p.year ?? '');
  return (
    <li className={wide ? 'col-span-2 self-start' : 'self-start'}>
      <button
        type="button"
        data-testid="poster"
        title={[object.title, status && formatPropertyValue(status, p.status)].filter(Boolean).join(', ')}
        onClick={() => select(object.id)}
        onDoubleClick={() => openPage(object.id)}
        className="group block w-full text-left"
      >
        <span className={`relative block rounded-[14px] ${selected ? 'is-picked' : ''}`}>
          <Cover object={object} type={type} className={`rounded-[14px] transition-transform duration-200 group-active:scale-[0.98] ${wide ? 'aspect-video' : 'aspect-2/3'}`} />
          {done !== null && done < 1 && (
            <span className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-black/55" aria-hidden>
              <span className="block h-full rounded-full bg-amber" style={{ width: `${done * 100}%` }} />
            </span>
          )}
        </span>
        <span className="mt-2 line-clamp-2 text-[13.5px] leading-snug font-medium">{object.title || 'Sans titre'}</span>
        <span className="block truncate text-[12.5px] text-ink-faint first-letter:uppercase">{String(under)}</span>
      </button>
    </li>
  );
}
