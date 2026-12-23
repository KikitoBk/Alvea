import { Command } from 'cmdk';
import { Archive, CalendarDays, Check, Clapperboard, Cloud, Download, FileText, FolderInput, GalleryVerticalEnd, Gamepad2, GitBranch, Hexagon as HexIcon, House, LayoutGrid, LayoutTemplate, ListTree, LogIn, Palette, Paperclip, PenTool, Plus, RotateCcw, Search, Settings2, Shapes, Trash, TreeDeciduous, Workflow } from 'lucide-react';
import { useLayoutEffect } from 'react';
import { QUIET_TYPE_KEYS, isPlace, type AlvObject, type Space } from '@alvea/model';
import { useObjectIndex, type TypeIndex } from '../data/hooks';
import { THEMES, useUi } from '../state/ui';
import { usePwa } from '../pwa';
import { useAccount } from '../data/account';
import { useResetDevice } from '../data/reset';
import { Hexagon, Kbd, TypeIcon, typeColor } from './ui';

/** Lowercase and strip accents: "reinit" finds "Réinitialiser". */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const SMALL = new Set(['un', 'une', 'des', 'de', 'du', 'd', 'le', 'la', 'les', 'l', 'a', 'au', 'aux', 'ou', 'et', 'en', 'dans']);

/** Every word typed must appear somewhere; words found at the start of the title rank higher. */
function filter(value: string, search: string): number {
  const haystack = normalize(value);
  // "ajouter des fichiers", "relier steam ou tmdb": the small words find nothing by themselves.
  const all = normalize(search).split(/[\s,'’]+/).filter(Boolean);
  const telling = all.filter((w) => !SMALL.has(w));
  const words = telling.length > 0 ? telling : all;
  if (words.length === 0) return 1;
  if (!words.every((w) => haystack.includes(w))) return 0;
  return haystack.startsWith(words[0]!) ? 1 : 0.5;
}

/** The built-in types that have no line of their own below. */
const OTHERS: string[] = ['event', 'project', 'feature', 'bug', 'milestone', 'decision', 'note', 'collection', 'asset'];

/** Ctrl+K / ⌘K: go anywhere, find any object, run an action. */
export function CommandPalette({
  spaces,
  types,
  onCreate,
  onAddFiles,
  onAddLibrary,
  onCreateGddTemplate,
  onCalendar,
  onPages,
}: {
  spaces: Space[];
  types: TypeIndex;
  onCreate: (typeKey: string) => void;
  onAddFiles: () => void;
  onCreateGddTemplate: () => void;
  onCalendar: () => void;
  onPages: () => void;
  /** Adds the library's views to the open alvéole, when it has none. */
  onAddLibrary?: () => Promise<void>;
}) {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const goToSpace = useUi((s) => s.goToSpace);
  const select = useUi((s) => s.select);
  const openPage = useUi((s) => s.openPage);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const accountMode = useAccount((s) => s.mode);
  const installed = usePwa((s) => s.installed);
  const openInstall = usePwa((s) => s.setInstallDialog);
  const openAccount = useAccount((s) => s.setDialogOpen);
  const setSpaceDialog = useUi((s) => s.setSpaceDialog);
  const setTemplateDialog = useUi((s) => s.setTemplateDialog);
  const setAddDialog = useUi((s) => s.setAddDialog);
  const setTypeDialog = useUi((s) => s.setTypeDialog);
  const setAccountsOpen = useUi((s) => s.setAccountsOpen);
  const currentSpace = useUi((s) => s.spaceId);
  const objects = useObjectIndex();
  const reset = useResetDevice();
  // Commits are many: they come after everything else.
  const quiet = (o: AlvObject) => QUIET_TYPE_KEYS.has(types.of(o)?.key ?? '');
  const found = [...objects.values()].sort((a, b) => Number(quiet(a)) - Number(quiet(b)));
  const spaceById = new Map(spaces.map((s) => [s.id, s]));

  // Listening as soon as the page shows: a shortcut typed right away counts.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!useUi.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const run = (action: () => void | Promise<void>) => {
    setOpen(false);
    void action();
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Palette de commandes"
      filter={filter}
      className="glass-strong animate-pop overflow-hidden rounded-2xl"
    >
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search size={17} className="text-amber" />
        <Command.Input
          autoFocus
          placeholder="Chercher un objet, une alvéole, une action…"
          className="h-14 flex-1 bg-transparent text-[16px] placeholder:text-ink-faint focus:outline-none"
        />
        <Kbd>Échap</Kbd>
      </div>
      <Command.List className="max-h-[52vh] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-6 text-center text-ink-faint">Aucun résultat.</Command.Empty>

        <Command.Group heading="Actions">
          <Item value="action nouvelle tâche créer" onSelect={() => run(() => onCreate('task'))}>
            <Plus size={14} className="text-amber" /> Nouvelle tâche
          </Item>
          {types.list
            .filter((t) => t.spaceId !== null || OTHERS.includes(t.key))
            .map((t) => (
              <Item key={t.id} value={`action nouveau nouvelle créer ajouter ${t.name} ${t.key === 'collection' ? 'collection jeux films livres' : ''} ${t.id}`} onSelect={() => run(() => onCreate(t.key))}>
                <span style={{ color: typeColor(t) }}>
                  <TypeIcon name={t.icon} />
                </span>
                Créer : {t.name}
              </Item>
            ))}
          <Item value="action nouveau document page créer écrire" onSelect={() => run(() => onCreate('document'))}>
            <FileText size={14} className="text-ink-muted" /> Nouveau document
          </Item>
          <Item value="action nouveau document depuis un modèle template gdd game design document projet" onSelect={() => run(() => setTemplateDialog({}))}>
            <LayoutTemplate size={14} className="text-ink-muted" /> Nouveau document depuis un modèle…
          </Item>
          <Item value="action créer un modèle de gdd template game design document" onSelect={() => run(onCreateGddTemplate)}>
            <LayoutTemplate size={14} className="text-ink-muted" /> Créer un modèle de GDD
          </Item>
          <Item value="action nouveau design créer dessiner maquette interface penpot" onSelect={() => run(() => onCreate('design'))}>
            <PenTool size={14} className="text-ink-muted" /> Nouveau design
          </Item>
          <Item value="action nouveau diagramme créer plantuml uml schéma classes séquence états carte mentale planning gantt" onSelect={() => run(() => onCreate('diagram'))}>
            <Workflow size={14} className="text-ink-muted" /> Nouveau diagramme
          </Item>
          <Item value="action nouvel arbre généalogique créer hestia généalogie famille ancêtres gedcom" onSelect={() => run(() => onCreate('family_tree'))}>
            <TreeDeciduous size={14} className="text-ink-muted" /> Nouvel arbre généalogique
          </Item>
          <Item value="action ajouter fichiers importer image pdf modèle 3d stl glb" onSelect={() => run(onAddFiles)}>
            <Paperclip size={14} className="text-ink-muted" /> Ajouter des fichiers
          </Item>
          <Item value="ajouter médiathèque jeu film série anime manga livre vidéo youtube lien" onSelect={() => run(() => setAddDialog({}))}>
            <Clapperboard size={14} className="text-ink-muted" /> Ajouter un jeu, un film, une vidéo, un lien…
          </Item>
          {onAddLibrary && (
            <Item value="vues médiathèque collections galerie jeux films livres" onSelect={() => run(onAddLibrary)}>
              <GalleryVerticalEnd size={14} className="text-ink-muted" /> Ajouter les vues de médiathèque à cette alvéole
            </Item>
          )}
          <Item value="comptes reliés relier steam myanimelist mal tmdb connecter médiathèque" onSelect={() => run(() => setAccountsOpen(true))}>
            <Gamepad2 size={14} className="text-ink-muted" /> Relier Steam, MyAnimeList ou TMDB
          </Item>
          <Item value="calendrier agenda dates planning ouvrir vue" onSelect={() => run(onCalendar)}>
            <CalendarDays size={14} className="text-ink-muted" /> Ouvrir le calendrier
          </Item>
          <Item value="pages sous-pages arbre documents arborescence notion ouvrir vue" onSelect={() => run(onPages)}>
            <ListTree size={14} className="text-ink-muted" /> Ouvrir l’arbre des pages
          </Item>
          <Item value="action accueil home" onSelect={() => run(() => goToSpace(null))}>
            <House size={14} className="text-ink-muted" /> Aller à l'accueil
          </Item>
          <Item value="vue d'ensemble tout voir graphe global" onSelect={() => run(() => useUi.getState().setOverview(true))}>
            <LayoutGrid size={14} className="text-ink-muted" /> Vue d’ensemble
          </Item>
          <Item value="nouvelle alvéole créer espace" onSelect={() => run(() => setSpaceDialog({ mode: 'create' }))}>
            <HexIcon size={14} className="text-ink-muted" /> Nouvelle alvéole
          </Item>
          {currentSpace && (
            <Item value="réglages alvéole membres inviter partager renommer" onSelect={() => run(() => setSpaceDialog({ mode: 'settings', spaceId: currentSpace }))}>
              <Settings2 size={14} className="text-ink-muted" /> Réglages et membres de l’alvéole
            </Item>
          )}
          {currentSpace && (
            <Item value="déplacer alvéole ranger ailleurs groupe projet changer d'endroit" onSelect={() => run(() => useUi.getState().setMovingPlace({ id: useUi.getState().insideId ?? currentSpace }))}>
              <FolderInput size={14} className="text-ink-muted" /> Déplacer cette alvéole
            </Item>
          )}
          <Item value="types propriétés d'objets personnalisés champs base de données régler" onSelect={() => run(() => setTypeDialog({ spaceId: currentSpace ?? undefined }))}>
            <Shapes size={14} className="text-ink-muted" /> Types et propriétés
          </Item>
          <Item value="action nouveau type d'objet créer personnalisé" onSelect={() => run(() => setTypeDialog({ spaceId: currentSpace ?? undefined, create: true }))}>
            <Shapes size={14} className="text-ink-muted" /> Nouveau type d’objet
          </Item>
          <Item value="projets github dépôt repository relier ajouter créer connexion issues pull requests" onSelect={() => run(() => setSpaceDialog({ mode: 'github', spaceId: currentSpace ?? undefined }))}>
            <GitBranch size={14} className="text-ink-muted" /> Ajouter ou créer un projet GitHub
          </Item>
          <Item value="corbeille supprimés effacés restaurer récupérer éléments" onSelect={() => run(() => useUi.getState().setTrashOpen(true))}>
            <Trash size={14} className="text-ink-muted" /> Ouvrir la corbeille
          </Item>
          <Item value="sauvegarde sauvegarder exporter télécharger zip backup restaurer importer copie" onSelect={() => run(() => useUi.getState().setBackupOpen(true))}>
            <Archive size={14} className="text-ink-muted" /> Sauvegarder ou restaurer
          </Item>
          {!installed && (
            <Item value="installer application app écran d'accueil hors ligne" onSelect={() => run(() => openInstall(true))}>
              <Download size={14} className="text-ink-muted" /> Installer l’app
            </Item>
          )}
          {accountMode !== 'disabled' && (
            <Item value="rejoindre alvéole invitation code lien" onSelect={() => run(() => setSpaceDialog({ mode: 'join' }))}>
              <LogIn size={14} className="text-ink-muted" /> Rejoindre une alvéole
            </Item>
          )}
          {accountMode !== 'disabled' && (
            <Item value="compte connexion synchronisation se connecter déconnecter" onSelect={() => run(() => openAccount(true))}>
              <Cloud size={14} className="text-ink-muted" />
              {accountMode === 'local' ? 'Se connecter pour synchroniser' : accountMode === 'expired' ? 'Se reconnecter' : 'Compte et synchronisation'}
            </Item>
          )}
          <Item
            value="action réinitialiser données démo effacer"
            onSelect={() => run(reset)}
          >
            <RotateCcw size={14} className="text-ink-muted" /> Réinitialiser les données de cet appareil
          </Item>
        </Command.Group>

        <Command.Group heading="Apparence">
          {THEMES.map((t) => (
            <Item key={t.id} value={`thème apparence couleurs ${t.name}`} onSelect={() => run(() => setTheme(t.id))}>
              <Palette size={14} className="text-ink-muted" /> Thème {t.name}
              {t.id === theme && <Check size={14} className="ml-auto text-amber" aria-label="actif" />}
            </Item>
          ))}
        </Command.Group>

        <Command.Group heading="Alvéoles">
          {spaces.map((s) => (
            <Item key={s.id} value={`alvéole ${s.name} ${s.id}`} onSelect={() => run(() => goToSpace(s.id))}>
              <Hexagon size={18}>{s.icon}</Hexagon> {s.name}
            </Item>
          ))}
        </Command.Group>

        <Command.Group heading="Objets">
          {found.map((o) => {
            const type = types.of(o);
            const space = spaceById.get(o.spaceId);
            return (
              <Item
                key={o.id}
                value={`${o.title || 'Sans titre'} ${type?.name ?? ''} ${space?.name ?? ''} ${o.id}`}
                onSelect={() =>
                  run(() => {
                    if (isPlace(o)) {
                      useUi.getState().enter(o);
                      // What one does with a repository is in its panel.
                      if (o.typeId === 'type.repository') select(o.id);
                      return;
                    }
                    // Writing goes straight to the page; anything else opens beside the view.
                    if (type?.key === 'document' || type?.key === 'decision' || type?.key === 'diagram' || type?.key === 'family_tree' || o.content != null) openPage(o.id, o.spaceId);
                    else {
                      goToSpace(o.spaceId);
                      select(o.id);
                    }
                  })
                }
              >
                <span className="shrink-0" style={{ color: typeColor(type) }}>
                  <TypeIcon name={type?.icon ?? 'box'} />
                </span>
                <span className="truncate">{o.title || 'Sans titre'}</span>
                <span data-hint className="ml-auto shrink-0 text-[11.5px] text-ink-faint opacity-70">
                  {type?.name}, {space?.name}
                </span>
              </Item>
            );
          })}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}

function Item({ value, onSelect, children }: { value: string; onSelect: () => void; children: React.ReactNode }) {
  return (
    <Command.Item value={value} onSelect={onSelect} className="flex cursor-default items-center gap-2.5 rounded-xl px-3 py-2.5">
      {children}
    </Command.Item>
  );
}
