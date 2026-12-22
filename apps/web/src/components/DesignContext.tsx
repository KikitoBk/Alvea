import { elementKind, elementObjectId, type AlvObject, type DesignSelection, type ExportFormat } from '@alvea/model';
import { ArrowLeft, Link as LinkIcon, LoaderCircle, MousePointerClick, SquareCheck, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { keepExport, relateElement, type Drawing } from '../data/elements';
import { useDb, useObject, useObjectIndex, useRelationTypes, type TypeIndex } from '../data/hooks';
import { useUi } from '../state/ui';
import { ObjectContext, RelationPicker } from './ContextPanel';
import { TypeIcon } from './ui';

const FORMATS: ExportFormat[] = ['png', 'svg', 'pdf'];

/**
 * Alvéa beside the drawing (decision 0024): what is selected in Penpot, what it
 * is linked to, and the context of the design. Follows the selection.
 */
export function DesignContext({ types, design, selection, drawing, onClose }: { types: TypeIndex; design: AlvObject; selection: DesignSelection | null; drawing: Drawing | null; onClose(): void }) {
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);
  const elementId = selection?.shape ? elementObjectId(design.id, selection.shape) : null;
  const stored = useObject(elementId);
  const element = stored && !stored.deletedAt ? stored : null;
  const chosen = useObject(selectedId);
  const shown = chosen && !chosen.deletedAt ? chosen : design;

  // A new selection in the drawing takes the panel there; one can then look elsewhere.
  const home = element?.id ?? design.id;
  useEffect(() => select(home), [select, home, selection?.page, selection?.shape]);

  const away = shown.id !== design.id && shown.id !== element?.id;
  const type = types.byId.get(shown.typeId);
  return (
    <aside data-testid="design-context" aria-label="Contexte du design" data-drop-object={shown.id} data-drop-space={shown.spaceId} className="flex h-full w-[348px] shrink-0 flex-col overflow-hidden border-l border-line max-md:absolute max-md:inset-0 max-md:z-10 max-md:w-full max-md:bg-(--panel-bg)">
      <header className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4 text-[12.5px] text-ink-muted">
        {away ? (
          <button type="button" onClick={() => select(home)} className="-ml-2 flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-ink/[0.07] hover:text-ink">
            <ArrowLeft size={14} className="shrink-0" /> <span className="truncate">{element ? element.title : design.title || 'Le design'}</span>
          </button>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            <span style={{ color: `var(--color-type-${type?.key ?? 'design'})` }}>
              <TypeIcon name={type?.icon ?? 'pen-tool'} size={13} />
            </span>
            {type?.name}
          </span>
        )}
        <button type="button" aria-label="Fermer le contexte" onClick={onClose} className="ml-auto rounded-lg p-1.5 text-ink-faint hover:bg-ink/[0.07] hover:text-ink">
          <X size={16} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        {!away && <Selected key={selection?.shape ?? 'none'} design={design} selection={selection} element={element} drawing={drawing} types={types} />}
        <ObjectContext key={shown.id} object={shown} types={types} beside here={shown.id === element?.id} />
      </div>
    </aside>
  );
}

const CHOICE = 'inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink/[0.06] px-2.5 text-[13px] font-medium ring-1 ring-ink/10 ring-inset hover:bg-ink/[0.1] disabled:opacity-60';

/** The element selected in the drawing, and what one can do with it. */
function Selected({ design, selection, element, drawing, types }: { design: AlvObject; selection: DesignSelection | null; element: AlvObject | null; drawing: Drawing | null; types: TypeIndex }) {
  const db = useDb();
  const select = useUi((s) => s.select);
  const index = useObjectIndex();
  const relationTypes = useRelationTypes();
  const [doing, setDoing] = useState<'task' | 'link' | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [said, setSaid] = useState<{ text: string; wrong?: boolean } | null>(null);

  if (!drawing) return null;
  if (!selection?.shape)
    return (
      <p className="mx-3 mb-3 flex items-center gap-2.5 rounded-2xl bg-well px-3.5 py-3 text-[13px] text-ink-muted ring-1 ring-ink/10 ring-inset">
        <MousePointerClick size={16} className="shrink-0 text-amber" />
        {(selection?.count ?? 0) > 1 ? 'Plusieurs éléments sélectionnés : choisis-en un seul pour le relier.' : 'Sélectionne un élément du dessin pour le relier à une tâche ou l’exporter.'}
      </p>
    );

  const relate = async (to: Parameters<typeof relateElement>[4]) => {
    setSaid(null);
    try {
      const id = await relateElement(db, drawing, design, selection, to);
      setDoing(null);
      setTitle('');
      select(id);
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), wrong: true });
    }
  };
  const addTask = (e: FormEvent) => {
    e.preventDefault();
    const type = types.byKey.get('task');
    if (type && title.trim()) void relate({ task: title.trim(), type });
  };
  const keep = async (format: ExportFormat) => {
    setBusy(format);
    setSaid(null);
    try {
      const { name, replaced } = await keepExport(db, drawing, design, selection, format, { attachTo: element?.id ?? design.id, types: types.byKey });
      setSaid({ text: replaced ? `« ${name} » est à jour.` : `« ${name} » est rangé dans les fichiers.` });
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), wrong: true });
    }
    setBusy(null);
  };

  return (
    <section className="mx-3 mb-3 rounded-2xl bg-well px-3.5 py-3 ring-1 ring-ink/10 ring-inset" data-testid="selected-element" aria-label="Élément sélectionné">
      <p className="flex items-baseline gap-2">
        <span className="min-w-0 truncate font-semibold">{selection.name || 'Sans nom'}</span>
        {elementKind(selection.kind) !== selection.name && <span className="shrink-0 text-[12.5px] text-ink-faint">{elementKind(selection.kind)}</span>}
      </p>
      {!element && <p className="mt-0.5 text-[13px] text-ink-muted">Pas encore relié au reste d’Alvéa.</p>}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button type="button" aria-expanded={doing === 'task'} onClick={() => setDoing(doing === 'task' ? null : 'task')} className={CHOICE}>
          <SquareCheck size={14} /> Créer une tâche
        </button>
        <button type="button" aria-expanded={doing === 'link'} onClick={() => setDoing(doing === 'link' ? null : 'link')} className={CHOICE}>
          <LinkIcon size={13} /> Relier
        </button>
      </div>
      {doing === 'task' && (
        <form onSubmit={addTask} className="mt-2 flex gap-1.5">
          <input
            autoFocus
            aria-label="Nom de la tâche"
            placeholder="Que faut-il faire ?"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setDoing(null)}
            className="h-9 min-w-0 flex-1 rounded-xl bg-field px-3 ring-1 ring-ink/12 ring-inset placeholder:text-ink-faint focus:ring-amber/40 focus:outline-none"
          />
          <button type="submit" disabled={!title.trim()} className="btn-amber h-9 rounded-xl px-3 text-[13px] font-semibold disabled:opacity-60">
            Créer
          </button>
        </form>
      )}
      {doing === 'link' && (
        <RelationPicker
          relationTypes={[...relationTypes.values()].filter((r) => r.key !== 'follows')}
          candidates={[...index.values()].filter((o) => o.id !== element?.id && o.id !== design.id)}
          types={types}
          onPick={(relation, object) => void relate({ object, relation })}
          onCancel={() => setDoing(null)}
        />
      )}
      <div className="mt-3 flex items-center gap-1.5 border-t border-line pt-2.5 text-[13px] text-ink-muted" role="group" aria-label="Exporter dans Alvéa">
        <span className="mr-auto">Exporter dans Alvéa</span>
        {FORMATS.map((f) => (
          <button key={f} type="button" disabled={busy !== null} onClick={() => void keep(f)} aria-label={`Exporter en ${f.toUpperCase()}`} className={`${CHOICE} justify-center`}>
            {busy === f ? <LoaderCircle size={13} className="animate-spin" /> : f.toUpperCase()}
          </button>
        ))}
      </div>
      {said && (
        <p className={`mt-2 text-[13px] ${said.wrong ? 'text-danger' : 'text-ink-muted'}`} role={said.wrong ? 'alert' : 'status'}>
          {said.text}
        </p>
      )}
    </section>
  );
}
