import { PAGE_RENDERERS, RENDERER_LABELS, insideOf, kindsIn, pageViewOf, readPageView, seeThrough, type AlvObject, type Id, type ViewDef } from '@alvea/model';
import { ArrowUpRight, SlidersHorizontal, Trash } from 'lucide-react';
import { Suspense, lazy, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDraft } from '../components/useDraft';
import { useAllViews, useDb, useObjectTypes, useObjects, useSpaces } from '../data/hooks';
import { useHere } from '../data/places';
import { updateView } from '../data/repo';
import { useUi } from '../state/ui';
import { RENDERER_ICONS } from './rendererIcons';
import { useCreate } from './useCreate';
import { ViewBody } from './ViewBody';

const ViewSettings = lazy(() => import('./ViewSettings').then((m) => ({ default: m.ViewSettings })));

/** Views that fill what they are given; the others take the height of what they hold. */
const TALL: Partial<Record<ViewDef['renderer'], string>> = { calendar: 'h-[620px]', kanban: 'h-[440px]' };

/** The block just added: its settings open with it, once. */
let fresh: string | null = null;
export const openOnce = (blockId: string) => void (fresh = blockId);

/**
 * A view in the text of a page (decision 0036). Either written there, or one
 * of the alvéole's shown again: in both cases a way of looking at objects,
 * never a copy of them.
 */
export function EmbeddedView({ page, blockId, def: json, viewId, onDef, onRemove }: { page: AlvObject; blockId: string; def: string; viewId: Id | ''; onDef(json: string): void; onRemove(): void }) {
  const db = useDb();
  const allTypes = useObjectTypes();
  const types = useMemo(() => allTypes.in(page.spaceId), [allTypes, page.spaceId]);
  const spaces = useSpaces();
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const objects = useObjects(page.spaceId);
  const views = useAllViews();
  const { places } = useHere();
  const { select, openView, openViewAt } = useUi.getState();
  const host = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState(() => {
    const mine = fresh === blockId;
    if (mine) fresh = null;
    return mine;
  });
  const close = useCallback(() => setSettings(false), []);

  const def = useMemo(() => readPageView(json), [json]);
  const linked = viewId ? views.find((v) => v.id === viewId) : undefined;
  const { id: pageId, spaceId } = page;
  const stored = useMemo(() => linked ?? (def ? pageViewOf(def, blockId, { id: pageId, spaceId }) : undefined), [linked, def, blockId, pageId, spaceId]);
  const view = useMemo(() => {
    if (!stored?.config.way && !stored?.config.place) return stored;
    // A view of an alvéole shows what is in it, from here too.
    const { place } = stored.config;
    const held = place ? insideOf(places, place) : null;
    const there = kindsIn(held ? objects.filter((o) => held.has(o.id)) : objects, (o) => types.of(o));
    const { view: seen } = seeThrough(stored, there, null);
    return place && !seen.query.within ? { ...seen, query: { ...seen.query, within: place } } : seen;
  }, [stored, places, objects, types]);

  const create = useCreate({
    view,
    types,
    allTypes,
    spaceId,
    made: (id) => {
      // In a table one goes on writing, on the line.
      if (view?.renderer !== 'table') return select(id);
      const until = Date.now() + 2000;
      const look = () => {
        const title = host.current?.querySelector<HTMLInputElement>(`[data-object="${id}"] input[aria-label="Titre"]`);
        if (title) title.focus();
        // It is there but the filters leave it out: seen beside, or it would seem lost.
        else if (Date.now() < until) requestAnimationFrame(look);
        else select(id);
      };
      look();
    },
  });

  if (!view || !stored)
    return (
      <Frame>
        <p className="flex items-center gap-3 px-4 py-3 text-ink-faint">
          <span className="flex-1">{viewId ? 'Cette vue n’existe plus dans l’alvéole.' : 'Cette vue ne peut pas s’afficher.'}</span>
          <button type="button" onClick={onRemove} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
            <Trash size={14} /> Retirer
          </button>
        </p>
      </Frame>
    );

  const Icon = RENDERER_ICONS[view.renderer];
  const fits = PAGE_RENDERERS.includes(view.renderer);
  const save = (next: Pick<ViewDef, 'name' | 'renderer' | 'query' | 'config'>) => {
    const { name, renderer, query, config } = next;
    if (linked) void updateView(db, linked, { name, renderer, query, config });
    else onDef(JSON.stringify({ name, renderer, query, config }));
  };
  return (
    <Frame hostRef={host}>
      <header className="flex min-h-11 items-center gap-1 pr-1.5 pl-3.5">
        <Icon size={16} className="shrink-0 text-ink-faint" aria-hidden />
        {linked ? (
          <button type="button" title="Ouvrir la vue en grand" onClick={() => (linked.config.place ? openViewAt({ spaceId, door: null, insideId: linked.config.place }, linked.id) : openView(spaceId, linked.id))} className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left font-semibold hover:bg-ink/[0.05]">
            <span className="truncate">{linked.name}</span>
            <ArrowUpRight size={14} className="shrink-0 text-ink-faint" />
          </button>
        ) : (
          <NameField value={view.name} placeholder={RENDERER_LABELS[view.renderer]} onSave={(name) => def && save({ ...def, name })} />
        )}
        <button type="button" data-view-settings-toggle aria-label="Régler cette vue" aria-expanded={settings} title="Régler : ce qu’elle montre, filtres, tri" onClick={() => setSettings(!settings)} className={`grid size-8 shrink-0 place-items-center rounded-lg transition-colors ${settings ? 'ui-active' : 'text-ink-faint hover:bg-ink/[0.07] hover:text-ink'}`}>
          <SlidersHorizontal size={15} />
        </button>
      </header>
      {fits ? (
        <div className={`embedded-view flex flex-col px-2 pb-2 ${TALL[view.renderer] ?? 'max-h-[600px]'}`} data-renderer={view.renderer}>
          <Suspense fallback={<p className="p-4 text-ink-faint">Ouverture de la vue…</p>}>
            <ViewBody view={view} objects={objects} types={types} spaces={spaceMap} showSpace={false} spaceId={spaceId} onCreate={create} onSort={(sort) => save(linked ? { ...linked, query: { ...linked.query, sort } } : { ...def!, query: { ...def!.query, sort } })} />
          </Suspense>
        </div>
      ) : (
        <p className="px-4 pb-4 text-ink-muted">Cette vue a besoin de tout l’écran : ouvre-la par son nom.</p>
      )}
      {settings &&
        createPortal(
          <Suspense fallback={null}>
            <ViewSettings view={linked ?? { ...stored, query: def!.query }} about={view} views={[]} types={types} onClose={close} inPage={{ onSave: save, onRemove, shared: Boolean(linked) }} />
          </Suspense>,
          document.body,
        )}
    </Frame>
  );
}

function Frame({ children, hostRef }: { children: ReactNode; hostRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={hostRef} data-testid="embedded-view" className="overflow-hidden rounded-2xl bg-well ring-1 ring-ink/10 ring-inset">
      {children}
    </div>
  );
}

function NameField({ value, placeholder, onSave }: { value: string; placeholder: string; onSave(name: string): void }) {
  const { draft, change, leave } = useDraft(value, (name) => (name.trim() !== value ? onSave(name.trim()) : false));
  return (
    <input
      aria-label="Nom de la vue dans la page"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => change(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className="min-w-0 flex-1 rounded-lg bg-transparent px-1.5 py-1 font-semibold outline-none placeholder:text-ink-muted hover:bg-ink/[0.05] focus:bg-ink/[0.07]"
    />
  );
}
