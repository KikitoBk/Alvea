import { joinNote, splitNote, type AlvObject, type ObjectType } from '@alvea/model';
import { Handle, NodeResizer, NodeToolbar, Position, type Node, type NodeProps } from '@xyflow/react';
import { PanelRight, SquareCheck, Trash } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useDb, useObjectTypes } from '../../data/hooks';
import { changeObjectType, eraseObjects, patchObject } from '../../data/repo';
import { trash } from '../../components/Trash';
import { useUi } from '../../state/ui';

export const NOTE_WIDTH = 220;
export const NOTE_HEIGHT = 140;

export interface NoteData extends Record<string, unknown> {
  object: AlvObject;
  type: ObjectType | undefined;
  spaceName: string | null;
  onResized(id: string, box: { x: number; y: number; w: number; h: number }): void;
}
export type NoteNode = Node<NoteData, 'note'>;

/** The note being written, and the last colour chosen: the next note takes it. */
export const useNotes = create<{ editing: string | null; color: string }>(() => ({ editing: null, color: 'honey' }));

/**
 * A free note: words anywhere on the canvas. Double-click to write, drag the
 * corners to resize. An object like any other, so it can be linked, found and
 * turned into a task.
 */
export function NoteCard({ id, data, selected }: NodeProps<NoteNode>) {
  const db = useDb();
  const types = useObjectTypes().byKey;
  const editing = useNotes((s) => s.editing === id);
  const select = useUi((s) => s.select);
  const isOpen = useUi((s) => s.selectedId === id);
  const { object, type } = data;
  const saved = joinNote(object.title, object.properties.body);
  // What was just written shows at once, while the database takes it.
  const [written, setWritten] = useState<string | null>(null);
  useEffect(() => setWritten(null), [saved]);
  const text = written ?? saved;
  const shown = splitNote(text);
  const color = typeof object.properties.color === 'string' ? object.properties.color : 'honey';
  const colors = type?.properties.find((p) => p.key === 'color')?.options ?? [];
  const task = types.get('task');

  return (
    <div
      data-testid="canvas-note"
      data-object={id}
      data-color={color}
      onDoubleClick={() => useNotes.setState({ editing: id })}
      className={`note-card alv-card relative h-full w-full rounded-[14px] transition-shadow ${selected || isOpen ? 'is-picked' : ''}`}
    >
      <NodeResizer
        isVisible={selected && !editing}
        minWidth={120}
        minHeight={64}
        lineClassName="!border-transparent"
        handleClassName="note-handle"
        onResizeEnd={(_, box) => data.onResized(id, { x: box.x, y: box.y, w: box.width, h: box.height })}
      />
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      {editing ? (
        <NoteEditor
          text={text}
          onDone={(next) => {
            useNotes.setState((s) => (s.editing === id ? { editing: null } : s));
            const { title, body } = splitNote(next);
            // Nothing written: there was no note.
            if (!title && !body) void (saved ? trash(db, { id, title: saved.split('\n')[0] ?? '' }) : eraseObjects(db, [id]));
            else if (joinNote(title, body) !== saved) {
              setWritten(joinNote(title, body));
              void patchObject(db, id, { title, properties: { body } }, type);
            }
          }}
        />
      ) : (
        <div className="h-full overflow-hidden px-3.5 py-3 text-[14px] leading-[1.45] whitespace-pre-wrap">
          {shown.title && <span className="font-semibold">{shown.title}</span>}
          {shown.body && `\n${shown.body}`}
          {!text && <span className="opacity-60">Note vide</span>}
        </div>
      )}

      <NodeToolbar isVisible={selected && !editing} position={Position.Top} offset={10}>
        <div className="glass-strong flex items-center gap-0.5 rounded-xl p-1" role="toolbar" aria-label="Note">
          {colors.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-label={`Couleur ${c.label}`}
              title={c.label}
              aria-pressed={c.value === color}
              onClick={() => {
                useNotes.setState({ color: c.value });
                void patchObject(db, id, { properties: { color: c.value } }, type);
              }}
              className="grid size-8 place-items-center rounded-lg hover:bg-ink/[0.08]"
            >
              <span data-color={c.value} className={`note-swatch size-4 rounded-full ${c.value === color ? 'ring-2 ring-ink' : ''}`} />
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-ink/15" aria-hidden />
          {task && (
            <ToolbarButton label="En faire une tâche" onClick={() => void changeObjectType(db, id, task)}>
              <SquareCheck size={15} />
            </ToolbarButton>
          )}
          <ToolbarButton label="Ouvrir" onClick={() => select(id)}>
            <PanelRight size={15} />
          </ToolbarButton>
          <ToolbarButton label="Mettre à la corbeille" onClick={() => void trash(db, { id, title: shown.title })}>
            <Trash size={15} />
          </ToolbarButton>
        </div>
      </NodeToolbar>
    </div>
  );
}

export function ToolbarButton({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-ink/[0.08] hover:text-ink">
      {children}
    </button>
  );
}

function NoteEditor({ text, onDone }: { text: string; onDone(text: string): void }) {
  const [draft, setDraft] = useState(text);
  const area = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(draft);
  latest.current = draft;
  const done = useRef(false);
  const finish = (value: string) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    // The node is placed a moment after it is made: focusing before would scroll the canvas away.
    const t = setTimeout(() => {
      const el = area.current;
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(el.value.length, el.value.length);
    }, 60);
    return () => clearTimeout(t);
  }, []);
  // Taken off the page with the canvas (the browser's Back, another alvéole): no blur comes, the words are kept all the same.
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    return () => {
      leaving.current = setTimeout(() => finishRef.current(latest.current));
    };
  }, []);
  return (
    <textarea
      ref={area}
      aria-label="Texte de la note"
      value={draft}
      placeholder="Écris ici…"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(latest.current)}
      onKeyDown={(e) => {
        e.stopPropagation(); // Backspace here deletes a letter, not a link
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) finish(latest.current);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className="nodrag nopan nowheel h-full w-full resize-none rounded-[14px] bg-transparent px-3.5 py-3 text-[14px] leading-[1.45] outline-none placeholder:text-current placeholder:opacity-50"
    />
  );
}
