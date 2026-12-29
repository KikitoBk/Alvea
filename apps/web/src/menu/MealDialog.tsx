import { MEAL_TIMES, addDays, tagsOf, usualPeople, withTags, type AlvObject, type Id, type MealTime, type Slot } from '@alvea/model';
import { recipeOf } from '@alvea/model/kitchen';
import { useMemo, useState } from 'react';
import { Dialog } from '../components/Dialog';
import { among, PickList, type Choice } from '../components/PickList';
import { TagChips } from '../components/TagChips';
import { useDb, useObject, type TypeIndex } from '../data/hooks';
import { useHere } from '../data/places';
import { addMeals, setMealRecipe } from '../data/repo';
import { useUi, type MealRequest } from '../state/ui';
import { IdeaButton, IdeaCard, useIdea } from './Idea';
import { capital, DishPicture, sayDay, saySlot, since, useDay, useKitchen, type Kitchen } from './kitchen';

/** More than one reads: one writes a word of it. */
const SHOWN = 60;

/** What to eat at a meal: a recipe among one's pages, or a few words (« restes », « resto »). */
export default function MealDialog({ request, types }: { request: MealRequest; types: TypeIndex }) {
  const db = useDb();
  const today = useDay();
  const { slot: given, change, spaceId, placeId = null } = request;
  const kitchen = useKitchen(spaceId);
  const changed = useObject(change ?? null);
  const { spaces } = useHere();
  const [slot, setSlot] = useState<Slot>(given ?? { day: today, time: new Date().getHours() < 13 ? 'noon' : 'evening' });
  const [tags, setTags] = useState<string[]>([]);
  const { shown, tags: known } = useMemo(() => withTags(kitchen.recipes, tags), [kitchen.recipes, tags]);
  const idea = useIdea(kitchen, tags, today);
  const close = () => useUi.getState().setMealDialog(null);
  const nameOf = (id: Id) => spaces.find((s) => s.id === id)?.name;

  const put = async (what: { recipe: AlvObject } | { title: string }) => {
    close();
    if (change) return setMealRecipe(db, change, what);
    const type = types.byKey.get('meal');
    if (!type) return;
    const people = usualPeople(kitchen.meals.filter((m) => m.spaceId === spaceId)) ?? ('recipe' in what ? recipeOf(what.recipe).serves : null);
    await addMeals(db, { spaceId, placeId, type }, [{ title: '', ...what, properties: { date: slot.day, moment: slot.time, ...(people ? { people } : {}) } }]);
  };

  const choices = useMemo(() => {
    const line = (page: AlvObject): Choice => ({
      value: page.id,
      label: page.title || 'Sans titre',
      look: (
        <span className="flex items-center gap-3">
          <DishPicture page={page} className="size-10 shrink-0 rounded-[10px]" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{page.title || 'Sans titre'}</span>
            <span className="block truncate text-[12.5px] text-ink-faint">
              {since(kitchen, page, today)}
              {page.spaceId !== spaceId && nameOf(page.spaceId) ? `, dans ${nameOf(page.spaceId)}` : ''}
            </span>
          </span>
        </span>
      ),
    });
    return { recipes: shown.map(line), others: kitchen.others.filter((p) => tags.every((t) => tagsOf(p).includes(t))).map(line) };
    // The names of the alvéoles do not change while one chooses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, kitchen, tags, today, spaceId]);
  const offer = (text: string) => {
    // The other pages are not in the way, but one finds them.
    const { choices: found, made } = among(text.trim() || choices.recipes.length === 0 ? [...choices.recipes, ...choices.others] : choices.recipes, text);
    return { choices: found.slice(0, SHOWN), made };
  };

  return (
    <Dialog title={change ? 'Autre chose' : given ? capital(saySlot(given)) : 'Un repas'} onClose={close}>
      {change && changed && <p className="-mt-2 mb-4 text-ink-muted">À la place de {changed.title ? `« ${changed.title} »` : 'ce repas'}.</p>}
      {!change && !given && <When slot={slot} today={today} onChange={setSlot} />}
      <div className="mb-3 flex items-center gap-2">
        <IdeaButton onClick={idea.next} disabled={kitchen.recipes.length === 0} />
        <TagChips tags={known} chosen={tags} onChange={setTags} />
      </div>
      {idea.page && (
        <div className="mb-4">
          <IdeaCard page={idea.page} kitchen={kitchen} today={today} onNext={idea.next} onClose={idea.close}>
            <button type="button" onClick={() => void put({ recipe: idea.page! })} className="btn-amber h-9 rounded-full px-4 text-[14px] font-semibold">
              Au menu
            </button>
          </IdeaCard>
        </div>
      )}
      <PickList
        label="Recettes"
        search="Une recette, ou quelques mots : restes, resto…"
        offer={offer}
        make={(text) => `« ${text} », sans recette`}
        onPick={(id) => {
          const page = kitchen.page(id);
          if (page) void put({ recipe: page });
        }}
        onMake={(title) => void put({ title })}
        empty={<NoRecipe kitchen={kitchen} tags={tags} request={request} />}
      />
    </Dialog>
  );
}

function When({ slot, today, onChange }: { slot: Slot; today: string; onChange(slot: Slot): void }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <select aria-label="Jour" value={slot.day} onChange={(e) => onChange({ ...slot, day: e.target.value })} className="h-10 min-w-0 rounded-xl bg-field px-3 ring-1 ring-line outline-none ring-inset focus:ring-2 focus:ring-amber">
        {Array.from({ length: 21 }, (_, i) => addDays(today, i)).map((day, i) => (
          <option key={day} value={day}>
            {i === 0 ? 'Aujourd’hui' : i === 1 ? 'Demain' : capital(sayDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}
          </option>
        ))}
      </select>
      <Times time={slot.time} onChange={(time) => onChange({ ...slot, time })} />
    </div>
  );
}

export function Times({ time, onChange }: { time: MealTime; onChange(time: MealTime): void }) {
  return (
    <div role="radiogroup" aria-label="Moment" className="flex rounded-xl bg-well p-1">
      {MEAL_TIMES.map(({ key, label }) => (
        <button key={key} type="button" role="radio" aria-checked={time === key} onClick={() => onChange(key)} className={`h-8 rounded-lg px-3.5 font-medium transition-colors ${time === key ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Nothing to choose from: where recipes come from, and what one can do without any. */
function NoRecipe({ kitchen, tags, request }: { kitchen: Kitchen; tags: readonly string[]; request: MealRequest }) {
  if (kitchen.recipes.length + kitchen.others.length > 0) return <p className="px-2.5 py-3 text-ink-muted">{tags.length > 0 ? 'Aucune recette n’a tous ces tags.' : 'Aucune recette de ce nom.'}</p>;
  return (
    <div className="px-2.5 py-3">
      <p className="text-ink-muted">Tes recettes sont les pages de tes carnets, et tu n’en as pas encore. Écris un nom pour un repas sans recette, ou commence par une page.</p>
      <button
        type="button"
        onClick={() => {
          const ui = useUi.getState();
          ui.setMealDialog(null);
          ui.setSheetDialog({ spaceId: request.spaceId, placeId: request.placeId ?? undefined });
        }}
        className="mt-3 h-10 rounded-full px-4 font-medium ring-1 ring-line-strong ring-inset hover:bg-ink/[0.07]"
      >
        Nouvelle page de recette
      </button>
    </div>
  );
}
