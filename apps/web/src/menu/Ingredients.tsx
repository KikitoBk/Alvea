import { KEPT_AT, readSheetBlocks, type AlvObject } from '@alvea/model';
import { BESIDE, formatAmount, readIngredients, recipeOf } from '@alvea/model/kitchen';
import { useMemo, useState } from 'react';
import { Dialog } from '../components/Dialog';
import { useDb, type TypeIndex } from '../data/hooks';
import { patchObject } from '../data/repo';
import { Paper } from '../notebook/Paper';

/**
 * What a recipe asks for, written beside its page when the page is a photo or
 * has no list (decision 0057): the page itself does not change.
 */
export default function Ingredients({ page, types, onClose }: { page: AlvObject; types: TypeIndex; onClose(): void }) {
  const db = useDb();
  const [text, setText] = useState(() => recipeOf(page).lines.join('\n'));
  const sheet = useMemo(() => readSheetBlocks(page.content), [page.content]);
  const read = useMemo(() => text.split('\n').flatMap(readIngredients), [text]);
  const save = () => {
    void patchObject(db, page.id, { properties: { [BESIDE]: text.split('\n').map((l) => l.trim()).filter(Boolean).join('\n') || null } }, types.of(page));
    onClose();
  };
  return (
    <Dialog title={page.title || 'Sans titre'} onClose={onClose}>
      <div className="flex gap-5">
        <div className="sheet-lying shrink-0 self-start max-sm:hidden" inert>
          <Paper sheet={sheet} title={page.title} spaceId={page.spaceId} kept={page.properties[KEPT_AT]} width={218} page={page.id} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <label className="mb-1.5 text-ink-muted" htmlFor="ingredients">
            Ses ingrédients, un par ligne, comme sur la page
          </label>
          <textarea
            id="ingredients"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            placeholder={'1 kg de veau\n4 carottes\n20 cl de crème\nsel, poivre'}
            className="min-h-52 w-full resize-y rounded-2xl bg-field p-3.5 leading-relaxed ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber"
          />
          <p className="mt-2 min-h-10 text-[13px] leading-snug text-ink-faint" aria-live="polite">
            {read.length > 0 && `Compris : ${read.map((i) => `${i.name}${i.amount ? ` ${formatAmount(i.amount, i.unit)}` : ''}`).join(', ')}`}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 rounded-full px-4 font-medium text-ink-muted hover:bg-ink/[0.07] hover:text-ink">
              Annuler
            </button>
            <button type="button" onClick={save} className="btn-amber h-10 rounded-full px-5 font-semibold">
              Enregistrer
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
