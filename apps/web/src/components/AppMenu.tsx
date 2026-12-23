import { sinceBackup, type Space } from '@alvea/model';
import { Archive, ChevronDown, Cloud, Download, FolderInput, GalleryVerticalEnd, Gamepad2, GitBranch, LogIn, Menu as MenuIcon, Palette, Redo2, RotateCcw, Search, Settings2, Shapes, Trash, Undo2 } from 'lucide-react';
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

/** Under the alvéole's name: its settings, then the app's. A phone has no room for the name, only for the way in. */
export function AppMenu({ space, name, onAddLibrary }: { space: Space | null; /** Of where one is: it can be a project in the alvéole. */ name: string; onAddLibrary?: () => Promise<void> }) {
  const theme = useUi((s) => s.theme);
  const ui = useUi.getState();
  const mode = useAccount((s) => s.mode);
  const openAccount = useAccount((s) => s.setDialogOpen);
  const installed = usePwa((s) => s.installed);
  const openInstall = usePwa((s) => s.setInstallDialog);
  const reset = useResetDevice();
  const db = useDb();
  const inside = useHere().inside;
  const last = useActs((s) => s.done.at(-1));
  const undone = useActs((s) => s.undone.at(-1));
  const trashed = useTrash(space?.id ?? null).length;
  const touch = window.matchMedia('(pointer: coarse)').matches;
  return (
    <Menu
      label="Réglages"
      buttonTitle="Réglages de l’alvéole et de l’app"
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
                <MenuItem icon={<Settings2 size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'settings', spaceId: space.id }))}>
                  Réglages et membres
                </MenuItem>
                <MenuItem icon={<FolderInput size={16} />} onClick={run(() => ui.setMovingPlace({ id: inside?.id ?? space.id }))}>
                  Déplacer {inside ? name : 'l’alvéole'}…
                </MenuItem>
                <MenuItem icon={<Shapes size={16} />} onClick={run(() => ui.setTypeDialog({ spaceId: space.id }))}>
                  Types et propriétés
                </MenuItem>
                <MenuItem icon={<GitBranch size={16} />} onClick={run(() => ui.setSpaceDialog({ mode: 'github', spaceId: space.id }))}>
                  Projets GitHub
                </MenuItem>
                {onAddLibrary && (
                  <MenuItem icon={<GalleryVerticalEnd size={16} />} onClick={run(() => void onAddLibrary())}>
                    Ajouter les vues de médiathèque
                  </MenuItem>
                )}
              </MenuGroup>
            )}
            <MenuGroup title="Récupérer">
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
              <MenuItem icon={<Archive size={16} />} hint={sinceBackup(lastBackup(), new Date())} onClick={run(() => ui.setBackupOpen(true))}>
                Sauvegarde
              </MenuItem>
            </MenuGroup>
            <MenuGroup title="Apparence">
              {THEMES.map((t) => (
                <MenuItem key={t.id} icon={<Palette size={16} />} checked={t.id === theme} hint={t.id === theme ? 'actif' : undefined} onClick={run(() => ui.setTheme(t.id))}>
                  {t.name}
                </MenuItem>
              ))}
            </MenuGroup>
            <MenuGroup title="L’app" className="!pb-0">
              <MenuItem icon={<Search size={16} />} hint={touch ? undefined : 'Ctrl K'} onClick={run(() => ui.setPaletteOpen(true))}>
                Rechercher
              </MenuItem>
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
              <MenuItem icon={<Gamepad2 size={16} />} onClick={run(() => ui.setAccountsOpen(true))}>
                Relier Steam, MyAnimeList, TMDB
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
