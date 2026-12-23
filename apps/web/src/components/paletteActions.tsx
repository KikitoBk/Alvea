import { Archive, CalendarDays, Clapperboard, Cloud, Download, FileText, FolderInput, GalleryVerticalEnd, Gamepad2, GitBranch, Hexagon as HexIcon, House, LayoutGrid, LayoutTemplate, ListTree, LogIn, Paperclip, PenTool, Plus, RotateCcw, Settings2, Shapes, Trash, TreeDeciduous, Workflow } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAccount } from '../data/account';
import type { TypeIndex } from '../data/hooks';
import { useResetDevice } from '../data/reset';
import { usePwa } from '../pwa';
import { useUi } from '../state/ui';
import { TypeIcon, typeColor } from './ui';

/** What Ctrl+K can do. Each has its place in the menus too (decision 0028). */
export interface PaletteAction {
  /** What finds it, its label apart. */
  words: string;
  label: string;
  icon: ReactNode;
  run: () => void | Promise<void>;
}

export interface PaletteCalls {
  onCreate: (typeKey: string) => void;
  onAddFiles: () => void;
  onCreateGddTemplate: () => void;
  onCalendar: () => void;
  onPages: () => void;
  /** Adds the library's views to the open alvéole, when it has none. */
  onAddLibrary?: () => Promise<void>;
}

/** The built-in types that have no line of their own below. */
const OTHERS: string[] = ['event', 'project', 'feature', 'bug', 'milestone', 'decision', 'note', 'collection', 'asset'];

export function usePaletteActions(types: TypeIndex, { onCreate, onAddFiles, onAddLibrary, onCreateGddTemplate, onCalendar, onPages }: PaletteCalls): PaletteAction[] {
  const accountMode = useAccount((s) => s.mode);
  const openAccount = useAccount((s) => s.setDialogOpen);
  const installed = usePwa((s) => s.installed);
  const openInstall = usePwa((s) => s.setInstallDialog);
  const currentSpace = useUi((s) => s.spaceId);
  const { goToSpace, setSpaceDialog, setTemplateDialog, setAddDialog, setTypeDialog, setAccountsOpen } = useUi.getState();
  const reset = useResetDevice();
  const list = [
    { words: 'action nouvelle tâche créer', Icon: Plus, label: 'Nouvelle tâche', run: () => onCreate('task'), accent: true },
    ...types.list
      .filter((t) => t.spaceId !== null || OTHERS.includes(t.key))
      .map((t) => ({ words: `action nouveau nouvelle créer ajouter ${t.name} ${t.key === 'collection' ? 'collection jeux films livres' : ''}`, icon: <TypeIcon name={t.icon} />, color: typeColor(t), label: `Créer : ${t.name}`, run: () => onCreate(t.key) })),
    { words: 'action nouveau document page créer écrire', Icon: FileText, label: 'Nouveau document', run: () => onCreate('document') },
    { words: 'action nouveau document depuis un modèle template gdd game design document projet', Icon: LayoutTemplate, label: 'Nouveau document depuis un modèle…', run: () => setTemplateDialog({}) },
    { words: 'action créer un modèle de gdd template game design document', Icon: LayoutTemplate, label: 'Créer un modèle de GDD', run: onCreateGddTemplate },
    { words: 'action nouveau design créer dessiner maquette interface penpot', Icon: PenTool, label: 'Nouveau design', run: () => onCreate('design') },
    { words: 'action nouveau diagramme créer plantuml uml schéma classes séquence états carte mentale planning gantt', Icon: Workflow, label: 'Nouveau diagramme', run: () => onCreate('diagram') },
    { words: 'action nouvel arbre généalogique créer hestia généalogie famille ancêtres gedcom', Icon: TreeDeciduous, label: 'Nouvel arbre généalogique', run: () => onCreate('family_tree') },
    { words: 'action ajouter fichiers importer image pdf modèle 3d stl glb', Icon: Paperclip, label: 'Ajouter des fichiers', run: onAddFiles },
    { words: 'ajouter médiathèque jeu film série anime manga livre vidéo youtube lien', Icon: Clapperboard, label: 'Ajouter un jeu, un film, une vidéo, un lien…', run: () => setAddDialog({}) },
    ...(onAddLibrary ? [{ words: 'vues médiathèque collections galerie jeux films livres', Icon: GalleryVerticalEnd, label: 'Ajouter les vues de médiathèque à cette alvéole', run: onAddLibrary }] : []),
    { words: 'comptes reliés relier steam myanimelist mal tmdb connecter médiathèque', Icon: Gamepad2, label: 'Relier Steam, MyAnimeList ou TMDB', run: () => setAccountsOpen(true) },
    { words: 'calendrier agenda dates planning ouvrir vue', Icon: CalendarDays, label: 'Ouvrir le calendrier', run: onCalendar },
    { words: 'pages sous-pages arbre documents arborescence notion ouvrir vue', Icon: ListTree, label: 'Ouvrir l’arbre des pages', run: onPages },
    { words: 'action accueil home', Icon: House, label: "Aller à l'accueil", run: () => goToSpace(null) },
    { words: "vue d'ensemble tout voir graphe global", Icon: LayoutGrid, label: 'Vue d’ensemble', run: () => useUi.getState().setOverview(true) },
    { words: 'nouvelle alvéole créer espace', Icon: HexIcon, label: 'Nouvelle alvéole', run: () => setSpaceDialog({ mode: 'create' }) },
    ...(currentSpace ? [{ words: 'réglages alvéole membres inviter partager renommer', Icon: Settings2, label: 'Réglages et membres de l’alvéole', run: () => setSpaceDialog({ mode: 'settings', spaceId: currentSpace }) }] : []),
    ...(currentSpace ? [{ words: "déplacer alvéole ranger ailleurs groupe projet changer d'endroit", Icon: FolderInput, label: 'Déplacer cette alvéole', run: () => useUi.getState().setMovingPlace({ id: useUi.getState().insideId ?? currentSpace }) }] : []),
    { words: "types propriétés d'objets personnalisés champs base de données régler", Icon: Shapes, label: 'Types et propriétés', run: () => setTypeDialog({ spaceId: currentSpace ?? undefined }) },
    { words: "action nouveau type d'objet créer personnalisé", Icon: Shapes, label: 'Nouveau type d’objet', run: () => setTypeDialog({ spaceId: currentSpace ?? undefined, create: true }) },
    { words: 'projets github dépôt repository relier ajouter créer connexion issues pull requests', Icon: GitBranch, label: 'Ajouter ou créer un projet GitHub', run: () => setSpaceDialog({ mode: 'github', spaceId: currentSpace ?? undefined }) },
    { words: 'corbeille supprimés effacés restaurer récupérer éléments', Icon: Trash, label: 'Ouvrir la corbeille', run: () => useUi.getState().setTrashOpen(true) },
    { words: 'sauvegarde sauvegarder exporter télécharger zip backup restaurer importer copie', Icon: Archive, label: 'Sauvegarder ou restaurer', run: () => useUi.getState().setBackupOpen(true) },
    ...(!installed ? [{ words: "installer application app écran d'accueil hors ligne", Icon: Download, label: 'Installer l’app', run: () => openInstall(true) }] : []),
    ...(accountMode !== 'disabled' ? [{ words: 'rejoindre alvéole invitation code lien', Icon: LogIn, label: 'Rejoindre une alvéole', run: () => setSpaceDialog({ mode: 'join' }) }] : []),
    ...(accountMode !== 'disabled' ? [{ words: 'compte connexion synchronisation se connecter déconnecter', Icon: Cloud, label: accountMode === 'local' ? 'Se connecter pour synchroniser' : accountMode === 'expired' ? 'Se reconnecter' : 'Compte et synchronisation', run: () => openAccount(true) }] : []),
    { words: 'action réinitialiser données démo effacer', Icon: RotateCcw, label: 'Réinitialiser les données de cet appareil', run: reset },
  ];
  return list.map((a) => ({
    words: a.words,
    label: a.label,
    run: a.run,
    icon: 'Icon' in a ? <a.Icon size={14} className={'accent' in a ? 'text-amber' : 'text-ink-muted'} /> : <span style={{ color: a.color }}>{a.icon}</span>,
  }));
}
