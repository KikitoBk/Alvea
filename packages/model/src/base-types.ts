import { KEPT_AT } from './files';
import type { Id, ObjectType, PropertyDef, RelationType, SelectOption } from './types';

/** An alvéole in another one. */
export const PLACE_TYPE = 'type.project';

/**
 * Lists were a type of their own before they became alvéoles like the others
 * (decision 0045). Rows that still say so are read as what they are: nothing
 * has to be rewritten, and an app not yet up to date still finds its lists.
 */
export const LIST_TYPE = 'type.collection';
export const readTypeId = (id: Id): Id => (id === LIST_TYPE ? PLACE_TYPE : id);
export const readTypeKeys = (keys: readonly string[]): string[] => [...new Set(keys.map((k) => (k === 'collection' ? 'project' : k)))];

/**
 * Built-in object and relation types, shipped as seed data.
 *
 * Their ids are fixed (not random) so that two devices seeding offline end up
 * with the same rows once they sync, instead of duplicates.
 */

export const baseTypeId = (key: string) => `type.${key}`;
export const baseRelationTypeId = (key: string) => `relation.${key}`;

const workStatus: SelectOption[] = [
  { value: 'todo', label: 'À faire', tone: 'neutral' },
  { value: 'in_progress', label: 'En cours', tone: 'accent' },
  { value: 'review', label: 'En revue', tone: 'info' },
  { value: 'done', label: 'Terminé', tone: 'success' },
];

const priority: PropertyDef = {
  key: 'priority',
  label: 'Priorité',
  kind: 'select',
  options: [
    { value: 'low', label: 'Basse', tone: 'neutral' },
    { value: 'medium', label: 'Moyenne', tone: 'info' },
    { value: 'high', label: 'Haute', tone: 'warning' },
    { value: 'urgent', label: 'Urgente', tone: 'danger' },
  ],
};

const mediaKinds: SelectOption[] = [
  { value: 'game', label: 'Jeu vidéo' },
  { value: 'movie', label: 'Film' },
  { value: 'series', label: 'Série' },
  { value: 'anime', label: 'Anime' },
  { value: 'manga', label: 'Manga' },
  { value: 'book', label: 'Livre' },
  { value: 'music', label: 'Musique' },
];

const status = (options: SelectOption[] = workStatus): PropertyDef => ({
  key: 'status',
  label: 'Statut',
  kind: 'select',
  options,
});

const due: PropertyDef = { key: 'due', label: 'Échéance', kind: 'date' };
const assignee: PropertyDef = { key: 'assignee', label: 'Assigné à', kind: 'text' };
/**
 * What an object holding a file says about it. The bytes are elsewhere
 * (decision 0016), found by their hash: the same file twice is stored once.
 */
const fileProperties: PropertyDef[] = [
  { key: 'format', label: 'Format', kind: 'text', source: 'file' },
  { key: 'size', label: 'Taille', kind: 'number', source: 'file', unit: 'bytes' },
  // Where one stopped reading (EPUB).
  { key: 'position', label: 'Page lue', kind: 'text', source: 'file', hidden: true },
  { key: 'mime', label: 'Type MIME', kind: 'text', source: 'file', hidden: true },
  { key: 'hash', label: 'Empreinte', kind: 'text', source: 'file', hidden: true },
  // Set once the bytes are in a GitHub repository (decision 0017).
  { key: 'stored', label: 'Rangé dans', kind: 'text', source: 'file', hidden: true },
];

/** The same for files that are not objects: which are in a repository, and where (`keptPlaces`). */
const keptAt: PropertyDef = { key: KEPT_AT, label: 'Images rangées dans', kind: 'text', source: 'file', hidden: true };

const tags: PropertyDef = { key: 'tags', label: 'Tags', kind: 'multiSelect', options: [] };

type BaseTypeInput = Omit<ObjectType, 'id' | 'spaceId' | 'renderer'> &
  Partial<Pick<ObjectType, 'renderer'>>;

const define = (input: BaseTypeInput): ObjectType => ({
  id: baseTypeId(input.key),
  spaceId: null,
  renderer: 'default',
  ...input,
});

export const BASE_OBJECT_TYPES: readonly ObjectType[] = [
  // The alvéole in an alvéole, whatever is in it: things belong to as many as wanted (decisions 0018, 0038, 0045).
  define({
    key: 'project',
    name: 'Alvéole',
    pluralName: 'Alvéoles',
    icon: 'hexagon',
    properties: [
      status([
        { value: 'idea', label: 'Idée', tone: 'neutral' },
        { value: 'active', label: 'Actif', tone: 'accent' },
        { value: 'paused', label: 'En pause', tone: 'warning' },
        { value: 'done', label: 'Terminé', tone: 'success' },
      ]),
      due,
      { key: 'description', label: 'Description', kind: 'text', multiline: true },
      tags,
      // What it takes of what outside accounts bring (decision 0044).
      { key: 'takes', label: 'Reçoit des comptes reliés', kind: 'multiSelect', options: mediaKinds, hidden: true },
      // Where its files go, when that is not where those around it do (decision 0050).
      { key: 'files_in', label: 'Range les fichiers dans', kind: 'text', hidden: true },
    ],
  }),
  define({
    key: 'task',
    name: 'Tâche',
    pluralName: 'Tâches',
    icon: 'square-check',
    properties: [status(), priority, assignee, due],
  }),
  define({
    key: 'feature',
    name: 'Fonctionnalité',
    pluralName: 'Fonctionnalités',
    icon: 'sparkles',
    properties: [status(), priority],
  }),
  define({
    key: 'bug',
    name: 'Bug',
    pluralName: 'Bugs',
    icon: 'bug',
    properties: [status(), priority, assignee],
  }),
  define({
    key: 'milestone',
    name: 'Jalon',
    pluralName: 'Jalons',
    icon: 'flag',
    properties: [status(), due],
  }),
  // A meeting, a trip, a party: what is first of all a date.
  define({
    key: 'event',
    name: 'Événement',
    pluralName: 'Événements',
    icon: 'calendar',
    properties: [
      { key: 'date', label: 'Date', kind: 'date' },
      { key: 'place', label: 'Lieu', kind: 'place' },
      { key: 'people', label: 'Avec', kind: 'text' },
      { key: 'url', label: 'Lien', kind: 'url' },
      tags,
    ],
  }),
  define({
    key: 'document',
    name: 'Document',
    pluralName: 'Documents',
    icon: 'file-text',
    renderer: 'document',
    // `template`: other documents can follow this one (decision 0025).
    properties: [tags, { key: 'draft', label: 'Brouillon', kind: 'checkbox' }, { key: 'template', label: 'Modèle', kind: 'checkbox', hidden: true }],
  }),
  define({
    key: 'decision',
    name: 'Décision',
    pluralName: 'Décisions',
    icon: 'scale',
    renderer: 'document',
    properties: [
      status([
        { value: 'proposed', label: 'Proposée', tone: 'info' },
        { value: 'accepted', label: 'Acceptée', tone: 'success' },
        { value: 'superseded', label: 'Remplacée', tone: 'neutral' },
      ]),
    ],
  }),
  define({
    key: 'design',
    name: 'Design',
    pluralName: 'Designs',
    icon: 'pen-tool',
    renderer: 'design',
    properties: [
      status(),
      // Its last kept state (decision 0022): the drawing, and the pictures in it.
      { key: 'hash', label: 'Empreinte', kind: 'text', source: 'file', hidden: true },
      { key: 'media', label: 'Images', kind: 'text', source: 'file', hidden: true },
      { key: 'boards', label: 'Planches', kind: 'number', source: 'file' },
      { key: 'stored', label: 'Rangé dans', kind: 'text', source: 'file', hidden: true },
    ],
  }),
  // PlantUML (decision 0027): the text is the diagram, drawn anew by each device.
  define({
    key: 'diagram',
    name: 'Diagramme',
    pluralName: 'Diagrammes',
    icon: 'workflow',
    renderer: 'diagram',
    properties: [{ key: 'source', label: 'Texte du diagramme', kind: 'text', multiline: true, hidden: true }, tags],
  }),
  // Composed freely, on a sheet of paper (decision 0048): a recipe, a day of a trip. What is on it is its content.
  define({
    key: 'sheet',
    name: 'Page de carnet',
    pluralName: 'Pages de carnet',
    icon: 'notebook',
    renderer: 'sheet',
    properties: [
      keptAt,
      tags,
      // Of a recipe (decision 0057): for how many, when the page does not say or says it wrong, and what it asks for when the page is a photo.
      { key: 'serves', label: 'Pour combien de personnes', kind: 'number', hidden: true },
      { key: 'ingredients', label: 'Ingrédients', kind: 'text', multiline: true, hidden: true },
    ],
  }),
  // What one eats and when (decision 0057). Its recipe is a page it is linked to; without a title of its own, it has the name of that page.
  define({
    key: 'meal',
    name: 'Repas',
    pluralName: 'Repas',
    icon: 'utensils',
    properties: [
      { key: 'date', label: 'Date', kind: 'date' },
      {
        key: 'moment',
        label: 'Moment',
        kind: 'select',
        options: [
          { value: 'noon', label: 'Midi', tone: 'accent' },
          { value: 'evening', label: 'Soir', tone: 'info' },
        ],
      },
      { key: 'people', label: 'Personnes', kind: 'number', min: 1 },
      // The name the page had, for those who cannot read it and once it is gone.
      { key: 'dish', label: 'Recette', kind: 'text', hidden: true },
      tags,
    ],
  }),
  // Hestia (decision 0037): the people and their links are rows of its own, the pictures are files.
  define({
    key: 'family_tree',
    name: 'Arbre généalogique',
    pluralName: 'Arbres généalogiques',
    icon: 'tree',
    renderer: 'family_tree',
    properties: [
      { key: 'people', label: 'Personnes', kind: 'number', source: 'file' },
      { key: 'media', label: 'Documents', kind: 'text', source: 'file', hidden: true },
      { key: 'origin', label: 'Repris de', kind: 'text', source: 'file', hidden: true },
      keptAt,
      tags,
    ],
  }),
  // An element of a design one works on (decision 0024): the drawing stays in the design.
  define({
    key: 'component',
    name: 'Composant',
    pluralName: 'Composants',
    icon: 'component',
    properties: [
      { key: 'anchor', label: 'Place dans le design', kind: 'text', source: 'file', hidden: true },
      // A small picture of it, kept like a file.
      { key: 'hash', label: 'Empreinte', kind: 'text', source: 'file', hidden: true },
      { key: 'format', label: 'Format', kind: 'text', source: 'file', hidden: true },
      { key: 'stored', label: 'Rangé dans', kind: 'text', source: 'file', hidden: true },
    ],
  }),
  define({
    key: 'repository',
    name: 'Dépôt',
    pluralName: 'Dépôts',
    icon: 'git-branch',
    properties: [
      { key: 'repo', label: 'Dépôt GitHub', kind: 'text' },
      { key: 'url', label: 'URL', kind: 'url', source: 'github' },
      { key: 'description', label: 'Description', kind: 'text', source: 'github' },
      { key: 'default_branch', label: 'Branche principale', kind: 'text', source: 'github' },
      { key: 'is_private', label: 'Privé', kind: 'checkbox', source: 'github' },
      // The files added to the alvéole are kept in this repository, but for those of an alvéole in it that has a choice of its own.
      { key: 'stores_files', label: 'Range les fichiers', kind: 'checkbox', hidden: true },
      { key: 'files_in', label: 'Range les fichiers dans', kind: 'text', hidden: true },
      { key: 'synced_at', label: 'Mis à jour depuis GitHub', kind: 'date', source: 'github' },
    ],
  }),
  // A member of the alvéole, as an object everyone in it can see: what the
  // account does not say, such as their GitHub name (decision 0014).
  define({
    key: 'person',
    name: 'Personne',
    pluralName: 'Personnes',
    icon: 'user',
    properties: [{ key: 'github', label: 'Compte GitHub', kind: 'text' }],
  }),
  // A commit never changes: everything it has comes from GitHub, its title included.
  define({
    key: 'commit',
    name: 'Commit',
    pluralName: 'Commits',
    icon: 'git-commit',
    properties: [
      { key: 'sha', label: 'Identifiant', kind: 'text', source: 'github' },
      { key: 'author', label: 'Auteur', kind: 'text', source: 'github' },
      { key: 'date', label: 'Date', kind: 'date', source: 'github' },
      { key: 'url', label: 'URL', kind: 'url', source: 'github' },
    ],
  }),
  // Copies of GitHub issues and pull requests: GitHub's fields are read-only here;
  // the priority is Alvéa's own.
  define({
    key: 'issue',
    name: 'Issue',
    pluralName: 'Issues',
    icon: 'circle-dot',
    properties: [
      // Told by its branch and its pull request (decision 0047): moving it asks GitHub for them.
      {
        ...status([
          { value: 'todo', label: 'À faire', tone: 'neutral' },
          { value: 'in_progress', label: 'En cours', tone: 'accent' },
          { value: 'done', label: 'Fait', tone: 'success' },
        ]),
        source: 'github',
      },
      {
        key: 'state',
        label: 'État',
        kind: 'select',
        source: 'github',
        options: [
          { value: 'open', label: 'Ouverte', tone: 'success' },
          { value: 'closed', label: 'Fermée', tone: 'neutral' },
        ],
      },
      priority,
      { key: 'number', label: 'Numéro', kind: 'number', source: 'github' },
      { key: 'labels', label: 'Étiquettes', kind: 'text', source: 'github' },
      { key: 'assignees', label: 'Assignée à', kind: 'text', source: 'github' },
      { key: 'branch', label: 'Branche', kind: 'text', source: 'github' },
      { key: 'author', label: 'Auteur', kind: 'text', source: 'github' },
      { key: 'comments', label: 'Commentaires', kind: 'number', source: 'github' },
      { key: 'closed_at', label: 'Fermée le', kind: 'text', source: 'github', hidden: true },
      { key: 'url', label: 'URL', kind: 'url', source: 'github' },
    ],
  }),
  define({
    key: 'pull_request',
    name: 'Pull request',
    pluralName: 'Pull requests',
    icon: 'git-pull-request',
    properties: [
      {
        key: 'state',
        label: 'État',
        kind: 'select',
        source: 'github',
        options: [
          { value: 'draft', label: 'Brouillon', tone: 'neutral' },
          { value: 'open', label: 'Ouverte', tone: 'success' },
          { value: 'merged', label: 'Fusionnée', tone: 'accent' },
          { value: 'closed', label: 'Fermée', tone: 'danger' },
        ],
      },
      { key: 'number', label: 'Numéro', kind: 'number', source: 'github' },
      { key: 'labels', label: 'Étiquettes', kind: 'text', source: 'github' },
      { key: 'assignees', label: 'Assignée à', kind: 'text', source: 'github' },
      { key: 'branch', label: 'Branche', kind: 'text', source: 'github' },
      { key: 'author', label: 'Auteur', kind: 'text', source: 'github' },
      { key: 'comments', label: 'Commentaires', kind: 'number', source: 'github' },
      { key: 'url', label: 'URL', kind: 'url', source: 'github' },
    ],
  }),
  // Written freely on a canvas: the first line is the title, the rest the body.
  define({
    key: 'note',
    name: 'Note',
    pluralName: 'Notes',
    icon: 'sticky-note',
    properties: [
      { key: 'body', label: 'Texte', kind: 'text', multiline: true },
      {
        key: 'color',
        label: 'Couleur',
        kind: 'select',
        options: [
          { value: 'honey', label: 'Miel', tone: 'accent' },
          { value: 'rose', label: 'Rose', tone: 'danger' },
          { value: 'sage', label: 'Sauge', tone: 'success' },
          { value: 'sky', label: 'Ciel', tone: 'info' },
          { value: 'wax', label: 'Cire', tone: 'neutral' },
        ],
      },
    ],
  }),
  // Drawn by hand on a canvas (decision 0058). What is drawn is beside it: see ink.ts.
  define({ key: 'drawing', name: 'Dessin', pluralName: 'Dessins', icon: 'pen-line', properties: [] }),
  define({ key: 'file', name: 'Fichier', pluralName: 'Fichiers', icon: 'file', properties: [...fileProperties, { key: 'anchor', label: 'Exporté de', kind: 'text', source: 'file', hidden: true }, tags] }),
  define({ key: 'asset', name: 'Asset', pluralName: 'Assets', icon: 'image', properties: [tags] }),
  define({
    key: 'media_item',
    name: 'Média',
    pluralName: 'Médias',
    icon: 'clapperboard',
    properties: [
      {
        key: 'media_kind',
        label: 'Catégorie',
        kind: 'select',
        options: mediaKinds,
      },
      status([
        { value: 'wishlist', label: 'À découvrir', tone: 'neutral' },
        { value: 'in_progress', label: 'En cours', tone: 'accent' },
        { value: 'paused', label: 'En pause', tone: 'warning' },
        { value: 'done', label: 'Terminé', tone: 'success' },
        { value: 'dropped', label: 'Abandonné', tone: 'danger' },
      ]),
      { key: 'release', label: 'Prochaine sortie', kind: 'date', source: 'catalog' },
      // What comes out then, the latest out, and whether to keep quiet about it (decision 0031).
      { key: 'release_label', label: 'Ce qui sort', kind: 'text', source: 'catalog', hidden: true },
      { key: 'released', label: 'Dernière sortie', kind: 'date', source: 'catalog', hidden: true },
      { key: 'released_label', label: 'Ce qui est sorti', kind: 'text', source: 'catalog', hidden: true },
      { key: 'chapters_out', label: 'Chapitres sortis', kind: 'number', source: 'catalog', hidden: true },
      { key: 'release_mute', label: 'Sans notification', kind: 'checkbox', hidden: true },
      { key: 'rating', label: 'Note', kind: 'rating', max: 5 },
      { key: 'progress', label: 'Avancement', kind: 'number', min: 0 },
      { key: 'total', label: 'Sur', kind: 'number', min: 0 },
      { key: 'playtime', label: 'Temps de jeu', kind: 'number', source: 'steam', unit: 'minutes' },
      { key: 'achievements', label: 'Succès', kind: 'text', source: 'steam' },
      { key: 'year', label: 'Année', kind: 'number' },
      { key: 'creator', label: 'Auteur ou studio', kind: 'text' },
      { key: 'genres', label: 'Genres', kind: 'text' },
      { key: 'url', label: 'Fiche', kind: 'url' },
      priority,
      tags,
      { key: 'cover', label: 'Couverture', kind: 'url', hidden: true },
      // Which entry of which catalogue it is, and its ids elsewhere.
      { key: 'ref', label: 'Référence', kind: 'text', hidden: true },
      { key: 'steam_id', label: 'Id Steam', kind: 'number', hidden: true },
      { key: 'mal_id', label: 'Id MyAnimeList', kind: 'number', hidden: true },
      { key: 'tmdb_id', label: 'Id TMDB', kind: 'number', hidden: true },
      // What Alvéa and an outside account last agreed on (accounts.ts).
      { key: 'agreed', label: 'Accord', kind: 'text', hidden: true },
    ],
  }),
  define({
    key: 'video',
    name: 'Vidéo',
    pluralName: 'Vidéos',
    icon: 'play',
    properties: [
      status([
        { value: 'todo', label: 'À regarder', tone: 'neutral' },
        { value: 'done', label: 'Vue', tone: 'success' },
      ]),
      { key: 'creator', label: 'Chaîne', kind: 'text' },
      { key: 'url', label: 'URL', kind: 'url' },
      tags,
      { key: 'cover', label: 'Image', kind: 'url', hidden: true },
      { key: 'ref', label: 'Référence', kind: 'text', hidden: true },
    ],
  }),
  define({
    key: 'link',
    name: 'Lien',
    pluralName: 'Liens',
    icon: 'link',
    properties: [
      { key: 'important', label: 'Important', kind: 'checkbox' },
      { key: 'url', label: 'URL', kind: 'url' },
      { key: 'site', label: 'Site', kind: 'text' },
      { key: 'description', label: 'Description', kind: 'text', multiline: true },
      tags,
      { key: 'cover', label: 'Image', kind: 'url', hidden: true },
      { key: 'ref', label: 'Référence', kind: 'text', hidden: true },
    ],
  }),
  define({
    key: 'model3d',
    name: 'Modèle 3D',
    pluralName: 'Modèles 3D',
    icon: 'box',
    renderer: 'model3d',
    properties: [
      ...fileProperties,
      {
        key: 'up',
        label: 'Axe vertical',
        kind: 'select',
        options: [
          { value: 'y', label: 'Y' },
          { value: 'z', label: 'Z' },
        ],
      },
      tags,
    ],
  }),
];

/**
 * Types that come in numbers and would drown the rest, or that Alvéa adds by
 * itself: a view shows them only when it names them. They stay reachable from what they are linked to.
 */
export const QUIET_TYPE_KEYS: ReadonlySet<string> = new Set(['commit', 'person']);

export const BASE_RELATION_TYPES: readonly RelationType[] = [
  { key: 'belongs_to', label: 'appartient à', inverseLabel: 'contient' },
  { key: 'implements', label: 'implémente', inverseLabel: 'implémenté par' },
  { key: 'uses', label: 'utilise', inverseLabel: 'utilisé par' },
  { key: 'documented_by', label: 'documenté par', inverseLabel: 'documente' },
  { key: 'blocks', label: 'bloque', inverseLabel: 'bloqué par' },
  { key: 'linked_to', label: 'lié à', inverseLabel: 'lié à' },
  // An object sent to GitHub as an issue: the issue carries the work from there.
  { key: 'tracked_in', label: 'suivi dans', inverseLabel: 'suit' },
  // A page that follows a template: goes with the link kept in its content, not made by hand.
  { key: 'follows', label: 'suit le modèle', inverseLabel: 'modèle de' },
  // A meal and the page of its recipe (decision 0057).
  { key: 'cooks', label: 'suit la recette', inverseLabel: 'au menu de' },
  // Kept in step with the @mentions of a page: written by the editor, not by hand.
  { key: 'mentions', label: 'mentionne', inverseLabel: 'mentionné dans' },
].map((r) => ({ id: baseRelationTypeId(r.key), ...r }));
