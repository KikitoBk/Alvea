import { useCarryObject } from '../components/MovePlace';
import { isFromGoogle, QUIET_TYPE_KEYS, type AlvObject, type ObjectType, type PropertyValue, type Space, type ViewDef } from '@alvea/model';
import { Plus } from 'lucide-react';
import { PropertyEditor, TextInput } from '../components/PropertyEditor';
import { TypeIcon, typeColor } from '../components/ui';
import { useDb, type TypeIndex } from '../data/hooks';
import { addChoice, patchObject } from '../data/repo';
import { useUi } from '../state/ui';
import { canAdd, propertyColumns, useViewObjects, viewTypes } from './viewModel';

export function TableView({
  view,
  objects,
  types,
  spaces,
  showSpace,
  onCreate,
}: {
  view: ViewDef;
  objects: AlvObject[];
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
  onCreate: () => void;
}) {
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const columns = propertyColumns(view, types);
  const shown = viewTypes(view, types);
  const showType = shown.length !== 1;
  // From the Home, a built-in type has no alvéole to add to.
  const only = shown.length === 1 && !QUIET_TYPE_KEYS.has(shown[0]!.key) && (view.spaceId ?? shown[0]!.spaceId) !== null ? shown[0] : undefined;
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);

  const setProperty = (object: AlvObject, key: string, value: PropertyValue) =>
    patchObject(db, object.id, { properties: { [key]: value } }, types.of(object));

  return (
    <div className="h-full overflow-auto">
      <table className="w-full min-w-[720px] border-separate border-spacing-x-0 border-spacing-y-1.5" data-testid="table-view">
        <thead className="sticky top-0 z-10">
          <tr className="text-left text-[12px] text-ink-faint">
            <th className="w-[38%] min-w-52 px-5 py-3 font-medium">Titre</th>
            {showType && <th className="px-2 py-3 font-medium">Type</th>}
            {showSpace && <th className="px-2 py-3 font-medium">Alvéole</th>}
            {columns.map((c) => (
              <th key={c.key} className="px-2 py-3 font-medium">
                {c.label}
              </th>
            ))}
            {only && (
              <th className="w-10 px-1 py-1.5">
                <button
                  type="button"
                  aria-label="Ajouter une propriété"
                  title="Ajouter une propriété"
                  onClick={() => useUi.getState().setTypeDialog({ spaceId: only.spaceId ?? view.spaceId ?? undefined, typeId: only.id, add: true })}
                  className="grid size-7 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-ink/[0.08] hover:text-ink"
                >
                  <Plus size={15} />
                </button>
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
                  className={`py-1 pr-2 pl-4 `}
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
                    <td key={c.key} className="px-2 py-0.5" onClick={(e) => def && e.stopPropagation()}>
                      {def && <PropertyEditor def={def} value={o.properties[c.key]} onChange={(v) => setProperty(o, c.key, v)} properties={o.properties} onPatch={(properties) => void patchObject(db, o.id, { properties }, type)} onAddChoice={def.owner && type ? (label) => void addChoice(db, o.id, type, c.key, label) : undefined} />}
                    </td>
                  );
                })}
                {only && <td />}
              </tr>
            );
          })}
        </tbody>
      </table>
      {canAdd(view, types) && <button
        type="button"
        onClick={onCreate}
        className="flex w-full items-center gap-2 px-5 py-3 text-left text-ink-faint transition-colors hover:bg-ink/[0.035] hover:text-ink-muted"
      >
        <Plus size={14} /> Nouvelle ligne
      </button>}
      {rows.length === 0 && <p className="px-5 py-6 text-ink-faint">Rien ici pour l'instant. Crée une ligne pour commencer.</p>}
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
