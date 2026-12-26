import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { canMove, cardChoices, formatWhen, mainDateKey, findOption, groupBySelect, nextState, shownValue, type AlvObject, type Group, type PropertyDef, type Space, type ViewDef } from '@alvea/model';
import { CalendarDays, Plus } from 'lucide-react';
import { githubToken } from '../data/github';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLetGo } from '../components/Carry';
import { isMarked, Marked } from '../components/Marked';
import { QuickAdd } from '../components/QuickAdd';
import { IssueMarks, useIssueMarks } from '../components/Issues';
import { Badge, TypeIcon, typeColor } from '../components/ui';
import { say } from '../data/acts';
import { useDb, type TypeIndex } from '../data/hooks';
import { moveIssue } from '../data/issues';
import { nowId, patchObject, requestGitHubChange } from '../data/repo';
import { release, take } from '../state/carry';
import { useUi } from '../state/ui';
import { startsByName } from './useCreate';
import { canAdd, defaultTypeFor, useViewObjects, viewTypes } from './viewModel';

const NONE = '__none__';

const DOT: Record<string, string> = {
  neutral: 'bg-ink-faint',
  accent: 'dot-accent',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};
const dotFor = (tone: string | undefined) => DOT[tone ?? 'neutral'] ?? DOT.neutral;

export function KanbanView({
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
  const db = useDb();
  const rows = useViewObjects(view, objects, types);
  const groupKey = view.config.groupBy ?? 'status';
  const main = defaultTypeFor(view, types);
  const groupDef = [main, ...viewTypes(view, types)].flatMap((t) => t?.properties ?? []).find((p) => p.key === groupKey && p.kind === 'select');
  const [dragged, setDragged] = useState<AlvObject | null>(null);
  const marks = useIssueMarks(rows);

  const letGo = useLetGo();
  const byName = startsByName(view, types);
  const sensors = useSensors(
    // A small distance keeps plain clicks (open the card) from starting a drag.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // A finger that waits takes the card; one that slides looks further.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  if (!groupDef) {
    return (
      <div className="grid h-[70%] place-items-center p-6 text-center">
        <div className="max-w-[40ch]">
          <p className="font-display text-[24px] font-bold">Pas encore de colonnes</p>
          <p className="mt-1.5 text-ink-muted">Un Kanban range par une propriété de sorte « Choix ». Choisis-la dans les réglages de la vue{main && (view.spaceId ?? main.spaceId) !== null ? ', ou ajoutes-en une.' : '.'}</p>
          {main && (view.spaceId ?? main.spaceId) !== null && (
            <button type="button" onClick={() => useUi.getState().setTypeDialog({ spaceId: main.spaceId ?? view.spaceId ?? undefined, typeId: main.id, add: true })} className="btn-amber mt-4 inline-flex h-10 items-center gap-2 rounded-2xl px-4 font-semibold">
              <Plus size={16} /> Ajouter une propriété
            </button>
          )}
        </div>
      </div>
    );
  }

  const groups = groupBySelect(rows, groupDef);
  const cards = { types, spaces, showSpace, groupKey, marks };

  const onDragStart = (e: DragStartEvent) => {
    const object = rows.find((o) => o.id === e.active.id) ?? null;
    setDragged(object);
    // What comes from GitHub stays with its repository.
    if (object && canMove(object)) take({ id: object.id, name: object.title }, e.activatorEvent);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragged(null);
    if (letGo()) return;
    // It can have got its number while it was carried.
    const id = nowId(String(e.active.id));
    const object = rows.find((o) => o.id === id);
    if (!object || !e.over) return;
    const target = e.over.id === NONE ? null : String(e.over.id);
    if ((object.properties[groupKey] ?? null) === target) return;
    const own = types.of(object)?.properties.find((d) => d.key === groupKey) ?? groupDef;
    if (own.source === 'github') {
      // Its column says what GitHub holds: its branch, its pull request (decision 0047).
      if (groupKey === 'status' && object.typeId === 'type.issue') {
        // Beside tasks, there are columns GitHub has nothing for; to be reviewed is what a pull request asks, when there is code.
        const to = target === 'review' && object.properties.branch ? 'done' : target;
        if (to === 'todo' || to === 'in_progress' || to === 'done') return void moveIssue(db, object.id, to);
        return say('Une issue GitHub va de « À faire » à « En cours », puis à « Fait ».');
      }
      // GitHub's own field: only opening and closing can be asked of it.
      if (groupKey === 'state' && githubToken() && (target === 'open' || target === 'closed') && nextState(object.properties.state) === target)
        void requestGitHubChange(db, object.id, { kind: 'state', state: target });
      return;
    }
    void patchObject(db, object.id, { properties: { [groupKey]: target } }, types.of(object));
  };

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => (setDragged(null), void release())}>
      <div className="flex h-full gap-4 overflow-x-auto" data-testid="kanban-view">
        {groups.map((g) => (
          <Column
            key={g.value ?? NONE}
            group={g}
            def={groupDef}
            cards={cards}
            byName={byName}
            onCreate={canAdd(view, types, { def: groupDef, value: g.value }) ? (title) => onCreate(groupDef.source !== 'github' ? { [groupKey]: g.value ?? '' } : {}, title) : undefined}
          />
        ))}
      </div>
      {/* Portalled to <body>: the glass panels use backdrop-filter, which would
          otherwise become the containing block of this fixed overlay and offset it. */}
      {createPortal(
        <DragOverlay className="in-hand" dropAnimation={{ duration: 140 }}>
          {dragged && <Card object={dragged} {...cards} overlay />}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

/** What every card of the board needs. */
interface Cards {
  types: TypeIndex;
  spaces: Map<string, Space>;
  showSpace: boolean;
  /** The column already says it. */
  groupKey: string;
  marks: ReturnType<typeof useIssueMarks>;
}

function Column({ group, def, cards, byName, onCreate }: { group: Group; def: PropertyDef; cards: Cards; byName: boolean; /** Absent where nothing starts. */ onCreate?: (title?: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: group.value ?? NONE });
  return (
    <section
      ref={setNodeRef}
      data-testid="kanban-column"
      data-value={group.value ?? ''}
      className={`flex w-[300px] shrink-0 flex-col rounded-[26px] transition-colors ${
        isOver ? 'is-drop' : 'bg-transparent'
      }`}
    >
      {/* The status colour is a dot or a stroke under the heading, depending on the theme. */}
      <header className="kanban-head flex gap-2.5 px-3 pt-2 pb-3">
        <span className={`kanban-dot size-2.5 shrink-0 rounded-full ${dotFor(group.option?.tone)}`} aria-hidden />
        <h2 className="kanban-title font-display leading-none">
          {group.option ? group.option.label : `Sans ${def.label.toLowerCase()}`}
        </h2>
        <span className="kanban-count font-display leading-none text-ink-faint tabular-nums">{group.objects.length}</span>
      </header>
      <span className={`kanban-stroke mx-3 -mt-2 mb-4 h-[5px] w-14 rounded-full ${dotFor(group.option?.tone)}`} aria-hidden />
      <div className="flex min-h-12 flex-1 flex-col gap-2 overflow-y-auto px-2.5 pb-2.5">
        {group.objects.map((o) => (
          <DraggableCard key={o.id} object={o} {...cards} />
        ))}
        {onCreate && <QuickAdd placeholder="Un nom, puis Entrée" onAsk={byName ? undefined : () => onCreate()} onAdd={onCreate} />}
      </div>
    </section>
  );
}

function DraggableCard(props: Cards & { object: AlvObject }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: props.object.id });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={`touch-manipulation select-none [-webkit-touch-callout:none] ${isDragging ? 'opacity-30' : ''}`}>
      <Card {...props} />
    </div>
  );
}

function Card({ object, types, spaces, showSpace, groupKey, marks, overlay = false }: Cards & { object: AlvObject; overlay?: boolean }) {
  const select = useUi((s) => s.select);
  const selected = useUi((s) => s.selectedId === object.id);
  const type = types.of(object);
  const priorityDef = type?.properties.find((p) => p.key === 'priority');
  const priority = priorityDef ? findOption(priorityDef, object.properties.priority ?? null) : undefined;
  // Themes may set high-priority cards apart (Miel brut pours them in ink).
  const heavy = priority?.value === 'high';
  const due = shownValue(object, mainDateKey(type)) ?? null;
  const choices = cardChoices(object, type, ['status', 'priority', groupKey]);

  return (
    <article
      data-testid="kanban-card"
      data-object={object.id}
      onClick={() => select(object.id)}
      data-priority={priority?.value}
      className={`glass-lite ${heavy ? 'card-heavy on-ink' : ''} cursor-grab rounded-[18px] p-3.5 transition-[border-color,box-shadow] active:cursor-grabbing ${
        selected ? 'is-picked' : 'hover:!border-(--card-hover-border)'
      } ${overlay ? 'rotate-2 shadow-2xl' : ''}`}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0" style={{ color: typeColor(type) }}>
          <TypeIcon name={type?.icon ?? 'box'} />
        </span>
        <p className="leading-snug font-medium">{object.title || <span className="text-ink-faint">Sans titre</span>}</p>
      </div>
      {(priority || due || showSpace || choices.length > 0 || type?.key === 'issue' || isMarked(object)) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pl-5.5 text-[12px] text-ink-muted">
          {type?.key === 'issue' && <IssueMarks issue={object} marks={marks.get(object.id)} />}
          {priority && <Badge tone={priority.tone}>{priority.label}</Badge>}
          {choices.map((o) => (
            <Badge key={o.label} tone={o.tone}>
              {o.label}
            </Badge>
          ))}
          {due && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} /> {formatWhen(due)}
            </span>
          )}
          <Marked object={object} />
          {showSpace && <span className="text-ink-faint">{spaces.get(object.spaceId)?.name}</span>}
        </div>
      )}
    </article>
  );
}
