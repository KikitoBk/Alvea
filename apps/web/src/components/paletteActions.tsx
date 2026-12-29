import type { Id, ViewDef, ViewRenderer } from '@alvea/model';
import { Archive, CalendarSync, CircleDot, Clapperboard, Cloud, Download, FileText, FolderInput, Gamepad2, GitBranch, Hexagon as HexIcon, House, LayoutTemplate, LogIn, Paperclip, PenLine, PenTool, Plus, RotateCcw, Route, ScanLine, Settings2, Shapes, ShoppingBasket, Trash, TreeDeciduous, Utensils, Workflow } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAccount } from '../data/account';
import type { TypeIndex } from '../data/hooks';
import { useResetDevice } from '../data/reset';
import { usePwa } from '../pwa';
import { useMenu } from '../state/menu';
import { useUi } from '../state/ui';
import { useVoyage } from '../state/voyage';
import { RENDERER_ICONS } from '../views/rendererIcons';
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
  /** The views of where one is, to open one. */
  views: readonly ViewDef[];
  onView: (id: Id) => void;
}

/** What else one would look for a view by. */
const VIEW_WORDS: Partial<Record<ViewRenderer, string>> = { calendar: 'agenda dates planning', timeline: 'chronologie ligne de temps dates histoire', map: 'lieux endroits plan géographie voyage trajet monde', pages: 'sous-pages arbre documents arborescence', menu: 'repas recettes semaine courses cuisine dîner déjeuner manger', graph: 'relations liens global', gallery: 'jeux films livres couvertures images', dashboard: 'tableau de bord avancement chiffres' };

/** The built-in types that have no line of their own below. */
const OTHERS: string[] = ['event', 'feature', 'bug', 'milestone', 'decision', 'note', 'asset'];

export function usePaletteActions(types: TypeIndex, { onCreate, onAddFiles, onCreateGddTemplate, views, onView }: PaletteCalls): PaletteAction[] {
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
      .map((t) => ({ words: `action nouveau nouvelle créer ajouter ${t.name}`, icon: <TypeIcon name={t.icon} />, color: typeColor(t), label: `Créer : ${t.name}`, run: () => onCreate(t.key) })),
    { words: 'action nouvelle issue créer ajouter github liste bug ticket à faire', Icon: CircleDot, label: 'Nouvelles issues GitHub…', run: () => onCreate('issue') },
    { words: 'action nouveau document page créer écrire', Icon: FileText, label: 'Nouveau document', run: () => onCreate('document') },
    { words: 'action nouveau document depuis un modèle template gdd game design document', Icon: LayoutTemplate, label: 'Nouveau document depuis un modèle…', run: () => setTemplateDialog({}) },
    { words: 'action créer un modèle de gdd template game design document', Icon: LayoutTemplate, label: 'Créer un modèle de GDD', run: onCreateGddTemplate },
    { words: 'action nouveau dessin dessiner à la main stylet doigt crayon croquis schéma tableau blanc canvas créer', Icon: PenLine, label: 'Dessiner à la main', run: () => onCreate('drawing') },
    ...views.filter((v) => v.renderer === 'canvas').slice(0, 1).map((v) => ({ words: 'présenter présentation étapes diaporama caméra canvas plein écran visite préparer', Icon: Route, label: 'Voyage sur le canvas', run: () => (useVoyage.setState({ asked: true }), onView(v.id)) })),
    { words: 'action nouveau design créer dessiner maquette interface penpot', Icon: PenTool, label: 'Nouveau design', run: () => onCreate('design') },
    { words: 'action nouveau diagramme créer plantuml uml schéma classes séquence états carte mentale planning gantt', Icon: Workflow, label: 'Nouveau diagramme', run: () => onCreate('diagram') },
    { words: 'action nouveau repas créer menu semaine recette dîner déjeuner manger cuisine', Icon: Utensils, label: 'Nouveau repas', run: () => onCreate('meal') },
    ...views.filter((v) => v.renderer === 'menu').slice(0, 1).map((v) => ({ words: 'courses liste acheter magasin supermarché ingrédients rayons menu', Icon: ShoppingBasket, label: 'Liste de courses', run: () => (useMenu.getState().setFace(v.id, 'courses'), onView(v.id)) })),
    { words: 'action nouvel arbre généalogique créer hestia généalogie famille ancêtres gedcom', Icon: TreeDeciduous, label: 'Nouvel arbre généalogique', run: () => onCreate('family_tree') },
    { words: 'action scanner numériser photo papier recette livre page carnet nouvelle créer', Icon: ScanLine, label: 'Scanner une page', run: () => onCreate('scan') },
    { words: 'action ajouter fichiers importer image pdf modèle 3d stl glb', Icon: Paperclip, label: 'Ajouter des fichiers', run: onAddFiles },
    { words: 'ajouter jeu film série anime manga livre vidéo youtube lien', Icon: Clapperboard, label: 'Ajouter un jeu, un film, une vidéo, un lien…', run: () => setAddDialog({}) },
    { words: 'comptes reliés relier google agenda calendar calendrier événements importer synchroniser connecter', Icon: CalendarSync, label: 'Relier Google Agenda', run: () => setAccountsOpen(true) },
    { words: 'comptes reliés relier steam myanimelist mal tmdb connecter jeux', Icon: Gamepad2, label: 'Relier Steam, MyAnimeList ou TMDB', run: () => setAccountsOpen(true) },
    { words: 'vue voir ouvrir rayon cellules', Icon: HexIcon, label: 'Vue : Alvéoles', run: () => useUi.getState().setOverview(false) },
    ...views.map((v) => ({ words: `vue voir ouvrir afficher ${VIEW_WORDS[v.renderer] ?? ''}`, Icon: RENDERER_ICONS[v.renderer], label: `Vue : ${v.name}`, run: () => onView(v.id) })),
    { words: 'action accueil home', Icon: House, label: "Aller à l'accueil", run: () => goToSpace(null) },
    { words: 'nouvelle alvéole créer espace liste collection projet groupe', Icon: HexIcon, label: 'Nouvelle alvéole', run: () => setSpaceDialog({ mode: 'create' }) },
    ...(currentSpace ? [{ words: 'réglages alvéole membres inviter partager renommer', Icon: Settings2, label: 'Réglages et membres de l’alvéole', run: () => setSpaceDialog({ mode: 'settings', id: useUi.getState().insideId ?? currentSpace }) }] : []),
    ...(currentSpace ? [{ words: "déplacer alvéole ranger ailleurs changer d'endroit", Icon: FolderInput, label: 'Déplacer cette alvéole', run: () => useUi.getState().setMovingPlace({ id: useUi.getState().insideId ?? currentSpace }) }] : []),
    { words: "types propriétés d'objets personnalisés champs base de données régler", Icon: Shapes, label: 'Types et propriétés', run: () => setTypeDialog({ spaceId: currentSpace ?? undefined }) },
    { words: "action nouveau type d'objet créer personnalisé", Icon: Shapes, label: 'Nouveau type d’objet', run: () => setTypeDialog({ spaceId: currentSpace ?? undefined, create: true }) },
    { words: 'github dépôt projet repository relier ajouter créer connexion issues pull requests', Icon: GitBranch, label: 'Ajouter ou créer un dépôt GitHub', run: () => setSpaceDialog({ mode: 'github', spaceId: currentSpace ?? undefined }) },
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
