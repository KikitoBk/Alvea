import { menuOf, newId, peopleOf, slotOf, type AlvObject, type Id, type Space, type ViewDef } from '@alvea/model';
import { AISLES, SERVES, addToShop, bought, dropFromShop, formatAmount, moveToAisle, readShop, shoppingList, tickLine, type AisleKey, type Ask, type Dish, type ShopWrite, type ShoppingLine } from '@alvea/model/kitchen';
import { Check, ChevronDown, Ellipsis, Eye, EyeOff, House, Plus, ShoppingBasket, Undo2, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { MenuItem, Popover } from '../components/Menu';
import { PickList } from '../components/PickList';
import { useDraft } from '../components/useDraft';
import { useDb, useViewLayouts, type TypeIndex } from '../data/hooks';
import { patchObject, writeShop } from '../data/repo';
import { useUi } from '../state/ui';
import { People, readRecipe, sayDay, type Kitchen } from './kitchen';

const NOTHING: ReadonlyMap<Id, unknown> = new Map();
const HIDE_KEY = 'alvea.courses.hide';

/**
 * What to buy for the week (decision 0057): worked out from its meals each
 * time. What one does to it is a row each, so that two people in a shop tick at
 * the same time and nothing is lost.
 */
export function Courses({ view, meals, monday, kitchen, types, spaces, onIngredients }: { view: ViewDef; meals: readonly AlvObject[]; monday: string; kitchen: Kitchen; types: TypeIndex; spaces: Map<string, Space>; onIngredients(page: AlvObject): void }) {
  const db = useDb();
  const rows = useViewLayouts<unknown>(view.id) ?? NOTHING;
  const shop = useMemo(() => readShop(rows, monday), [rows, monday]);
  const dishes = useMemo(
    () => [...menuOf(meals, monday).values()].flat().map((m): Dish => ({ mealId: m.id, title: m.title, day: slotOf(m)!.day, people: peopleOf(m), recipe: readRecipe(kitchen.cooks(m)) })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
    [meals, monday, kitchen],
  );
  const list = useMemo(() => shoppingList(dishes, shop, monday), [dishes, shop, monday]);
  const [hide, setHide] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  const [away, setAway] = useState(false);
  const write = (writes: readonly ShopWrite[], label: string) => void writeShop(db, view, writes, label);

  // Those who are here with me, but not where the recipe is, have none of its ingredients.
  const shared = view.spaceId !== null && spaces.get(view.spaceId)?.kind === 'group';
  const apart = useMemo(() => {
    if (!shared) return [];
    const names = new Map<string, string>();
    for (const d of dishes) {
      const page = typeof d.recipe === 'object' ? kitchen.page(d.recipe.id) : undefined;
      const space = page && page.spaceId !== view.spaceId ? spaces.get(page.spaceId) : undefined;
      if (page && space?.kind === 'personal') names.set(page.id, page.title || 'Sans titre');
    }
    return [...names.values()];
  }, [shared, dishes, kitchen, spaces, view.spaceId]);

  const lineProps = { write, shop, week: monday };
  return (
    <div className="mx-auto w-full max-w-[1180px] pb-16" data-testid="courses">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Add onAdd={(text) => write([addToShop(newId(), text, monday)], `ajout de « ${text} » aux courses`)} />
        {list.total > 0 && (
          <div className="flex min-w-52 flex-1 items-center gap-3" role="status" aria-label={`${list.taken} sur ${list.total} pris`}>
            <span className="h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-well" aria-hidden>
              <span className="menu-progress block h-full rounded-full" style={{ width: `${(100 * list.taken) / list.total}%` }} />
            </span>
            <span className="shrink-0 tabular-nums">
              <b className="font-display text-[19px]">{list.taken}</b> <span className="text-ink-muted">sur {list.total}</span>
            </span>
          </div>
        )}
        {list.taken > 0 && (
          <button
            type="button"
            aria-pressed={hide}
            onClick={() => {
              setHide(!hide);
              localStorage.setItem(HIDE_KEY, hide ? '0' : '1');
            }}
            className="flex h-10 items-center gap-2 rounded-full px-3.5 text-[14px] font-medium text-ink-muted ring-1 ring-line transition-colors ring-inset hover:text-ink"
          >
            {hide ? <Eye size={15} /> : <EyeOff size={15} />} {hide ? 'Montrer ce qui est pris' : 'Cacher ce qui est pris'}
          </button>
        )}
      </div>

      <Notes list={list} apart={apart} kitchen={kitchen} types={types} onIngredients={onIngredients} />

      {list.total === 0 && list.away.length === 0 ? (
        <div className="mx-auto mt-[9vh] max-w-[42ch] text-center">
          <ShoppingBasket size={34} strokeWidth={1.5} className="mx-auto mb-3 text-ink-faint" />
          <p className="font-display text-[24px] font-bold">Rien à acheter</p>
          <p className="mt-1.5 text-ink-muted">Mets des recettes au menu de la semaine : leurs ingrédients arrivent ici, rangés par rayon.</p>
        </div>
      ) : (
        <div className="mt-6 gap-x-8 [column-width:300px]">
          {list.aisles.map((aisle) => {
            const lines = hide ? aisle.lines.filter((l) => !l.taken || l.had) : aisle.lines;
            const left = aisle.lines.filter((l) => !l.taken).length;
            if (lines.length === 0) return null;
            return (
              <section key={aisle.key} aria-label={aisle.name} className="mb-6 break-inside-avoid">
                <h3 className="font-display mb-1 flex items-baseline gap-2 text-[18px] font-bold">
                  {aisle.name}
                  {left === 0 ? <Check size={16} className="self-center text-success" aria-label="Tout est pris" /> : <span className="text-[13.5px] font-medium text-ink-faint tabular-nums">{left}</span>}
                </h3>
                <ul>
                  {lines.map((line) => (
                    <Line key={line.key} line={line} {...lineProps} kitchen={kitchen} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {list.away.length > 0 && (
        <section aria-label="Déjà à la maison" className="mt-2 border-t border-line pt-3">
          <button type="button" aria-expanded={away} onClick={() => setAway(!away)} className="flex h-10 items-center gap-2 rounded-xl px-1 font-medium text-ink-muted hover:text-ink">
            <House size={16} /> Déjà à la maison <span className="text-ink-faint tabular-nums">{list.away.length}</span>
            <ChevronDown size={15} className={`transition-transform ${away ? 'rotate-180' : ''}`} />
          </button>
          {away && (
            <ul className="mt-1 [column-width:300px] gap-x-8">
              {list.away.map((line) => (
                <li key={line.key} className="flex min-h-11 break-inside-avoid items-center gap-3 px-1 text-ink-muted">
                  <span className="min-w-0 flex-1 first-letter:uppercase">{line.name}</span>
                  {line.amount && <span className="shrink-0 tabular-nums">{toBuy(line)}</span>}
                  <button type="button" onClick={() => write(tickLine(line, null, shop, monday), `« ${line.name} » de retour dans les courses`)} aria-label={`Remettre « ${line.name} » dans les courses`} title="Remettre dans les courses" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-ink/[0.07] hover:text-ink">
                    <Undo2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function Add({ onAdd }: { onAdd(text: string): void }) {
  const { draft, change, leave, cancel } = useDraft('', (text) => {
    if (text.trim()) onAdd(text.trim());
    return false;
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        leave();
      }}
      className="relative min-w-60 flex-1 sm:max-w-80"
    >
      <Plus size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" />
      <input
        aria-label="Ajouter aux courses"
        placeholder="Ajouter : éponges, 6 œufs…"
        enterKeyHint="done"
        value={draft}
        onChange={(e) => change(e.target.value)}
        onBlur={leave}
        onKeyDown={(e) => e.key === 'Escape' && cancel()}
        className="h-11 w-full rounded-full bg-field pr-4 pl-10 ring-1 ring-line outline-none ring-inset placeholder:text-ink-faint focus:ring-2 focus:ring-amber"
      />
    </form>
  );
}

const toBuy = ({ amount, unit }: Pick<ShoppingLine, 'amount' | 'unit'>) => (amount ? formatAmount(bought(amount, unit), unit) : null);
const nameOf = (a: Ask) => a.dish?.title || (a.dish ? 'Sans titre' : 'Ajouté à la main');
const from = (line: ShoppingLine) => [...new Set(line.asks.map(nameOf))].join(', ');

function Line({ line, shop, week, write, kitchen }: { line: ShoppingLine; shop: ReturnType<typeof readShop>; week: string; write(writes: readonly ShopWrite[], label: string): void; kitchen: Kitchen }) {
  // There is more to take than when one took it: then it is to take again.
  const done = line.taken && !line.had;
  const tick = () => write(tickLine(line, done ? null : 'taken', shop, week), `« ${line.name} » ${done ? 'à prendre' : 'pris'}`);
  const said = line.gone ? 'n’est plus au menu' : from(line);
  return (
    <li data-testid="course" data-done={done || undefined} className="menu-line flex break-inside-avoid items-stretch rounded-xl transition-colors hover:bg-ink/[0.045]">
      <button type="button" role="checkbox" aria-checked={done} aria-label={`${line.name}${line.amount ? `, ${toBuy(line)}` : ''}`} onClick={tick} className="flex min-h-13 min-w-0 flex-1 items-start gap-3 rounded-xl py-2 pl-1.5 text-left">
        <span className={`mt-0.5 grid size-[23px] shrink-0 place-items-center rounded-[7px] transition-colors ${done ? 'btn-amber' : 'ring-[1.6px] ring-ink/35 ring-inset'}`}>
          <Check size={15} strokeWidth={3} className={done ? '' : 'opacity-0'} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2.5">
            <span className="menu-line-name min-w-0 flex-1 text-[16px] font-medium [overflow-wrap:anywhere] first-letter:uppercase">{line.name}</span>
            {line.amount && <span className="shrink-0 font-medium tabular-nums">{toBuy(line)}</span>}
          </span>
          {line.had && (
            <span className="block text-[13px] leading-snug font-medium text-amber-strong">
              Tu en as pris {formatAmount(bought(line.had, line.unit), line.unit)}, le menu a changé
            </span>
          )}
          <span className="block truncate text-[12.5px] leading-snug text-ink-faint">{said}</span>
        </span>
      </button>
      <Popover label={line.name} buttonLabel={`Plus sur « ${line.name} »`} align="right" width={300} buttonClass="grid w-10 shrink-0 place-items-center rounded-xl text-ink-faint hover:text-ink" button={<Ellipsis size={17} />}>
        {(close) => <LinePanel line={line} shop={shop} week={week} write={write} kitchen={kitchen} close={close} />}
      </Popover>
    </li>
  );
}

function LinePanel({ line, shop, week, write, kitchen, close }: Parameters<typeof Line>[0] & { close(): void }) {
  const [aisles, setAisles] = useState(false);
  const run = (action: () => void) => () => {
    close();
    action();
  };
  const where = AISLES.find((a) => a.key === line.aisle)!.name;
  if (aisles)
    return (
      <div className="p-2.5">
        <p className="px-2.5 pt-1 pb-2 text-[13px] text-ink-muted">Le rayon de « {line.name} », retenu pour les prochaines fois</p>
        <PickList
          label="Rayon"
          choices={AISLES.map((a) => ({ value: a.key, label: a.name }))}
          held={[line.aisle]}
          onPick={(key) => {
            close();
            write([moveToAisle(line.food, key as AisleKey)], `rayon de « ${line.name} »`);
          }}
        />
      </div>
    );
  const own = line.asks.some((a) => a.addition);
  return (
    <div className="p-2.5">
      <p className="font-display px-2.5 pt-1 text-[18px] font-bold first-letter:uppercase">{line.name}</p>
      {line.asks.length > 0 && (
        <ul className="px-2.5 pt-1 pb-2 text-[13.5px] text-ink-muted">
          {line.asks.map((a, i) => (
            <li key={i} className="flex items-baseline gap-2 py-0.5">
              <span className="min-w-0 flex-1">
                {a.dish && typeof a.dish.recipe === 'object' ? (
                  <button type="button" onClick={run(() => useUi.getState().openPage((a.dish!.recipe as { id: Id }).id, kitchen.page((a.dish!.recipe as { id: Id }).id)?.spaceId))} className="text-left underline decoration-ink/25 underline-offset-2 hover:text-ink">
                    {nameOf(a)}
                  </button>
                ) : (
                  nameOf(a)
                )}
                {a.dish && <span className="text-ink-faint"> {sayDay(a.dish.day, { weekday: 'long' })}</span>}
                {a.note && <span className="text-ink-faint">, {a.note}</span>}
              </span>
              {a.amount && <span className="shrink-0 tabular-nums">{formatAmount(a.amount, line.unit)}</span>}
            </li>
          ))}
          {line.amount && line.asks.length > 1 && toBuy(line) !== formatAmount(line.amount, line.unit) && (
            <li className="mt-1 flex justify-between gap-2 border-t border-line pt-1.5 text-ink">
              Il en faut <span className="tabular-nums">{formatAmount(line.amount, line.unit)}</span>
            </li>
          )}
        </ul>
      )}
      <div className="border-t border-line pt-1.5">
        {!line.gone && (
          <MenuItem icon={<House size={16} />} onClick={run(() => write(tickLine(line, 'away', shop, week), `« ${line.name} » déjà à la maison`))}>
            J’en ai déjà
          </MenuItem>
        )}
        <MenuItem icon={<ShoppingBasket size={16} />} hint={where} onClick={() => setAisles(true)}>
          Rayon
        </MenuItem>
        {(own || line.gone) && (
          <MenuItem icon={<X size={16} />} onClick={run(() => write(dropFromShop(line, week), `retrait de « ${line.name} » des courses`))}>
            {own && line.asks.some((a) => a.dish) ? 'Retirer ce que j’ai ajouté' : 'Retirer des courses'}
          </MenuItem>
        )}
      </div>
    </div>
  );
}

/** What the list cannot know, said above it, each with what mends it. */
function Notes({ list, apart, kitchen, types, onIngredients }: { list: ReturnType<typeof shoppingList>; apart: readonly string[]; kitchen: Kitchen; types: TypeIndex; onIngredients(page: AlvObject): void }) {
  const db = useDb();
  const pageOf = (d: Dish) => (typeof d.recipe === 'object' ? kitchen.page(d.recipe.id) : undefined);
  const said = (names: readonly string[]) => names.map((n) => `« ${n} »`).join(', ');
  if (list.missing.length + list.unscaled.length + list.unseen.length + apart.length === 0) return null;
  return (
    <ul className="mt-4 grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr))]" aria-label="À savoir">
      {list.missing.map((d) => (
        <Note key={d.mealId} text={<>Les ingrédients de <b className="font-semibold">{d.title || 'Sans titre'}</b> ne sont écrits nulle part.</>}>
          {pageOf(d) && (
            <button type="button" onClick={() => onIngredients(pageOf(d)!)} className="h-10 shrink-0 rounded-full px-4 text-[14px] font-semibold ring-1 ring-line-strong ring-inset hover:bg-ink/[0.07]">
              Les écrire
            </button>
          )}
        </Note>
      ))}
      {list.unscaled.map((d) => {
        const page = pageOf(d);
        return (
          <Note key={d.mealId} text={<><b className="font-semibold">{d.title || 'Sans titre'}</b> ne dit pas pour combien : ses quantités sont telles quelles.</>}>
            {page && <People label={`Pour combien est « ${d.title} »`} value={null} onChange={(n) => void patchObject(db, page.id, { properties: { [SERVES]: n } }, types.of(page))} />}
          </Note>
        );
      })}
      {list.unseen.length > 0 && <Note text={`Tu ne peux pas lire ${list.unseen.length > 1 ? 'les recettes de' : 'la recette de'} ${said(list.unseen.map((d) => d.title || 'Sans titre'))} : ses ingrédients manquent.`} />}
      {apart.length > 0 && <Note text={`${said(apart)} ${apart.length > 1 ? 'sont' : 'est'} dans une alvéole à toi seul : les autres membres n’en voient pas les ingrédients.`} />}
    </ul>
  );
}

const Note = ({ text, children }: { text: ReactNode; children?: ReactNode }) => (
  <li className="glass-lite flex min-h-14 items-center gap-3 rounded-[18px] py-2 pr-2.5 pl-4 text-[14px] leading-snug">
    <span className="min-w-0 flex-1">{text}</span>
    {children}
  </li>
);
