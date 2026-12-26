# 0049 — Les onglets suivent ce qu'il y a dedans

Date : 2026-12-26. Une alvéole peut maintenant dire son type, et « + » est devenu « … » : 0052. Change 0045 (toutes les vues partout) et précise 0041 ; « Carnet » (0048) n'est donc plus dans toutes les alvéoles.

## Le besoin

Il n'y a qu'une sorte d'alvéole (0045), et chacune montrait donc onze onglets, dont un Carnet pour une liste de films et un Kanban pour des recettes. La règle était simple à écrire, pas à vivre : on cherchait sa vue parmi des vues vides.

## Maintenant

Toujours une seule sorte d'alvéole, et rien à choisir en la créant. Mais ses onglets, et celui sur lequel elle s'ouvre, viennent de ce qu'il y a dedans.

| Dedans | Onglets | S'ouvre sur |
| --- | --- | --- |
| Des pages de carnet | Carnet, Liste | Carnet |
| Des jeux, films, mangas | Galerie, Liste, et Calendrier si l'un doit encore sortir | Galerie |
| Des tâches, des issues | Kanban, Liste, et Calendrier s'il y a des dates | Kanban |
| Des pages écrites | Pages, Liste | Pages |
| Des événements | Liste, Calendrier | Calendrier |
| Des notes | Liste, Canvas | Canvas |
| Un voyage : des pages, des dates | Carnet, Liste, Calendrier | Carnet |
| D'autres alvéoles | Alvéoles, Liste | Alvéoles |

- **Liste est toujours là** : elle montre tout.
- **« + » donne toutes les autres vues.** Celle qu'on ajoute reste dans cette alvéole ; « Retirer des onglets », dans ses réglages, l'enlève. Rien n'est interdit, seulement rangé.
- **Rien ne change sous les mains.** L'onglet ouvert reste tant qu'on est dessus, et l'alvéole garde sa façon de s'ouvrir tant qu'on y est, quoi qu'on y ajoute. La fois d'après, elle s'ouvre selon ce qu'il y a alors.
- **Une vue réglée, ou un canvas où l'on a posé des choses**, a toujours son onglet.
- **Une alvéole vide** n'a pas d'onglets : elle demande par quoi commencer. Ce choix crée le premier élément et ne fixe rien.
- Seul compte **ce qui est directement dedans**. « Personnel », avec un carnet et une liste de films rangés chacun dans leur alvéole, ne prend pas leurs onglets ; ses vues, une fois ouvertes, montrent toujours tout, à toute profondeur (0045).
- Sur téléphone, le bouton des vues dit aussi le nom de l'alvéole ; les autres vues sont au bas de sa liste.
- Une alvéole qui s'ouvre sur une vue n'a plus son en-tête : « Remonter à… », ses réglages et sa présentation sont dans le menu sous son nom, et le rayon de gauche montre toujours le chemin.

## Comment

- Les règles sont dans `packages/model/src/tabs.ts`, pures. `holdsIn` résume ce qu'il y a, `tabsFor` donne les onglets, `opensOn` celui d'ouverture. Rien de tout ça n'est stocké.
- Quand il y a de plusieurs sortes de choses, la plus nombreuse décide, une page comptant pour trois lignes. Ce qu'apporte un agenda (0046) ne compte que s'il n'y a rien d'autre.
- Un type fait par la personne se regarde en Tableau, et en Kanban s'il a un choix.
- Un dépôt donne l'onglet « Alvéoles », mais n'est pas ce qu'on vient voir : l'alvéole s'ouvre sur ses issues.
- `ownIn` (`places.ts`) dit ce qui est directement dans une alvéole. Un dépôt ne garde rien pour lui.
- Deux marques dans la `config` d'une vue : `tab` (ajoutée ou retirée par quelqu'un) et `auto` (canvas où l'app seule a posé les choses). `tab` n'est écrit que s'il change quelque chose, et s'annule comme le reste. Aucune table, aucune colonne.
- Le rayon (0041) garde la vue qu'on a choisie quand elle a quelque chose à montrer là-bas ; sinon l'alvéole s'ouvre à sa façon.
- « Par quoi commencer ? » attend que les objets et les relations soient lus.

## Limites

- L'onglet ajouté l'est pour tous les membres de l'alvéole, comme les réglages d'une vue.
- « Personnel » et l'Accueil n'ont plus Kanban ni Calendrier d'office s'il n'y a rien de tel directement dedans : un « + », une fois, les remet.
- Un canvas déjà ouvert avant cette décision garde son onglet : rien ne disait alors si quelqu'un y avait posé les choses ou l'app seule.
