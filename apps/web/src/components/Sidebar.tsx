import type { Space } from '@alvea/model';
import { House, Search } from 'lucide-react';
import { useUi } from '../state/ui';
import { Hexagon, Kbd } from './ui';

export function Sidebar({ spaces }: { spaces: Space[] }) {
  const spaceId = useUi((s) => s.spaceId);
  const goToSpace = useUi((s) => s.goToSpace);
  const select = useUi((s) => s.select);
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);

  const go = (id: string | null) => {
    goToSpace(id);
    select(null);
  };

  return (
    <nav className="glass flex w-[60px] shrink-0 flex-col rounded-[22px] p-2 lg:w-60 lg:p-3" aria-label="Navigation principale">
      <div className="flex items-center gap-2.5 px-1.5 pt-1 pb-5">
        <Hexagon size={30} accent>
          <span className="text-[13px]">A</span>
        </Hexagon>
        <span className="font-display hidden text-[19px] font-semibold lg:inline">Alvéa</span>
      </div>

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        aria-label="Rechercher"
        className="mb-5 flex items-center justify-center gap-2 rounded-xl bg-black/20 px-3 py-2 text-ink-faint ring-1 ring-white/[0.06] ring-inset transition-colors hover:bg-black/30 hover:text-ink-muted lg:justify-start"
      >
        <Search size={14} className="shrink-0" /> <span className="hidden lg:inline">Rechercher</span>
        <span className="ml-auto hidden gap-1 lg:flex">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <NavItem
        active={spaceId === null}
        onClick={() => go(null)}
        label="Accueil"
        icon={
          <Hexagon size={24} active={spaceId === null}>
            <House size={11} />
          </Hexagon>
        }
      />

      <p className="mt-5 mb-1.5 hidden px-2 text-[12px] font-semibold text-ink-faint lg:block">Alvéoles</p>
      <div className="mx-auto my-3 h-px w-6 bg-line lg:hidden" aria-hidden />
      <div className="flex flex-col gap-0.5">
        {spaces.map((s) => (
          <NavItem
            key={s.id}
            active={spaceId === s.id}
            onClick={() => go(s.id)}
            label={s.name}
            icon={
              <Hexagon size={24} active={spaceId === s.id}>
                {s.icon}
              </Hexagon>
            }
            trailing={<span className="ml-auto hidden text-[11.5px] text-ink-faint lg:inline">{s.kind === 'personal' ? 'perso' : 'groupe'}</span>}
          />
        ))}
      </div>

      <div className="mt-auto hidden items-center gap-2 px-2 py-2 text-[12px] text-ink-faint lg:flex" title="Les données restent sur cet appareil tant que la synchronisation n'est pas configurée.">
        <span className="size-1.5 shrink-0 rounded-full bg-ink-faint" aria-hidden />
        Local, sans synchronisation
      </div>
    </nav>
  );
}

function NavItem({
  active,
  onClick,
  label,
  icon,
  trailing,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      title={label}
      className={`flex items-center justify-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors lg:justify-start ${
        active
          ? 'bg-gradient-to-r from-amber/[0.16] to-amber/[0.03] text-ink ring-1 ring-amber/20 ring-inset'
          : 'text-ink-muted hover:bg-white/[0.05] hover:text-ink'
      }`}
    >
      {icon}
      <span className="hidden truncate font-medium lg:inline">{label}</span>
      {trailing}
    </button>
  );
}
