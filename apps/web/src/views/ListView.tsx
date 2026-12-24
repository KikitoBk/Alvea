import { findOption, formatPropertyValue, groupBySelect, shownValue, type AlvObject, type Group, type PropertyDef, type Space, type ViewDef } from '@alvea/model';
import { Plus } from 'lucide-react';
import { Badge, TypeIcon, typeColor } from '../components/ui';
import type { TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { canAdd, propertyColumns, useViewObjects, viewTypes } from './viewModel';

/**
 * The quiet view: one line per object, its chosen properties as chips,
 * optionally in groups. Click to see it beside, double-click to open its page.
 */
export function ListView({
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
  onCreate: (properties: Record<string, string>) => void;
}) {
  const rows = useViewObjects(view, objects, types);
  const columns = propertyColumns(view, types);
  const groupDef = view.config.groupBy
    ? viewTypes(view, types)
        .flatMap((t) => t.properties)
        .find((d) => d.key === view.config.groupBy && d.kind === 'select')
    : undefined;
  const groups: Group[] = groupDef ? groupBySelect(rows, groupDef).filter((g) => g.objects.length > 0 || g.value !== null) : [{ value: null, option: null, objects: rows }];

  return (
    <div className="mx-auto h-full max-w-[920px] overflow-y-auto pb-8" data-testid="list-view">
      {groups.map((g) => (
        <section key={g.value ?? 'none'} className="mb-6">
          {groupDef && (
            <h2 className="font-display mb-1 flex items-baseline gap-2 px-3 text-[20px] font-bold">
              {g.option?.label ?? `Sans ${groupDef.label.toLowerCase()}`}
              <span className="text-[14px] font-medium text-ink-faint tabular-nums">{g.objects.length}</span>
            </h2>
          )}
          <ul className="flex flex-col">
            {g.objects.map((o) => (
              <Row key={o.id} object={o} columns={columns} types={types} space={showSpace ? spaces.get(o.spaceId) : undefined} groupKey={groupDef?.key} />
            ))}
          </ul>
          {canAdd(view, types, groupDef && { def: groupDef, value: g.value }) && <button
            type="button"
            onClick={() => onCreate(groupDef && groupDef.source !== 'github' && g.value ? { [groupDef.key]: g.value } : {})}
            className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-ink-faint transition-colors hover:bg-ink/[0.05] hover:text-ink-muted"
          >
            <Plus size={15} /> Nouvel élément
          </button>}
        </section>
      ))}
      {rows.length === 0 && <p className="px-3 py-6 text-ink-faint">Rien ne correspond aux filtres de cette vue.</p>}
    </div>
  );
}

function Row({
  object,
  columns,
  types,
  space,
  groupKey,
}: {
  object: AlvObject;
  columns: PropertyDef[];
  types: TypeIndex;
  space: Space | undefined;
  groupKey: string | undefined;
}) {
  const type = types.of(object);
  const selected = useUi((s) => s.selectedId === object.id);
  const select = useUi((s) => s.select);
  const openPage = useUi((s) => s.openPage);
  // Only the properties this type has, minus the one the list is grouped by.
  const own = columns.filter((c) => c.key !== groupKey && type?.properties.some((d) => d.key === c.key));

  return (
    <li>
      <button
        type="button"
        data-testid="list-row"
        onClick={() => select(object.id)}
        onDoubleClick={() => openPage(object.id)}
        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${selected ? 'ui-active' : 'hover:bg-ink/[0.06]'}`}
      >
        <span className="shrink-0" style={{ color: typeColor(type) }}>
          <TypeIcon name={type?.icon ?? 'box'} size={16} />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{object.title || 'Sans titre'}</span>
        {space && <span className="shrink-0 text-[12px] text-ink-faint">{space.name}</span>}
        <span className="flex shrink-0 items-center gap-1.5 max-sm:hidden">
          {own.map((def) => {
            const value = shownValue(object, def.key);
            const text = formatPropertyValue(def, value);
            if (!text) return null;
            if (def.kind === 'select') {
              const option = findOption(def, value ?? null);
              return (
                <Badge key={def.key} tone={option?.tone}>
                  {text}
                </Badge>
              );
            }
            return (
              <span key={def.key} className="text-[12.5px] text-ink-muted tabular-nums">
                {text}
              </span>
            );
          })}
        </span>
      </button>
    </li>
  );
}
