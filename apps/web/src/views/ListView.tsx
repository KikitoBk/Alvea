import { findOption, formatPropertyValue, groupBySelect, isTags, shownValue, tagsOf, tickOf, type AlvObject, type Group, type PropertyDef, type Space, type ViewDef } from '@alvea/model';
import { useCarryObject } from '../components/MovePlace';
import { Marked } from '../components/Marked';
import { QuickAdd } from '../components/QuickAdd';
import { FileThumb } from '../components/Files';
import { TagChip } from '../components/Tags';
import { Tick } from '../components/Tick';
import { Badge, TypeIcon, typeColor } from '../components/ui';
import type { TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { startsByName } from './useCreate';
import { canAdd, propertyColumns, useViewObjects, viewTypes } from './viewModel';

/**
 * The quiet view: one line per object, its chosen properties as chips,
 * optionally in groups. What one has to do is ticked there. Click to see it
 * beside, double-click to open its page.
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
  onCreate: (properties: Record<string, string>, title?: string) => void;
}) {
  const rows = useViewObjects(view, objects, types);
  const columns = propertyColumns(view, types, rows);
  const grouping = view.config.groupBy
    ? viewTypes(view, types)
        .flatMap((t) => t.properties)
        .find((d) => d.key === view.config.groupBy && d.kind === 'select')
    : undefined;
  // One reads it: only the groups that have something. A Kanban has them all, to drop in.
  const groupDef = rows.length > 0 ? grouping : undefined;
  const groups: Group[] = groupDef ? groupBySelect(rows, groupDef).filter((g) => g.objects.length > 0) : [{ value: null, option: null, objects: rows }];

  const byName = startsByName(view, types);
  const at = (g: Group): Record<string, string> => (groupDef && groupDef.source !== 'github' ? { [groupDef.key]: g.value ?? '' } : {});

  return (
    <div className="h-full max-w-[920px] overflow-y-auto pb-8" data-testid="list-view">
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
          {canAdd(view, types, groupDef && { def: groupDef, value: g.value }) && (
            <QuickAdd className="mt-1" placeholder="Un nom, puis Entrée" onAsk={byName ? undefined : () => onCreate(at(g))} onAdd={(title) => onCreate(at(g), title)} />
          )}
        </section>
      ))}
      {rows.length === 0 && <p className="px-3 py-6 text-ink-faint">{view.query.filters?.length ? 'Rien ne correspond aux filtres.' : 'Rien ici pour l’instant.'}</p>}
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
  const { select, openPage } = useUi.getState();
  const carry = useCarryObject(object, type?.icon);
  // Of the properties shown, those it has, as its own type says them, minus the one the list is grouped by.
  const own = columns.flatMap((c) => (c.key === groupKey ? [] : (type?.properties.find((d) => d.key === c.key) ?? [])));
  const ticked = tickOf(type) !== null;
  const over = ticked && object.properties.status === tickOf(type)!.done;

  return (
    <li data-object={object.id} className={`flex items-center rounded-xl transition-colors ${selected ? 'ui-active on-ink' : 'hover:bg-ink/[0.06]'} ${carry.taken ? 'opacity-40' : ''}`}>
      {ticked && (
        <span className="shrink-0 pl-3">
          <Tick object={object} type={type} />
        </span>
      )}
      <button
        ref={carry.ref}
        {...carry.listeners}
        type="button"
        data-testid="list-row"
        onClick={() => select(object.id)}
        onDoubleClick={() => openPage(object.id)}
        className="flex min-w-0 flex-1 touch-manipulation items-center gap-x-3 gap-y-1.5 px-3 max-sm:flex-wrap py-2.5 text-left select-none [-webkit-touch-callout:none]"
      >
        {!ticked && (
          <span className="relative -mx-1.5 -my-1 grid size-7 shrink-0 place-items-center overflow-hidden rounded-md" style={{ color: typeColor(type) }}>
            <TypeIcon name={type?.icon ?? 'box'} size={16} />
            <FileThumb object={object} className="absolute inset-0 size-full" />
          </span>
        )}
        <span className={`min-w-0 flex-1 truncate font-medium ${over ? 'text-ink-faint line-through' : ''}`}>{object.title || 'Sans titre'}</span>
        {space && <span className="shrink-0 text-[12px] text-ink-faint">{space.name}</span>}
        <span className={`flex shrink-0 items-center gap-1.5 empty:hidden max-sm:w-full max-sm:min-w-0 max-sm:flex-wrap ${ticked ? '' : 'max-sm:pl-7'}`}>
          {own.map((def) => {
            const value = shownValue(object, def.key);
            const text = formatPropertyValue(def, value);
            if (!text) return null;
            if (def.kind === 'select')
              return (
                <Badge key={def.key} tone={findOption(def, value ?? null)?.tone}>
                  {text}
                </Badge>
              );
            if (def.key === 'tags' || def.key === 'labels') return null;
            if (isTags(def)) return tagsOf(object, def.key).slice(0, 3).map((t) => <TagChip key={`${def.key} ${t}`}>{t}</TagChip>);
            return (
              <span key={def.key} className="text-[12.5px] text-ink-muted tabular-nums">
                {def.kind === 'number' && !def.unit && <span className="text-ink-faint">{def.label} </span>}
                {text}
              </span>
            );
          })}
          <Marked object={object} />
        </span>
      </button>
    </li>
  );
}
