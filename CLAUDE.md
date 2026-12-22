# Alvéa — instructions pour l'assistant de développement

## Principes non négociables

1. **Une donnée, plusieurs vues.** Une vue est une requête + une configuration ; elle ne stocke jamais de copie des objets. Seules les données propres à une vue (positions sur un canvas…) vont dans `view_items`.
2. **Relations de première classe.** Appartenir à un projet est une relation `belongs_to`, pas un dossier. Un objet partagé reste un seul objet.
3. **Les types sont des données.** Ajouter un type ou une propriété ne demande aucune migration de schéma. Les types de base ont des id fixes (`type.task`) et sont mis à jour à chaque démarrage (`seed.ts`).
4. **Local d'abord.** L'interface lit et écrit uniquement la base SQLite locale. Rien n'attend le réseau. Les ids sont générés côté client.
5. **Adaptateurs.** Tout service externe (sync, auth, stockage, Git, médias, Penpot) passe par une interface dans `apps/web/src/data` (ex. `account.ts` pour les comptes et la synchro). Passer à un serveur perso = changer d'adaptateur ou d'URL.
6. **Historique.** Toute écriture passe par `src/data/repo.ts`. Une modification d'objet ou de relation ajoute une ligne `activity` dans la même transaction ; les données propres à une vue (positions sur un canvas) n'en ajoutent pas.
7. **Outils spécialisés intégrés, pas réimplémentés** (Penpot, moteur 3D, GitHub).
8. **Gratuit obligatoire**, open source préféré.

Avant d'ajouter une fonctionnalité : quelle donnée ? nouvel objet, relation ou vue ? affichable dans plusieurs vues ? duplique-t-elle une donnée ? crée-t-elle un silo ? fonctionne-t-elle hors ligne ?

## Conventions

- Code, identifiants et commentaires en anglais ; interface en français.
- `packages/model` reste pur : pas de React, pas de stockage. Toute logique testable (filtres, tri, regroupement, patchs, validation) y va, avec ses tests.
- Les colonnes JSON (`properties`, `query`, `config`…) ne sont lues et écrites que dans `rows.ts`, `repo.ts` et `seed.ts`.
- Synchro (décision 0006) : toute table ou colonne ajoutée l'est aux trois endroits, `src/data/schema.ts`, `backend/supabase/schema.sql` (avec ses politiques RLS) et `backend/powersync/sync-config.yaml`. Chaque ligne porte de quoi savoir qui la voit : `space_id`, ou `owner_id` pour ce qui n'appartient à aucune alvéole. Les données s'écrivent au nom de `currentUserId()`, jamais d'un id en dur. `apps/web/.env` ne contient que des valeurs publiques. Une erreur d'envoi ne fait jeter une modification que si `isHopeless` le dit ; toute erreur de synchro s'explique par `syncProblem`.
- Pages (décision 0008) : le contenu d'un objet est dans `objects.content`, écrit seulement par `savePage`, qui aligne les relations `mentionne` sur les mentions. L'éditeur (BlockNote) reste dans `src/pages/PageEditor.tsx`, chargé à la demande ; il ne connaît pas la base.
- Modèles (décision 0025) : `content` d'une page qui suit un modèle porte le lien sur son premier bloc ; toujours le lire par `pageBlocks`, `templateLink` ou `followingPage`, l'écrire par `pageContent`. La fusion est dans `packages/model/src/templates.ts` (pure, répétable) ; toute règle nouvelle passe par son test aléatoire. Écritures : `savePage` (avec le lien lu à l'ouverture), `followPageTemplate`, `changeFollowing`, `stopFollowing`.
- Vues (décision 0008) : une vue se règle en écrivant sa `query` et sa `config` (`updateView`) ; les règles « quels filtres pour quelle propriété » et le calcul du bilan sont dans `packages/model/src/views.ts`. Le démarrage ne recrée jamais une vue supprimée.
- GitHub (décision 0010) : l'adaptateur est `src/data/github.ts` (appels à l'API, jeton propre à l'appareil, jamais synchronisé) ; le calcul de l'import est pur, dans `packages/model/src/github.ts`, et s'écrit par `applyGitHubImport` dans `repo.ts`. Une propriété qui vient d'un service externe porte `source` dans son type : l'interface la montre en lecture seule et l'import ne touche qu'à ces propriétés. Ids stables (`githubObjectId`) pour que deux appareils n'importent pas en double ; rien n'est supprimé. Écrire vers GitHub (décision 0011) : `requestGitHubChange` applique le changement en local et l'ajoute à `github_outbox`, table locale (`localOnly`, jamais synchronisée) ; `flushGitHubOutbox` l'envoie ; l'appel est construit par `githubRequest` dans le modèle. Commits et branches (décision 0012) : un commit est un objet en lecture seule ; son type est « discret » (`QUIET_TYPE_KEYS`), donc absent des vues qui ne le choisissent pas, et montré par `CommitsSection`. Tout GitHub depuis Alvéa (décision 0013) : connexion par Supabase dans `account.ts` ; conversation, fichiers et vérifications sont un cache local (`github_cache`), pas des objets, transformés par `packages/model/src/github-details.ts` ; le Markdown venu de GitHub passe par `Markdown.tsx`, jamais en HTML brut. Accès à un dépôt (décision 0014) : `GitHubAccess.tsx`, appels directs hors file d'envoi ; le nom GitHub d'un membre est dans un objet `person` de l'alvéole (`personObjectId`).
- Notes (décision 0015) : type `note`, première ligne = titre, reste = `body` (`splitNote`, `joinNote`) ; taille dans la disposition du canvas, à préserver en déplaçant (`place`).
- Fichiers et 3D (décision 0016) : l'objet porte l'empreinte, les octets sont dans IndexedDB (`data/blobs.ts`) et dans Supabase Storage (`data/files.ts`), jamais dans SQLite. Une propriété `hidden` ne s'affiche nulle part. three.js ne se charge que par `import('../three/viewer')`. Un fichier reçu n'est jamais ouvert comme page (`typed`, lien `download`).
- Fichiers dans GitHub (décision 0017) : `stores_files` sur l'objet dépôt choisit où vont les nouveaux fichiers ; `stored` sur le fichier dit où il est, et fait foi pour le relire.
- Médiathèque (décision 0018) : `media_item`, `video`, `link` ; une liste est un objet `collection` et `belongs_to`. Les réponses des catalogues sont mises en forme dans `packages/model/src/media.ts` (pur) ; les appels sont dans `src/data/catalog.ts` et rien n'en est stocké. Ajouter passe par `addEntry` (id stable tiré de `ref`). Une image distante passe par `coverOf` (https seulement).
- Relais (décision 0019) : `backend/supabase/functions/alvea/index.ts`, un seul fichier sans dépendance ; tout nouvel appel s'ajoute à sa liste et à `relay.test.mjs`. Une fonctionnalité ne dépend jamais du relais sans repli ou sans le dire.
- Comptes extérieurs (décision 0020) : le calcul est dans `packages/model/src/accounts.ts`, `agreed` garde le dernier état commun, `src/data/mediaAccounts.ts` lit et envoie. Les jetons restent dans `localStorage`, jamais synchronisés.
- Lecteur (décision 0021) : epub.js seulement par `import()` ; les scripts d'un livre ne doivent jamais s'exécuter.
- Penpot (décision 0022) : `packages/penpot`. L'éditeur est celui de Penpot, jamais modifié dans le dépôt ; on ne touche qu'à `web/` et `server/`. Après un changement de `server/src`, relancer `pnpm --filter @alvea/penpot server` et committer `dist/server.js` ; après un changement de `web/`, `pnpm penpot`. La base `alvea-designs` a la même forme dans `web/sw.js` et `src/data/designStore.ts`. L'aperçu (`thumbnails`) ne fait pas partie du design : il ne doit pas changer son empreinte. `e2e/designs.spec.ts` ne tourne que si `pnpm penpot` a été lancé.
- Apparence de Penpot (décision 0023) : `packages/penpot/web/alvea.css`, et rien d'autre. Couleurs, police, coins, lumière ; jamais déplacer, masquer ni redimensionner un contrôle. Un changement de jeton dans `apps/web/src/styles.css` se reporte là, en hexadécimal (les règles du canvas ne lisent que ça).
- Design relié (décision 0024) : un élément relié est un objet `component` avec `anchor` ; ses écritures sont `linkElement`, `setElementPicture`, `replaceFile`. Tout ce qu'on demande au dessin passe par `Drawing` (`src/data/elements.ts`), fourni par le pont de `packages/penpot/web/alvea.js`, qui n'utilise que l'interface des extensions de Penpot.
- Types personnels (décision 0026) : règles dans `packages/model/src/own-types.ts` (pur). Pour le type d'un objet, `types.of(objet)`, jamais `byId` : chaque alvéole a ses propriétés. Dans une vue ou une page, prendre les `types` reçus en prop, déjà lus, plutôt que `useObjectTypes()`. Écritures : `createType`, `updateType`, `editTypeProperties`, `setPropertyKind`, `addChoice`, `deleteType`. Une propriété retirée est `archived`, jamais effacée. Couleur d'un type : `typeColor(type)`.
- PlantUML (décision 0027) : moteur dans un worker (`src/diagrams`, l'ordre des imports compte), appelé seulement par `drawDiagram` ; un dessin s'affiche toujours en `<img>`. Dans une page, un diagramme reste un `codeBlock` de langue `plantuml`. `src/diagrams/stdlib` suit la version de `@plantuml/core`.
- Menus (décision 0028) : toute action a une place visible, Ctrl+K n'est qu'un raccourci. Ce qui crée va dans `CreateMenu.tsx`, le reste dans `AppMenu.tsx` (sous le nom de l'alvéole), et dans la palette ; `Menu.tsx` est la liste déroulante commune.
- Dates (décision 0029) : une date est un texte, jour, moment UTC ou intervalle `a/b` (fin comprise) ; ne jamais la lire avec `new Date(...)`, passer par `packages/model/src/when.ts` (`parseWhen`, `writeWhen`, `formatWhen`, `lastDay`). Tout type a une date : `date` est ajoutée par `typesIn` (`implied`) à ceux qui n'en ont pas. Placement dans le calendrier : `calendar.ts` (pur) ; la vue ne stocke rien.
- Rappels et notifications (décision 0030) : `reminders` sur l'objet (`due@60`), calcul dans `reminders.ts`, sonnerie dans `src/data/notices.ts`, table locale `notices` (jamais synchronisée) ; `public/notices-sw.js` est ajouté au service worker généré. La permission ne se demande que sur un clic.
- Notifications app fermée (décision 0032) : les appareils laissent au serveur l'agenda à venir (`pushPlan`, pur ; envoi dans `src/data/push.ts`) ; le serveur ne calcule aucune date. SQL dans le schéma `alvea` (hors API et synchro), fonctions `push_*` avec leurs droits explicites ; envoi dans la fonction `alvea`. Tout changement passe par `pnpm test:backend`. Sans serveur à jour, repli sur l'app ouverte, et l'interface le dit.
- Sorties (décision 0031) : `packages/model/src/releases.ts` lit les réponses, `src/data/releases.ts` interroge, `applyReleases` écrit sans historique. Un catalogue qui ne connaît pas l'objet renvoie `unknown` et n'efface rien.
- Appli installable (décision 0009) : tout fichier nécessaire au démarrage doit être mis en cache par le service worker (`vite.config.ts`, `workbox`) ; une bibliothèque lourde se charge à la demande (`lazy`, `import()`), jamais au démarrage si elle ne sert pas à la première vue. Le test `e2e/offline.spec.ts` ouvre l'app sans réseau.
- Thème « verre de résine ambrée » (décision 0003), défini dans `apps/web/src/styles.css` :
  - matières : `glass` (grands panneaux, avec flou), `glass-strong` (menus, dialogues, superpositions), `glass-lite` (éléments répétés comme les cartes : pas de flou, trop coûteux) ; `btn-amber` est le seul aplat de couleur (action principale) ;
  - les jetons `surface*` et `line*` sont translucides : ils teintent ce qu'il y a derrière ;
  - le champ de lumière (`.ambient`) est le seul élément spectaculaire : rien d'autre n'anime sans action de l'utilisateur ;
  - rayons selon la hiérarchie : 22 px pour les panneaux, 12–16 px pour les contrôles et cartes, pleine pour les puces ;
  - typo : Instrument Sans pour l'interface, Bricolage Grotesque (`font-display`) pour les titres ; pas de petites capitales, pas de métadonnées séparées par « · », pas de police à chasse fixe hors code ;
  - l'hexagone sert à la navigation et aux espaces, jamais autour des boutons.
- « Ambre vivant » (décision 0004, thème par défaut) : scène pleine page sans cadres, nom de l'alvéole en très grand derrière le contenu, `liquid` (verre avec réfraction sur Chromium via `LiquidLens`), navigation en rayon de miel (`CombDock`), barre-lentille en haut. Les vues pleine page cadrent leur contenu avec `stagePadding()` et placent leurs panneaux du bas avec `BESIDE_DOCK` (à côté du rayon, ou au-dessus sur téléphone).
- Thèmes (décision 0005) : « Ambre vivant » (défaut) et « Miel brut » (le miel en fond, l'encre comme seul accent), au choix dans la palette, mémorisé par appareil (`alvea.theme`). Un thème = un bloc `html[data-theme="…"]` en fin de `styles.css`. Aucune couleur en dur dans les composants : jetons, variables de composants (`--hex-*`, `--node-*`…) ou classes d'état communes (`ui-active`, `is-picked`, `card-heavy`, `panel-slab`…). Tout changement visuel se vérifie dans les deux thèmes.

## Commandes

```bash
pnpm dev
pnpm typecheck
pnpm test
pnpm --filter @alvea/web e2e
```

Mise en ligne et comptes : voir `docs/mise-en-ligne.md`.

Toujours lancer `typecheck`, `test` et `e2e` avant de pousser.
