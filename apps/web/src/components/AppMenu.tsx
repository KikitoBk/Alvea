import { isPage, isWritten, sinceBackup, type Space } from '@alvea/model';
import { Archive, ArrowUp, BookOpen, ChevronDown, Cloud, Download, FolderInput, Link2, GitBranch, LogIn, Menu as MenuIcon, Palette, Redo2, RotateCcw, Settings2, Shapes, Trash, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAccount } from '../data/account';
import { useActs } from '../data/acts';
import { useHere } from '../data/places';
import { lastBackup } from '../data/lastBackup';
import { useDb, useTrash } from '../data/hooks';
import { useResetDevice } from '../data/reset';
import { step } from '../data/undo';
import { usePwa } from '../pwa';
import { THEMES, useUi } from '../state/ui';
import { Menu, MenuGroup, MenuItem } from './Menu';

/** Under the alvéole's name: what is about it, and what one takes back. A phone has no room for the name, only for the way in. */
export function AppMenu({ space, name }: { space: Space | null; /** Of where one is: it can be an alvéole in that one. */ name: string }) {
  const ui = useUi.getState();
  const db = useDb();
  const { inside, path } = useHere();
  const up = path.at(-2);
  const last = useActs((s) => s.done.at(-1));
  const undone = useActs((s) => s.undone.at(-1));
  const trashed = useTrash(space?.id ?? null).length;
  const touch = window.matchMedia('(pointer: coarse)').matches;
  return (
    <Menu
      label="Réglages"
      buttonTitle="Cette alvéole : réglages, annuler, corbeille"
      width={300}
      // It has the same way back in it, and the message would cover it.
      onOpen={() => useActs.setState({ said: null })}
      buttonClass="flex h-10 shrink-0 items-center gap-1 rounded-full px-3 transition-colors hover:bg-ink/[0.07] max-sm:w-10 max-sm:justify-center max-sm:px-0"
      button={(open) => (
        <>
          <MenuIcon size={18} className="text-ink-muted sm:hidden" />
          <span className="lens-title font-display max-w-44 truncate text-[15px] max-sm:hidden">{name}</span>
          <ChevronDown size={14} className={`text-ink-faint transition-transform max-sm:hidden ${open ? 'rotate-180' : ''}`} />
        </>
      )}
    >
      {(close) => {
        const run = (action: () => void) => () => {
          close();
          action();
        };
        return (
          <>
            {space && (
              <MenuGroup title="Cette alvéole">
                {up && (
                  <MenuItem icon={<ArrowUp size={16} />} onClick={run(up.go)}>
                    Remonter à {up.name}
                  </MenuItem>
                )}
                {inside && isPage(inside) && !isWritten(inside) && (
                  <MenuItem icon={<BookOpen size={16} />} onClick={run(() => ui.openPage(inside.id))}>
                    Lire sa présentation
                  </MenuItem>
                )}
                <MenuItem icon={<Settings2 size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'settings', id: inside?.id ?? space.id }))}>
                  Réglages et membres
                </MenuItem>
                <MenuItem icon={<FolderInput size={16} />} onClick={run(() => ui.setMovingPlace({ id: inside?.id ?? space.id }))}>
                  Déplacer l’alvéole…
                </MenuItem>
                <MenuItem icon={<Shapes size={16} />} onClick={run(() => ui.setTypeDialog({ spaceId: space.id }))}>
                  Types et propriétés
                </MenuItem>
                <MenuItem icon={<GitBranch size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'github', spaceId: space.id }))}>
                  Dépôts GitHub
                </MenuItem>
              </MenuGroup>
            )}
            <MenuGroup title="Récupérer" className="!pb-0">
              {last && (
                <MenuItem icon={<Undo2 size={16} />} hint={touch ? undefined : 'Ctrl Z'} onClick={run(() => void step(db, 'undo'))}>
                  Annuler : {last.label}
                </MenuItem>
              )}
              {undone && (
                <MenuItem icon={<Redo2 size={16} />} hint={touch ? undefined : 'Ctrl Maj Z'} onClick={run(() => void step(db, 'redo'))}>
                  Rétablir : {undone.label}
                </MenuItem>
              )}
              <MenuItem icon={<Trash size={16} />} hint={trashed > 0 ? String(trashed) : 'vide'} onClick={run(() => ui.setTrashOpen(true))}>
                Corbeille
              </MenuItem>
            </MenuGroup>
          </>
        );
      }}
    </Menu>
  );
}

/** What is about the app, wherever one is: the last cell of the comb (decision 0052). */
export function AppCell({ narrow, className, children }: { narrow: boolean; className: string; children: ReactNode }) {
  const theme = useUi((s) => s.theme);
  // Those of the alvéole one is in are under its name.
  const { space } = useHere();
  const ui = useUi.getState();
  const mode = useAccount((s) => s.mode);
  const openAccount = useAccount((s) => s.setDialogOpen);
  const installed = usePwa((s) => s.installed);
  const openInstall = usePwa((s) => s.setInstallDialog);
  const reset = useResetDevice();
  return (
    <Menu label="L’app" buttonTitle="" side={narrow ? 'above' : 'beside'} align={narrow ? 'right' : 'left'} width={300} buttonClass={className} button={() => children}>
      {(close) => {
        const run = (action: () => void) => () => {
          close();
          action();
        };
        return (
          <>
            <MenuGroup title="Apparence">
              {THEMES.map((t) => (
                <MenuItem key={t.id} icon={<Palette size={16} />} checked={t.id === theme} hint={t.id === theme ? 'actif' : undefined} onClick={run(() => ui.setTheme(t.id))}>
                  {t.name}
                </MenuItem>
              ))}
            </MenuGroup>
            <MenuGroup title="L’app" className="!pb-0">
              {!space && (
                <MenuItem icon={<Shapes size={16} />} onClick={run(() => ui.setTypeDialog({}))}>
                  Types et propriétés
                </MenuItem>
              )}
              {mode !== 'disabled' && (
                <>
                  <MenuItem icon={<Cloud size={16} />} onClick={run(() => openAccount(true))}>
                    {mode === 'local' ? 'Se connecter' : mode === 'expired' ? 'Se reconnecter' : 'Compte et synchronisation'}
                  </MenuItem>
                  <MenuItem icon={<LogIn size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'join' }))}>
                    Rejoindre une alvéole
                  </MenuItem>
                </>
              )}
              <MenuItem icon={<Link2 size={16} />} onClick={run(() => ui.setAccountsOpen(true))}>
                Relier Google, Steam…
              </MenuItem>
              <MenuItem icon={<Archive size={16} />} hint={sinceBackup(lastBackup(), new Date())} onClick={run(() => ui.setBackupOpen(true))}>
                Sauvegarde
              </MenuItem>
              {!installed && (
                <MenuItem icon={<Download size={16} />} onClick={run(() => openInstall(true))}>
                  Installer l’app
                </MenuItem>
              )}
              <MenuItem icon={<RotateCcw size={16} />} onClick={run(() => void reset())}>
                Réinitialiser cet appareil…
              </MenuItem>
            </MenuGroup>
          </>
        );
      }}
    </Menu>
  );
}
