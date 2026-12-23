# 0041 — Rester dans les vues en changeant d'alvéole

Date : 2026-12-23. Complète 0038.

## Le besoin

Sur un canvas, aller ailleurs par le rayon de gauche ramenait aux alvéoles. Il fallait rouvrir la vue d'ensemble, puis le canvas.

## Maintenant

- **Dans une vue, le rayon mène d'une vue à l'autre.** Du canvas d'un projet à celui de son groupe, de « Partagé », de Personnel ou de l'accueil. En parcourant les alvéoles, rien ne change.
- **Laquelle** (`viewLike`, pur) : la même si elle y est aussi ; sinon une vue du même genre, de préférence du même nom, sur les mêmes types, ou la dernière regardée là-bas. S'il n'y en a pas de ce genre : la dernière vue ouverte à cet endroit.
- **Sous Personnel ou Partagé**, le rayon montre alors les alvéoles qui s'y trouvent (cinq au plus ; sur un téléphone, s'il y a la place) : dans une vue, rien d'autre à l'écran n'y mène.
- **Pour en sortir** : le bouton « Alvéoles », en haut.

## Au passage

Les objets et les vues d'une alvéole se lisent dans tout ce qui est déjà chargé, au lieu d'une requête par alvéole. Une requête garde un instant la réponse précédente : d'un canvas à un autre jamais ouvert, les cartes du premier auraient été rangées sur le second.
