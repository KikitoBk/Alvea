# 0052 — Un type d'alvéole, tout se glisse, un accueil qui mène partout

Date : 2026-12-26. Complète 0045 (une alvéole se crée avec un nom et un endroit) et 0049 (les onglets suivent le contenu) ; change l'accueil de 0038, les menus de 0028 et ce qui se glisse dans 0039.

## Le besoin

En essayant les carnets : « c'est une vue et pas un type ? ». On créait une alvéole vide, puis il fallait savoir qu'une page de carnet la changerait en carnet. Et une page ne se glissait pas dans une alvéole : seules les alvéoles se glissaient. En refaisant le tour de l'app, le reste avait le même défaut : tout était possible, mais il fallait savoir où.

## Maintenant

**Une alvéole a un type**, choisi en la créant ou dans ses réglages : Un peu de tout, Carnet, Tâches, Jeux/films/livres, Documents, Agenda, Tableau blanc, Fichiers. Il décide de la vue sur laquelle elle s'ouvre, même vide, de son dessin et de ce que « Créer » propose d'abord. Il n'interdit rien : une alvéole « Carnet » peut contenir des tâches, et changer de type ne touche à rien de ce qu'elle contient. Une alvéole vide le demande aussi. Sans type, elle suit ce qu'il y a dedans, comme avant.

**Tout se glisse vers une alvéole**, de n'importe quelle vue : une page de carnet, une carte, une ligne, une affiche, un événement. On lâche sur une cellule, sur le rayon de gauche, sur une étape du chemin, ou dans la barre « Mettre dans… » qui apparaît en bas avec les alvéoles les plus proches. « Ailleurs… » ouvre la liste entière.

**Clic droit, ou doigt posé un moment, sur n'importe quel objet** : ouvrir, détails, statut, déplacer, corbeille. Le même menu partout.

**L'accueil mène partout.** Personnel et Partagé, chacun suivi de ses alvéoles : un clic au lieu de deux. À côté, « Aujourd'hui » (ce qui est prévu, ce qui est en retard, à cocher sur place) et « Reprendre » (ce sur quoi on a travaillé en dernier).

**Créer est court** : ce qu'on fait ici, puis ce qu'on fait le plus souvent. Le reste est derrière « Tout le reste ».

**Ajouter plusieurs choses à la suite** : dans une liste ou une colonne, un nom, Entrée, un nom, Entrée. Une tâche se coche dans la liste.

**La barre ne parle que de l'alvéole.** Les réglages de la vue et les autres vues sont derrière un seul « … ». Ce qui concerne l'app (thème, compte, comptes reliés, sauvegarde) est dans la dernière cellule du rayon. Les noms des cellules s'affichent tous ensemble quand la souris passe sur le rayon.

**Les pages** : un document s'ouvre seul, ses propriétés viennent avec « Détails ». « Pages » désignait deux choses ; on dit maintenant « Pages » pour celles d'un carnet et « Documents » pour ce qui s'écrit.

## Comment

- Les types sont dans `packages/model/src/forms.ts` (pur). Le choix est `config.form` sur la vue « Liste » de l'alvéole : ni table, ni colonne, il se synchronise et s'annule comme un réglage de vue. « Un peu de tout » n'écrit rien. Lire par `chosenForm(views)`, écrire par `setForm`.
- `withForm` ajoute à ce qu'il y a dans l'alvéole ce que son type annonce : un Kanban vide a donc ses colonnes. `tabsFor`, `tabOf` et `opensOn` reçoivent le type.
- Glisser : `src/state/carry.ts` suit le pointeur, à part de dnd-kit, car Kanban, carnet, calendrier et documents ont chacun leur propre glisser. Une vue appelle `take` en prenant, `useLetGo` en lâchant avant de faire quoi que ce soit, `release` si l'on renonce. Une vue sans glisser à elle prend `useCarryObject`. Ce qui reçoit prend `usePlaceDrop(clé)`. Déplacer passe toujours par `dropPlace` (0039).
- Le menu d'un objet s'ouvre sur tout élément qui porte `data-object`.
- « Aujourd'hui » et la case à cocher sont dans `packages/model/src/today.ts` (pur) : `todayItems`, `tickOf`. Se coche ce qui a une échéance et un statut à soi ; ni une issue (0047), ni un film.
- « Reprendre » lit `activity` au nom de la personne : rien de nouveau n'est stocké, et cela suit d'un appareil à l'autre.

## Limites

- Ce qui vient de GitHub ou de Google ne change pas d'alvéole principale : son dépôt ou son agenda le remettrait.
- Dans un tableau, une ligne se prend par son icône : le reste s'écrit.
- Un canvas et un graphe gardent leur propre glisser. Là, on change un objet d'alvéole par le clic droit (ou le doigt posé), « Déplacer vers une alvéole… ».
- Le type vaut pour tous les membres de l'alvéole.
