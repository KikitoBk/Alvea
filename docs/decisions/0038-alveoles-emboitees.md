# 0038 : des alvéoles dans des alvéoles

**Statut :** acceptée (23/12/2026). Complète les 0004, 0018, 0028, 0035, 0036 et 0037.

## Besoin

L'accueil s'ouvrait sur le graphe de tout, et les alvéoles étaient toutes au même niveau. L'idée de départ était un lieu où l'on entre : Personnel ou Partagé, puis un groupe, puis un de ses projets, et là ses pages.

## Choix

- **L'accueil a deux alvéoles**, Personnel et Partagé. Personnel mène droit à l'alvéole personnelle s'il n'y en a qu'une ; Partagé montre les groupes.
- **Un projet, une liste et un dépôt sont des lieux.** Rien n'est rangé en plus : ce sont les mêmes objets, et ce qu'ils contiennent se lit dans « appartient à », à toute profondeur (`places.ts`, pur). Une alvéole avec ses membres reste une ligne de `spaces` ; un projet hérite donc de ceux de son groupe.
- **Un lieu montre** ses sous-alvéoles, puis ses pages, puis « Aussi ici » : ce qui n'est dans aucune sous-alvéole. Tout ce qui existe s'atteint ainsi depuis l'accueil, un test aléatoire le vérifie. Une liste montre d'abord ses couvertures. Un arbre généalogique a sa cellule parmi les alvéoles : on y entre aussi, dans Hestia.
- **« Vue d'ensemble »** garde le « tout d'un coup », à chaque niveau. Les vues sont celles de l'alvéole ; dans un projet, elles ne portent que sur ce qu'il contient. Il n'y a pas de vue copiée par projet.
- **Ce que l'on crée dans un lieu lui appartient**, d'où qu'on le crée.
- **La navigation est dans l'historique du navigateur** (`travel` dans `state/ui.ts`) : retour du téléphone, rechargement. L'app rouverte repart de l'accueil. Le raccourci « Vue d'ensemble » de l'icône installée (`?ensemble`) y mène droit.
- **Le rayon de gauche** garde l'accueil et ses deux alvéoles, et montre dessous le chemin jusqu'où l'on est.

## Limites

- Régler une vue depuis un projet la règle pour toute l'alvéole.
- Un projet n'a pas de membres à lui : il faut pour cela un groupe à part.
