import type { Kind, ViewDef } from '@alvea/model';
import { ChevronDown, Hexagon as HexIcon, LayoutGrid } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { RENDERER_ICONS } from '../views/rendererIcons';
import { Menu, MenuGroup, MenuItem } from './Menu';
import { useNarrow } from './narrow';

/** The first tab: the alvéoles there are in this one. It is not a view: nothing to set in it. */
const CELLS = 'cells';
const iconOf = (v: ViewDef) => RENDERER_ICONS[v.renderer] ?? LayoutGrid;

/**
 * The ways to look at the alvéole one is in, the same everywhere (decision
 * 0045): its alvéoles first, then the views; one's own come last. The open one
 * always says its name, the others when there is room. A phone has one button for them.
 */
export function ViewBar({ views, openId, onCells, onOpen }: { views: readonly ViewDef[]; /** null: the alvéoles. */ openId: string | null; onCells(): void; onOpen(id: string): void }) {
  const narrow = useNarrow();
  const open = views.find((v) => v.id === openId);
  if (narrow) {
    const Icon = open ? iconOf(open) : HexIcon;
    const own = views.filter((v) => !v.config.way);
    return (
      <Menu
        label="Vues"
        buttonTitle="Regarder autrement ce qu’il y a ici"
        width={250}
        buttonClass="flex h-10 min-w-0 shrink items-center gap-1.5 rounded-full px-3 font-medium transition-colors hover:bg-ink/[0.07]"
        button={(on) => (
          <>
            <Icon size={16} className="shrink-0" /> <span className="truncate">{open?.name ?? 'Alvéoles'}</span>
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
              {item(null, 'Alvéoles', <HexIcon size={16} />)}
              {views.filter((v) => v.config.way).map(of)}
              {own.length > 0 && (
                <MenuGroup title="Tes vues" className="mt-1 !pb-0">
                  {own.map(of)}
                </MenuGroup>
              )}
            </>
          );
        }}
      </Menu>
    );
  }
  return <Tabs views={views} openId={open?.id ?? CELLS} onOpen={(id) => (id === CELLS ? onCells() : onOpen(id))} />;
}

/** Segmented control; the amber lens slides to the one you pick. */
function Tabs({ views, openId, onOpen }: { views: readonly ViewDef[]; openId: string; onOpen(id: string): void }) {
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
  }, [openId, views, wide]);

  const ways = views.filter((v) => v.config.way);
  const own = views.filter((v) => !v.config.way);
  // Every name, as soon as the bar has room for them: a drawing alone says little.
  const named = wide >= 1400 + own.length * 120;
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
      {tab(CELLS, 'Alvéoles', HexIcon)}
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
