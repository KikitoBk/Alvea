import { useDraggable } from '@dnd-kit/core';
import { KEPT_AT, readSheetBlocks, SHEET, withTags, type AlvObject } from '@alvea/model';
import { mainPicture } from '@alvea/model/kitchen';
import { Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { among } from '../components/PickList';
import { TagChips } from '../components/TagChips';
import { Paper } from '../notebook/Paper';
import { useUi } from '../state/ui';
import { IdeaButton, IdeaCard, useIdea } from './Idea';
import { DishPicture, since, type Kitchen } from './kitchen';

const TILE = 109;
/** Its height, in millimetres of the page. */
const SEEN = 74 / (TILE / SHEET.width);

/** One's recipes beside the week, to take one and put it on a day. */
export function Shelf({ kitchen, today, spaceId, lying, onClose }: { kitchen: Kitchen; today: string; spaceId: string; lying: boolean; onClose(): void }) {
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const { shown, tags } = useMemo(() => withTags(kitchen.recipes, chosen), [kitchen.recipes, chosen]);
  const idea = useIdea(kitchen, chosen, today);
  const found = useMemo(() => {
    if (!text.trim()) return shown;
    const pages = [...shown, ...kitchen.others];
    const by = new Map(pages.map((p) => [p.id, p]));
    return among(pages.map((p) => ({ value: p.id, label: p.title })), text).choices.map((c) => by.get(c.value)!);
  }, [text, shown, kitchen.others]);
  return (
    <aside aria-label="Recettes" data-testid="shelf" data-lying={lying || undefined} className="menu-shelf">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-display text-[19px] font-bold">Recettes</h3>
        <button type="button" onClick={onClose} aria-label="Fermer les recettes" className="-mr-1 grid size-9 place-items-center rounded-full text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
          <X size={16} />
        </button>
      </div>
      {kitchen.recipes.length + kitchen.others.length === 0 ? (
        <div className="text-ink-muted">
          <p>Les pages de tes carnets arrivent ici : tu en prends une, et tu la poses sur un jour.</p>
          <button type="button" onClick={() => useUi.getState().setSheetDialog({ spaceId })} className="mt-3 h-10 rounded-full px-4 font-medium text-ink ring-1 ring-line-strong ring-inset hover:bg-ink/[0.07]">
            Nouvelle page
          </button>
        </div>
      ) : (
        <>
          <div className="menu-shelf-find">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint" />
              <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Chercher une recette" placeholder="Chercher" className="h-10 w-full rounded-full bg-field pr-3 pl-9 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber" />
            </div>
            <div className="mt-1.5 empty:hidden">
              <TagChips tags={tags} chosen={chosen} onChange={setChosen} />
            </div>
            {!text && (idea.page ? (
              <div className="mt-2" data-idea>
                <Dragged page={idea.page}>
                  <IdeaCard page={idea.page} kitchen={kitchen} today={today} onNext={idea.next} onClose={idea.close} />
                </Dragged>
              </div>
            ) : (
              <IdeaButton onClick={idea.next} disabled={kitchen.recipes.length === 0} className="mt-2 w-full justify-center" />
            ))}
          </div>
          <ul className="menu-shelf-pages">
            {found.map((p) => (
              <li key={p.id}>
                <Tile page={p} hint={since(kitchen, p, today)} />
              </li>
            ))}
          </ul>
          {found.length === 0 && <p className="mt-3 text-ink-muted">Aucune recette de ce nom.</p>}
        </>
      )}
    </aside>
  );
}

function Dragged({ page, children }: { page: AlvObject; children: React.ReactNode }) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: `idea ${page.id}`, data: { page } });
  return (
    <div ref={setNodeRef} {...listeners} className={`cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] ${isDragging ? 'opacity-40' : ''}`}>
      {children}
    </div>
  );
}

function Tile({ page, hint }: { page: AlvObject; hint: string }) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: `page ${page.id}`, data: { page } });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      data-object={page.id}
      data-testid="recipe"
      onClick={() => useUi.getState().openPage(page.id, page.spaceId)}
      className={`block w-full cursor-grab touch-manipulation text-left select-none [-webkit-touch-callout:none] active:cursor-grabbing ${isDragging ? 'opacity-40' : ''}`}
    >
      <PageTile page={page} />
      <span className="mt-1.5 line-clamp-2 text-[13.5px] leading-[1.2] font-medium [overflow-wrap:anywhere]">{page.title || 'Sans titre'}</span>
      <span className="mt-0.5 block truncate text-[12px] text-ink-faint">{hint}</span>
    </button>
  );
}

/** Its picture; else the top of the page itself, which looks like no other. */
function PageTile({ page }: { page: AlvObject }) {
  const pictured = useMemo(() => mainPicture(page) !== null, [page]);
  const sheet = useMemo(() => (pictured ? null : readSheetBlocks(page.content)), [pictured, page.content]);
  if (!sheet) return <DishPicture page={page} className="h-[74px] w-full rounded-[12px]" />;
  // From its first words: the place of a photo that was never put says nothing.
  const from = Math.min(SHEET.height - SEEN, Math.max(0, Math.min(...sheet.elements.filter((e) => e.kind !== 'picture').map((e) => e.y), SHEET.height) - 5));
  return (
    <span className="menu-page-top" inert>
      <span className="block" style={{ marginTop: -(from * TILE) / SHEET.width }}>
        <Paper sheet={sheet} title={page.title} spaceId={page.spaceId} kept={page.properties[KEPT_AT]} width={TILE} small page={page.id} />
      </span>
    </span>
  );
}
