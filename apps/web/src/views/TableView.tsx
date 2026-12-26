import { useCarryObject } from '../components/MovePlace';
import { isFromGoogle, nextSort, QUIET_TYPE_KEYS, type AlvObject, type ObjectType, type PropertyValue, type Sort, type Space, type ViewDef } from '@alvea/model';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { AddProperty } from '../components/AddProperty';
import { GitHubList } from '../components/GitHubLists';
import { PropertyEditor, TextInput } from '../components/PropertyEditor';
import { QuickAdd } from '../components/QuickAdd';
import { TypeIcon, typeColor } from '../components/ui';
import { useDb, type TypeIndex } from '../data/hooks';
import { addChoice, patchObject } from '../data/repo';
import { useUi } from '../state/ui';
import { startsByName } from './useCreate';
import { canAdd, propertyColumns, useViewObjects, viewTypes } from './viewModel';

export function TableView({
  view,
  objects,
  types,
  spaces,
  showSpace,
  onCreate,
  onSort,
}: {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
  onCreate: (title?: string) => void;
  /** Sorted by a click on a column; without it, the heads only say what they are. */
  onSort?: (sort: Sort[]) => void;
}) {
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const columns = propertyColumns(view, types, rows);
  const shown = viewTypes(view, types);
  const showType = shown.length !== 1;
  // From the Home, a built-in type has no alvéole to add to.
  const only = shown.length === 1 && !QUIET_TYPE_KEYS.has(shown[0]!.key) && (view.spaceId ?? shown[0]!.spaceId) !== null ? shown[0] : undefined;
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);

  const sorted = view.query.sort?.[0];
  const head = (field: string, label: string) =>
    onSort ? (
      <button type="button" onClick={() => onSort(nextSort(view.query.sort ?? [], field))} title={sorted?.field !== field ? `Trier par ${label.toLocaleLowerCase('fr')}` : sorted.direction === 'asc' ? 'Trier dans l’autre sens' : 'Ne plus trier'} className={`-mx-1.5 inline-flex h-7 items-center gap-1 rounded-lg px-1.5 transition-colors hover:bg-ink/[0.07] hover:text-ink ${sorted?.field === field ? 'text-ink' : ''}`}>
        {label}
        {sorted?.field === field && (sorted.direction === 'asc' ? <ArrowUp size={13} className="text-amber" /> : <ArrowDown size={13} className="text-amber" />)}
      </button>
    ) : (
      label
    );
  const order = (field: string) => (sorted?.field !== field ? undefined : sorted.direction === 'asc' ? ('ascending' as const) : ('descending' as const));

  const setProperty = (object: AlvObject, key: string, value: PropertyValue) =>
    patchObject(db, object.id, { properties: { [key]: value } }, types.of(object));

  return (
    <div className="h-full overflow-auto">
      <table className="w-full min-w-[720px] border-separate border-spacing-x-0 border-spacing-y-1.5" data-testid="table-view">
        <thead className="sticky top-0 z-10">
          <tr className="text-left text-[12px] text-ink-faint">
            <th aria-sort={order('title')} className="w-[38%] min-w-52 px-5 py-3 font-medium max-sm:min-w-44 max-sm:px-3">
              {head('title', 'Titre')}
            </th>
            {showType && <th className="px-2 py-3 font-medium">Type</th>}
            {showSpace && <th className="px-2 py-3 font-medium">Alvéole</th>}
            {columns.map((c) => (
              <th key={c.key} aria-sort={order(c.key)} className="px-2 py-3 font-medium">
                {head(c.key, c.label)}
              </th>
            ))}
            {only && (
              <th className="w-10 px-1 py-1.5">
                <AddProperty
                  type={only}
                  spaceId={(only.spaceId ?? view.spaceId)!}
                  align="right"
                  buttonLabel="Ajouter une propriété"
                  buttonTitle="Ajouter une propriété"
                  buttonClass="grid size-7 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-ink/[0.08] hover:text-ink"
                  button={<Plus size={15} />}
                />
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => {
            const type = types.of(o);
            const selected = o.id === selectedId;
            return (
              <tr
                key={o.id}
                data-testid="table-row"
                data-object={o.id}
                onClick={() => select(o.id)}
                className={`alv-slat group cursor-default ${selected ? 'is-selected on-ink' : ''}`}
              >
                <td
                  className="py-1 pr-2 pl-4 max-sm:pl-3"
                >
                  <div className="flex items-center gap-2">
                    <Grip object={o} type={type} />
                    <TextInput
                      label="Titre"
                      value={o.title}
                      placeholder="Sans titre"
                      onCommit={(title) => patchObject(db, o.id, { title }, type)}
                      readOnly={isFromGoogle(o)}
                      className="font-medium"
                    />
                  </div>
                </td>
                {showType && <td className="px-3.5 text-ink-muted">{type?.name}</td>}
                {showSpace && <td className="px-3.5 text-ink-muted">{spaces.get(o.spaceId)?.name}</td>}
                {columns.map((c) => {
                  // Edit with the object's own definition: two types may share a key.
                  const def = type?.properties.find((d) => d.key === c.key);
                  return (
                    <td key={c.key} className={`px-2 py-0.5 ${def?.source === 'github' && def.key === 'labels' ? 'min-w-44' : ''}`} onClick={(e) => def && e.stopPropagation()}>
                      {def?.source === 'github' && (def.key === 'labels' || def.key === 'assignees') ? <GitHubList object={o} def={def} /> : def && <PropertyEditor def={def} value={o.properties[c.key]} onChange={(v) => setProperty(o, c.key, v)} properties={o.properties} onPatch={(properties) => void patchObject(db, o.id, { properties }, type)} spaceId={o.spaceId} tight onAddChoice={def.owner && type ? (label) => void addChoice(db, o.id, type, c.key, label) : undefined} />}
                    </td>
                  );
                })}
                {only && <td />}
              </tr>
            );
          })}
        </tbody>
      </table>
      {canAdd(view, types) && <QuickAdd label="Nouvelle ligne" className="w-full !px-5 !py-3" placeholder="Un nom, puis Entrée" onAsk={startsByName(view, types) ? undefined : () => onCreate()} onAdd={onCreate} />}
      {rows.length === 0 && <p className="px-5 py-6 text-ink-faint">{view.query.filters?.length ? 'Rien ne correspond aux filtres.' : 'Rien ici pour l’instant.'}</p>}
    </div>
  );
}

/** Its cells are written in: a line is taken by its icon. */
function Grip({ object, type }: { object: AlvObject; type: ObjectType | undefined }) {
  const carry = useCarryObject(object, type?.icon);
  return (
    <span ref={carry.ref} {...carry.listeners} title="Glisser vers une alvéole" style={{ color: typeColor(type) }} className="-m-1.5 shrink-0 cursor-grab touch-manipulation p-1.5 opacity-80">
      <TypeIcon name={type?.icon ?? 'box'} />
    </span>
  );
}
