import { asFilters, filterDefs, filterFields, sayFilter, type AlvObject, type Chosen, type Filter, type FilterField, type Seen, type ViewDef } from '@alvea/model';
import { ListFilter, Plus, SlidersHorizontal, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Popover } from '../components/Menu';
import { ToneDot } from '../components/ui';
import { Kinds } from '../components/ViewBar';
import { useDb, type TypeIndex } from '../data/hooks';
import { createView, updateView } from '../data/repo';
import { useUi } from '../state/ui';
import { useViewObjects, viewTypes } from './viewModel';

/** Beyond this many values, the rest waits for a click. */
const FIRST = 14;
const PILL = 'inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-[13px] ring-1 ring-inset transition-colors';

/**
 * What one keeps to, above every view (decision 0053): the kinds of things
 * there are, a tag, what is late. What hides something always says so here,
 * with its cross, whether one just chose it or the view was set that way.
 */
export function FilterBar({
  view,
  seen,
  drawn,
  chosen,
  objects,
  types,
  place,
  spatial,
  onSettings,
}: {
  /** As it is written. */
  view: ViewDef;
  seen: Seen;
  /** With what one keeps to. */
  drawn: ViewDef;
  chosen: Chosen;
  objects: AlvObject[];
  types: TypeIndex;
  place: string;
  /** Laid over a canvas or a graph. */
  spatial: boolean;
  onSettings(): void;
}) {
  const db = useDb();
  const { keepTo, keepToAll, setKind, openView } = useUi.getState();
  const all = useViewObjects(seen.view, objects, types);
  const left = useViewObjects(drawn, objects, types);
  const defs = useMemo(() => filterDefs(viewTypes(seen.view, types)), [seen.view, types]);
  const quick = asFilters(chosen, defs);
  const saved = view.query.filters ?? [];
  // One being written in the settings says nothing yet.
  const said = (f: Filter) => (Array.isArray(f.value) ? f.value.length > 0 : f.value !== '');
  // A notebook has its own tags above its pages, a tree is what holds what, and a menu is a week.
  const can = view.renderer !== 'notebook' && view.renderer !== 'pages' && view.renderer !== 'menu' && (all.length > 1 || quick.length > 0);
  const some = quick.length > 0 || saved.some(said);
  const word = (f: Filter) => sayFilter(f, defs.get(f.field) ?? (f.field === 'title' ? { label: 'Titre', kind: 'text' } : undefined));

  const keep = async () => {
    const filters = [...saved.filter((f) => !quick.some((q) => q.field === f.field && f.op === q.op)), ...quick];
    keepToAll(place, {});
    if (!view.config.way) return updateView(db, view, { query: { ...view.query, filters } });
    const { way: _, form: _form, tab: _tab, auto: _auto, ...config } = seen.view.config;
    const kind = seen.kind?.media ? [{ field: 'media_kind', op: 'eq' as const, value: seen.kind.media }] : [];
    const name = quick.map(word).join(', ');
    const id = await createView(db, view.spaceId, { name: name.length > 40 ? `${name.slice(0, 39)}…` : name, renderer: view.renderer, query: { ...view.query, typeKeys: seen.kind ? [seen.kind.type.key] : [], filters: [...kind, ...filters] }, config });
    openView(view.spaceId, id);
  };

  if (!can && !some && seen.kinds.length < 2) return null;
  return (
    <div className={spatial ? `pointer-events-none absolute top-[80px] left-[132px] z-10 max-md:right-4 max-md:left-4 [&>*]:pointer-events-auto ${view.renderer === 'graph' ? 'right-[380px]' : 'right-[132px]'}` : 'mb-3 shrink-0 px-1'} data-testid="filter-bar">
      <div className="flex w-fit max-w-full items-center gap-1.5">
        {can && (
          <Popover
            label="Filtrer"
            buttonTitle="Ne garder que certains"
            width={336}
            buttonClass={`glass-lite flex h-[33px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-medium transition-colors ${quick.length > 0 ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}
            button={
              <>
                <ListFilter size={14} /> Filtrer
              </>
            }
          >
            {() => <Choose objects={all} types={types} chosen={chosen} onKeep={(field, values) => keepTo(place, field, values)} />}
          </Popover>
        )}
        <Kinds kinds={seen.kinds} chosen={seen.kind?.key ?? null} all={view.renderer !== 'kanban'} onChoose={(kind) => setKind(place, kind)} className="min-w-0" />
      </div>
      {some && (
        <div role="group" aria-label="Filtres actifs" data-kept className={`mt-1.5 flex items-center gap-1.5 ${spatial ? 'max-md:overflow-x-auto max-md:[scrollbar-width:none] max-md:[&>*]:shrink-0 md:flex-wrap' : 'flex-wrap'}`}>
          {saved.map((f, i) => said(f) && (
            <span key={`${i} ${f.field}`} className={`${PILL} glass-lite !pr-1 text-ink-muted ring-line`}>
              <button type="button" onClick={onSettings} title="Réglé dans cette vue" className="flex min-w-0 items-center gap-1.5 hover:text-ink">
                <SlidersHorizontal size={12} className="shrink-0 text-ink-faint" />
                <span className="truncate">{word(f)}</span>
              </button>
              <Cross label={`Enlever le filtre ${word(f)}`} onClick={() => void updateView(db, view, { query: { ...view.query, filters: saved.filter((_, j) => j !== i) } })} />
            </span>
          ))}
          {quick.map((f) => (
            <span key={f.field} className={`${PILL} ui-active !pr-1 ring-transparent`}>
              <span className="truncate">{word(f)}</span>
              <Cross label={`Enlever le filtre ${word(f)}`} onClick={() => keepTo(place, f.field, [])} />
            </span>
          ))}
          <span className="px-1 text-[13px] text-ink-muted tabular-nums" role="status">
            {saved.length === 0 || quick.length > 0 ? `${left.length} sur ${all.length}` : `${left.length} élément${left.length > 1 ? 's' : ''}`}
          </span>
          {quick.length > 0 && (
            <>
              {quick.length > 1 && (
                <button type="button" onClick={() => keepToAll(place, {})} className={`${PILL} text-ink-muted ring-transparent hover:bg-ink/[0.07] hover:text-ink`}>
                  Tout enlever
                </button>
              )}
              <button type="button" onClick={() => void keep()} title={view.config.way ? 'Une vue à toi, avec ces filtres : elle aura son onglet' : 'Cette vue gardera ces filtres'} className={`${PILL} text-ink-muted ring-transparent hover:bg-ink/[0.07] hover:text-ink`}>
                <Plus size={13} /> {view.config.way ? 'En faire une vue' : 'Garder dans cette vue'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const Cross = ({ label, onClick }: { label: string; onClick(): void }) => (
  <button type="button" aria-label={label} title="Enlever" onClick={onClick} className="grid size-6 shrink-0 place-items-center rounded-full opacity-70 hover:bg-ink/[0.1] hover:opacity-100">
    <X size={13} />
  </button>
);

/** Click on what one wants: any of the values of a property, and all the properties. */
function Choose({ objects, types, chosen, onKeep }: { objects: AlvObject[]; types: TypeIndex; chosen: Chosen; onKeep(field: string, values: string[]): void }) {
  const fields = useMemo(() => filterFields(objects, (o) => types.of(o), chosen), [objects, types, chosen]);
  const [opened, setOpened] = useState<readonly string[]>([]);
  const shown = fields.filter((f) => f.main || opened.includes(f.key) || chosen[f.key]?.length);
  const others = fields.filter((f) => !shown.includes(f));
  if (fields.length === 0) return <p className="p-4 text-[13.5px] leading-snug text-ink-muted">Rien à départager ici : un statut, une date ou un tag posés sur l’un d’eux se choisiront dans ce menu.</p>;
  return (
    <div className="flex flex-col gap-3.5 p-4">
      {shown.map((f) => (
        <Values key={f.key} field={f} chosen={chosen[f.key] ?? []} onKeep={(values) => onKeep(f.key, values)} />
      ))}
      {others.length > 0 && (
        <div role="group" aria-label="Autres critères" className={`flex flex-wrap gap-1.5 ${shown.length > 0 ? 'border-t border-line pt-3' : ''}`}>
          {others.map((f) => (
            <button key={f.key} type="button" onClick={() => setOpened([...opened, f.key])} className={`${PILL} !px-2.5 text-ink-muted ring-transparent hover:bg-ink/[0.07] hover:text-ink`}>
              <Plus size={13} /> {f.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Values({ field, chosen, onKeep }: { field: FilterField; chosen: readonly string[]; onKeep(values: string[]): void }) {
  const [whole, setWhole] = useState(false);
  const values = whole || field.values.length <= FIRST + 1 ? field.values : field.values.filter((v, i) => i < FIRST || chosen.includes(v.value));
  return (
    <section role="group" aria-label={field.label}>
      <h3 className="mb-1.5 text-[13px] font-semibold text-ink-muted">{field.label}</h3>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => {
          const on = chosen.includes(v.value);
          return (
            <button key={v.value} type="button" aria-pressed={on} aria-label={v.label} onClick={() => onKeep(on ? chosen.filter((x) => x !== v.value) : [...chosen, v.value])} className={`${PILL} ${on ? 'ui-active ring-transparent' : `ring-line hover:bg-ink/[0.06] ${v.count === 0 || v.value === '' ? 'text-ink-faint' : 'text-ink'}`}`}>
              {v.tone && <ToneDot tone={v.tone} />}
              <span className="min-w-0 truncate">
                {field.key === 'tags' && v.value !== '' && <span className="mr-px opacity-60">#</span>}
                {v.label}
              </span>
              <span className="text-[12px] tabular-nums opacity-60">{v.count}</span>
            </button>
          );
        })}
        {values.length < field.values.length && (
          <button type="button" onClick={() => setWhole(true)} className={`${PILL} text-ink-faint ring-line hover:text-ink`}>
            {field.values.length - values.length} autres…
          </button>
        )}
      </div>
    </section>
  );
}
