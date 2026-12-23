# 0036 : des pages dans les pages, et des vues dedans

**Statut :** acceptée (23/12/2026). Complète les 0001, 0008, 0025 et 0034.

## Besoin

Un document était une page isolée. Pour organiser un projet, il faut des pages dans des pages, un chemin pour s'y retrouver, et des tableaux au milieu du texte.

## Choix

- **Une sous-page est un objet comme un autre**, relié à sa page par « appartient à ». Il n'y a pas d'arbre rangé à côté : il se lit dans les relations. Une page n'a qu'une place ; si elle en a plusieurs (un projet et une page), la page passe d'abord, puis le lien le plus ancien.
- **Sa place dans le texte** est un bloc (`subpage`) qui la désigne. Effacer le bloc n'efface pas la page : elle est alors listée sous le texte.
- **Une vue dans une page** est un bloc (`dataview`) qui porte ses réglages, ou l'id d'une vue de l'alvéole montrée là. Dans les deux cas, ce sont les mêmes objets que partout, jamais une copie. « Cette page » s'écrit `@page` et non un id : une page faite d'après un modèle montre ainsi ses propres éléments. Une ligne ajoutée appartient à la page.
- **L'éditeur ne connaît ni l'un ni l'autre** : `PageView` lui donne de quoi les dessiner (`PageBlocksContext`) et de quoi compléter le menu « / » (`inserts`).
- **L'arbre des pages** est une sorte de vue (`pages`), et un volet sur chaque page. On y range à la souris, ou par le menu « Ranger dans… », le seul moyen au doigt.
- **La navigation passe par l'historique du navigateur** : « Retour » et le bouton du téléphone ramènent à la page d'où l'on vient, et recharger garde la page ouverte.
- **Corbeille** : une page y emmène ses sous-pages, et elles reviennent ensemble. Les tâches d'un tableau restent : elles vivent aussi ailleurs.
- **Brouillon** est une propriété des documents, donc filtrable, et non un état à part.

## Limites

- Une page faite d'après un modèle montre les sous-pages du modèle, elle ne les copie pas.
- Canvas et graphe ne se montrent pas dans une page : il leur faut l'écran.
- Un même tableau réglé en même temps par deux personnes garde les réglages du dernier.
