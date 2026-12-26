# 0045 — Une seule sorte d'alvéole

Date : 2026-12-24. Complète 0038, 0039 et 0041. Les onglets qu'on y voit suivent maintenant ce qu'il y a dedans (0049), et elle peut avoir un type, qui n'interdit rien (0052). Remplace ce que 0018 et 0044 disent des listes, et les vues données à la naissance d'une alvéole (0008).

## Le besoin

Il y avait des alvéoles, des projets, des listes, et des alvéoles « avec médiathèque ». Chacun avait son nom, sa façon de se créer, son panneau, ses réglages et ses vues : une alvéole se regardait en vue Liste, une liste de jeux non. C'était la même idée sous quatre noms.

## Maintenant

- **Il n'y a que des alvéoles**, dans d'autres alvéoles autant qu'on veut. Les projets et les listes d'avant en sont, sans rien faire.
- **Toutes se regardent de la même façon**, avec les mêmes onglets dans le même ordre : Alvéoles, Liste, Galerie, Tableau, Kanban, Calendrier, Canvas, Graphe, Pages, Bilan. Puis ses propres vues. Il n'y a plus de « vue d'ensemble » à part : le premier onglet montre les alvéoles qu'il y a dedans, les autres tout ce qu'elle contient, à toute profondeur.
- **Une vue s'adapte à ce qu'il y a** : ses colonnes et ses groupes viennent des objets présents. S'il y en a de plusieurs sortes, des puces « Tout, Jeux, Films, Tâches… » permettent de n'en garder qu'une. Elles remplacent les vues « Tâches », « Jeux », « Films et séries »…
- **Créer une alvéole : un nom, et où** (« Dans »), rempli d'avance avec l'endroit où l'on est. Plus de genre à choisir.
- **Les mêmes réglages pour toutes** : nom, qui y a accès, déplacer, corbeille. « Lui donner ses propres membres » remplace le choix entre un groupe et un projet.
- Sur chaque objet, **les alvéoles où il est**, et « Ranger dans une alvéole ».

## Comment

- **Rien n'est réécrit dans la base.** `type.collection` est lu comme `type.project` (`readTypeId`), qui s'appelle maintenant « Alvéole ». Un appareil pas encore à jour retrouve ses listes. On n'écrit plus que `type.project`.
- Il reste **deux façons d'être rangée** dans la base, celles de 0039 : une ligne de `spaces`, qui a ses membres, ou un objet, qui a ceux de l'alvéole où il est. C'est la seule différence qui compte pour la personne, et l'écran la dit par « Qui y a accès ».
- **Les vues communes ne sont pas dans la base** tant qu'on n'y a rien réglé ni posé (`viewsHere`, `packages/model/src/ways.ts`, pur). Leur id est tiré de l'alvéole et du genre de vue : deux appareils qui la règlent écrivent la même ligne. `config.way` les marque, `config.place` dit à quelle alvéole emboîtée une vue appartient.
- Les vues données autrefois à chaque alvéole sont reconnues à leur nom : la même, avec ce qui y était posé ou réglé. Celles qu'on n'a jamais touchées ne s'affichent plus ; elles restent dans la base, et une page qui en montre une la montre toujours.
- `seeThrough` donne à une vue ses types, ses colonnes et ses groupes d'après ce qu'il y a, au moment de dessiner. Rien n'en est écrit. Une vue dont on a choisi les types est laissée telle quelle.
- Un canvas par alvéole emboîtée. Tant qu'on n'y a rien déplacé, les objets sont là où ils étaient sur le canvas de l'alvéole autour (`placedIn`).
- Une vue commune se règle, se remet « comme au départ », mais ne se supprime pas.

## Limites

- Une alvéole emboîtée n'a pas de membres à elle tant qu'on ne lui en donne pas ; elle sort alors de l'alvéole autour (0039).
- Les vues données autrefois et réglées depuis restent à part, sous leur nom.
- Les alvéoles n'apparaissent pas dans « Tout » : leur onglet les montre. Si l'une d'elles a un statut ou une date, une puce « Alvéoles » permet de les suivre dans un Kanban ou un calendrier.
