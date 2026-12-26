import {
  dateFields,
  groupableFields,
  isPlainWay,
  operatorLabel,
  operatorsFor,
  operatorTakesValue,
  PAGE_RENDERERS,
  PLACE_TYPE,
  plainWay,
  RENDERER_LABELS,
  THIS_PAGE,
  viewFields,
  type Filter,
  type FilterOperator,
  type PropertyValue,
  type Sort,
  type ViewDef,
  type ViewField,
  type ViewRenderer,
} from '@alvea/model';
import { ArrowDownNarrowWide, ArrowUpNarrowWide, Copy, Plus, RotateCcw, Trash, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TypeIcon } from '../components/ui';
import { useDraft } from '../components/useDraft';
import { useDb, useObjects, type TypeIndex } from '../data/hooks';
import { RENDERER_ICONS } from './rendererIcons';
import { createView, deleteView, updateView } from '../data/repo';
import { useUi } from '../state/ui';
import { propertyColumns, viewTypes } from './viewModel';

const RENDERERS: ViewRenderer[] = ['table', 'list', 'kanban', 'calendar', 'canvas', 'gallery', 'graph', 'dashboard', 'pages', 'notebook'];

const CONTROL = 'h-9 min-w-0 rounded-lg bg-field px-2.5 ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber';

/**
 * How a view looks at the data: everything here edits the view's query and
 * config, never the objects. Changes apply as you make them.
 */
export function ViewSettings({
  view: stored,
  about,
  views,
  types,
  tab,
  onTab,
  onClose,
  inPage,
}: {
  view: ViewDef;
  /** The same, over what there is where one is: without types of its own, it is about those. */
  about?: ViewDef;
  views: ViewDef[];
  types: TypeIndex;
  /** Whether it is among the tabs for good, or only while it is open (decision 0049). */
  tab?: boolean;
  onTab?(on: boolean): void;
  onClose(): void;
  /** A view that is written in a page, and only there: it is saved with it. */
  inPage?: { onSave(next: ViewDef): void; onRemove(): void; /** One of the alvéole's, shown there. */ shared: boolean };
}) {
  const db = useDb();
  const places = useObjects(stored.spaceId).filter((o) => o.typeId === PLACE_TYPE);
  // Edits apply here at once and are written behind: two quick changes in a
  // row build on each other instead of on a view not yet read back.
  const [view, setView] = useState(stored);
  const written = useRef<string | null>(null);
  useEffect(() => {
    const incoming = JSON.stringify(stored);
    if (written.current === null || written.current === incoming) {
      written.current = null;
      setView(stored);
    }
  }, [stored]);
  const openView = useUi((s) => s.openView);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element;
      if (!ref.current?.contains(target) && !target.closest('[data-view-settings-toggle]')) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [onClose]);

  /** One of the ways every alvéole has: it is always there, under its name (decision 0045). */
  const way = Boolean(view.config.way);
  const over: ViewDef = view.query.typeKeys?.length || !about ? view : { ...view, query: { ...view.query, typeKeys: about.query.typeKeys } };
  const shown = viewTypes(over, types);
  const fields = viewFields(shown);
  const fieldByKey = new Map(fields.map((f) => [f.key, f]));
  const groupable = groupableFields(shown);
  const filters = view.query.filters ?? [];
  const sorts = view.query.sort ?? [];
  const save = (patch: Parameters<typeof updateView>[2]) => {
    const next: ViewDef = { ...view, ...patch };
    written.current = JSON.stringify(next);
    setView(next);
    if (inPage) inPage.onSave(next);
    else void updateView(db, view, patch);
  };
  const setFilters = (next: Filter[]) => save({ query: { ...view.query, filters: next } });
  const setSorts = (next: Sort[]) => save({ query: { ...view.query, sort: next } });

  const toggleType = (key: string) => {
    const keys = new Set(view.query.typeKeys ?? []);
    if (keys.has(key)) keys.delete(key);
    else keys.add(key);
    // Filters on a field no remaining type has would hide everything: drop them.
    const remaining = viewFields(keys.size ? types.list.filter((t) => keys.has(t.key)) : types.list).map((f) => f.key);
    save({
      query: {
        ...view.query,
        typeKeys: [...keys],
        filters: filters.filter((f) => remaining.includes(f.field)),
        sort: sorts.filter((s) => remaining.includes(s.field)),
      },
    });
  };

  const setRenderer = (renderer: ViewRenderer) => {
    const config = { ...view.config };
    if ((renderer === 'kanban' || renderer === 'dashboard') && !config.groupBy && groupable[0]) config.groupBy = groupable[0].key;
    save({ renderer, config });
  };

  // From the click until the new view opens, this panel shows nothing to edit.
  const [switching, setSwitching] = useState(false);
  /** One's own, where one is. */
  const { way: _, ...ownConfig } = view.config;
  const here = view.config.place ? { place: view.config.place } : {};
  const duplicate = async () => {
    setSwitching(true);
    const id = await createView(db, view.spaceId, { name: `${view.name} (copie)`, renderer: view.renderer, query: view.query, config: ownConfig });
    openView(view.spaceId, id);
  };
  const addView = async () => {
    setSwitching(true);
    const id = await createView(db, view.spaceId, { name: 'Nouvelle vue', renderer: 'table', query: {}, config: here });
    openView(view.spaceId, id);
  };
  const remove = async () => {
    if (!window.confirm(`Supprimer la vue « ${view.name} » ? Les objets ne sont pas touchés.`)) return;
    const next = views.find((v) => v.config.way && v.renderer === view.renderer);
    await deleteView(db, view.id);
    if (next) openView(view.spaceId, next.id);
    onClose();
  };

  const dates = [...new Map(shown.flatMap((t) => dateFields(t)).map((d) => [d.key, d])).values()];
  // Every one there is, those a table does not show by itself included.
  const allColumns = [...new Map(shown.flatMap((t) => t.properties).filter((d) => !d.hidden).map((d) => [d.key, d])).values()];
  const visible = new Set(propertyColumns(over, types).map((c) => c.key));
  const toggleColumn = (key: string) => {
    const next = allColumns.map((c) => c.key).filter((k) => (k === key ? !visible.has(k) : visible.has(k)));
    save({ config: { ...view.config, columns: next } });
  };

  if (switching) {
    return (
      <div ref={ref} className="glass-strong fixed top-[84px] left-1/2 z-40 w-[min(600px,calc(100vw-24px))] -translate-x-1/2 rounded-[22px] p-5 text-ink-muted">
        Création de la vue…
      </div>
    );
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Réglages de la vue"
      className="glass-strong animate-pop fixed top-[84px] left-1/2 z-40 max-h-[calc(100vh-110px)] w-[min(600px,calc(100vw-24px))] -translate-x-1/2 overflow-y-auto rounded-[22px] p-5"
    >
      <div className="mb-4 flex items-center gap-3">
        {way ? <h2 className="font-display flex-1 text-[22px] leading-tight font-bold">{view.name}</h2> : <NameInput key={view.id} value={view.name} canBeEmpty={Boolean(inPage)} onCommit={(name) => save({ name })} />}
        <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-full p-1.5 text-ink-muted hover:bg-ink/[0.07]">
          <X size={18} />
        </button>
      </div>

      {!way && <Section title="Affichage">
        <div role="radiogroup" aria-label="Affichage" className={`grid ${inPage ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5 sm:grid-cols-10'} gap-1 rounded-2xl bg-well p-1`}>
          {(inPage ? PAGE_RENDERERS : RENDERERS).map((r) => {
            const Icon = RENDERER_ICONS[r];
            const active = view.renderer === r;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setRenderer(r)}
                className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[12px] transition-colors ${active ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}
              >
                <Icon size={16} /> {RENDERER_LABELS[r]}
              </button>
            );
          })}
        </div>
      </Section>}

      {/* A way shows what there is, and the chips above it keep to a kind. */}
      {(!way || Boolean(view.query.typeKeys?.length)) && <Section title="Types d’objets" hint={(view.query.typeKeys?.length ?? 0) === 0 ? 'Aucun choisi : tout ce qu’il y a' : undefined}>
        <div className="flex flex-wrap gap-1.5">
          {types.list.map((t) => {
            const on = view.query.typeKeys?.includes(t.key) ?? false;
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleType(t.key)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}
              >
                <TypeIcon name={t.icon} size={13} /> {t.pluralName}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              onClose();
              useUi.getState().setTypeDialog({ spaceId: view.spaceId ?? undefined, create: true });
            }}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink-muted hover:text-ink"
          >
            <Plus size={13} /> Nouveau type
          </button>
        </div>
      </Section>}

      {((inPage && !view.config.place) || view.query.within) && (
        <Section title="Seulement ce qui est dans">
          <select aria-label="Seulement ce qui est dans" className={`${CONTROL} w-full`} value={view.query.within ?? ''} onChange={(e) => save({ query: { ...view.query, within: e.target.value || undefined } })}>
            <option value="">Toute l’alvéole</option>
            {inPage && !inPage.shared && <option value={THIS_PAGE}>Cette page</option>}
            {places.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title || 'Sans titre'}
              </option>
            ))}
          </select>
        </Section>
      )}

      <Section title="Filtres">
        <div className="flex flex-col gap-2">
          {filters.map((f, i) => (
            <FilterRow
              key={i}
              filter={f}
              fields={fields}
              field={fieldByKey.get(f.field)}
              onChange={(next) => setFilters(filters.map((x, j) => (j === i ? next : x)))}
              onRemove={() => setFilters(filters.filter((_, j) => j !== i))}
            />
          ))}
          <AddButton onClick={() => setFilters([...filters, { field: 'title', op: 'contains', value: '' }])}>Ajouter un filtre</AddButton>
        </div>
      </Section>

      <Section title="Tri">
        <div className="flex flex-col gap-2">
          {sorts.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <select
                aria-label="Trier par"
                className={`${CONTROL} flex-1`}
                value={s.field}
                onChange={(e) => setSorts(sorts.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))}
              >
                <option value="createdAt">Date de création</option>
                <option value="updatedAt">Dernière modification</option>
                {fields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`${CONTROL} flex items-center gap-1.5`}
                onClick={() => setSorts(sorts.map((x, j) => (j === i ? { ...x, direction: x.direction === 'asc' ? 'desc' : 'asc' } : x)))}
              >
                {s.direction === 'asc' ? <ArrowUpNarrowWide size={15} /> : <ArrowDownNarrowWide size={15} />}
                {s.direction === 'asc' ? 'Croissant' : 'Décroissant'}
              </button>
              <RemoveButton label="Retirer ce tri" onClick={() => setSorts(sorts.filter((_, j) => j !== i))} />
            </div>
          ))}
          <AddButton onClick={() => setSorts([...sorts, { field: fields.find((f) => f.key === 'due') ? 'due' : 'title', direction: 'asc' }])}>Trier</AddButton>
        </div>
      </Section>

      {(view.renderer === 'kanban' || view.renderer === 'list' || view.renderer === 'gallery' || view.renderer === 'dashboard') && groupable.length > 0 && (
        <Section title={view.renderer === 'kanban' ? 'Colonnes du Kanban' : view.renderer === 'dashboard' ? 'Répartition par' : 'Regrouper par'}>
          <select
            aria-label="Regrouper par"
            className={`${CONTROL} w-full`}
            value={view.config.groupBy ?? about?.config.groupBy ?? (view.renderer === 'list' || view.renderer === 'gallery' ? '' : (groupable[0]?.key ?? ''))}
            onChange={(e) => save({ config: { ...view.config, groupBy: e.target.value } })}
          >
            {(view.renderer === 'list' || view.renderer === 'gallery') && <option value="">Pas de groupes</option>}
            {groupable.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </select>
        </Section>
      )}

      {(view.renderer === 'table' || view.renderer === 'list') && allColumns.length > 0 && (
        <Section title={view.renderer === 'table' ? 'Colonnes' : 'Propriétés affichées'}>
          <div className="flex flex-wrap gap-1.5">
            {allColumns.map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={visible.has(c.key)}
                onClick={() => toggleColumn(c.key)}
                className={`rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors ${visible.has(c.key) ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </Section>
      )}

      {view.renderer === 'calendar' && dates.length > 1 && (
        <Section title="Dates montrées">
          <div role="group" aria-label="Dates montrées" className="flex flex-wrap gap-1.5">
            {dates.map((d) => {
              const on = view.config.dates?.includes(d.key) ?? true;
              const next = dates.map((x) => x.key).filter((k) => (k === d.key ? !on : (view.config.dates?.includes(k) ?? true)));
              return (
                <button key={d.key} type="button" aria-pressed={on} onClick={() => save({ config: { ...view.config, dates: next.length === dates.length ? undefined : next } })} className={`rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}>
                  {d.label}
                </button>
              );
            })}
          </div>
        </Section>
      )}

      {inPage && (
        <div className="mt-5 flex items-center gap-3 border-t border-line pt-4">
          <p className="flex-1 text-[13px] text-ink-faint">{inPage.shared ? 'C’est une vue de l’alvéole : la régler ici la change aussi là-bas.' : ''}</p>
          <button
            type="button"
            onClick={() => {
              onClose();
              inPage.onRemove();
            }}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-ink-muted hover:bg-ink/[0.07] hover:text-danger"
          >
            <Trash size={15} /> Retirer de la page
          </button>
        </div>
      )}
      {!inPage && <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <button type="button" onClick={addView} className="btn-amber flex h-9 items-center gap-1.5 rounded-xl px-3.5 font-semibold">
          <Plus size={15} /> Nouvelle vue
        </button>
        <button type="button" onClick={duplicate} className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
          <Copy size={15} /> Dupliquer
        </button>
        {way && !isPlainWay(view) && (
          <button type="button" onClick={() => save(plainWay(view))} className="ml-auto flex h-9 items-center gap-1.5 rounded-xl px-3 text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
            <RotateCcw size={15} /> Remettre comme au départ
          </button>
        )}
        {/* The list shows everything: it is always there. */}
        {way && onTab && view.renderer !== 'list' && (
          <button
            type="button"
            onClick={() => {
              onTab(!tab);
              if (tab) onClose();
            }}
            className={`${isPlainWay(view) ? 'ml-auto' : ''} flex h-9 items-center gap-1.5 rounded-xl px-3 text-ink-muted hover:bg-ink/[0.07] hover:text-ink`}
          >
            {tab ? <X size={15} /> : <Plus size={15} />} {tab ? 'Retirer des onglets' : 'Garder dans les onglets'}
          </button>
        )}
        {!way && (
          <button type="button" onClick={remove} className="ml-auto flex h-9 items-center gap-1.5 rounded-xl px-3 text-ink-muted hover:bg-ink/[0.07] hover:text-danger">
            <Trash size={15} /> Supprimer la vue
          </button>
        )}
      </div>}
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-2 flex items-baseline gap-2 text-[13px] font-semibold text-ink-muted">
        {title}
        {hint && <span className="font-normal text-ink-faint">{hint}</span>}
      </h3>
      {children}
    </section>
  );
}

function AddButton({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1.5 self-start rounded-lg px-1.5 py-1 text-[13px] text-ink-muted hover:text-ink">
      <Plus size={14} /> {children}
    </button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="shrink-0 rounded-full p-1.5 text-ink-faint hover:bg-ink/[0.07] hover:text-danger">
      <X size={15} />
    </button>
  );
}

function FilterRow({
  filter,
  fields,
  field,
  onChange,
  onRemove,
}: {
  filter: Filter;
  fields: ViewField[];
  field: ViewField | undefined;
  onChange(next: Filter): void;
  onRemove(): void;
}) {
  const kind = field?.kind ?? 'text';
  const ops = operatorsFor(kind);
  const pickField = (key: string) => {
    const next = fields.find((f) => f.key === key);
    const op = operatorsFor(next?.kind ?? 'text')[0]!;
    onChange({ field: key, op, value: defaultValue(next, op) });
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="filter-row">
      <select aria-label="Champ" className={`${CONTROL} flex-1 basis-32`} value={filter.field} onChange={(e) => pickField(e.target.value)}>
        {fields.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Condition"
        className={`${CONTROL} basis-28`}
        value={filter.op}
        onChange={(e) => {
          const op = e.target.value as FilterOperator;
          // "est parmi" holds several values, the others one.
          const kept = op === 'in' ? [filter.value ?? []].flat() : Array.isArray(filter.value) ? filter.value[0] : filter.value;
          onChange({ ...filter, op, value: operatorTakesValue(op) ? ((kept as PropertyValue | undefined) ?? defaultValue(field, op)) : undefined });
        }}
      >
        {ops.map((op) => (
          <option key={op} value={op}>
            {operatorLabel(op, kind)}
          </option>
        ))}
      </select>
      {filter.op === 'in' && <Choices options={field?.options ?? []} value={Array.isArray(filter.value) ? filter.value : []} onChange={(value) => onChange({ ...filter, value })} />}
      {operatorTakesValue(filter.op) && filter.op !== 'in' && <ValueInput field={field} value={filter.value ?? null} onChange={(value) => onChange({ ...filter, value })} />}
      <RemoveButton label="Retirer ce filtre" onClick={onRemove} />
    </div>
  );
}

function Choices({ options, value, onChange }: { options: ReadonlyArray<{ value: string; label: string }>; value: string[]; onChange(value: string[]): void }) {
  return (
    <span className="flex basis-full flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])} className={`rounded-full px-3 py-1.5 text-[13px] ring-1 ring-inset transition-colors ${on ? 'ui-active ring-transparent' : 'text-ink-muted ring-line hover:text-ink'}`}>
            {o.label}
          </button>
        );
      })}
    </span>
  );
}

function defaultValue(field: ViewField | undefined, op: FilterOperator): PropertyValue | undefined {
  if (!operatorTakesValue(op)) return undefined;
  if (field?.kind === 'checkbox') return true;
  if ((field?.kind === 'select' || field?.kind === 'multiSelect') && field.options?.[0]) return field.options[0].value;
  return field?.kind === 'number' || field?.kind === 'rating' ? 0 : '';
}

function ValueInput({ field, value, onChange }: { field: ViewField | undefined; value: PropertyValue; onChange(value: PropertyValue): void }) {
  const cls = `${CONTROL} flex-1 basis-32`;
  switch (field?.kind) {
    case 'select':
    case 'multiSelect':
      return (
        <select aria-label="Valeur" className={cls} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case 'checkbox':
      return (
        <select aria-label="Valeur" className={cls} value={value ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === 'yes')}>
          <option value="yes">coché</option>
          <option value="no">non coché</option>
        </select>
      );
    case 'date':
      return <input aria-label="Valeur" type="date" className={cls} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />;
    case 'number':
    case 'rating':
      return <DraftInput type="number" className={cls} value={String(value ?? 0)} onCommit={(v) => onChange(Number(v) || 0)} />;
    default:
      return <DraftInput className={cls} placeholder="texte" value={String(value ?? '')} onCommit={onChange} />;
  }
}

function NameInput({ value, canBeEmpty, onCommit }: { value: string; canBeEmpty: boolean; onCommit(name: string): void }) {
  const { draft, change, leave, cancel } = useDraft(value, (name) => ((canBeEmpty || name.trim()) && name.trim() !== value ? onCommit(name.trim()) : false));
  return (
    <input
      aria-label="Nom de la vue"
      placeholder={canBeEmpty ? 'Sans titre' : undefined}
      value={draft}
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        // The settings close with it.
        if (e.key === 'Escape') cancel();
      }}
      className="font-display -mx-2 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-[24px] font-bold outline-none hover:bg-ink/[0.05] focus:bg-ink/[0.07]"
    />
  );
}

/** Written a moment after the last key: what the view shows follows what one types. */
function DraftInput({ value, onCommit, ...rest }: { value: string; onCommit(value: string): void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const { draft, change, leave } = useDraft(value, onCommit, 400);
  return (
    <input
      aria-label="Valeur"
      {...rest}
      value={draft}
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
    />
  );
}
