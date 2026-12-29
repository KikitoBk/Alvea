import { CELLS, type Kind, type Tabs as TabSet, type ViewDef, type ViewRenderer } from '@alvea/model';
import { ChevronDown, Ellipsis, Hexagon as HexIcon, LayoutGrid, Pin, PinOff, Plus, SlidersHorizontal } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { RENDERER_ICONS } from '../views/rendererIcons';
import { Menu, MenuGroup, MenuItem } from './Menu';
import { useNarrow } from './narrow';

const iconOf = (v: ViewDef) => RENDERER_ICONS[v.renderer] ?? LayoutGrid;

/** What each is for, when one looks for another. */
const FOR: Record<ViewRenderer, string> = {
  notebook: 'pages composées',
  pages: 'pages écrites',
  menu: 'les repas et les courses',
  gallery: 'les images d’abord',
  kanban: 'par étapes',
  list: 'tout, ligne par ligne',
  calendar: 'par date',
  timeline: 'du siècle à la journée',
  map: 'ce qui a un lieu',
  table: 'lignes et colonnes',
  canvas: 'poser où l’on veut',
  graph: 'ce qui est relié',
  dashboard: 'où ça en est',
};

interface Bar extends TabSet {
  /** Of the alvéole: a phone has nowhere else to say it. */
  name: string;
  /** null: the alvéoles, the first tab. It is not a view: nothing to set in it. */
  openId: string | null;
  onCells(): void;
  onOpen(id: string): void;
  /** Whether the open one is among the tabs for good; null when there is nothing to choose. */
  kept: boolean | null;
  onKeep(on: boolean): void;
  onNew(): void;
  onSettings(): void;
}

/** What one does to the views: set the one that is open, look in another way. */
function Settle({ more, openId, kept, onKeep, onOpen, onNew, onSettings, close }: Pick<Bar, 'more' | 'openId' | 'kept' | 'onKeep' | 'onOpen' | 'onNew' | 'onSettings'> & { close(): void }) {
  const run = (action: () => void) => () => {
    close();
    action();
  };
  return (
    <>
      {openId !== null && (
        <MenuItem icon={<SlidersHorizontal size={16} />} hint="filtres, tri, affichage" onClick={run(onSettings)}>
          Régler cette vue
        </MenuItem>
      )}
      {kept !== null && (
        <MenuItem icon={kept ? <PinOff size={16} /> : <Pin size={16} />} onClick={run(() => onKeep(!kept))}>
          {kept ? 'Retirer des onglets' : 'Garder dans les onglets'}
        </MenuItem>
      )}
      <MenuGroup title="Regarder autrement" className="mt-1 !pb-0">
        {more.filter((v) => v.id !== openId).map((v) => {
          const Icon = iconOf(v);
          return (
            <MenuItem key={v.id} icon={<Icon size={16} />} hint={FOR[v.renderer]} onClick={run(() => onOpen(v.id))}>
              {v.name}
            </MenuItem>
          );
        })}
        <MenuItem icon={<Plus size={16} />} hint="filtrée, triée" onClick={run(onNew)}>
          Une vue à toi…
        </MenuItem>
      </MenuGroup>
    </>
  );
}

/**
 * The ways to look at the alvéole one is in: those that have something to show
 * there (decision 0049), its alvéoles first, one's own views last. The others
 * are behind the dots, with the settings of the open one. That one always says its name, the others when there is
 * room. A phone has one button for them all.
 */
export function ViewBar(bar: Bar) {
  const { name, shown: views, openId, cells, onCells, onOpen } = bar;
  const narrow = useNarrow();
  const open = views.find((v) => v.id === openId);
  if (narrow) {
    const Icon = open ? iconOf(open) : HexIcon;
    const own = views.filter((v) => !v.config.way);
    return (
      <Menu
        label="Vues"
        buttonTitle="Regarder autrement ce qu’il y a ici"
        width={290}
        buttonClass="flex h-10 min-w-0 shrink items-center gap-1.5 rounded-full px-3 font-medium transition-colors hover:bg-ink/[0.07]"
        button={(on) => (
          <>
            <Icon size={16} className="shrink-0" />
            <span className="min-w-0 text-left leading-tight">
              {/* Going through the alvéoles, the screen says its name. */}
              {open && <span className="block truncate text-[11.5px] text-ink-muted">{name}</span>}
              <span className="block truncate">{open?.name ?? 'Alvéoles'}</span>
            </span>
            <ChevronDown size={14} className={`shrink-0 text-ink-faint transition-transform ${on ? 'rotate-180' : ''}`} />
          </>
        )}
      >
        {(close) => {
          const item = (id: string | null, name: string, icon: ReactNode) => (
            <MenuItem
              key={id ?? CELLS}
              icon={icon}
              checked={id === (open?.id ?? null)}
              hint={id === (open?.id ?? null) ? 'ouverte' : undefined}
              onClick={() => {
                close();
                if (id === null) onCells();
                else onOpen(id);
              }}
            >
              {name}
            </MenuItem>
          );
          const of = (v: ViewDef) => {
            const Of = iconOf(v);
            return item(v.id, v.name, <Of size={16} />);
          };
          return (
            <>
              {cells && item(null, 'Alvéoles', <HexIcon size={16} />)}
              {views.filter((v) => v.config.way).map(of)}
              {own.length > 0 && (
                <MenuGroup title="Tes vues" className="mt-1 !pb-0">
                  {own.map(of)}
                </MenuGroup>
              )}
              <div className="mt-1.5 border-t border-line pt-1.5">
                <Settle {...bar} close={close} />
              </div>
            </>
          );
        }}
      </Menu>
    );
  }
  return (
    <div className="flex min-w-0 items-center">
      <Tabs views={views} cells={cells} openId={open?.id ?? CELLS} onOpen={(id) => (id === CELLS ? onCells() : onOpen(id))} />
      <Menu label="Options des vues" buttonTitle="Régler cette vue, regarder autrement" width={330} buttonClass="ml-0.5 grid size-9 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:bg-ink/[0.07] hover:text-ink" button={() => <Ellipsis size={18} />}>
        {(close) => <Settle {...bar} close={close} />}
      </Menu>
    </div>
  );
}

/** Segmented control; the amber lens slides to the one you pick. */
function Tabs({ views, cells, openId, onOpen }: { views: readonly ViewDef[]; cells: boolean; openId: string; onOpen(id: string): void }) {
  const nav = useRef<HTMLElement>(null);
  const [lens, setLens] = useState<{ left: number; right: number; forward: boolean } | null>(null);
  const [wide, setWide] = useState(window.innerWidth);

  useLayoutEffect(() => {
    const on = () => setWide(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useLayoutEffect(() => {
    const bar = nav.current;
    const el = bar?.querySelector<HTMLElement>('[aria-current]');
    if (!bar || !el) return setLens(null);
    if (el.offsetLeft < bar.scrollLeft || el.offsetLeft + el.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: el.offsetLeft - 16 });
    const left = el.offsetLeft;
    // `right` of an absolute child in a scroller counts from the visible box, not the content.
    const right = bar.clientWidth - left - el.offsetWidth;
    setLens((prev) => ({ left, right, forward: prev ? left > prev.left : true }));
  }, [openId, views, cells, wide]);

  const ways = views.filter((v) => v.config.way);
  const own = views.filter((v) => !v.config.way);
  // Every name, as soon as the bar has room for them: a drawing alone says little.
  const named = wide >= 520 + (ways.length + Number(cells)) * 96 + own.length * 130;
  const tab = (id: string, name: string, Icon: typeof HexIcon) => {
    const active = id === openId;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onOpen(id)}
        title={name}
        aria-current={active ? 'page' : undefined}
        className={`relative flex h-10 items-center gap-1.5 rounded-full ${named ? 'px-2.5' : 'px-3'} font-medium whitespace-nowrap transition-colors ${active ? 'text-wax' : 'text-ink-muted hover:text-ink'}`}
      >
        <Icon size={named ? 15 : 16} />
        {/* One's own views have nothing else to tell them apart. */}
        <span className={named || active || own.some((v) => v.id === id) ? 'max-w-40 truncate' : 'sr-only'}>{name}</span>
      </button>
    );
  };
  return (
    <nav ref={nav} className="relative flex min-w-0 items-center overflow-x-auto rounded-full [scrollbar-width:none]" aria-label="Vues">
      {lens && (
        // How the lens moves is up to the theme (it can stretch: see `.view-lens`).
        <span aria-hidden data-forward={lens.forward} className="view-lens absolute top-0 bottom-0 rounded-full" style={{ left: lens.left, right: lens.right }} />
      )}
      {cells && tab(CELLS, 'Alvéoles', HexIcon)}
      {ways.map((v) => tab(v.id, v.name, iconOf(v)))}
      {own.length > 0 && <span className="mx-1 h-5 w-px shrink-0 bg-ink/15" aria-hidden />}
      {own.map((v) => tab(v.id, v.name, iconOf(v)))}
    </nav>
  );
}

/** What there is here, to keep to one kind: the games, the tasks. The same for every view. */
export function Kinds({ kinds, chosen, all, onChoose, className = '' }: { kinds: readonly Kind[]; chosen: string | null; /** Whether the view can show them together. */ all: boolean; onChoose(key: string | null): void; className?: string }) {
  if (kinds.length < 2) return null;
  const chip = (key: string | null, label: string, count: number | null) => (
    <button
      key={key ?? 'all'}
      type="button"
      aria-pressed={chosen === key}
      aria-label={label}
      title={count === null ? undefined : `${label} : ${count}`}
      onClick={() => onChoose(key)}
      className={`glass-lite shrink-0 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${chosen === key ? 'ui-active' : 'text-ink-muted hover:text-ink'}`}
    >
      {label}
      {count !== null && <span className="ml-1.5 tabular-nums opacity-60">{count}</span>}
    </button>
  );
  return (
    <div role="group" aria-label="Montrer" className={`flex gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] ${className}`}>
      {all && chip(null, 'Tout', null)}
      {kinds.map((k) => chip(k.key, k.label, k.count))}
    </div>
  );
}
