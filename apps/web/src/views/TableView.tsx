import type { AlvObject, PropertyValue, Space, ViewDef } from '@alvea/model';
import { Plus } from 'lucide-react';
import { PropertyEditor, TextInput } from '../components/PropertyEditor';
import { TypeIcon } from '../components/ui';
import { useDb, type TypeIndex } from '../data/hooks';
import { patchObject } from '../data/repo';
import { useUi } from '../state/ui';
import { propertyColumns, useViewObjects, viewTypes } from './viewModel';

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
  const showType = viewTypes(view, types).length !== 1;
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);

  const setProperty = (object: AlvObject, key: string, value: PropertyValue) =>
    patchObject(db, object.id, { properties: { [key]: value } }, types.byId.get(object.typeId));

  return (
    <div className="h-full overflow-auto">
      <table className="w-full min-w-[720px] border-separate border-spacing-0" data-testid="table-view">
        <thead className="sticky top-0 z-10 bg-bg">
          <tr className="text-left text-[11.5px] text-ink-faint">
            <th className="w-[38%] border-b border-line px-4 py-2 font-medium">Titre</th>
            {showType && <th className="border-b border-line px-2 py-2 font-medium">Type</th>}
            {showSpace && <th className="border-b border-line px-2 py-2 font-medium">Alvéole</th>}
            {columns.map((c) => (
              <th key={c.key} className="border-b border-line px-2 py-2 font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => {
            const type = types.byId.get(o.typeId);
            const selected = o.id === selectedId;
            return (
              <tr
                key={o.id}
                data-testid="table-row"
                onClick={() => select(o.id)}
                className={`group cursor-default ${selected ? 'bg-surface-2' : 'hover:bg-surface'}`}
              >
                <td
                  className={`border-b border-line py-0.5 pr-2 pl-3 ${selected ? 'shadow-[inset_2px_0_0_var(--color-amber)]' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <TypeIcon name={type?.icon ?? 'box'} className="shrink-0 text-ink-faint" />
                    <TextInput
                      label="Titre"
                      value={o.title}
                      placeholder="Sans titre"
                      onCommit={(title) => patchObject(db, o.id, { title }, type)}
                      className="font-medium"
                    />
                  </div>
                </td>
                {showType && <td className="border-b border-line px-3.5 text-ink-muted">{type?.name}</td>}
                {showSpace && <td className="border-b border-line px-3.5 text-ink-muted">{spaces.get(o.spaceId)?.name}</td>}
                {columns.map((c) => {
                  // Edit with the object's own definition: two types may share a key.
                  const def = type?.properties.find((d) => d.key === c.key);
                  return (
                    <td key={c.key} className="border-b border-line px-2 py-0.5" onClick={(e) => def && e.stopPropagation()}>
                      {def && <PropertyEditor def={def} value={o.properties[c.key]} onChange={(v) => setProperty(o, c.key, v)} />}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <button
        type="button"
        onClick={onCreate}
        className="flex w-full items-center gap-2 px-4 py-2 text-left text-ink-faint hover:bg-surface hover:text-ink-muted"
      >
        <Plus size={14} /> Nouvelle ligne
      </button>
      {rows.length === 0 && <p className="px-4 py-6 text-ink-faint">Aucun objet dans cette vue.</p>}
    </div>
  );
}
