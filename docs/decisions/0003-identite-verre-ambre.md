# 0003 — Identité visuelle : verre de résine ambrée

- Statut : acceptée (remplace la direction « sobre, pas de glassmorphism » de la spécification)
- Date : 2026-12-20

## Contexte

La première interface reprenait la direction de la spécification : graphite, ambre en accent, verre évité. Kilian demande une interface « vraiment belle, type verre liquide, ambrée, moderne ».

## Décision

La matière de référence est l'ambre, une résine fossile, plutôt qu'un verre neutre :

- des panneaux translucides teintés miel (`glass`) flottent au-dessus d'un champ de lumière ambre et cuivre qui dérive lentement, avec un treillis d'alvéoles très discret et un grain qui évite les dégradés en escalier ;
- chaque panneau a un reflet dans l'angle supérieur gauche et une arête supérieure éclairée ; les menus utilisent une version plus dense (`glass-strong`) pour rester lisibles ;
- les cartes répétées (Kanban, canvas) imitent le verre sans flou d'arrière-plan (`glass-lite`), pour rester fluides ;
- un seul aplat de couleur : le bouton d'action principale, en gel ambré (`btn-amber`) ;
- typographie : Instrument Sans (interface) et Bricolage Grotesque (titres), à la place d'Inter ;
- le sélecteur de vues est une pastille dont la « lentille » ambrée glisse vers la vue choisie : c'est le seul mouvement de l'interface qui ne répond pas qu'à un survol ;
- en dessous de 1024 px, la barre latérale devient une colonne d'icônes ; en dessous de 1280 px, le panneau de contexte se superpose au contenu.

## Conséquences

- `backdrop-filter` est coûteux : il est réservé aux grands panneaux (une dizaine au plus à l'écran).
- Les animations de fond s'arrêtent avec `prefers-reduced-motion`.
- Les couleurs de types (graphe, canvas, icônes) sont plus lumineuses pour ressortir sur le verre sombre.
