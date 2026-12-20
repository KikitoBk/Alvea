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
    <nav className="flex w-56 shrink-0 flex-col border-r border-line bg-surface" aria-label="Navigation principale">
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-5">
        <Hexagon size={26} accent>
          ◆
        </Hexagon>
        <span className="text-[15px] font-semibold tracking-tight">Alvéa</span>
      </div>

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="mx-3 mb-4 flex items-center gap-2 rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-ink-faint hover:border-line-strong hover:text-ink-muted"
      >
        <Search size={13} /> Rechercher
        <span className="ml-auto flex gap-0.5">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <NavItem
        active={spaceId === null}
        onClick={() => go(null)}
        label="Accueil"
        icon={
          <Hexagon size={22} active={spaceId === null}>
            <House size={11} />
          </Hexagon>
        }
      />

      <p className="mt-5 mb-1.5 px-4 text-[11px] font-semibold tracking-wide text-ink-faint uppercase">Alvéoles</p>
      {spaces.map((s) => (
        <NavItem
          key={s.id}
          active={spaceId === s.id}
          onClick={() => go(s.id)}
          label={s.name}
          icon={
            <Hexagon size={22} active={spaceId === s.id}>
              {s.icon}
            </Hexagon>
          }
          trailing={<span className="ml-auto text-[11px] text-ink-faint">{s.kind === 'personal' ? 'perso' : 'groupe'}</span>}
        />
      ))}

      <p className="mt-auto px-4 py-3 text-[11px] leading-relaxed text-ink-faint">
        Données sur cet appareil.
        <br />
        Synchronisation : non configurée.
      </p>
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
      className={`mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${
        active ? 'bg-surface-3 text-ink' : 'text-ink-muted hover:bg-surface-2 hover:text-ink'
      }`}
    >
      {icon}
      <span className="truncate">{label}</span>
      {trailing}
    </button>
  );
}
