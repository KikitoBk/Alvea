# 0053 — Les petits gestes : tags, filtres, propriétés, rangement

Date : 2026-12-26. Suite de 0052, qui avait revu les grands trajets (ouvrir, déplacer, créer) mais pas ce qu'on fait dix fois par jour une fois arrivé.

## Le besoin

« Dans la création de tag, c'était pas clair. » Un tag s'écrivait dans un champ à virgules, sans rien proposer, et la moitié des types n'en avaient pas. En reprenant l'app écran par écran, à la souris puis au doigt, le même défaut revenait : le geste existait, mais il fallait connaître son format, passer par une fenêtre de réglages, ou deviner qu'il avait eu lieu.

## Maintenant

**Tags.** Partout pareil : « + Ajouter », on écrit, ce qui existe déjà est proposé, Entrée. Tout ce qu'on écrit soi-même en porte. On les voit sur les cartes et dans les listes ; on les pose aussi par le clic droit, sous le titre d'un document, sur une page de carnet (qui a aussi son bouton « Détails »). « Renommer, supprimer » vaut pour toute l'alvéole, et s'annule.

**Étiquettes et personnes GitHub.** La même liste que les tags, avec les couleurs du dépôt. On en met dès la création des issues, et en écrire une qui manque la crée. Rien à enregistrer.

**Filtrer.** Un bouton au-dessus de chaque vue : on coche ce qu'on veut garder parmi ce qui existe. Ce qui est actif reste écrit sous le bouton, avec le compte (« 3 sur 12 ») et de quoi l'enlever. C'est passager : ça suit d'une vue à l'autre du même lieu et disparaît avec l'onglet du navigateur. « En faire une vue » le garde. Ce qu'on crée pendant qu'on filtre répond aux filtres, sinon il disparaîtrait sous les yeux.

**Trier.** Un clic sur l'en-tête d'une colonne : croissant, décroissant, ordre de départ.

**Ajouter une propriété.** Là où elle manque (dans la fiche, au bout du tableau) : un nom, puis sa sorte. La fenêtre des types sert au reste, et montre celles qu'on a retirées, à remettre avec leurs valeurs.

**Où c'est rangé.** Une seule réponse, « dans … », en haut de la fiche : elle dit l'alvéole, y mène, range ailleurs ou en crée une. Il y avait deux commandes, à deux endroits, qui ne disaient pas la même chose.

**Une fiche ne montre que ce qui est rempli** et ce qu'on règle le plus ; le reste est derrière « 8 champs vides ». Celle d'un jeu commençait par douze lignes vides.

**Calendrier.** Un clic sur un jour ou une heure : un nom, Entrée. Une date se choisit par « Aujourd'hui », « Demain », « Dans 7 jours ».

**« … » ne remplit plus la barre.** Regarder autrement est un coup d'œil : l'onglet part avec le suivant. « Garder dans les onglets » le garde.

**Ce qu'on a à faire commence « À faire »** quel que soit l'endroit où on le crée, calendrier compris.

**Bilan.** Les chiffres et les barres mènent à ce qu'ils comptent.

**Graphe.** Les groupes remplissent l'écran, ne passent jamais l'un sur l'autre, et leurs noms se lisent sans zoomer.

**Au doigt.** La barre du canvas tient dans la largeur d'un téléphone, le nom d'une ligne de tableau reste quand on la fait défiler, rien ne passe sous les filtres, le haut d'un document tient sur une ligne. Échap ou « Retour » ferme ce qui est ouvert, et rien d'autre.

## Comment

- `packages/model/src/tags.ts` (pur) : `tagsIn`, `offerTags`, `withTagsTyped`. Un tag n'est pas un objet : c'est la valeur d'une propriété `tags`, ajoutée d'office aux types qui n'en ont pas (`implied`, comme la date). Même mot, même tag, sans tenir compte des majuscules ni des accents. `renameTag` écrit en une seule action.
- `packages/model/src/filters.ts` (pur) : `filterDefs` (sur quoi on peut filtrer, d'après ce qu'il y a), `fitChosen`, `sayFilter`, `startsWith` (ce que doit porter ce qu'on crée). Le choix passager est `keptByPlace` dans `useUi` (`sessionStorage`), jamais dans la base. Opérateurs ajoutés à `query.ts` : `in` (parmi, `''` = rien) et `when` (en retard, cette semaine…).
- `PickList` est la seule liste à choix : recherche, flèches, Entrée, « Créer … ». `Popover` est la seule bulle. `TagEditor`, `GitHubPick`, `WhereChip`, `AddProperty` et les choix d'une propriété s'en servent.
- `foldFields` (`own-types.ts`) dit ce qu'une fiche montre d'abord ; `startsAs` (`today.ts`) par quel statut une chose commence.
- `Marked` dessine tags et étiquettes d'un objet, partout où on ne fait que les lire.
- Graphe : `groupAnchors` range les groupes selon la forme de l'écran, `forceZones` les écarte tels qu'ils sont dessinés (`zoneAround`), nom compris ; `--reads` compense le zoom pour les noms.

## Limites

- Un événement créé dans Alvéa ne peut pas encore se répéter : c'est toujours ce qui manque à 0046.
- Un filtre passager est propre à l'onglet du navigateur : il ne suit ni sur un autre appareil, ni chez les autres.
- Une étiquette GitHub nouvelle est créée par GitHub en posant l'issue : elle prend sa couleur grise, à changer sur GitHub.
